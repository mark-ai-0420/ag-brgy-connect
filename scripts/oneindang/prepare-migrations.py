"""Prepare only the copied migrations in a fresh local exercise stack."""
from pathlib import Path
import re
import sys

root = Path(sys.argv[1]).resolve()
if not root.as_posix().startswith('/private/tmp/oneindang-exercise.') and not root.as_posix().startswith('/tmp/oneindang-exercise.'):
    raise SystemExit('Expected the migrations directory in a new OneIndang exercise stack')
legacy = root / '20240103000001_promote_admin.sql'
email = re.search(r"WHERE email = '([a-zA-Z0-9._@+-]+)'", legacy.read_text()).group(1)
(root / '20240102000002_prepare_disposable_admin.sql').write_text(
    f"INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '{email}', '{{}}'::jsonb);\n"
)
# The inherited migrations revoke this hosted helper and use an enum value in the same transaction.
(root / '20240113000002_prepare_local_helper.sql').write_text(
    'CREATE FUNCTION public.rls_auto_enable() RETURNS void LANGUAGE sql AS $$ SELECT NULL $$;\n'
)
(root / '20240129000002_prepare_enum.sql').write_text(
    "ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'super_admin';\n"
)
for file in root.glob('*.sql'):
    sql = file.read_text()
    if re.search(r'\bnet\.http_post\s*\(', sql, re.I):
        # Replace the call itself; neither a stored setting nor a fallback URL can enable it.
        sql, replaced = re.subn(r'PERFORM\s+net\.http_post\s*\([\s\S]*?\n[ \t]*\);', 'NULL;', sql, flags=re.I)
        if replaced != 1 or re.search(r'\bnet\.http_post\s*\(', sql, re.I):
            raise SystemExit(f'Unexpected outbound notification definition in {file.name}')
        sql = re.sub(r'^[ \t]*(?:target_url|service_key)\s*:=.*\n', '', sql, flags=re.I | re.M)
        file.write_text(sql)
with (root / '20240102000002_prepare_disposable_admin.sql').open('a') as bootstrap:
    bootstrap.write('DROP TRIGGER IF EXISTS on_document_request_status_change ON public.document_requests;\n')
(root / '20240201000002_disable_disposable_notifications.sql').write_text(
    'DROP TRIGGER IF EXISTS on_document_request_status_change ON public.document_requests;\n'
    'DROP TRIGGER IF EXISTS tr_complaint_status_notification ON public.complaints;\n'
)
