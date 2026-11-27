// SESS-008 (round 2, test_engineer) — read-only zstd streaming decompress of A/B session transcripts.
// The .zstd file is a raw zstd frame stream that may contain MULTIPLE frames plus
// skippable frames; zstdDecompressSync() stops after the first frame, so we use the
// streaming API and concatenate every frame's output.
//
// Host session dirs are never written: input is the copy already inside qa\work\r2.
const zlib = require('node:zlib');
const fs = require('node:fs');
const path = require('node:path');

const work = process.argv[2];
if (!work) { console.error('usage: node r2_dezstd_stream.cjs <workDir>'); process.exit(2); }

const IDS = [
  'beac14bd-1c35-429d-a016-ce4f1f1b1360',
  '900979d8-92da-4f0f-bf47-02c322e421a1',
  '指挥通信',
  '你是否能够收到消息',
];

function decompressAll(buf) {
  const chunks = [];
  let total = 0;
  let frames = 0;
  const d = new zlib.createZstdDecompress();
  d.on('data', (c) => { chunks.push(c); total += c.length; frames++; });
  return new Promise((resolve, reject) => {
    d.on('end', () => resolve({ buf: Buffer.concat(chunks, total), total, chunks: frames }));
    d.on('error', reject);
    d.end(buf);
  });
}

(async () => {
  const report = [];
  for (const name of ['A', 'B']) {
    const src = path.join(work, `${name}-session.v4.jsonl.zstd`);
    if (!fs.existsSync(src)) { report.push(`MISSING ${src}`); continue; }
    const raw = fs.readFileSync(src);
    let res;
    try {
      res = await decompressAll(raw);
    } catch (e) {
      report.push(`=== ${name} === STREAM ERROR: ${e && e.message}`);
      continue;
    }
    const dest = path.join(work, `${name}-session.v4.jsonl`);
    fs.writeFileSync(dest, res.buf);
    const text = res.buf.toString('utf8');
    const lines = text.split('\n');
    report.push('');
    report.push(`=== ${name} ===`);
    report.push(`src             = ${src}`);
    report.push(`srcBytes        = ${raw.length}`);
    report.push(`decompressedBytes = ${res.total}`);
    report.push(`streamChunks    = ${res.chunks}`);
    report.push(`jsonlLines      = ${lines.length}`);
    for (const id of IDS) {
      report.push(`occurrences of "${id}": ${text.split(id).length - 1}`);
    }
    for (let i = 0; i < lines.length; i++) {
      const L = lines[i];
      if (IDS.some(id => L.includes(id))) {
        report.push(`  --- line ${i + 1} (len=${L.length}) ---`);
        report.push('  ' + L.slice(0, 1500));
      }
    }
  }
  const outPath = path.join(work, 'r2-dezstd-stream-report.log');
  fs.writeFileSync(outPath, report.join('\n') + '\n', 'utf8');
  console.log(report.join('\n'));
  console.log(`\n[wrote] ${outPath}`);
})();
