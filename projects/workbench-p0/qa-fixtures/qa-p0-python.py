#!/usr/bin/env python3
"""QA-001 isolated Python probe. Imports the candidate src/p0-store.py by path.
Modes never modify product source. Diagnostics only; writes stay under the QA fixture root.
"""
import sys, os, json, sqlite3, time, hashlib
from pathlib import Path

sys.dont_write_bytecode = True  # never write .pyc into the candidate src tree


def load_store(path):
    import importlib.util
    spec = importlib.util.spec_from_file_location('qa_store', path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def marker(tag):
    print('MARKER %s pid=%d' % (tag, os.getpid()), flush=True)


def main():
    mode = sys.argv[1]
    if mode == 'canonical':
        m = load_store(sys.argv[2])
        vectors = json.loads(sys.stdin.read())
        out = []
        for v in vectors:
            out.append({'canonical': m.canonical(v), 'digest': m.digest(v)})
        print(json.dumps(out, ensure_ascii=True))
        return 0

    if mode == 'compile':
        out = []
        for path in sys.argv[2:]:
            compile(open(path, 'r', encoding='utf-8').read(), path, 'exec')
            out.append({'path': path, 'ok': True})
        print(json.dumps(out, ensure_ascii=True))
        return 0
    store_path = sys.argv[2]
    root = sys.argv[3]
    m = load_store(store_path)

    if mode == 'inspect':
        db = m.safe_db(root)
        if not db.exists():
            print(json.dumps({'error': 'DB_MISSING'}, ensure_ascii=True))
            return 3
        con = m.connect(db)
        try:
            counts = {}
            for t in ['bindings', 'identities', 'references_store', 'drafts', 'draft_versions', 'confirmations', 'confirmation_events', 'requests']:
                counts[t] = con.execute('SELECT COUNT(*) FROM ' + t).fetchone()[0]
            info = {
                'integrity': con.execute('PRAGMA integrity_check').fetchone()[0],
                'fk': [list(r) for r in con.execute('PRAGMA foreign_key_check')],
                'user_version': con.execute('PRAGMA user_version').fetchone()[0],
                'journal_mode': con.execute('PRAGMA journal_mode').fetchone()[0],
                'counts': counts,
                'revisions': [list(r) for r in con.execute('SELECT draft_id,revision,plan_revision,payload_hash FROM drafts')],
                'confirmations': [{'id': r[0], 'planRevision': r[1], 'payloadHash': r[2], 'canonicalSha': hashlib.sha256(r[3].encode('utf-8')).hexdigest()} for r in con.execute('SELECT confirmation_id,plan_revision,payload_hash,canonical_json FROM confirmations ORDER BY rowid')],
                'requests': [{'requestId': r[0], 'action': r[1], 'scope': r[2], 'fingerprint': r[3]} for r in con.execute('SELECT request_id,action,scope_id,fingerprint FROM requests ORDER BY rowid')],
                'bindings': [{'workspaceKey': r[0], 'revision': r[5]} for r in con.execute('SELECT workspace_key,project_id,registry_id,canonical_path,aliases_json,revision FROM bindings')],
                'db_bytes': db.stat().st_size,
                'db_sha256': hashlib.sha256(db.read_bytes()).hexdigest(),
            }
            print(json.dumps(info, ensure_ascii=True))
            return 0
        finally:
            con.close()

    if mode == 'inspect-raw':
        db = m.safe_db(root)
        con = sqlite3.connect(db.as_uri() + '?mode=ro', uri=True)
        con.row_factory = sqlite3.Row
        counts = {}
        for t in ['bindings', 'identities', 'references_store', 'drafts', 'draft_versions', 'confirmations', 'confirmation_events', 'requests']:
            try:
                counts[t] = con.execute('SELECT COUNT(*) FROM ' + t).fetchone()[0]
            except sqlite3.Error:
                counts[t] = None
        try:
            revisions = [list(r) for r in con.execute('SELECT draft_id,revision,plan_revision,payload_hash FROM drafts')]
            confs = [{'id': r[0], 'planRevision': r[1], 'payloadHash': r[2], 'canonicalSha': hashlib.sha256(r[3].encode('utf-8')).hexdigest()} for r in con.execute('SELECT confirmation_id,plan_revision,payload_hash,canonical_json FROM confirmations ORDER BY rowid')]
        except sqlite3.Error:
            revisions, confs = None, None
        out = {'user_version': con.execute('PRAGMA user_version').fetchone()[0], 'integrity': con.execute('PRAGMA integrity_check').fetchone()[0], 'counts': counts, 'revisions': revisions, 'confirmations': confs, 'db_bytes': db.stat().st_size}
        con.close()
        print(json.dumps(out, ensure_ascii=True))
        return 0
    if mode == 'schema-high':
        version = int(sys.argv[4])
        db = m.safe_db(root, True)
        con = m.connect(db, True)
        con.execute('PRAGMA user_version=%d' % version)
        con.close()
        print(json.dumps({'ok': True, 'user_version': version}))
        return 0

    if mode == 'busy':
        db = m.safe_db(root, True)
        con = m.connect(db, True)
        con.execute('BEGIN IMMEDIATE')
        marker('busy-holding')
        sys.stdin.readline()
        con.rollback()
        con.close()
        print(json.dumps({'released': True}))
        return 0

    if mode == 'backup':
        dest = Path(sys.argv[4])
        db = m.safe_db(root)
        con = m.connect(db)
        dest.parent.mkdir(parents=True, exist_ok=True)
        target = sqlite3.connect(str(dest))
        con.backup(target)
        target.close()
        con.close()
        con2 = sqlite3.connect(str(dest))
        con2.row_factory = sqlite3.Row
        counts = {}
        for t in ['bindings', 'identities', 'references_store', 'drafts', 'draft_versions', 'confirmations', 'confirmation_events', 'requests']:
            counts[t] = con2.execute('SELECT COUNT(*) FROM ' + t).fetchone()[0]
        manifest = {
            'path': str(dest), 'bytes': dest.stat().st_size, 'method': 'sqlite3.Connection.backup',
            'sha256': hashlib.sha256(dest.read_bytes()).hexdigest(),
            'integrity': con2.execute('PRAGMA integrity_check').fetchone()[0],
            'fk': [list(r) for r in con2.execute('PRAGMA foreign_key_check')],
            'user_version': con2.execute('PRAGMA user_version').fetchone()[0],
            'counts': counts,
            'revisions': [list(r) for r in con2.execute('SELECT draft_id,revision,plan_revision,payload_hash FROM drafts')],
            'confirmations': [{'id': r[0], 'planRevision': r[1], 'payloadHash': r[2], 'canonicalSha': hashlib.sha256(r[3].encode('utf-8')).hexdigest()} for r in con2.execute('SELECT confirmation_id,plan_revision,payload_hash,canonical_json FROM confirmations ORDER BY rowid')],
        }
        con2.close()
        print(json.dumps(manifest, ensure_ascii=True))
        return 0

    # fault-injection modes: real external kill / injected failure, isolated copy only
    req = m.loads(sys.stdin.readline())
    if mode == 'kill-begin':
        original = m.beginMutation
        def begin(con):
            original(con)
            marker('after-BEGIN')
            time.sleep(60)
        m.beginMutation = begin
    elif mode == 'kill-before-commit':
        def commit(con):
            marker('writes-uncommitted')
            time.sleep(60)
        m.commitMutation = commit
    elif mode == 'kill-after-commit':
        def commit(con):
            con.commit()
            marker('after-COMMIT')
            time.sleep(60)
        m.commitMutation = commit
    elif mode == 'readback-fail':
        def failed(*a, **k):
            raise OSError('QA injected readback failure')
        m.read_result = failed
    elif mode in ('full', 'ioerr'):
        def commit(con):
            e = sqlite3.OperationalError('QA injected IO failure')
            e.sqlite_errorcode = sqlite3.SQLITE_FULL if mode == 'full' else sqlite3.SQLITE_IOERR
            raise e
        m.commitMutation = commit
    else:
        print(json.dumps({'error': 'UNKNOWN_MODE ' + mode}))
        return 2
    result = m.dispatch(root, req)
    print(json.dumps(result, ensure_ascii=True))
    return 0


if __name__ == '__main__':
    sys.exit(main())