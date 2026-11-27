// SESS-008 (round 2, test_engineer) — read-only zstd decompress of A/B session transcripts.
// Input: files already copied into qa\work\r2 (host session dirs are NEVER written).
// Output: decompressed .jsonl next to the copy, then a grep-style scan for the message ids.
const zlib = require('node:zlib');
const fs = require('node:fs');
const path = require('node:path');

const work = process.argv[2];
if (!work) { console.error('usage: node r2_dezstd.cjs <workDir>'); process.exit(2); }

const IDS = [
  'beac14bd-1c35-429d-a016-ce4f1f1b1360',
  '900979d8-92da-4f0f-bf47-02c322e421a1',
  '指挥通信',
];

const report = [];
for (const name of ['A', 'B']) {
  const src = path.join(work, `${name}-session.v4.jsonl.zstd`);
  if (!fs.existsSync(src)) { report.push(`MISSING ${src}`); continue; }
  const raw = fs.readFileSync(src);
  const out = zlib.zstdDecompressSync(raw);
  const dest = path.join(work, `${name}-session.v4.jsonl`);
  fs.writeFileSync(dest, out);
  const text = out.toString('utf8');
  const lines = text.split('\n');
  report.push('');
  report.push(`=== ${name} ===`);
  report.push(`src        = ${src}`);
  report.push(`srcBytes   = ${raw.length}`);
  report.push(`decompBytes= ${out.length}`);
  report.push(`jsonlLines = ${lines.length}`);
  for (const id of IDS) {
    const n = text.split(id).length - 1;
    report.push(`occurrences of ${id}: ${n}`);
  }
  // print the matching lines, truncated
  for (let i = 0; i < lines.length; i++) {
    const L = lines[i];
    if (IDS.some(id => L.includes(id))) {
      report.push(`  --- line ${i + 1} (len=${L.length}) ---`);
      report.push('  ' + L.slice(0, 1200));
    }
  }
}
const outPath = path.join(work, 'r2-dezstd-report.log');
fs.writeFileSync(outPath, report.join('\n') + '\n', 'utf8');
console.log(report.join('\n'));
console.log(`\n[wrote] ${outPath}`);
