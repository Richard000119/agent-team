// SESS-008 (round 2, test_engineer) — multi-frame zstd decoder + message-id scan.
//
// The session.v4.jsonl.zstd file is a CONCATENATION of many independent zstd frames
// (one JSONL record per frame). Node's zstdDecompressSync() only returns the FIRST
// frame, so we decode frame-by-frame: find each frame magic (28 B5 2F FD), decompress
// it individually, and concatenate the results.
//
// Host session dirs are NEVER written; input is the copy inside qa\work\r2.
const zlib = require('node:zlib');
const fs = require('node:fs');
const path = require('node:path');

const work = process.argv[2];
if (!work) { console.error('usage: node r2_dezstd_frames.cjs <workDir>'); process.exit(2); }

const MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);
const IDS = [
  'beac14bd-1c35-429d-a016-ce4f1f1b1360',
  '900979d8-92da-4f0f-bf47-02c322e421a1',
  '指挥通信',
  '你是否能够收到消息',
];

function findMagicOffsets(buf) {
  const offs = [];
  let i = 0;
  while (i < buf.length) {
    const j = buf.indexOf(MAGIC, i);
    if (j < 0) break;
    offs.push(j);
    i = j + 1;
  }
  return offs;
}

function decompressOne(frame) {
  // try zstd frame; fall back to a streaming decompressor for long frames
  try {
    return zlib.zstdDecompressSync(frame);
  } catch (e) {
    const d = new zlib.createZstdDecompress();
    const chunks = [];
    d.on('data', c => chunks.push(c));
    return new Promise((resolve, reject) => {
      d.on('end', () => resolve(Buffer.concat(chunks)));
      d.on('error', reject);
      d.end(frame);
    });
  }
}

(async () => {
  const report = [];
  for (const name of ['A', 'B']) {
    const src = path.join(work, `${name}-session.v4.jsonl.zstd`);
    if (!fs.existsSync(src)) { report.push(`MISSING ${src}`); continue; }
    const buf = fs.readFileSync(src);
    const offs = findMagicOffsets(buf);
    const pieces = [];
    let decoded = 0, failed = 0, failedAt = [];
    for (let k = 0; k < offs.length; k++) {
      const start = offs[k];
      const end = k + 1 < offs.length ? offs[k + 1] : buf.length;
      const frame = buf.subarray(start, end);
      try {
        const out = await decompressOne(frame);
        pieces.push(out);
        decoded++;
      } catch (e) {
        failed++;
        if (failedAt.length < 5) failedAt.push({ offset: start, size: end - start, err: String(e && e.message) });
      }
    }
    const all = Buffer.concat(pieces);
    const dest = path.join(work, `${name}-session.v4.jsonl`);
    fs.writeFileSync(dest, all);
    const text = all.toString('utf8');
    const lines = text.split('\n').filter(l => l.trim().length);
    report.push('');
    report.push(`=== ${name} ===`);
    report.push(`src                = ${src}`);
    report.push(`srcBytes           = ${buf.length}`);
    report.push(`zstdFrameCount     = ${offs.length}`);
    report.push(`framesDecoded      = ${decoded}`);
    report.push(`framesFailed       = ${failed}`);
    if (failedAt.length) report.push(`firstFailures      = ${JSON.stringify(failedAt)}`);
    report.push(`decompressedBytes  = ${all.length}`);
    report.push(`jsonlRecords       = ${lines.length}`);
    for (const id of IDS) {
      report.push(`occurrences of "${id}": ${text.split(id).length - 1}`);
    }
    for (let i = 0; i < lines.length; i++) {
      const L = lines[i];
      if (IDS.some(id => L.includes(id))) {
        report.push(`  --- record ${i + 1} (len=${L.length}) ---`);
        report.push('  ' + L.slice(0, 2000));
      }
    }
  }
  const outPath = path.join(work, 'r2-dezstd-frames-report.log');
  fs.writeFileSync(outPath, report.join('\n') + '\n', 'utf8');
  console.log(report.join('\n'));
  console.log(`\n[wrote] ${outPath}`);
})();
