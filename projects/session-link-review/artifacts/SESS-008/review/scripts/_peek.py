import sys, json, pathlib
sys.stdout.reconfigure(encoding="utf-8")
WORK = pathlib.Path(sys.argv[1])
targets = sys.argv[2:]  # 行号列表

def load(tag):
    out = []
    with open(WORK / f"{tag}-session.v4.jsonl", "r", encoding="utf-8", errors="replace") as f:
        for i, line in enumerate(f, 1):
            line = line.strip()
            if not line:
                continue
            try:
                out.append((i, json.loads(line)))
            except Exception as e:
                out.append((i, {"__parse_error__": str(e), "__raw__": line[:200]}))
    return out

for spec in targets:
    tag, lines = spec.split(":")
    ls = [int(x) for x in lines.split(",")]
    recs = load(tag)
    print("\n" + "#" * 78)
    print(f"### {tag} lines {ls}")
    print("#" * 78)
    for ln, r in recs:
        if ln in ls:
            print(f"\n----- {tag} line {ln} -----")
            print(json.dumps(r, ensure_ascii=False, indent=2)[:3000])
