-- Live RLS review hardening (2027-01-01). NOT applied to the database by this PR.
--
-- Findings on the live project (read-only catalog review):
-- 1. public.get_verified_document(text) matches control numbers with ILIKE, so a
--    caller can pass LIKE wildcards (for example '%') and receive a document row
--    without knowing its code. It also returns purpose, notes and resident_name
--    to anonymous callers. The public verification page already renders
--    "Not shown on public verification" when resident_name is empty.
-- 2. public.get_verified_resident(text) accepts a 6-character prefix of the
--    resident id, while the printed resident code uses 8 characters.
-- 3. The avatars bucket is public and has a broad SELECT policy for role public,
--    which lets anonymous clients list every object. Avatar file names contain
--    the resident's profile id (avatar-<user id>-<timestamp>), and that id is
--    accepted by get_verified_resident, which returns full_name and purok.
-- 4. "Owners can update own business" only checks owner_id, so an owner can set
--    status to 'approved' (self-approval), change owner_id, or edit notes.
--
-- This file is written for the live schema. If the later routing migrations have
-- already replaced get_verified_document with the version that returns
-- issuer_verified, that function is left unchanged because it already uses exact
-- matching and returns NULL for purpose, notes and resident_name.

-- 1. Document verification: exact match only, no personal fields.
DO $$
DECLARE
  returns_issuer_flag boolean;
