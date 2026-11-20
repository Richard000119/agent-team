# -*- coding: utf-8 -*-
"""Read-only selective extractor for the installed DSH app.asar.

Never writes to the archive. Extracts only the paths given on argv (regex,
matched against the archive's internal path) into an output directory so the
plugin lane can quote real file paths + line numbers as evidence.

Usage:
  python -X utf8 asar_extract.py <outdir> <regex> [<regex> ...]
"""
import json
import re
import struct
import sys
from pathlib import Path

ARCHIVE = Path(r'C:\Users\Administrator\AppData\Local\Programs\DSH Desktop\resources\app.asar')


def main() -> int:
    if len(sys.argv) < 3:
        print('usage: asar_extract.py <outdir> <regex> [<regex> ...]')
        return 2
    outdir = Path(sys.argv[1])
    patterns = [re.compile(p) for p in sys.argv[2:]]

    with ARCHIVE.open('rb') as f:
        prefix = f.read(16)
        header_size = struct.unpack('<I', prefix[12:16])[0]
        header = json.loads(f.read(header_size))
        data_start = 8 + struct.unpack('<I', prefix[4:8])[0]

        hits = []

        def walk(tree, parent=''):
            for name, entry in tree.get('files', {}).items():
                path = parent + '/' + name if parent else name
                if 'files' in entry:
                    walk(entry, path)
                elif any(p.search(path) for p in patterns):
                    hits.append((path, entry))

        walk(header)
        written = []
        for path, entry in sorted(hits):
            if 'offset' not in entry or 'size' not in entry:
                continue
            f.seek(data_start + int(entry['offset']))
            data = f.read(int(entry['size']))
            if len(data) != int(entry['size']):
                print('SHORT READ: %s' % path)
                continue
            dest = outdir / path
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)
            written.append({'path': path, 'bytes': len(data)})

    manifest = outdir / '_manifest.json'
    manifest.parent.mkdir(parents=True, exist_ok=True)
    manifest.write_text(json.dumps({'archive': str(ARCHIVE),
                                    'archiveBytes': ARCHIVE.stat().st_size,
                                    'archiveMtime': ARCHIVE.stat().st_mtime,
                                    'files': written}, indent=2), encoding='utf-8')
    print('extracted %d files to %s' % (len(written), outdir))
    for row in written:
        print('  %s (%d bytes)' % (row['path'], row['bytes']))
    return 0


if __name__ == '__main__':
    sys.exit(main())
