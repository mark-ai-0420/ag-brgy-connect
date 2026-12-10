\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
  IF current_setting('oneindang.disposable_database', true) IS DISTINCT FROM 'confirmed' THEN
    RAISE EXCEPTION 'OneIndang fixtures require a newly created disposable database';
  END IF;
END $$;

INSERT INTO public.barangays (id, slug, code_prefix, name, short_name, psgc_code, is_active)
VALUES ('c3a1d0e6-78d7-4705-b52f-996f3be10007', 'buna-lejos-1', 'BL1', 'Buna Lejos I', 'Buna Lejos I', '0402110007', false);
INSERT INTO public.barangay_legacy_markers (marker, barangay_id)
VALUES ('buna_lejos_1', 'c3a1d0e6-78d7-4705-b52f-996f3be10007');

CREATE TABLE public.oneindang_exercise_identity (
  user_id uuid PRIMARY KEY REFERENCES auth.users ON DELETE CASCADE,
  barangay_id uuid NOT NULL REFERENCES public.barangays,
  role text NOT NULL CHECK (role IN ('resident', 'triage', 'secretary', 'practice'))
);
ALTER TABLE public.oneindang_exercise_identity ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.oneindang_exercise_identity FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.oneindang_exercise_identity TO authenticated;
CREATE POLICY exercise_account_reads_own_identity ON public.oneindang_exercise_identity
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

CREATE TABLE public.oneindang_practice_handoffs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  resident_id uuid NOT NULL REFERENCES auth.users,
  barangay_id uuid NOT NULL DEFAULT 'c3a1d0e6-78d7-4705-b52f-996f3be10007' REFERENCES public.barangays,
  routing_rule text NOT NULL DEFAULT 'manually-confirmed-practice-area',
  created_at timestamptz NOT NULL DEFAULT now(),
  acknowledged_at timestamptz,
  acknowledged_by uuid REFERENCES auth.users,
  CHECK (barangay_id = 'c3a1d0e6-78d7-4705-b52f-996f3be10007' AND routing_rule = 'manually-confirmed-practice-area'),
  CHECK ((acknowledged_at IS NULL) = (acknowledged_by IS NULL))
);
ALTER TABLE public.oneindang_practice_handoffs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.oneindang_practice_handoffs FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, created_at, acknowledged_at) ON public.oneindang_practice_handoffs TO authenticated;
GRANT INSERT (resident_id) ON public.oneindang_practice_handoffs TO authenticated;
CREATE POLICY exercise_read_practice_handoff ON public.oneindang_practice_handoffs
  FOR SELECT TO authenticated USING (
    resident_id = (SELECT auth.uid()) OR EXISTS (
      SELECT 1 FROM public.oneindang_exercise_identity e
      WHERE e.user_id = (SELECT auth.uid()) AND e.role = 'practice'
        AND e.barangay_id = oneindang_practice_handoffs.barangay_id
    )
  );
CREATE POLICY exercise_resident_creates_practice_handoff ON public.oneindang_practice_handoffs
  FOR INSERT TO authenticated WITH CHECK (
    resident_id = (SELECT auth.uid()) AND EXISTS (
      SELECT 1 FROM public.oneindang_exercise_identity e
      WHERE e.user_id = (SELECT auth.uid()) AND e.role = 'resident'
    )
  );

CREATE FUNCTION public.acknowledge_oneindang_practice(handoff_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.oneindang_practice_handoffs h
  SET acknowledged_by = auth.uid(), acknowledged_at = now()
  WHERE h.id = handoff_id AND h.acknowledged_at IS NULL
    AND EXISTS (
      SELECT 1 FROM public.oneindang_exercise_identity e
      WHERE e.user_id = auth.uid() AND e.role = 'practice' AND e.barangay_id = h.barangay_id
    );
  RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.acknowledge_oneindang_practice(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.acknowledge_oneindang_practice(uuid) TO authenticated;

INSERT INTO public.oneindang_exercise_identity (user_id, barangay_id, role)
SELECT u.id, CASE WHEN f.marker = 'daine_1' THEN '11111111-1111-1111-1111-111111111111'::uuid ELSE 'c3a1d0e6-78d7-4705-b52f-996f3be10007'::uuid END, f.role
FROM auth.users u JOIN (VALUES
  ('resident', 'daine_1', 'resident'), ('neighbor', 'daine_1', 'resident'),
  ('daine-triage', 'daine_1', 'triage'), ('daine-secretary', 'daine_1', 'secretary'),
  ('buna-triage', 'buna_lejos_1', 'triage'), ('buna-practice', 'buna_lejos_1', 'practice'),
  ('daine-practice', 'daine_1', 'practice')
) f(account, marker, role) ON u.email = f.account || '@oneindang.example';
DO $$ BEGIN
  IF (SELECT count(*) FROM public.oneindang_exercise_identity) <> 7 THEN
    RAISE EXCEPTION 'Create all seven enrolled Auth fixtures before loading the exercise';
  END IF;
END $$;

SELECT set_config('private.residence_verify', 'on', true);
UPDATE public.profiles p SET barangay = 'daine_1', residence_verified_at = now()
FROM public.oneindang_exercise_identity e WHERE e.user_id = p.id AND e.role = 'resident';

INSERT INTO public.user_roles (user_id, role, barangay, barangay_id)
SELECT e.user_id, 'admin', CASE WHEN e.barangay_id = '11111111-1111-1111-1111-111111111111' THEN 'daine_1' ELSE 'buna_lejos_1' END, e.barangay_id
FROM public.oneindang_exercise_identity e WHERE e.role IN ('triage', 'secretary')
ON CONFLICT (user_id) DO UPDATE SET role = excluded.role, barangay = excluded.barangay, barangay_id = excluded.barangay_id;
DELETE FROM public.service_memberships m USING public.oneindang_exercise_identity e WHERE m.user_id = e.user_id;
INSERT INTO public.service_memberships (user_id, barangay_id, service, role)
SELECT e.user_id, e.barangay_id, CASE WHEN e.role = 'triage' THEN 'complaint_triage' ELSE 'secretary' END, 'admin'
FROM public.oneindang_exercise_identity e WHERE e.role IN ('triage', 'secretary');

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM auth.users u
    JOIN public.user_roles r ON r.user_id = u.id
    JOIN public.oneindang_exercise_identity e ON e.user_id = u.id
    JOIN public.barangay_legacy_markers v ON v.marker = r.barangay AND v.verified
    JOIN public.service_memberships m ON m.user_id = u.id AND m.barangay_id = v.barangay_id
    WHERE u.email = 'buna-triage@oneindang.example' AND r.barangay = 'buna_lejos_1'
      AND r.barangay_id = 'c3a1d0e6-78d7-4705-b52f-996f3be10007'
      AND v.barangay_id = r.barangay_id AND e.barangay_id = r.barangay_id AND e.role = 'triage'
      AND m.service = 'complaint_triage' AND m.role = r.role::text
      AND (SELECT count(*) FROM public.service_memberships WHERE user_id = u.id) = 1
  ) THEN
    RAISE EXCEPTION 'Buna Lejos I triage role, marker, identity and service membership must agree';
  END IF;
END $$;

COMMIT;
