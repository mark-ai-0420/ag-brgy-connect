-- Canonical complaint and clearance routing for Daine I and Daine II.
-- PSGC text is the verified public identifier recorded for these two units
-- (Daine I 0402110012, Daine II 0402110033). It is stored as text so the
-- leading zero is preserved. This migration does not change is_active or any
-- other live rollout column, and it does not rewrite stored issuer text,
-- control numbers, or request ids.
-- Ambiguous markers are held. They are not assigned to either Daine unit.

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC;

ALTER TABLE public.barangays
  ADD COLUMN IF NOT EXISTS psgc_code TEXT;

-- Align the stable internal UUIDs with the verified PSGC text. Do not touch
-- rollout, naming, or map columns.
UPDATE public.barangays
SET psgc_code = '0402110012'
WHERE id = '11111111-1111-1111-1111-111111111111'
  AND (psgc_code IS NULL OR psgc_code = '0402110012');

UPDATE public.barangays
SET psgc_code = '0402110033'
WHERE id = '22222222-2222-2222-2222-222222222222'
  AND (psgc_code IS NULL OR psgc_code = '0402110033');

CREATE UNIQUE INDEX IF NOT EXISTS barangays_psgc_code_key
  ON public.barangays (psgc_code);

ALTER TABLE public.barangays
  DROP CONSTRAINT IF EXISTS barangays_psgc_code_format;

ALTER TABLE public.barangays
  ADD CONSTRAINT barangays_psgc_code_format
  CHECK (psgc_code IS NULL OR psgc_code ~ '^[0-9]{10}$');

CREATE TABLE IF NOT EXISTS public.barangay_legacy_markers (
  marker TEXT PRIMARY KEY,
  barangay_id UUID NOT NULL REFERENCES public.barangays (id) ON DELETE RESTRICT,
  verified BOOLEAN NOT NULL DEFAULT true,
  CONSTRAINT barangay_legacy_markers_verified CHECK (verified)
);

CREATE INDEX IF NOT EXISTS idx_barangay_legacy_markers_barangay
  ON public.barangay_legacy_markers (barangay_id);

INSERT INTO public.barangay_legacy_markers (marker, barangay_id)
VALUES
  ('daine_1', '11111111-1111-1111-1111-111111111111'),
  ('daine-1', '11111111-1111-1111-1111-111111111111'),
  ('daine1', '11111111-1111-1111-1111-111111111111'),
  ('daine 1', '11111111-1111-1111-1111-111111111111'),
  ('barangay daine 1', '11111111-1111-1111-1111-111111111111'),
  ('bd1', '11111111-1111-1111-1111-111111111111'),
  ('daine_2', '22222222-2222-2222-2222-222222222222'),
  ('daine-2', '22222222-2222-2222-2222-222222222222'),
  ('daine2', '22222222-2222-2222-2222-222222222222'),
  ('daine 2', '22222222-2222-2222-2222-222222222222'),
  ('barangay daine 2', '22222222-2222-2222-2222-222222222222'),
  ('bd2', '22222222-2222-2222-2222-222222222222')
ON CONFLICT (marker) DO UPDATE
SET barangay_id = EXCLUDED.barangay_id,
    verified = true;

CREATE TABLE IF NOT EXISTS public.service_memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  barangay_id UUID NOT NULL REFERENCES public.barangays (id) ON DELETE RESTRICT,
  service TEXT NOT NULL CHECK (service IN ('complaint_triage', 'secretary', 'venue_review', 'unassigned_review')),
  role TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE (user_id, barangay_id, service)
);

CREATE INDEX IF NOT EXISTS idx_service_memberships_lookup
  ON public.service_memberships (user_id, service, barangay_id);

-- 'both' and any unrecognized marker are not a membership. That avoids a
-- silent grant on one Daine unit.
INSERT INTO public.service_memberships (user_id, barangay_id, service, role)
SELECT ur.user_id, m.barangay_id, svc.service, ur.role::text
FROM public.user_roles ur
JOIN public.barangay_legacy_markers m
  ON m.marker = lower(btrim(ur.barangay))
CROSS JOIN (
  VALUES ('complaint_triage'), ('secretary')
) AS svc(service)
WHERE ur.role::text IN ('admin', 'moderator')
ON CONFLICT (user_id, barangay_id, service) DO NOTHING;

INSERT INTO public.service_memberships (user_id, barangay_id, service, role)
SELECT ur.user_id, m.barangay_id, 'venue_review', ur.role::text
FROM public.user_roles ur
JOIN public.barangay_legacy_markers m
  ON m.marker = lower(btrim(ur.barangay))
WHERE ur.role::text = 'admin'
ON CONFLICT (user_id, barangay_id, service) DO NOTHING;

