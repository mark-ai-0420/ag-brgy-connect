"""Copy the working source into a clean Vite and Nitro root, never the dotenv files."""
from pathlib import Path
import os
import shutil
import subprocess
import sys

source = Path.cwd()
target = Path(sys.argv[1])
paths = subprocess.check_output(['git', 'ls-files', '-z', '--cached', '--others', '--exclude-standard'])
for name in set(paths.split(b'\0')) - {b''}:
    path = Path(os.fsdecode(name))
    if path.parts[0] not in {'src', 'public', 'tests', 'package.json', 'tsconfig.json', 'tsr.config.json', 'vite.config.ts', 'playwright.config.ts'}:
        continue
    if any(part.startswith('.env') or part in {'.npmrc', '.netrc', '.git'} for part in path.parts):
        continue
    origin = source / path
    if not origin.is_file():
        continue
    if origin.is_symlink() or source not in origin.resolve().parents:
        raise SystemExit(f'Refusing a linked or out-of-project source file: {path}')
    dest = target / path
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(origin, dest)
# Keep Vite's resolved dependencies inside the clean root without sharing generated caches.
shutil.copytree(source / 'node_modules', target / 'node_modules', symlinks=True,
                ignore=shutil.ignore_patterns('.vite', '.vite-temp', '.cache'))
