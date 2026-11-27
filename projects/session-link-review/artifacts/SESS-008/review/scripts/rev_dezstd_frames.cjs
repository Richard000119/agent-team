#!/usr/bin/env node
/**
 * rev_dezstd_frames.cjs -- SESS-008 独立复核方自写脚本
 *
 * 目标：独立多帧 zstd 解码 session.v4.jsonl.zstd。
 *
 * 关键点（与简报提示一致）：该文件是**多帧** zstd。
 * Node 24 内置 zlib 提供 `zlib.zstdDecompressSync`，但它对多帧输入只解出第一个 frame
 * （后续帧数据会残留/被忽略）。因此本脚本自行实现：
 *   1) 逐字节扫描 zstd 帧头，识别帧边界（Magic 0xFD2FB528 + Frame_Header_Descriptor）
 *   2) 对每一帧单独调用 zlib.zstdDecompressSync（该 API 对单帧是完整的）
 *   3) 按顺序拼接所有帧的输出
 * 4) 输出 JSONL 到 review\work\ 下
 *
 * 同时输出每帧的元数据（字节区间 / 解压后长度），用于证明"多帧"这一事实本身。
 *
 * 用法: node rev_dezstd_frames.cjs <in.zstd> <outDir> <tag>
 */
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const ZSTD_MAGIC = 0xFD2FB528;

// ---- 读取帧头，返回该帧的总长度（含 magic）或 null ----
function frameHeaderLength(buf, off) {
  if (off + 4 > buf.length) return null;
  const magic = buf.readUInt32LE(off);
  if (magic !== ZSTD_MAGIC) return null;
  if (off + 5 > buf.length) return null;
  const fhd = buf[off + 4];
  const fcsFlag = fhd >> 6;          // 0-3
  const singleSegment = (fhd >> 5) & 1;
  const checksumFlag = (fhd >> 2) & 1;
  const dictIdFlag = fhd & 3;

  let p = off + 5;
  if (!singleSegment) {
    // Window_Descriptor: 1 byte
    p += 1;
  }
  // Dictionary_ID
  const dictIdSize = [0, 1, 2, 4][dictIdFlag];
  p += dictIdSize;

  // Frame_Content_Size
  let fcsSize = 0;
  if (singleSegment) {
    fcsSize = 1;
  } else if (fcsFlag === 0) {
    fcsSize = (dictIdFlag === 0) ? 0 : 1;
  } else if (fcsFlag === 1) {
    fcsSize = 2;
  } else if (fcsFlag === 2) {
    fcsSize = 4;
  } else {
    fcsSize = 8;
  }
  p += fcsSize;

  // Content_Checksum (4 bytes) if present
  if (checksumFlag) p += 4;
  return p - off; // header length only (not full frame)
}

// ---- 从 off 处找出下一个帧起点（跳过 skippable frames）----
function scanFrames(buf) {
  const frames = [];
  let off = 0;
  while (off + 4 <= buf.length) {
    const magic = buf.readUInt32LE(off);
    if (magic === ZSTD_MAGIC) {
      const hdrLen = frameHeaderLength(buf, off);
      if (hdrLen === null) break;
      // 找到本帧结束：下一个 ZSTD_MAGIC 或 EOF。zstd 没有显式帧长，
      // 因此用 "下一个 magic 起点" 作为边界，末尾帧到 EOF。
      let next = buf.indexOf(Buffer.from([0x28, 0xB5, 0x2F, 0xFD]), off + 4);
      let end = (next === -1) ? buf.length : next;
      frames.push({ index: frames.length, offset: off, headerLen: hdrLen, end });
      off = end;
    } else {
      // skippable frame: magic 0x184D2A50-0x184D2A5F, 4-byte size follows
      if ((magic & 0xFFFFFFF0) === 0x184D2A50 && off + 8 <= buf.length) {
        const sz = buf.readUInt32LE(off + 4);
        frames.push({ index: frames.length, offset: off, skippable: true, size: sz, end: off + 8 + sz });
        off = off + 8 + sz;
        continue;
      }
      // 不是帧起点：跳过 1 字节继续找（防御性）
      off += 1;
    }
  }
  return frames;
}

function main() {
  const inPath = process.argv[2];
  const outDir = process.argv[3];
  const tag = process.argv[4] || 'x';
  if (!inPath || !outDir) {
    console.error('usage: node rev_dezstd_frames.cjs <in.zstd> <outDir> <tag>');
    process.exit(2);
  }
  fs.mkdirSync(outDir, { recursive: true });
  const buf = fs.readFileSync(inPath);

  const frames = scanFrames(buf);
  console.log('=== 独立多帧 zstd 解码 ===');
  console.log('input          :', inPath);
  console.log('input bytes    :', buf.length);
  console.log('input sha256   :', crypto.createHash('sha256').update(buf).digest('hex'));
  console.log('frames detected:', frames.length);

  // 单次 zstdDecompressSync 只能解出第一帧 —— 证明这一点（对照实验）
  let singleOut = null, singleErr = null;
  try {
    singleOut = zlib.zstdDecompressSync(buf);
  } catch (e) {
    singleErr = String(e && e.message || e);
  }
  console.log('--- 对照实验：单次 zlib.zstdDecompressSync ---');
  if (singleOut) {
    console.log('  单次解压输出字节:', singleOut.length);
    console.log('  单次解压 sha256 :', crypto.createHash('sha256').update(singleOut).digest('hex'));
  } else {
    console.log('  单次解压失败:', singleErr);
  }

  const chunks = [];
  const meta = [];
  let i = 0;
  for (const fr of frames) {
    if (fr.skippable) { meta.push({ index: i++, skippable: true, offset: fr.offset, bytes: fr.end - fr.offset }); continue; }
    const slice = buf.subarray(fr.offset, fr.end);
    let out;
    try {
      out = zlib.zstdDecompressSync(slice);
    } catch (e) {
      console.error(`  frame ${fr.index} @${fr.offset} 解压失败:`, e && e.message);
      out = Buffer.alloc(0);
    }
    chunks.push(out);
    meta.push({
      index: fr.index, offset: fr.offset, compressedBytes: fr.end - fr.offset,
      decompressedBytes: out.length,
      sha256: crypto.createHash('sha256').update(out).digest('hex'),
    });
    console.log(`  frame ${fr.index}: offset=${fr.offset} compressed=${fr.end - fr.offset} decompressed=${out.length}`);
  }
  const all = Buffer.concat(chunks);
  console.log('--- 汇总 ---');
  console.log('  frames decompressed :', meta.filter(m => !m.skippable).length);
  console.log('  total decompressed  :', all.length, 'bytes');
  console.log('  all sha256          :', crypto.createHash('sha256').update(all).digest('hex'));

  const outFile = path.join(outDir, `${tag}-session.v4.jsonl`);
  fs.writeFileSync(outFile, all);
  console.log('  jsonl written      :', outFile);

  fs.writeFileSync(path.join(outDir, `${tag}-frames.json`), JSON.stringify({
    input: inPath, inputBytes: buf.length,
    inputSha256: crypto.createHash('sha256').update(buf).digest('hex'),
    frameCount: frames.length,
    singlePassOutputBytes: singleOut ? singleOut.length : null,
    singlePassError: singleErr,
    frames: meta,
    totalDecompressedBytes: all.length,
    allSha256: crypto.createHash('sha256').update(all).digest('hex'),
    jsonlPath: outFile,
    generatedAtLocal: new Date().toISOString(),
    script: 'rev_dezstd_frames.cjs (independent reviewer rewrite)',
  }, null, 2));
}

main();
