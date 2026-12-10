DO $$
DECLARE
  column_name text;
  handoffs constant text := 'public.oneindang_practice_handoffs';
BEGIN
  FOREACH column_name IN ARRAY ARRAY['id', 'resident_id', 'barangay_id', 'routing_rule', 'created_at', 'acknowledged_at', 'acknowledged_by'] LOOP
    IF has_column_privilege('authenticated', handoffs, column_name, 'SELECT') IS DISTINCT FROM
         (column_name IN ('id', 'created_at', 'acknowledged_at'))
       OR has_column_privilege('authenticated', handoffs, column_name, 'INSERT') IS DISTINCT FROM
         (column_name = 'resident_id')
       OR has_column_privilege('authenticated', handoffs, column_name, 'UPDATE')
       OR has_column_privilege('anon', handoffs, column_name, 'SELECT,INSERT,UPDATE,REFERENCES') THEN
      RAISE EXCEPTION 'Unexpected effective grant on practice handoff column %', column_name;
    END IF;
  END LOOP;
  IF has_table_privilege('authenticated', handoffs, 'DELETE,TRUNCATE,TRIGGER') OR
     has_table_privilege('anon', handoffs, 'DELETE,TRUNCATE,TRIGGER') OR
     has_function_privilege('anon', 'public.acknowledge_oneindang_practice(uuid)', 'EXECUTE') OR
     NOT has_function_privilege('authenticated', 'public.acknowledge_oneindang_practice(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Unexpected effective practice table or acknowledgment grant';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_trigger WHERE tgname IN ('on_document_request_status_change', 'tr_complaint_status_notification') AND tgenabled <> 'D')
     OR EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'notify_document_status_change' AND prosrc ~* 'net[.]http_') THEN
    RAISE EXCEPTION 'A legacy outbound notification hook is still enabled';
  END IF;
END $$;
