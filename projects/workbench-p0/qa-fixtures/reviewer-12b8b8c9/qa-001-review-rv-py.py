#!/usr/bin/env python3
"""Reviewer-12b8b8c9 independent helper. Loads the candidate src/p0-store.py by path;
never writes product source. Diagnostics + isolated fault injection only."""
import sys, os, json, sqlite3, time, hashlib
from pathlib import Path

sys.dont_write_bytecode = True


def load(path):
    import importlib.util
    spec = importlib.util.spec_from_file_location('rv_store', path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def marker(tag):
    print('MARKER %s pid=%d' % (tag, os.getpid()), flush=True)


def main():
    mode = sys.argv[1]
    if mode == 'canonical':
        m = load(sys.argv[2])
        vectors = json.loads(sys.stdin.read())
        print(json.dumps([{'canonical': m.canonical(v), 'digest': m.digest(v)} for v in vectors], ensure_ascii=True))
        return 0
    if mode == 'compile':
        out = []
        for p in sys.argv[2:]:
            compile(open(p, 'r', encoding='utf-8').read(), p, 'exec')
            out.append({'path': p, 'ok': True})
        print(json.dumps(out, ensure_ascii=True))
        return 0

    store_path, root = sys.argv[2], sys.argv[3]
    m = load(store_path)

    if mode == 'inspect':
        db = m.safe_db(root)
        if not db.exists():
            print(json.dumps({'error': 'DB_MISSING'}, ensure_ascii=True))
            return 3
        con = m.connect(db)
        try:
            tables = ['bindings', 'identities', 'references_store', 'drafts', 'draft_versions', 'confirmations', 'confirmation_events', 'requests']
            counts = {t: con.execute('SELECT COUNT(*) FROM ' + t).fetchone()[0] for t in tables}
            info = {
                'integrity': con.execute('PRAGMA integrity_check').fetchone()[0],
                'fk': [list(r) for r in con.execute('PRAGMA foreign_key_check')],
                'user_version': con.execute('PRAGMA user_version').fetchone()[0],
                'journal_mode': con.execute('PRAGMA journal_mode').fetchone()[0],
                'counts': counts,
                'revisions': [list(r) for r in con.execute('SELECT draft_id,revision,plan_revision,payload_hash FROM drafts')],
                'confirmations': [{'id': r[0], 'planRevision': r[1], 'payloadHash': r[2], 'canonicalSha': hashlib.sha256(r[3].encode('utf-8')).hexdigest()} for r in con.execute('SELECT confirmation_id,plan_revision,payload_hash,canonical_json FROM confirmations ORDER BY rowid')],
                'requests': [{'requestId': r[0], 'action': r[1], 'scope': r[2], 'fingerprint': r[3]} for r in con.execute('SELECT request_id,action,scope_id,fingerprint FROM requests ORDER BY rowid')],
                'db_bytes': db.stat().st_size,
            }
            print(json.dumps(info, ensure_ascii=True))
            return 0
        finally:
            con.close()

    if mode == 'inspect-ro':
        db = m.safe_db(root)
        con = sqlite3.connect(db.as_uri() + '?mode=ro', uri=True)
        con.row_factory = sqlite3.Row
        tables = ['bindings', 'identities', 'references_store', 'drafts', 'draft_versions', 'confirmations', 'confirmation_events', 'requests']
        counts = {}
        for t in tables:
            try:
                counts[t] = con.execute('SELECT COUNT(*) FROM ' + t).fetchone()[0]
            except sqlite3.Error:
                counts[t] = None
        try:
            revs = [list(r) for r in con.execute('SELECT draft_id,revision,plan_revision,payload_hash FROM drafts')]
            confs = [{'id': r[0], 'planRevision': r[1], 'payloadHash': r[2], 'canonicalSha': hashlib.sha256(r[3].encode('utf-8')).hexdigest()} for r in con.execute('SELECT confirmation_id,plan_revision,payload_hash,canonical_json FROM confirmations ORDER BY rowid')]
        except sqlite3.Error:
            revs, confs = None, None
        out = {'user_version': con.execute('PRAGMA user_version').fetchone()[0], 'integrity': con.execute('PRAGMA integrity_check').fetchone()[0], 'counts': counts, 'revisions': revs, 'confirmations': confs}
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
        tables = ['bindings', 'identities', 'references_store', 'drafts', 'draft_versions', 'confirmations', 'confirmation_events', 'requests']
        manifest = {
            'path': str(dest), 'bytes': dest.stat().st_size, 'method': 'sqlite3.Connection.backup',
            'sha256': hashlib.sha256(dest.read_bytes()).hexdigest(),
            'integrity': con2.execute('PRAGMA integrity_check').fetchone()[0],
            'fk': [list(r) for r in con2.execute('PRAGMA foreign_key_check')],
            'user_version': con2.execute('PRAGMA user_version').fetchone()[0],
            'counts': {t: con2.execute('SELECT COUNT(*) FROM ' + t).fetchone()[0] for t in tables},
            'revisions': [list(r) for r in con2.execute('SELECT draft_id,revision,plan_revision,payload_hash FROM drafts')],
            'confirmations': [{'id': r[0], 'planRevision': r[1], 'payloadHash': r[2], 'canonicalSha': hashlib.sha256(r[3].encode('utf-8')).hexdigest()} for r in con2.execute('SELECT confirmation_id,plan_revision,payload_hash,canonical_json FROM confirmations ORDER BY rowid')],
        }
        con2.close()
        print(json.dumps(manifest, ensure_ascii=True))
        return 0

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
        def boom(*a, **k):
            raise OSError('rv injected readback failure')
        m.read_result = boom
    elif mode in ('full', 'ioerr'):
        def commit(con):
            e = sqlite3.OperationalError('rv injected IO failure')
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