BEGIN
  SELECT pg_get_function_result(p.oid) ILIKE '%issuer_verified%'
    INTO returns_issuer_flag
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'get_verified_document'
    AND pg_get_function_identity_arguments(p.oid) = 'lookup_code text';

  IF returns_issuer_flag IS TRUE THEN
    RAISE NOTICE 'get_verified_document already uses the routing version; leaving it unchanged';
  ELSE
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.get_verified_document(lookup_code TEXT)
      RETURNS TABLE (
        id UUID,
        control_number TEXT,
        document_type TEXT,
        status TEXT,
        barangay public.barangay_unit,
        purpose TEXT,
        notes TEXT,
        created_at TIMESTAMPTZ,
        updated_at TIMESTAMPTZ,
        resident_name TEXT
      )
      LANGUAGE plpgsql
      STABLE
      SECURITY DEFINER
      SET search_path = public, pg_temp
      AS $body$
      DECLARE
        v_trimmed TEXT := btrim(lookup_code);
        v_is_uuid BOOLEAN;
      BEGIN
        IF v_trimmed IS NULL OR v_trimmed = '' OR length(v_trimmed) > 64 THEN
          RETURN;
        END IF;

        v_is_uuid := v_trimmed ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

        RETURN QUERY
        SELECT
          dr.id,
          COALESCE(dr.control_number, 'BD1-' || UPPER(SUBSTRING(dr.id::text, 1, 8))) AS control_number,
          dr.document_type::text,
          dr.status::text,
          dr.barangay,
          NULL::text AS purpose,
          NULL::text AS notes,
          dr.created_at,
          dr.updated_at,
          NULL::text AS resident_name
        FROM public.document_requests dr
        WHERE
          (v_is_uuid AND dr.id = v_trimmed::uuid)
          OR (dr.control_number IS NOT NULL AND lower(dr.control_number) = lower(v_trimmed))
        ORDER BY dr.created_at DESC
        LIMIT 1;
      END;
      $body$;
    $fn$;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.get_verified_document(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_verified_document(TEXT) TO anon, authenticated, service_role;

-- 2. Resident verification by code: require the full 8-character printed code.
--    The full-UUID path stays, because the resident ID QR code links to
--    /verify/resident/<profile uuid>.
--    Two shapes exist: the live database returns barangay as barangay_unit,
--    while the later pluggable-barangays migration returns barangay as text
--    plus barangay_id and barangay_name. Keep whichever shape is installed.
DO $$
DECLARE
  has_barangay_id boolean;
BEGIN
  SELECT pg_get_function_result(p.oid) ILIKE '%barangay_id%'
    INTO has_barangay_id
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'get_verified_resident'
    AND pg_get_function_identity_arguments(p.oid) = 'lookup_code text';

  IF has_barangay_id IS TRUE THEN
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.get_verified_resident(lookup_code TEXT)
      RETURNS TABLE (
        id UUID,
        full_name TEXT,
        barangay TEXT,
        barangay_id UUID,
        barangay_name TEXT,
        purok TEXT,
        avatar_url TEXT,
        created_at TIMESTAMPTZ
      )
      LANGUAGE plpgsql
      STABLE
      SECURITY DEFINER
      SET search_path = public, pg_temp
      AS $body$
      DECLARE
        v_trimmed TEXT := btrim(lookup_code);
        clean_code TEXT;
        v_target UUID;
      BEGIN
        IF v_trimmed IS NULL OR v_trimmed = '' OR length(v_trimmed) > 64 THEN
          RETURN;
        END IF;

        IF v_trimmed ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
          v_target := v_trimmed::uuid;
        ELSE
          clean_code := regexp_replace(v_trimmed, '^[A-Z0-9]+-RES-', '', 'i');
          IF clean_code !~* '^[0-9a-f]{8}$' THEN
            RETURN;
          END IF;
        END IF;

        RETURN QUERY
        SELECT
          p.id,
          p.full_name,
          p.barangay::text,
          p.barangay_id,
          COALESCE(b.name, CASE WHEN p.barangay = 'daine_2' THEN 'Barangay Daine 2' ELSE 'Barangay Daine 1' END) AS barangay_name,
          p.purok,
          p.avatar_url,
          p.created_at
        FROM public.profiles p
        LEFT JOIN public.barangays b ON b.id = p.barangay_id
        WHERE (v_target IS NOT NULL AND p.id = v_target)
           OR (v_target IS NULL AND lower(left(replace(p.id::text, '-', ''), 8)) = lower(clean_code))
        ORDER BY p.created_at
        LIMIT 1;
      END;
      $body$;
    $fn$;
  ELSE
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.get_verified_resident(lookup_code TEXT)
      RETURNS TABLE (
        id UUID,
        full_name TEXT,
        barangay public.barangay_unit,
        purok TEXT,
        avatar_url TEXT,
        created_at TIMESTAMPTZ
      )
      LANGUAGE plpgsql
      STABLE
      SECURITY DEFINER
      SET search_path = public, pg_temp
      AS $body$
      DECLARE
        v_trimmed TEXT := btrim(lookup_code);
        clean_code TEXT;
        v_target UUID;
      BEGIN
        IF v_trimmed IS NULL OR v_trimmed = '' OR length(v_trimmed) > 64 THEN
          RETURN;
        END IF;

        IF v_trimmed ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
          v_target := v_trimmed::uuid;
        ELSE
          clean_code := regexp_replace(v_trimmed, '^BD[12]-RES-', '', 'i');
          IF clean_code !~* '^[0-9a-f]{8}$' THEN
            RETURN;
          END IF;
        END IF;

        RETURN QUERY
        SELECT p.id, p.full_name, p.barangay, p.purok, p.avatar_url, p.created_at
        FROM public.profiles p
        WHERE (v_target IS NOT NULL AND p.id = v_target)
           OR (v_target IS NULL AND lower(left(replace(p.id::text, '-', ''), 8)) = lower(clean_code))
        ORDER BY p.created_at
        LIMIT 1;
      END;
      $body$;
    $fn$;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.get_verified_resident(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_verified_resident(TEXT) TO anon, authenticated, service_role;

-- 3. Avatars: stop anonymous listing. The bucket stays public, so existing
--    public avatar URLs keep working; only the object listing API needs SELECT.
--    Signed-in owners keep SELECT on their own avatar objects, because
--    uploadAvatarPhoto (src/lib/upload.ts) uploads with upsert: true, and an
--    upsert needs SELECT on the target row. Other users and anon cannot list.
DROP POLICY IF EXISTS "Public read access for avatars" ON storage.objects;
DROP POLICY IF EXISTS "Owners can read own avatars" ON storage.objects;
CREATE POLICY "Owners can read own avatars"
ON storage.objects FOR SELECT
TO authenticated
USING (
  bucket_id = 'avatars'
  AND owner = (SELECT auth.uid())
);

-- 4. Businesses: owners cannot approve their own listing or change ownership.
CREATE OR REPLACE FUNCTION public.guard_business_owner_updates()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    -- service role, migrations, and SQL editor
    RETURN NEW;
  END IF;

  IF public.get_user_role(auth.uid())::text IN ('admin', 'moderator', 'super_admin') THEN
    RETURN NEW;
  END IF;

  IF NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
    RAISE EXCEPTION 'Only barangay staff can change the business owner';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'Only barangay staff can change the business status';
  END IF;

  -- Compare through jsonb so the guard also works where businesses.notes
  -- does not exist (the repo migrations never create that live-only column).
  IF (to_jsonb(NEW) -> 'notes') IS DISTINCT FROM (to_jsonb(OLD) -> 'notes') THEN
    RAISE EXCEPTION 'Only barangay staff can change admin notes';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_business_owner_updates() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_business_owner_updates ON public.businesses;
CREATE TRIGGER trg_guard_business_owner_updates
  BEFORE UPDATE ON public.businesses
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_business_owner_updates();
