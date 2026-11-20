"""Extract one generated type declaration string from a typert.host.js file.

Read-only: reads the given file and writes the unescaped declaration to stdout.
Usage: python extract_decl.py <typert.host.js> <TypeName>
"""
import json
import re
import sys

path, type_name = sys.argv[1], sys.argv[2]
text = open(path, encoding="utf-8").read()
marker = f'"declaration": "export interface {type_name}'
at = text.find(marker)
if at == -1:
    marker = f'"declaration": "export type {type_name}'
    at = text.find(marker)
if at == -1:
    raise SystemExit(f"declaration not found: {type_name}")
start = text.index('"', at + len('"declaration": '))
# Decode the JSON string starting at `start`.
value, _ = json.JSONDecoder().raw_decode(text[start:])
print(f"# source: {path}")
print(f"# declaration: {type_name}")
print(value)