ALTER TABLE public.complaints
  ADD COLUMN IF NOT EXISTS service_barangay_id UUID REFERENCES public.barangays (id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS home_barangay_id UUID REFERENCES public.barangays (id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS routing_status TEXT NOT NULL DEFAULT 'unreconciled',
  ADD COLUMN IF NOT EXISTS routing_rule TEXT;

ALTER TABLE public.complaints
  DROP CONSTRAINT IF EXISTS complaints_routing_status_check;

ALTER TABLE public.complaints
  ADD CONSTRAINT complaints_routing_status_check
  CHECK (routing_status IN ('unreconciled', 'canonical', 'held', 'venue_review'));

CREATE INDEX IF NOT EXISTS idx_complaints_service_routing
  ON public.complaints (service_barangay_id, routing_status);

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS residence_verified_at TIMESTAMPTZ;

ALTER TABLE public.document_requests
  ADD COLUMN IF NOT EXISTS residence_barangay_id UUID REFERENCES public.barangays (id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS queue_barangay_id UUID REFERENCES public.barangays (id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS issuer_barangay_id UUID REFERENCES public.barangays (id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS routing_status TEXT NOT NULL DEFAULT 'unreconciled',
  ADD COLUMN IF NOT EXISTS routing_rule TEXT;

ALTER TABLE public.document_requests
  DROP CONSTRAINT IF EXISTS document_requests_routing_status_check;

ALTER TABLE public.document_requests
  ADD CONSTRAINT document_requests_routing_status_check
  CHECK (routing_status IN ('unreconciled', 'canonical', 'held', 'venue_review'));

CREATE INDEX IF NOT EXISTS idx_document_requests_residence_routing
  ON public.document_requests (residence_barangay_id, routing_status);

CREATE TABLE IF NOT EXISTS public.routing_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  record_kind TEXT NOT NULL CHECK (record_kind IN ('complaint', 'clearance')),
  record_id UUID NOT NULL,
  event_kind TEXT NOT NULL CHECK (event_kind IN ('assignment', 'status', 'transfer', 'restore')),
  from_barangay_id UUID,
  to_barangay_id UUID,
  from_status TEXT,
  to_status TEXT,
  rule TEXT NOT NULL,
  actor_id UUID,
  acknowledged_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_routing_events_record
  ON public.routing_events (record_kind, record_id, created_at);

CREATE TABLE IF NOT EXISTS public.routing_holds (
  record_kind TEXT NOT NULL CHECK (record_kind IN ('complaint', 'clearance')),
  record_id UUID NOT NULL,
  reason TEXT NOT NULL,
  legacy_marker TEXT,
  prior_barangay_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  PRIMARY KEY (record_kind, record_id)
);

CREATE TABLE IF NOT EXISTS public.routing_reconcile_snapshots (
  record_kind TEXT NOT NULL CHECK (record_kind IN ('complaint', 'clearance')),
  record_id UUID NOT NULL,
  issuer_text TEXT,
  barangay_id UUID,
  taken_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  PRIMARY KEY (record_kind, record_id)
);

CREATE OR REPLACE FUNCTION private.resolve_verified_barangay(p_marker TEXT)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = private, public, pg_temp
AS $$
  -- The argument must stay qualified. A bare marker name is the table column,
  -- so the comparison would match every row and return the first Daine unit.
  SELECT m.barangay_id
  FROM public.barangay_legacy_markers m
  WHERE m.verified
    AND m.marker = lower(btrim(p_marker))
  LIMIT 1
$$;

CREATE OR REPLACE FUNCTION private.legacy_marker_for(barangay UUID)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = private, public, pg_temp
AS $$
  SELECT CASE
    WHEN barangay = '11111111-1111-1111-1111-111111111111'::uuid THEN 'daine_1'
    WHEN barangay = '22222222-2222-2222-2222-222222222222'::uuid THEN 'daine_2'
    ELSE NULL
  END
$$;

CREATE OR REPLACE FUNCTION private.has_service(p_service TEXT, p_barangay UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = private, public, pg_temp
AS $$
  -- A copied membership is not enough. The live role row must still name
  -- the same role and the same verified barangay.
  SELECT EXISTS (
    SELECT 1
    FROM public.service_memberships m
    JOIN public.user_roles ur ON ur.user_id = m.user_id
    WHERE m.user_id = auth.uid()
      AND m.service = p_service
      AND m.service <> 'unassigned_review'
      AND m.barangay_id = p_barangay
      AND m.role = ur.role::text
      AND private.resolve_verified_barangay(ur.barangay) = m.barangay_id
  )
$$;

CREATE OR REPLACE FUNCTION private.has_unassigned_review()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = private, public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.service_memberships m
    JOIN public.user_roles ur ON ur.user_id = m.user_id
    WHERE m.user_id = auth.uid()
      AND m.service = 'unassigned_review'
      AND m.role = ur.role::text
      AND ur.role::text IN ('admin', 'moderator')
  )
$$;

CREATE OR REPLACE FUNCTION private.staff_verified_residence(p_user UUID)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = private, public, pg_temp
AS $$
  SELECT private.resolve_verified_barangay(p.barangay)
  FROM public.profiles p
  WHERE p.id = p_user
    AND p.residence_verified_at IS NOT NULL
$$;

CREATE OR REPLACE FUNCTION private.route_complaint_before()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public, pg_temp
AS $$
DECLARE
  mode TEXT := current_setting('private.routing_write', true);
  resolved UUID;
  formal BOOLEAN;
BEGIN
  formal := NEW.category IN ('Boundary / Property', 'Dispute / Blotter');

  IF TG_OP = 'UPDATE' AND mode = 'restore' THEN
    NEW.barangay := OLD.barangay;
    NEW.barangay_id := OLD.barangay_id;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND mode = 'transfer' THEN
    NEW.barangay := OLD.barangay;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE'
     AND mode IS DISTINCT FROM 'reconcile'
     AND OLD.routing_status IS NOT NULL
     AND OLD.routing_status <> 'unreconciled' THEN
    NEW.service_barangay_id := OLD.service_barangay_id;
    NEW.home_barangay_id := OLD.home_barangay_id;
    NEW.routing_status := OLD.routing_status;
    NEW.routing_rule := OLD.routing_rule;
    NEW.barangay := OLD.barangay;
    NEW.barangay_id := OLD.barangay_id;
    RETURN NEW;
  END IF;

  resolved := private.resolve_verified_barangay(
    CASE WHEN TG_OP = 'UPDATE' AND mode = 'reconcile' THEN OLD.barangay ELSE NEW.barangay END
  );

  IF TG_OP = 'UPDATE' AND mode = 'reconcile' THEN
    NEW.barangay := OLD.barangay;
  END IF;

  NEW.home_barangay_id := private.staff_verified_residence(NEW.complainant_id);
  NEW.barangay_id := resolved;

  IF formal AND resolved IS NOT NULL THEN
    NEW.service_barangay_id := resolved;
    NEW.routing_status := 'venue_review';
    NEW.routing_rule := 'formal-dispute-confirmed-jurisdiction';
  ELSIF formal THEN
    NEW.service_barangay_id := NULL;
    NEW.routing_status := 'held';
    NEW.routing_rule := 'formal-dispute-unconfirmed';
  ELSIF resolved IS NOT NULL THEN
    NEW.service_barangay_id := resolved;
    NEW.routing_status := 'canonical';
    NEW.routing_rule := 'confirmed-service-jurisdiction';
  ELSE
    NEW.service_barangay_id := NULL;
    NEW.routing_status := 'held';
    NEW.routing_rule := 'held-ambiguous-marker';
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.route_clearance_before()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public, pg_temp
AS $$
DECLARE
  mode TEXT := current_setting('private.routing_write', true);
  residence UUID;
  issuer UUID;
BEGIN
  IF TG_OP = 'UPDATE' AND mode = 'restore' THEN
    NEW.barangay := OLD.barangay;
    NEW.barangay_id := OLD.barangay_id;
    NEW.control_number := OLD.control_number;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND mode = 'transfer' THEN
    NEW.barangay := OLD.barangay;
    NEW.control_number := OLD.control_number;
    NEW.residence_barangay_id := OLD.residence_barangay_id;
    NEW.issuer_barangay_id := OLD.issuer_barangay_id;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE'
     AND mode IS DISTINCT FROM 'reconcile'
     AND OLD.routing_status IS NOT NULL
     AND OLD.routing_status <> 'unreconciled' THEN
    NEW.residence_barangay_id := OLD.residence_barangay_id;
    NEW.queue_barangay_id := OLD.queue_barangay_id;
    NEW.issuer_barangay_id := OLD.issuer_barangay_id;
    NEW.routing_status := OLD.routing_status;
    NEW.routing_rule := OLD.routing_rule;
    NEW.barangay := OLD.barangay;
    NEW.barangay_id := OLD.barangay_id;
    NEW.control_number := OLD.control_number;
    RETURN NEW;
  END IF;

  residence := private.staff_verified_residence(NEW.requester_id);
  issuer := private.resolve_verified_barangay(
    CASE WHEN TG_OP = 'UPDATE' THEN OLD.barangay ELSE NEW.barangay END
  );

  IF TG_OP = 'INSERT' THEN
    -- A new clearance takes its issuer from verified residence, never from a
    -- submitted device or form location. An unverified residence gets no issuer.
    IF residence IS NOT NULL THEN
      NEW.barangay := private.legacy_marker_for(residence);
      NEW.barangay_id := residence;
      issuer := residence;
    ELSE
      NEW.barangay := NULL;
      NEW.barangay_id := NULL;
      issuer := NULL;
    END IF;
  ELSE
    NEW.barangay := OLD.barangay;
    NEW.control_number := OLD.control_number;
    -- A held row may have no stored issuer. Release fills it from the locked residence.
    IF OLD.barangay IS NULL AND residence IS NOT NULL THEN
      issuer := residence;
      NEW.barangay := private.legacy_marker_for(residence);
    END IF;
    NEW.barangay_id := issuer;
  END IF;

  NEW.issuer_barangay_id := issuer;
  NEW.residence_barangay_id := residence;
  -- The secretary queue follows verified residence. A transfer may move the
  -- queue later without rewriting residence.
  IF current_setting('private.routing_write', true) IS DISTINCT FROM 'transfer' THEN
    NEW.queue_barangay_id := residence;
  END IF;

  IF residence IS NOT NULL THEN
    NEW.routing_status := 'canonical';
    NEW.routing_rule := 'verified-residence';
  ELSE
    NEW.routing_status := 'held';
    NEW.routing_rule := 'held-unverified-residence';
    IF current_setting('private.routing_write', true) IS DISTINCT FROM 'transfer' THEN
      NEW.queue_barangay_id := NULL;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.record_assignment_event()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public, pg_temp
AS $$
DECLARE
  kind TEXT;
  destination UUID;
  marker TEXT;
BEGIN
  -- Do not read a column in an unused CASE arm. Clearances have no service column.
  IF TG_TABLE_NAME = 'complaints' THEN
    kind := 'complaint';
    destination := NEW.service_barangay_id;
    marker := NEW.barangay;
  ELSE
    kind := 'clearance';
    destination := NEW.queue_barangay_id;
    marker := NEW.barangay;
    IF marker IS NULL THEN
      SELECT p.barangay INTO marker FROM public.profiles p WHERE p.id = NEW.requester_id;
    END IF;
  END IF;
  INSERT INTO public.routing_events (
    record_kind, record_id, event_kind, to_barangay_id, to_status, rule, actor_id
  )
  VALUES (kind, NEW.id, 'assignment', destination, NEW.status, NEW.routing_rule, auth.uid());

  IF NEW.routing_status = 'held' THEN
    INSERT INTO public.routing_holds (record_kind, record_id, reason, legacy_marker, prior_barangay_id)
    VALUES (kind, NEW.id, NEW.routing_rule, marker, NULL)
    ON CONFLICT (record_kind, record_id) DO UPDATE
    SET reason = EXCLUDED.reason,
        legacy_marker = EXCLUDED.legacy_marker;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.record_status_event()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public, pg_temp
AS $$
DECLARE
  kind TEXT;
  place UUID;
BEGIN
  IF TG_TABLE_NAME = 'complaints' THEN
    kind := 'complaint';
    place := NEW.service_barangay_id;
  ELSE
    kind := 'clearance';
    place := NEW.queue_barangay_id;
  END IF;
  IF OLD.status IS NOT DISTINCT FROM NEW.status THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.routing_events (
    record_kind, record_id, event_kind, from_barangay_id, to_barangay_id,
    from_status, to_status, rule, actor_id
  )
  VALUES (
    kind, NEW.id, 'status', place, place, OLD.status, NEW.status, 'status-transition', auth.uid()
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_route_complaint_before ON public.complaints;
CREATE TRIGGER tr_route_complaint_before
  BEFORE INSERT OR UPDATE ON public.complaints
  FOR EACH ROW EXECUTE FUNCTION private.route_complaint_before();

DROP TRIGGER IF EXISTS tr_route_clearance_before ON public.document_requests;
CREATE TRIGGER tr_route_clearance_before
  BEFORE INSERT OR UPDATE ON public.document_requests
  FOR EACH ROW EXECUTE FUNCTION private.route_clearance_before();

DROP TRIGGER IF EXISTS tr_complaint_assignment_event ON public.complaints;
CREATE TRIGGER tr_complaint_assignment_event
  AFTER INSERT ON public.complaints
  FOR EACH ROW EXECUTE FUNCTION private.record_assignment_event();

DROP TRIGGER IF EXISTS tr_clearance_assignment_event ON public.document_requests;
CREATE TRIGGER tr_clearance_assignment_event
  AFTER INSERT ON public.document_requests
  FOR EACH ROW EXECUTE FUNCTION private.record_assignment_event();

DROP TRIGGER IF EXISTS tr_complaint_status_event ON public.complaints;
CREATE TRIGGER tr_complaint_status_event
  AFTER UPDATE OF status ON public.complaints
  FOR EACH ROW EXECUTE FUNCTION private.record_status_event();

DROP TRIGGER IF EXISTS tr_clearance_status_event ON public.document_requests;
CREATE TRIGGER tr_clearance_status_event
  AFTER UPDATE OF status ON public.document_requests
  FOR EACH ROW EXECUTE FUNCTION private.record_status_event();

CREATE OR REPLACE FUNCTION private.reconcile_daine_routing()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public, pg_temp
AS $$
BEGIN
  INSERT INTO public.routing_reconcile_snapshots (record_kind, record_id, issuer_text, barangay_id)
  SELECT 'complaint', id, barangay, barangay_id
  FROM public.complaints
  ON CONFLICT (record_kind, record_id) DO NOTHING;

  INSERT INTO public.routing_reconcile_snapshots (record_kind, record_id, issuer_text, barangay_id)
  SELECT 'clearance', id, barangay, barangay_id
  FROM public.document_requests
  ON CONFLICT (record_kind, record_id) DO NOTHING;

  PERFORM set_config('private.routing_write', 'reconcile', true);

  UPDATE public.complaints
  SET updated_at = updated_at
  WHERE routing_status = 'unreconciled';

  UPDATE public.document_requests
  SET updated_at = updated_at
  WHERE routing_status = 'unreconciled';

  PERFORM set_config('private.routing_write', '', true);

  INSERT INTO public.routing_holds (record_kind, record_id, reason, legacy_marker, prior_barangay_id)
  SELECT 'complaint', c.id, c.routing_rule, s.issuer_text, s.barangay_id
  FROM public.complaints c
  JOIN public.routing_reconcile_snapshots s
    ON s.record_kind = 'complaint' AND s.record_id = c.id
  WHERE c.routing_status = 'held'
  ON CONFLICT (record_kind, record_id) DO UPDATE
  SET reason = EXCLUDED.reason,
      legacy_marker = EXCLUDED.legacy_marker,
      prior_barangay_id = EXCLUDED.prior_barangay_id;

  INSERT INTO public.routing_holds (record_kind, record_id, reason, legacy_marker, prior_barangay_id)
  SELECT 'clearance', d.id, d.routing_rule, s.issuer_text, s.barangay_id
  FROM public.document_requests d
  JOIN public.routing_reconcile_snapshots s
    ON s.record_kind = 'clearance' AND s.record_id = d.id
  WHERE d.routing_status = 'held'
  ON CONFLICT (record_kind, record_id) DO UPDATE
  SET reason = EXCLUDED.reason,
      legacy_marker = EXCLUDED.legacy_marker,
      prior_barangay_id = EXCLUDED.prior_barangay_id;

  DELETE FROM public.routing_holds h
  USING public.complaints c
  WHERE h.record_kind = 'complaint'
    AND h.record_id = c.id
    AND c.routing_status <> 'held';

  DELETE FROM public.routing_holds h
  USING public.document_requests d
  WHERE h.record_kind = 'clearance'
    AND h.record_id = d.id
    AND d.routing_status <> 'held';

  INSERT INTO public.routing_events (record_kind, record_id, event_kind, to_barangay_id, to_status, rule)
  SELECT 'complaint', c.id, 'assignment', c.service_barangay_id, c.status, 'backfill:' || c.routing_rule
  FROM public.complaints c
  WHERE NOT EXISTS (
    SELECT 1 FROM public.routing_events e
    WHERE e.record_kind = 'complaint'
      AND e.record_id = c.id
      AND e.event_kind = 'assignment'
  );

  INSERT INTO public.routing_events (record_kind, record_id, event_kind, to_barangay_id, to_status, rule)
  SELECT 'clearance', d.id, 'assignment', d.queue_barangay_id, d.status, 'backfill:' || d.routing_rule
  FROM public.document_requests d
  WHERE NOT EXISTS (
    SELECT 1 FROM public.routing_events e
    WHERE e.record_kind = 'clearance'
      AND e.record_id = d.id
      AND e.event_kind = 'assignment'
  );
END;
$$;

CREATE OR REPLACE FUNCTION private.restore_routing_assignment(p_kind TEXT, p_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public, pg_temp
AS $$
DECLARE
  backfill_rule TEXT;
  backfill_to UUID;
  updated_count INTEGER;
BEGIN
  IF p_kind NOT IN ('complaint', 'clearance') THEN
    RAISE EXCEPTION 'unknown record kind';
  END IF;

  SELECT e.rule, e.to_barangay_id
  INTO backfill_rule, backfill_to
  FROM public.routing_events e
  WHERE e.record_kind = p_kind
    AND e.record_id = p_id
    AND e.event_kind = 'assignment'
    AND e.rule LIKE 'backfill:%'
    AND NOT EXISTS (
      SELECT 1
      FROM public.routing_events later
      WHERE later.record_kind = p_kind
        AND later.record_id = p_id
        AND later.event_kind IN ('transfer', 'status')
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.routing_events intake
      WHERE intake.record_kind = p_kind
        AND intake.record_id = p_id
        AND intake.event_kind = 'assignment'
        AND intake.rule NOT LIKE 'backfill:%'
    );
  IF NOT FOUND THEN
    RETURN;
  END IF;

  PERFORM set_config('private.routing_write', 'restore', true);

  IF p_kind = 'complaint' THEN
    UPDATE public.complaints
    SET service_barangay_id = NULL,
        home_barangay_id = NULL,
        routing_status = 'unreconciled',
        routing_rule = NULL
    WHERE id = p_id
      AND routing_status IN ('canonical', 'venue_review', 'held')
      AND routing_rule = substr(backfill_rule, 10)
      AND service_barangay_id IS NOT DISTINCT FROM backfill_to;
  ELSE
    UPDATE public.document_requests
    SET queue_barangay_id = NULL,
        residence_barangay_id = NULL,
        routing_status = 'unreconciled',
        routing_rule = NULL
    WHERE id = p_id
      AND routing_status IN ('canonical', 'venue_review', 'held')
      AND routing_rule = substr(backfill_rule, 10)
      AND queue_barangay_id IS NOT DISTINCT FROM backfill_to;
  END IF;
  GET DIAGNOSTICS updated_count = ROW_COUNT;
  PERFORM set_config('private.routing_write', '', true);
  IF updated_count <> 1 THEN
    RETURN;
  END IF;

  DELETE FROM public.routing_events
  WHERE record_kind = p_kind
    AND record_id = p_id
    AND event_kind = 'assignment'
    AND rule LIKE 'backfill:%';

  INSERT INTO public.routing_events (
    record_kind, record_id, event_kind, rule, actor_id
  )
  VALUES (p_kind, p_id, 'restore', 'restore-assignment-v1', auth.uid());

  DELETE FROM public.routing_holds
  WHERE record_kind = p_kind
    AND record_id = p_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.transfer_routed_record(
  p_kind TEXT,
  p_id UUID,
  p_to UUID,
  p_rule TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public, pg_temp
AS $$
DECLARE
  actor UUID := auth.uid();
  from_barangay UUID;
  from_status TEXT;
  routing_status TEXT;
  marker TEXT;
  authority UUID;
  event_id UUID;
  updated_count INTEGER;
BEGIN
  IF actor IS NULL THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  IF p_kind NOT IN ('complaint', 'clearance') THEN
    RAISE EXCEPTION 'unknown record kind';
  END IF;
  IF p_rule IS DISTINCT FROM 'venue-review-transfer-v1' THEN
    RAISE EXCEPTION 'unknown transfer rule';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.barangays b
    WHERE b.id = p_to
      AND b.psgc_code IS NOT NULL
      AND b.is_active
  ) THEN
    RAISE EXCEPTION 'destination is not a canonical active barangay';
  END IF;

  IF p_kind = 'complaint' THEN
    SELECT c.service_barangay_id, c.status, c.routing_status, c.barangay
    INTO from_barangay, from_status, routing_status, marker
    FROM public.complaints c
    WHERE c.id = p_id
    FOR UPDATE;
  ELSE
    SELECT d.queue_barangay_id, d.status, d.routing_status, d.barangay
    INTO from_barangay, from_status, routing_status, marker
    FROM public.document_requests d
    WHERE d.id = p_id
    FOR UPDATE;
  END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'record not found';
  END IF;
  IF p_kind = 'complaint' AND from_status IN ('resolved', 'dismissed') THEN
    RAISE EXCEPTION 'terminal status cannot change';
  END IF;
  IF p_kind = 'clearance' AND from_status IN ('completed', 'rejected') THEN
    RAISE EXCEPTION 'terminal status cannot change';
  END IF;
  IF p_kind = 'clearance' AND routing_status IS DISTINCT FROM 'canonical' THEN
    RAISE EXCEPTION 'verify residence before release';
  END IF;
  IF p_kind = 'clearance' AND NOT EXISTS (
    SELECT 1
    FROM public.document_requests d
    JOIN public.profiles p ON p.id = d.requester_id
    WHERE d.id = p_id
      AND p.residence_verified_at IS NOT NULL
      AND private.resolve_verified_barangay(p.barangay) IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'verify residence before release';
  END IF;
  authority := CASE
    WHEN routing_status = 'held' THEN private.resolve_verified_barangay(marker)
    ELSE from_barangay
  END;
  IF authority IS NULL THEN
    IF NOT private.has_unassigned_review() THEN
      RAISE EXCEPTION 'forbidden';
    END IF;
  ELSIF NOT private.has_service('venue_review', authority) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  IF authority IS NOT NULL AND p_to = authority THEN
    RAISE EXCEPTION 'handoff must change barangay';
  END IF;

  PERFORM set_config('private.routing_write', 'transfer', true);

  IF p_kind = 'complaint' THEN
    UPDATE public.complaints
    SET service_barangay_id = p_to,
        routing_status = CASE
          WHEN category IN ('Boundary / Property', 'Dispute / Blotter') THEN 'venue_review'
          ELSE 'canonical'
        END,
        routing_rule = 'venue-review-transfer-v1'
    WHERE id = p_id;
    GET DIAGNOSTICS updated_count = ROW_COUNT;
  ELSE
    UPDATE public.document_requests
    SET queue_barangay_id = p_to,
        routing_status = 'canonical',
        routing_rule = 'venue-review-transfer-v1'
    WHERE id = p_id;
    GET DIAGNOSTICS updated_count = ROW_COUNT;
  END IF;

  IF updated_count <> 1 THEN
    RAISE EXCEPTION 'record not found';
  END IF;

  PERFORM set_config('private.routing_write', '', true);

  -- The event records the places, the rule, and the acknowledgment time.
  -- It does not read or store the complaint or clearance narrative.
  INSERT INTO public.routing_events (
    record_kind, record_id, event_kind, from_barangay_id, to_barangay_id,
    to_status, rule, actor_id, acknowledged_at
  )
  VALUES (
    p_kind, p_id, 'transfer', from_barangay, p_to, from_status,
    'venue-review-transfer-v1', actor, timezone('utc', now())
  )
  RETURNING id INTO event_id;

  DELETE FROM public.routing_holds
  WHERE record_kind = p_kind
    AND record_id = p_id;

  RETURN event_id;
END;
$$;

DROP FUNCTION IF EXISTS public.list_routing_holds();
CREATE OR REPLACE FUNCTION public.list_routing_holds()
RETURNS TABLE (
  record_kind TEXT,
  record_id UUID,
  reason TEXT,
  legacy_marker TEXT,
  created_at TIMESTAMPTZ,
  authority_barangay_id UUID,
  resident_name TEXT,
  residence_marker TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = private, public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  RETURN QUERY
  SELECT
    h.record_kind,
    h.record_id,
    h.reason,
    h.legacy_marker,
    h.created_at,
    CASE
      WHEN h.record_kind = 'clearance' THEN private.resolve_verified_barangay(p.barangay)
      ELSE private.resolve_verified_barangay(h.legacy_marker)
    END,
    CASE WHEN h.record_kind = 'clearance' THEN p.full_name ELSE NULL END,
    CASE WHEN h.record_kind = 'clearance' THEN p.barangay ELSE h.legacy_marker END
  FROM public.routing_holds h
  LEFT JOIN public.document_requests d
    ON h.record_kind = 'clearance'
   AND d.id = h.record_id
  LEFT JOIN public.profiles p ON p.id = d.requester_id
  WHERE (
      h.record_kind = 'clearance'
      AND private.resolve_verified_barangay(p.barangay) IS NOT NULL
      AND private.has_service('secretary', private.resolve_verified_barangay(p.barangay))
    )
    OR (
      h.record_kind = 'complaint'
      AND private.resolve_verified_barangay(h.legacy_marker) IS NOT NULL
      AND private.has_service('venue_review', private.resolve_verified_barangay(h.legacy_marker))
    )
    OR (
      h.record_kind = 'complaint'
      AND private.resolve_verified_barangay(h.legacy_marker) IS NULL
      AND private.has_unassigned_review()
    )
  ORDER BY h.created_at;
END;
$$;

CREATE OR REPLACE FUNCTION public.municipal_routing_counts()
RETURNS TABLE (
  record_kind TEXT,
  barangay_id UUID,
  routing_status TEXT,
  status TEXT,
  row_count BIGINT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = private, public, pg_temp
AS $$
DECLARE
  actor_role TEXT;
  actor_scope TEXT;
BEGIN
  SELECT ur.role::text, lower(btrim(ur.barangay))
  INTO actor_role, actor_scope
  FROM public.user_roles ur
  WHERE ur.user_id = auth.uid();
  IF auth.uid() IS NULL
     OR actor_role IS NULL
     OR NOT (
       actor_role = 'super_admin'
       OR (actor_role IN ('admin', 'moderator') AND actor_scope IN ('both', 'all'))
     ) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  RETURN QUERY
  SELECT 'complaint'::text, c.service_barangay_id, c.routing_status, c.status, count(*)::bigint
  FROM public.complaints c
  GROUP BY c.service_barangay_id, c.routing_status, c.status
  UNION ALL
  SELECT 'clearance'::text, d.queue_barangay_id, d.routing_status, d.status, count(*)::bigint
  FROM public.document_requests d
  GROUP BY d.queue_barangay_id, d.routing_status, d.status;
END;
$$;

REVOKE ALL ON FUNCTION private.resolve_verified_barangay(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.legacy_marker_for(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.has_service(TEXT, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.route_complaint_before() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.route_clearance_before() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.record_assignment_event() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.record_status_event() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.reconcile_daine_routing() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.restore_routing_assignment(TEXT, UUID) FROM PUBLIC;

REVOKE ALL ON FUNCTION public.transfer_routed_record(TEXT, UUID, UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.list_routing_holds() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.municipal_routing_counts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.transfer_routed_record(TEXT, UUID, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_routing_holds() TO authenticated;
GRANT EXECUTE ON FUNCTION public.municipal_routing_counts() TO authenticated;

GRANT USAGE ON SCHEMA private TO authenticated;
GRANT EXECUTE ON FUNCTION private.has_service(TEXT, UUID) TO authenticated;
GRANT SELECT ON public.service_memberships TO authenticated;
GRANT SELECT ON public.barangay_legacy_markers TO anon, authenticated;

SELECT private.reconcile_daine_routing();

-- Public verification returns the stored issuer label only. It does not invent
-- a Daine name, and it does not return purpose, notes, or the resident name.
DROP FUNCTION IF EXISTS public.get_verified_document(TEXT);
CREATE OR REPLACE FUNCTION public.get_verified_document(lookup_code TEXT)
RETURNS TABLE (
  id UUID,
  control_number TEXT,
  document_type TEXT,
  status TEXT,
  barangay TEXT,
  barangay_id UUID,
  barangay_name TEXT,
  barangay_code_prefix TEXT,
  purpose TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ,
  resident_name TEXT,
  issuer_verified BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = private, public, pg_temp
AS $$
DECLARE
  v_trimmed TEXT := btrim(lookup_code);
  v_is_uuid BOOLEAN;
BEGIN
  v_is_uuid := v_trimmed ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

  RETURN QUERY
  SELECT
    dr.id,
    dr.control_number,
    dr.document_type::text,
    dr.status::text,
    CASE WHEN resolved.place IS NOT NULL THEN private.legacy_marker_for(resolved.place) ELSE NULL END,
    resolved.place,
    CASE
      WHEN resolved.place = '11111111-1111-1111-1111-111111111111'::uuid THEN 'Barangay Daine 1'
      WHEN resolved.place = '22222222-2222-2222-2222-222222222222'::uuid THEN 'Barangay Daine 2'
      ELSE NULL
    END,
    CASE
      WHEN resolved.place = '11111111-1111-1111-1111-111111111111'::uuid THEN 'BD1'
      WHEN resolved.place = '22222222-2222-2222-2222-222222222222'::uuid THEN 'BD2'
      ELSE NULL
    END,
    NULL::text,
    NULL::text,
    dr.created_at,
    dr.updated_at,
    NULL::text,
    resolved.place IS NOT NULL
  FROM public.document_requests dr
  LEFT JOIN LATERAL (
    SELECT private.resolve_verified_barangay(dr.barangay) AS place
  ) resolved ON true
  WHERE
    (v_is_uuid AND dr.id = v_trimmed::uuid)
    OR (
      dr.control_number IS NOT NULL
      AND lower(dr.control_number) = lower(v_trimmed)
    )
  ORDER BY dr.created_at DESC
  LIMIT 1;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_verified_document(TEXT) TO anon, authenticated, service_role;

ALTER TABLE public.service_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.barangay_legacy_markers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.routing_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.routing_holds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.routing_reconcile_snapshots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Members can read own service memberships" ON public.service_memberships;
CREATE POLICY "Members can read own service memberships"
  ON public.service_memberships
  FOR SELECT
  TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "Public can read verified legacy markers" ON public.barangay_legacy_markers;
CREATE POLICY "Public can read verified legacy markers"
  ON public.barangay_legacy_markers
  FOR SELECT
  TO anon, authenticated
  USING (verified);

DROP POLICY IF EXISTS "Admins/Moderators can view all complaints" ON public.complaints;
DROP POLICY IF EXISTS "Admins and moderators can view all complaints" ON public.complaints;
DROP POLICY IF EXISTS "Admins/Moderators can update complaints" ON public.complaints;
DROP POLICY IF EXISTS "Admins and moderators can update complaints" ON public.complaints;
DROP POLICY IF EXISTS "Admins/Moderators can delete complaints" ON public.complaints;

DROP POLICY IF EXISTS "Triage can view canonical complaints" ON public.complaints;
CREATE POLICY "Triage can view canonical complaints"
  ON public.complaints
  FOR SELECT
  TO authenticated
  USING (
    routing_status = 'canonical'
    AND service_barangay_id IS NOT NULL
    AND private.has_service('complaint_triage', service_barangay_id)
  );

DROP POLICY IF EXISTS "Venue review can view assigned disputes" ON public.complaints;
CREATE POLICY "Venue review can view assigned disputes"
  ON public.complaints
  FOR SELECT
  TO authenticated
  USING (
    routing_status = 'venue_review'
    AND service_barangay_id IS NOT NULL
    AND private.has_service('venue_review', service_barangay_id)
  );

DROP POLICY IF EXISTS "Triage can update canonical complaints" ON public.complaints;
CREATE POLICY "Triage can update canonical complaints"
  ON public.complaints
  FOR UPDATE
  TO authenticated
  USING (
    routing_status = 'canonical'
    AND service_barangay_id IS NOT NULL
    AND private.has_service('complaint_triage', service_barangay_id)
  )
  WITH CHECK (
    routing_status = 'canonical'
    AND service_barangay_id IS NOT NULL
    AND private.has_service('complaint_triage', service_barangay_id)
  );

DROP POLICY IF EXISTS "Venue review can update assigned disputes" ON public.complaints;
CREATE POLICY "Venue review can update assigned disputes"
  ON public.complaints
  FOR UPDATE
  TO authenticated
  USING (
    routing_status = 'venue_review'
    AND service_barangay_id IS NOT NULL
    AND private.has_service('venue_review', service_barangay_id)
  )
  WITH CHECK (
    routing_status = 'venue_review'
    AND service_barangay_id IS NOT NULL
    AND private.has_service('venue_review', service_barangay_id)
  );

DROP POLICY IF EXISTS "Triage can delete canonical complaints" ON public.complaints;
CREATE POLICY "Triage can delete canonical complaints"
  ON public.complaints
  FOR DELETE
  TO authenticated
  USING (
    routing_status = 'canonical'
    AND service_barangay_id IS NOT NULL
    AND private.has_service('complaint_triage', service_barangay_id)
  );

DROP POLICY IF EXISTS "Admins/Moderators can view all document requests" ON public.document_requests;
DROP POLICY IF EXISTS "Admins/Moderators can update document requests" ON public.document_requests;
DROP POLICY IF EXISTS "Public document verification and tracking" ON public.document_requests;

DROP POLICY IF EXISTS "Secretary can view canonical clearances" ON public.document_requests;
CREATE POLICY "Secretary can view canonical clearances"
  ON public.document_requests
  FOR SELECT
  TO authenticated
  USING (
    routing_status = 'canonical'
    AND queue_barangay_id IS NOT NULL
    AND private.has_service('secretary', queue_barangay_id)
  );

DROP POLICY IF EXISTS "Secretary can update canonical clearances" ON public.document_requests;
CREATE POLICY "Secretary can update canonical clearances"
  ON public.document_requests
  FOR UPDATE
  TO authenticated
  USING (
    routing_status = 'canonical'
    AND queue_barangay_id IS NOT NULL
    AND private.has_service('secretary', queue_barangay_id)
  )
  WITH CHECK (
    routing_status = 'canonical'
    AND queue_barangay_id IS NOT NULL
    AND private.has_service('secretary', queue_barangay_id)
  );

-- Complaint photos stay private. A name match ties the object to one complaint,
-- so a role-wide admin read cannot cross barangays.
UPDATE storage.buckets
SET public = false
WHERE id = 'complaint-photos';

DROP POLICY IF EXISTS "Public read access for complaint photos" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can view complaint photos" ON storage.objects;
DROP POLICY IF EXISTS "Users can view own complaint photos or admin" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can upload complaint photos" ON storage.objects;
DROP POLICY IF EXISTS "Users can update own complaint photos or admin" ON storage.objects;
DROP POLICY IF EXISTS "Users can delete own complaint photos or admin" ON storage.objects;
DROP POLICY IF EXISTS "Complaint photo visible to owner or triage" ON storage.objects;
DROP POLICY IF EXISTS "Complaint photo upload by owning complainant" ON storage.objects;
DROP POLICY IF EXISTS "Complaint photo update by owner or triage" ON storage.objects;
DROP POLICY IF EXISTS "Complaint photo delete by owner or triage" ON storage.objects;

CREATE POLICY "Complaint photo visible to owner or triage"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'complaint-photos'
    AND (
      owner = (SELECT auth.uid())
      OR EXISTS (
        SELECT 1
        FROM public.complaints c
        WHERE c.service_barangay_id IS NOT NULL
          AND storage.objects.name LIKE c.id::text || '-%'
          AND (
            (
              c.routing_status = 'canonical'
              AND private.has_service('complaint_triage', c.service_barangay_id)
            )
            OR (
              c.routing_status = 'venue_review'
              AND private.has_service('venue_review', c.service_barangay_id)
            )
          )
      )
    )
  );

CREATE POLICY "Complaint photo upload by owning complainant"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'complaint-photos'
    AND EXISTS (
      SELECT 1
      FROM public.complaints c
      WHERE c.complainant_id = (SELECT auth.uid())
        AND storage.objects.name LIKE c.id::text || '-%'
    )
  );

CREATE POLICY "Complaint photo update by owner or triage"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'complaint-photos'
    AND (
      owner = (SELECT auth.uid())
      OR EXISTS (
        SELECT 1
        FROM public.complaints c
        WHERE c.routing_status = 'canonical'
          AND c.service_barangay_id IS NOT NULL
          AND private.has_service('complaint_triage', c.service_barangay_id)
          AND storage.objects.name LIKE c.id::text || '-%'
      )
    )
  )
  WITH CHECK (
    bucket_id = 'complaint-photos'
    AND (
      (
        owner = (SELECT auth.uid())
        AND EXISTS (
          SELECT 1
          FROM public.complaints c
          WHERE c.complainant_id = (SELECT auth.uid())
            AND storage.objects.name LIKE c.id::text || '-%'
        )
      )
      OR EXISTS (
        SELECT 1
        FROM public.complaints c
        WHERE c.routing_status = 'canonical'
          AND c.service_barangay_id IS NOT NULL
          AND private.has_service('complaint_triage', c.service_barangay_id)
          AND storage.objects.name LIKE c.id::text || '-%'
      )
    )
  );

CREATE OR REPLACE FUNCTION private.guard_complaint_photo_name()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public, pg_temp
AS $$
BEGIN
  IF OLD.bucket_id = 'complaint-photos' OR NEW.bucket_id = 'complaint-photos' THEN
    IF OLD.bucket_id IS DISTINCT FROM NEW.bucket_id
       OR left(OLD.name, 37) IS DISTINCT FROM left(NEW.name, 37) THEN
      RAISE EXCEPTION 'forbidden';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_guard_complaint_photo_name ON storage.objects;
CREATE TRIGGER tr_guard_complaint_photo_name
  BEFORE UPDATE ON storage.objects
  FOR EACH ROW EXECUTE FUNCTION private.guard_complaint_photo_name();

REVOKE ALL ON FUNCTION private.guard_complaint_photo_name() FROM PUBLIC;

CREATE POLICY "Complaint photo delete by owner or triage"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'complaint-photos'
    AND (
      owner = (SELECT auth.uid())
      OR EXISTS (
        SELECT 1
        FROM public.complaints c
        WHERE c.routing_status = 'canonical'
          AND c.service_barangay_id IS NOT NULL
          AND private.has_service('complaint_triage', c.service_barangay_id)
          AND storage.objects.name LIKE c.id::text || '-%'
      )
    )
  );

DROP POLICY IF EXISTS "Admins/Moderators can delete document requests" ON public.document_requests;

CREATE OR REPLACE FUNCTION private.sync_service_memberships()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public, pg_temp
AS $$
DECLARE
  uid UUID;
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM public.service_memberships WHERE user_id = OLD.user_id;
    RETURN OLD;
  END IF;
  uid := NEW.user_id;
  DELETE FROM public.service_memberships WHERE user_id = NEW.user_id;
  IF TG_OP = 'UPDATE' AND OLD.user_id IS DISTINCT FROM NEW.user_id THEN
    DELETE FROM public.service_memberships WHERE user_id = OLD.user_id;
  END IF;
  IF NEW.role::text NOT IN ('admin', 'moderator') THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.service_memberships (user_id, barangay_id, service, role)
  SELECT uid, m.barangay_id, svc.service, NEW.role::text
  FROM public.barangay_legacy_markers m
  CROSS JOIN (VALUES ('complaint_triage'), ('secretary')) AS svc(service)
  WHERE m.marker = lower(btrim(NEW.barangay))
  ON CONFLICT (user_id, barangay_id, service) DO UPDATE
  SET role = EXCLUDED.role;

  IF NEW.role::text = 'admin' THEN
    INSERT INTO public.service_memberships (user_id, barangay_id, service, role)
    SELECT uid, m.barangay_id, 'venue_review', NEW.role::text
    FROM public.barangay_legacy_markers m
    WHERE m.marker = lower(btrim(NEW.barangay))
    ON CONFLICT (user_id, barangay_id, service) DO UPDATE
    SET role = EXCLUDED.role;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_sync_service_memberships ON public.user_roles;
CREATE TRIGGER tr_sync_service_memberships
  AFTER INSERT OR UPDATE OR DELETE ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION private.sync_service_memberships();

CREATE OR REPLACE FUNCTION private.clear_residence_verification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND private.resolve_verified_barangay(NEW.barangay) IS NOT NULL
     AND private.resolve_verified_barangay(NEW.barangay)
         IS NOT DISTINCT FROM private.resolve_verified_barangay(OLD.barangay) THEN
    IF current_setting('private.residence_verify', true) IS DISTINCT FROM 'on' THEN
      NEW.residence_verified_at := OLD.residence_verified_at;
    END IF;
    RETURN NEW;
  END IF;
  IF current_setting('private.residence_verify', true) IS DISTINCT FROM 'on' THEN
    NEW.residence_verified_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_clear_residence_verification ON public.profiles;
CREATE TRIGGER tr_clear_residence_verification
  BEFORE INSERT OR UPDATE OF barangay, residence_verified_at ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION private.clear_residence_verification();

CREATE OR REPLACE FUNCTION private.guard_complaint_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = private, public, pg_temp
AS $$
DECLARE
  staff BOOLEAN := false;
BEGIN
  -- SECURITY DEFINER would report the function owner here and skip every restriction.
  IF current_user NOT IN ('anon', 'authenticated') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE'
     AND OLD.routing_status IN ('canonical', 'venue_review')
     AND (
       (OLD.routing_status = 'canonical' AND private.has_service('complaint_triage', OLD.service_barangay_id))
       OR (OLD.routing_status = 'venue_review' AND private.has_service('venue_review', OLD.service_barangay_id))
     ) THEN
    staff := true;
  END IF;
  IF NOT staff THEN
    NEW.status := CASE WHEN TG_OP = 'INSERT' THEN 'pending' ELSE OLD.status END;
    NEW.admin_notes := CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE OLD.admin_notes END;
    NEW.priority := CASE WHEN TG_OP = 'INSERT' THEN 'medium' ELSE OLD.priority END;
  ELSIF TG_OP = 'UPDATE'
        AND OLD.status IN ('resolved', 'dismissed')
        AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'terminal status cannot change';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.guard_clearance_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = private, public, pg_temp
AS $$
DECLARE
  staff BOOLEAN := false;
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE'
     AND OLD.routing_status = 'canonical'
     AND private.has_service('secretary', OLD.queue_barangay_id) THEN
    staff := true;
  END IF;
  IF NOT staff THEN
    NEW.status := CASE WHEN TG_OP = 'INSERT' THEN 'pending' ELSE OLD.status END;
    NEW.notes := CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE OLD.notes END;
    NEW.control_number := CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE OLD.control_number END;
  ELSIF TG_OP = 'UPDATE'
        AND OLD.status IN ('completed', 'rejected')
        AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'terminal status cannot change';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_guard_complaint_columns ON public.complaints;
CREATE TRIGGER tr_guard_complaint_columns
  BEFORE INSERT OR UPDATE ON public.complaints
  FOR EACH ROW EXECUTE FUNCTION private.guard_complaint_columns();

DROP TRIGGER IF EXISTS tr_guard_clearance_columns ON public.document_requests;
CREATE TRIGGER tr_guard_clearance_columns
  BEFORE INSERT OR UPDATE ON public.document_requests
  FOR EACH ROW EXECUTE FUNCTION private.guard_clearance_columns();

CREATE OR REPLACE FUNCTION public.verify_resident_residence(p_user UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public, pg_temp
AS $$
DECLARE
  marker TEXT;
  place UUID;
BEGIN
  SELECT p.barangay INTO marker
  FROM public.profiles p
  WHERE p.id = p_user
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'record not found';
  END IF;
  place := private.resolve_verified_barangay(marker);
  IF place IS NULL OR NOT private.has_service('secretary', place) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  PERFORM set_config('private.residence_verify', 'on', true);
  UPDATE public.profiles
  SET barangay = marker,
      residence_verified_at = timezone('utc', now())
  WHERE id = p_user
    AND barangay IS NOT DISTINCT FROM marker;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  PERFORM set_config('private.residence_verify', '', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.refresh_clearance_routing(p_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public, pg_temp
AS $$
DECLARE
  requester UUID;
  marker TEXT;
  place UUID;
  current_status TEXT;
  old_barangay TEXT;
  updated_count INTEGER;
BEGIN
  SELECT d.requester_id, d.routing_status, d.barangay
  INTO requester, current_status, old_barangay
  FROM public.document_requests d
  WHERE d.id = p_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'record not found';
  END IF;
  IF current_status IS DISTINCT FROM 'held' THEN
    RAISE EXCEPTION 'only a held clearance can be released';
  END IF;
  SELECT p.barangay INTO marker
  FROM public.profiles p
  WHERE p.id = requester
  FOR UPDATE;
  place := private.resolve_verified_barangay(marker);
  IF place IS NULL OR NOT private.has_service('secretary', place) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  PERFORM set_config('private.residence_verify', 'on', true);
  UPDATE public.profiles
  SET residence_verified_at = timezone('utc', now())
  WHERE id = requester
    AND barangay IS NOT DISTINCT FROM marker;
  PERFORM set_config('private.residence_verify', '', true);
  PERFORM set_config('private.routing_write', 'reconcile', true);
  UPDATE public.document_requests
  SET updated_at = timezone('utc', now())
  WHERE id = p_id
    AND routing_status = 'held';
  GET DIAGNOSTICS updated_count = ROW_COUNT;
  PERFORM set_config('private.routing_write', '', true);
  IF updated_count <> 1 THEN
    RAISE EXCEPTION 'only a held clearance can be released';
  END IF;
  -- Stored historic issuer text is not a verified issuer id. A blank marker
  -- must be filled from residence; text that was already stored stays as written.
  IF NOT EXISTS (
    SELECT 1
    FROM public.document_requests d
    WHERE d.id = p_id
      AND d.routing_status = 'canonical'
      AND d.queue_barangay_id = place
      AND d.residence_barangay_id = place
      AND d.barangay IS NOT NULL
      AND (
        old_barangay IS NOT NULL
        OR d.issuer_barangay_id = place
      )
  ) THEN
    RAISE EXCEPTION 'release did not verify residence';
  END IF;
  INSERT INTO public.routing_events (
    record_kind, record_id, event_kind, to_barangay_id, to_status, rule, actor_id
  )
  SELECT 'clearance', d.id, 'assignment', d.queue_barangay_id, d.status, 'verified-residence', auth.uid()
  FROM public.document_requests d
  WHERE d.id = p_id
    AND d.routing_status = 'canonical'
    AND d.queue_barangay_id = place;
  DELETE FROM public.routing_holds
  WHERE record_kind = 'clearance'
    AND record_id = p_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.grant_unassigned_review(p_user UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public, pg_temp
AS $$
DECLARE
  actor_role TEXT;
BEGIN
  SELECT ur.role::text INTO actor_role FROM public.user_roles ur WHERE ur.user_id = auth.uid();
  IF actor_role IS DISTINCT FROM 'super_admin' THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  INSERT INTO public.service_memberships (user_id, barangay_id, service, role)
  SELECT ur.user_id, '11111111-1111-1111-1111-111111111111'::uuid, 'unassigned_review', ur.role::text
  FROM public.user_roles ur
  WHERE ur.user_id = p_user
    AND ur.role::text IN ('admin', 'moderator')
  ON CONFLICT (user_id, barangay_id, service) DO UPDATE
  SET role = EXCLUDED.role;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_unassigned_review(p_user UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public, pg_temp
AS $$
BEGIN
  IF public.get_user_role(auth.uid())::text IS DISTINCT FROM 'super_admin' THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  DELETE FROM public.service_memberships
  WHERE user_id = p_user
    AND service = 'unassigned_review';
END;
$$;

CREATE OR REPLACE FUNCTION private.guard_role_grant()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF public.get_user_role(auth.uid())::text = 'super_admin' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  RAISE EXCEPTION 'forbidden';
END;
$$;

DROP TRIGGER IF EXISTS tr_guard_role_grant ON public.user_roles;
CREATE TRIGGER tr_guard_role_grant
  BEFORE INSERT OR UPDATE OR DELETE ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION private.guard_role_grant();

REVOKE ALL ON FUNCTION private.has_unassigned_review() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.staff_verified_residence(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.sync_service_memberships() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.clear_residence_verification() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.guard_complaint_columns() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.guard_clearance_columns() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.verify_resident_residence(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.refresh_clearance_routing(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.grant_unassigned_review(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.revoke_unassigned_review(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.guard_role_grant() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_resident_residence(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_clearance_routing(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.grant_unassigned_review(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_unassigned_review(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION private.has_unassigned_review() TO authenticated;

-- The status notice is BEFORE UPDATE and must see the guarded status, not the forged one.
DROP TRIGGER IF EXISTS tr_document_status_notification ON public.document_requests;
CREATE TRIGGER tr_notify_document_status
  BEFORE INSERT OR UPDATE ON public.document_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_document_status_notification();

DROP TRIGGER IF EXISTS tr_sync_tenant_complaints ON public.complaints;
DROP TRIGGER IF EXISTS tr_sync_tenant_doc_requests ON public.document_requests;

DROP POLICY IF EXISTS "Admins can manage user roles" ON public.user_roles;
CREATE POLICY "Super admins can manage user roles"
  ON public.user_roles
  FOR ALL
  USING (public.get_user_role(auth.uid()) = 'super_admin')
  WITH CHECK (public.get_user_role(auth.uid()) = 'super_admin');
