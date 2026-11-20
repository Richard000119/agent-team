#!/usr/bin/env python3
"""Reviewer CAS child: a separate Python process with its own sqlite3 connection.
Two-phase barrier: each child drops a ready file, waits for 2, then both spin to the
same wall-clock millisecond and dispatch the same expectedRevision with distinct requestIds.
Loads the candidate src/p0-store.py by path; writes only inside the reviewer fixture root."""
import sys, os, json, time, importlib.util

sys.dont_write_bytecode = True


def load(path):
    spec = importlib.util.spec_from_file_location('rv_cas_store', path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def main():
    store_path, root, payload_path, draft_id, expected, request_id, start_ms, barrier, child_id, workspace_key, mission_id, generation = sys.argv[1:13]
    m = load(store_path)
    payload = json.loads(open(payload_path, 'r', encoding='utf-8').read())
    os.makedirs(barrier, exist_ok=True)
    open(os.path.join(barrier, child_id + '.ready'), 'w').close()
    deadline = time.time() + 20
    while time.time() < deadline:
        ready = [f for f in os.listdir(barrier) if f.endswith('.ready')]
        if len(ready) >= 2:
            break
        time.sleep(0.002)
    target = int(start_ms)
    while time.time() * 1000 < target:
        pass
    req = {
        'action': 'p0-draft-save', 'contractVersion': 1, 'workspaceId': 'reviewer-ws',
        'workspaceKey': workspace_key,
        'missionIdentity': {'missionId': mission_id, 'generation': generation},
        'draftId': draft_id, 'requestId': request_id, 'expectedRevision': int(expected), 'payload': payload,
    }
    t0 = time.time()
    result = m.dispatch(root, req)
    t1 = time.time()
    print(json.dumps({'pid': os.getpid(), 'childId': child_id, 't0': t0, 't1': t1, 'result': result}, ensure_ascii=True))
    return 0


if __name__ == '__main__':
    sys.exit(main())