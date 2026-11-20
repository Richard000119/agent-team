#!/usr/bin/env python3
"""QA-001 Q03 true multi-process CAS child. Each child is a separate Python process
with its own sqlite3 connection, synchronised by a two-phase file+clock barrier.
Imports the candidate src/p0-store.py by path; never writes product source.
"""
import sys, os, json, time, importlib.util, hashlib

sys.dont_write_bytecode = True


def load_store(path):
    spec = importlib.util.spec_from_file_location('qa_cas_store', path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def main():
    store_path, root, payload_path, draft_id, expected_revision, request_id, start_ms, barrier_dir, child_id, workspace_key, mission_id, generation = sys.argv[1:13]
    m = load_store(store_path)
    payload = json.loads(open(payload_path, 'r', encoding='utf-8').read())
    os.makedirs(barrier_dir, exist_ok=True)
    ready = os.path.join(barrier_dir, child_id + '.ready')
    open(ready, 'w').close()
    deadline = time.time() + 20
    while time.time() < deadline:
        files = [f for f in os.listdir(barrier_dir) if f.endswith('.ready')]
        if len(files) >= 2:
            break
        time.sleep(0.002)
    target = int(start_ms)
    while time.time() * 1000 < target:
        pass  # clock barrier: both children attempt at the same wall-clock instant
    req = {
        'action': 'p0-draft-save', 'contractVersion': 1, 'workspaceId': 'fixture-root',
        'workspaceKey': workspace_key, 'missionIdentity': {'missionId': mission_id, 'generation': generation},
        'draftId': draft_id, 'requestId': request_id, 'expectedRevision': int(expected_revision), 'payload': payload,
    }
    t0 = time.time()
    result = m.dispatch(root, req)
    t1 = time.time()
    print(json.dumps({'pid': os.getpid(), 'childId': child_id, 't0': t0, 't1': t1, 'result': result}, ensure_ascii=True))
    return 0


if __name__ == '__main__':
    sys.exit(main())