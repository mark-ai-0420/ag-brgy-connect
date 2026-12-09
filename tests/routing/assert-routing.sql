-- Assertions for canonical Daine I and Daine II routing.
-- Expected values are the stable UUIDs and PSGC text from the routing registry,
-- not values read back from the function under test.

\set ON_ERROR_STOP on

DO $$
DECLARE
  daine_i CONSTANT uuid := '11111111-1111-1111-1111-111111111111';
  daine_ii CONSTANT uuid := '22222222-2222-2222-2222-222222222222';
  active_i boolean;
  active_ii boolean;
  code_i text;
  code_ii text;
BEGIN
  SELECT is_active, psgc_code INTO active_i, code_i FROM public.barangays WHERE id = daine_i;
  SELECT is_active, psgc_code INTO active_ii, code_ii FROM public.barangays WHERE id = daine_ii;
  IF code_i IS DISTINCT FROM '0402110012' OR code_ii IS DISTINCT FROM '0402110033' THEN
    RAISE EXCEPTION 'psgc mismatch: % %', code_i, code_ii;
  END IF;
  IF active_i IS NOT TRUE OR active_ii IS NOT TRUE THEN
    RAISE EXCEPTION 'live rollout flag changed';
  END IF;
  IF (
    SELECT count(*) FROM public.barangays WHERE psgc_code IN ('0402110012', '0402110033')
  ) IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION 'psgc codes are not unique to the two Daine units';
  END IF;
END $$;

-- Forward-migration fixtures are inserted by the runner before this file
-- when routing_test_phase = 'forward'. The fresh phase only checks the registry.
