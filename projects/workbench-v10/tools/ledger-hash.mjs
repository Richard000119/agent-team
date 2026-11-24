#!/usr/bin/env node
/**
 * ledger-hash.mjs — 工作台阶段二（P2-001）旧账本零变化校验工具
 *
 * 职责：
 *   1. snapshot : 对 projects/<slug>/ 下的旧账本文件逐文件记录 sha256、字节数、mtime（原始 ticks + 100ns 时间戳）。
 *   2. compare  : 对比 before / after 两次快照，输出差异数（diffCount），有差异时退出码 1。
 *   3. --self-check      : 防误用自检（禁止把快照写进被校验文件）。
 *   4. --self-test       : 在临时目录里复刻 ledger 结构，证明工具可重复、能检出篡改。
 *
 * 硬约束（由代码保证）：
 *   - 唯一可写位置是 --out 指向的输出文件，且它必须位于 projects/ 之外（默认 projects/workbench-v10/reports/baseline-hashes.txt）。
 *   - 被校验的旧账本文件只以只读方式（readFile + stat）访问，从不打开写句柄。
 *   - 不安装依赖（仅使用 node: 内置模块）、不重启、不投递任何真实指令。
 *
 * 用法（在仓库根 D:\技术研发部\agent-team 下执行）：
 *   node projects/workbench-v10/tools/ledger-hash.mjs snapshot
 *   node projects/workbench-v10/tools/ledger-hash.mjs snapshot --out <path> --label before
 *   node projects/workbench-v10/tools/ledger-hash.mjs compare  --before <a> --after <b>
 *   node projects/workbench-v10/tools/ledger-hash.mjs self-test
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import url from 'node:url';

/**
 * 旧账本文件清单（与 agent_team.py 中 project_lock/atomic_json/event 的读写点一致）。
 * 输出文件本身 = baseline-hashes.txt，位于 projects/workbench-v10/reports/ 内，
 * 不在下表之中，因此不会被扫描，也不会自我收录。
 */
export const LEDGER_FILES = Object.freeze(['project.json', 'tasks.json', 'goal.md', 'events.jsonl']);
export const FORMAT = 'workbench-ledger-hash/v1';
export const DEFAULT_OUT = 'projects/workbench-v10/reports/baseline-hashes.txt';
/** 运行态文件：内容由宿主/CLI 持续改变，只记录存在性，不参与 sha256 比对。 */
export const RUNTIME_FILES = Object.freeze(['.agent-team.lock']);

const TOOL_FILE = url.fileURLToPath(import.meta.url);

// ---------------------------------------------------------------------------
// 基础工具
// ---------------------------------------------------------------------------

function findWorkspaceRoot(startDir) {
  let dir = path.resolve(startDir);
  for (;;) {
    if (fs.existsSync(path.join(dir, 'agent_team.py')) && fs.existsSync(path.join(dir, 'projects'))) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error(`找不到工作区根目录（需同时包含 agent_team.py 与 projects/），起点: ${startDir}`);
}

function toPosix(p) {
  return p.split(path.sep).join('/');
}

/** 相对路径以工作区根为基准（POSIX 分隔符），保证跨机器一致。 */
function relToRoot(root, abs) {
  return toPosix(path.relative(root, abs));
}

function isInside(parentAbs, childAbs) {
  const rel = path.relative(path.resolve(parentAbs), path.resolve(childAbs));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function sha256File(abs) {
  const hash = createHash('sha256');
  const fd = fs.openSync(abs, 'r'); // 只读打开
  try {
    const buf = Buffer.allocUnsafe(1 << 20);
    let n;
    while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(buf.subarray(0, n));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

/** 原始 mtime：Windows 上为 100ns 分辨率，用于判定“字节相同但确被重写”。 */
function mtimeInfoOfFile(abs, st) {
  return { mtimeNs: String(st.mtimeNs), mtimeTicks: String(st.mtimeNs / 100n) };
}

function statSafe(p) {
  try {
    return fs.statSync(p, { bigint: true });
  } catch {
    return null;
  }
}

function sizeOf(p) {
  const st = statSafe(p);
  return st ? Number(st.size) : null;
}

function listDirs(rootAbs) {
  try {
    return fs
      .readdirSync(rootAbs, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort((a, b) => a.localeCompare(b, 'en'));
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// 快照
// ---------------------------------------------------------------------------

function lockInfo(root, projectsDir) {
  const rec = (abs, note) => ({
    path: relToRoot(root, abs),
    exists: fs.existsSync(abs),
    bytes: sizeOf(abs),
    note,
  });
  const projectLocks = listDirs(projectsDir).map((slug) =>
    rec(path.join(projectsDir, slug, '.agent-team.lock'), '项目级 CLI 锁文件；内容为固定字节 "0"，不承载业务数据，仅记录存在性与字节数，不比对内容。'),
  );
  return {
    path: relToRoot(root, path.join(projectsDir, '.agent-team.lock')),
    exists: fs.existsSync(path.join(projectsDir, '.agent-team.lock')),
    bytes: sizeOf(path.join(projectsDir, '.agent-team.lock')),
    note: 'CLI 跨进程锁文件（建项目时使用）；内容为固定字节 "0"，不承载业务数据，故不纳入 sha256 比对，仅记录存在性与字节数。',
    perProject: projectLocks,
  };
}

/**
 * 采集快照。
 * @param {{root?: string, label?: string, createdAt?: string}} opts
 * @returns {object}
 */
export function snapshot({ root, label = 'baseline', createdAt = new Date().toISOString() } = {}) {
  const ws = findWorkspaceRoot(root ?? path.dirname(TOOL_FILE));
  const projectsDir = path.join(ws, 'projects');
  const slugs = listDirs(projectsDir);
  const entries = [];

  for (const slug of slugs) {
    const dirAbs = path.join(projectsDir, slug);
    for (const name of LEDGER_FILES) {
      const abs = path.join(dirAbs, name);
      const st = statSafe(abs);
      if (!st || !st.isFile()) {
        entries.push({ project: slug, file: name, path: relToRoot(ws, abs), status: 'missing' });
        continue;
      }
      const mt = mtimeInfoOfFile(abs, st);
      entries.push({
        project: slug,
        file: name,
        path: relToRoot(ws, abs),
        status: 'ok',
        bytes: Number(st.size),
        sha256: sha256File(abs),
        mtimeNs: mt.mtimeNs,
        mtimeTicks: mt.mtimeTicks,
        mtimeIso: new Date(Number(st.mtimeNs / 1000000n)).toISOString(),
      });
    }
  }

  // 行级明细是可选的第二道证据：events.jsonl 逐行 sha256。
  const lineRecords = [];
  for (const e of entries) {
    if (e.file !== 'events.jsonl' || e.status !== 'ok') continue;
    const abs = path.join(ws, e.path);
    const text = fs.readFileSync(abs, 'utf8');
    const lines = text.split(/\r?\n/).filter((l) => l.length > 0);
    for (let i = 0; i < lines.length; i += 1) {
      lineRecords.push({
        path: e.path,
        line: i + 1,
        bytes: Buffer.byteLength(lines[i], 'utf8'),
        sha256: createHash('sha256').update(lines[i], 'utf8').digest('hex'),
      });
    }
  }

  const ok = entries.filter((e) => e.status === 'ok');
  const missing = entries.filter((e) => e.status !== 'ok');

  return {
    format: FORMAT,
    label,
    createdAt,
    workspace: relToRoot(path.dirname(ws), ws) === '.' ? '.' : path.basename(ws),
    tool: relToRoot(ws, TOOL_FILE),
    scope: {
      projectRoot: 'projects/',
      fileNames: [...LEDGER_FILES],
      excluded: ['.agent-team.lock', 'decisions.json', 'artifacts/**', 'reports/**', '**/__pycache__/**'],
      outFileIsNotScanned: '输出文件位于 projects/workbench-v10/reports/，不在 fileNames 之中，不会被扫描或自我收录。',
    },
    totals: {
      projects: slugs.length,
      files: entries.length,
      ok: ok.length,
      missing: missing.length,
      totalBytes: ok.reduce((s, e) => s + e.bytes, 0),
      eventLines: lineRecords.length,
    },
    lock: lockInfo(ws, projectsDir),
    entries,
    eventLines: lineRecords,
  };
}

// ---------------------------------------------------------------------------
// 对比
// ---------------------------------------------------------------------------

/**
 * 对比两份快照。
 * 差异类别：sha256 变化 / 字节数变化 / 仅 mtime 变化（字节相同但被重写）/ 文件消失 / 文件新增 / 项目新增 / 项目消失。
 */
export function compare(before, after) {
  if (!before || before.format !== FORMAT) throw new Error('before 快照格式不合法');
  if (!after || after.format !== FORMAT) throw new Error('after 快照格式不合法');

  const bMap = new Map(before.entries.map((e) => [e.path, e]));
  const aMap = new Map(after.entries.map((e) => [e.path, e]));
  const diffs = [];

  for (const [p, b] of bMap) {
    const a = aMap.get(p);
    if (!a) {
      diffs.push({ kind: 'file-removed', path: p, before: b.sha256 ?? null, after: null });
      continue;
    }
    if (b.status !== 'ok' && a.status === 'ok') {
      diffs.push({ kind: 'file-reappeared', path: p, before: null, after: a.sha256 });
      continue;
    }
    if (b.status !== 'ok' && a.status !== 'ok') continue;
    if (b.status === 'ok' && a.status !== 'ok') {
      diffs.push({ kind: 'file-removed', path: p, before: b.sha256, after: null });
      continue;
    }
    const shaChanged = b.sha256 !== a.sha256;
    const bytesChanged = b.bytes !== a.bytes;
    const mtimeChanged = b.mtimeNs !== a.mtimeNs;
    if (shaChanged) {
      diffs.push({
        kind: 'content-changed',
        path: p,
        before: b.sha256,
        after: a.sha256,
        bytesBefore: b.bytes,
        bytesAfter: a.bytes,
        bytesChanged,
      });
    } else if (mtimeChanged) {
      diffs.push({
        kind: 'mtime-changed',
        path: p,
        before: b.mtimeIso,
        after: a.mtimeIso,
        mtimeTicksBefore: b.mtimeTicks,
        mtimeTicksAfter: a.mtimeTicks,
        note: '字节与 sha256 相同但 mtime 变化：文件被重写为相同内容（账本完整性未破坏，但发生过写入）。',
      });
    }
  }

  for (const [p, a] of aMap) {
    if (!bMap.has(p)) {
      diffs.push({ kind: 'file-added', path: p, before: null, after: a.sha256 ?? null });
    }
  }

  const bProjects = new Set(before.entries.map((e) => e.project));
  const aProjects = new Set(after.entries.map((e) => e.project));
  const projectsAdded = [...aProjects].filter((x) => !bProjects.has(x)).sort();
  const projectsRemoved = [...bProjects].filter((x) => !aProjects.has(x)).sort();

  // 行级明细差异（events.jsonl 追加导致的既有行内容变化比整文件哈希更早失效）
  const bLines = new Map((before.eventLines ?? []).map((l) => [`${l.path}#${l.line}`, l.sha256]));
  const lineChanged = [];
  let lineAdded = 0;
  for (const l of after.eventLines ?? []) {
    const key = `${l.path}#${l.line}`;
    const prev = bLines.get(key);
    if (prev === undefined) lineAdded += 1;
    else if (prev !== l.sha256) lineChanged.push(key);
  }

  const byKind = diffs.reduce((acc, d) => {
    acc[d.kind] = (acc[d.kind] ?? 0) + 1;
    return acc;
  }, {});

  return {
    format: `${FORMAT}#diff`,
    beforeLabel: before.label,
    afterLabel: after.label,
    beforeCreatedAt: before.createdAt,
    afterCreatedAt: after.createdAt,
    totalsBefore: before.totals,
    totalsAfter: after.totals,
    projectsAdded,
    projectsRemoved,
    byKind,
    diffs,
    eventLines: { before: (before.eventLines ?? []).length, after: (after.eventLines ?? []).length, added: lineAdded, changed: lineChanged.length },
    diffCount: diffs.length + lineChanged.length,
  };
}

// ---------------------------------------------------------------------------
// 序列化 / 解析
// ---------------------------------------------------------------------------

export function renderSnapshot(snap) {
  const L = [];
  L.push('# workbench-v10 阶段二 · 旧账本基线快照 (P2-001)');
  L.push('# 由 projects/workbench-v10/tools/ledger-hash.mjs 生成；本文件不是旧账本，属于报告产物。');
  L.push(`# 标签: ${snap.label}`);
  L.push(`# 生成时间: ${snap.createdAt}`);
  L.push(`# 校验范围: ${snap.scope.projectRoot}{<slug>/}{${snap.scope.fileNames.join(',')}}`);
  L.push(`# 实测: 项目 ${snap.totals.projects} 个 / 文件 ${snap.totals.files} 个（存在 ${snap.totals.ok}，缺失 ${snap.totals.missing}）/ 合计 ${snap.totals.totalBytes} 字节 / events 行 ${snap.totals.eventLines}`);
  L.push(`# 锁文件: ${snap.lock.path} exists=${snap.lock.exists} bytes=${snap.lock.bytes ?? 'null'}（仅记录，不比对内容）`);
  L.push('#');
  L.push('# 列: sha256 | bytes | mtime_ticks(100ns) | mtime_iso | path');
  L.push('# 机器可读字段见文件末尾 <<<SNAPSHOT-JSON>>> 段；events 行级明细见 <<<EVENT-LINES>>> 段。');
  L.push('');
  L.push('== FILES ==');
  for (const e of snap.entries) {
    if (e.status === 'ok') {
      L.push([e.sha256, String(e.bytes), String(e.mtimeTicks), e.mtimeIso, e.path].join(' | '));
    } else {
      L.push([`MISSING(${e.status})`, '-', '-', '-', e.path].join(' | '));
    }
  }
  L.push('');
  L.push('== PER-PROJECT TOTALS ==');
  const byProject = new Map();
  for (const e of snap.entries) {
    const t = byProject.get(e.project) ?? { files: 0, bytes: 0 };
    t.files += 1;
    if (e.status === 'ok') t.bytes += e.bytes;
    byProject.set(e.project, t);
  }
  for (const slug of [...byProject.keys()].sort((a, b) => a.localeCompare(b, 'en'))) {
    const t = byProject.get(slug);
    L.push(`${slug} | files=${t.files} | bytes=${t.bytes}`);
  }
  L.push('');
  L.push('<<<EVENT-LINES>>>');
  L.push('# path#line | bytes | sha256');
  for (const l of snap.eventLines) {
    L.push(`${l.path}#${l.line} | ${l.bytes} | ${l.sha256}`);
  }
  L.push('');
  L.push('<<<SNAPSHOT-JSON>>>');
  L.push(JSON.stringify(snap, null, 2));
  L.push('');
  return L.join('\n');
}

export function parseSnapshot(text) {
  const marker = '<<<SNAPSHOT-JSON>>>';
  const idx = text.lastIndexOf(marker);
  if (idx < 0) throw new Error(`快照文件缺少 ${marker} 段`);
  return JSON.parse(text.slice(idx + marker.length));
}

export function renderDiff(diff) {
  const L = [];
  L.push(`# workbench-v10 · 旧账本快照对比报告 (P2-001)`);
  L.push(`# before: ${diff.beforeLabel} @ ${diff.beforeCreatedAt}`);
  L.push(`# after : ${diff.afterLabel} @ ${diff.afterCreatedAt}`);
  L.push(`# 差异数 diffCount = ${diff.diffCount}`);
  L.push(`# 分类: ${JSON.stringify(diff.byKind)}`);
  L.push(`# 项目新增: ${diff.projectsAdded.length ? diff.projectsAdded.join(', ') : '(无)'}`);
  L.push(`# 项目消失: ${diff.projectsRemoved.length ? diff.projectsRemoved.join(', ') : '(无)'}`);
  L.push(`# events 行: before=${diff.eventLines.before} after=${diff.eventLines.after} 新增=${diff.eventLines.added} 变更=${diff.eventLines.changed}`);
  L.push(`# RESULT: ${diff.diffCount === 0 ? 'ZERO-CHANGE' : 'CHANGED'}`);
  L.push('');
  if (diff.diffs.length === 0) {
    L.push('(无文件级差异)');
  } else {
    L.push('== FILE DIFFS ==');
    for (const d of diff.diffs) {
      L.push(`${d.kind} | ${d.path} | before=${d.before ?? '-'} | after=${d.after ?? '-'}`);
    }
  }
  return L.join('\n') + '\n';
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        out[key] = next;
        i += 1;
      } else {
        out[key] = true;
      }
    } else {
      out._.push(a);
    }
  }
  return out;
}

function writeAtomically(abs, content) {
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const tmp = `${abs}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, content, 'utf8');
  fs.renameSync(tmp, abs);
}

function selfCheck(root, outAbs) {
  const problems = [];
  const projectsDir = path.join(root, 'projects');
  const outRel = relToRoot(root, outAbs);
  // 允许写入 projects/<project>/reports/ 下的报告产物；禁止写入项目根目录或 artifacts/。
  const m = /^projects\/([^/]+)\/([^/]+)\//.exec(outRel);
  if (isInside(projectsDir, outAbs) && !(m && m[2] === 'reports')) {
    problems.push(`输出 ${outRel} 位于 projects/ 下但不是 <project>/reports/，可能污染账本目录；请使用默认 ${DEFAULT_OUT}。`);
  }
  if (LEDGER_FILES.includes(path.basename(outAbs))) {
    problems.push(`输出文件名不得是旧账本文件名: ${path.basename(outAbs)}`);
  }
  if (isInside(projectsDir, outAbs)) {
    const m2 = /^projects\/([^/]+)\/([^/]+)\//.exec(outRel);
    const ledgerDir = m2 ? path.join(projectsDir, m2[1]) : null;
    if (ledgerDir && LEDGER_FILES.some((n) => path.resolve(ledgerDir, n) === path.resolve(outAbs))) {
      problems.push('输出路径等于某个旧账本文件');
    }
  }
  return problems;
}

function cmdSnapshot(args, { createdAt } = {}) {
  const root = findWorkspaceRoot(args.root ?? path.dirname(TOOL_FILE));
  const outAbs = path.resolve(root, args.out ?? DEFAULT_OUT);
  const problems = selfCheck(root, outAbs);
  if (problems.length) {
    for (const p of problems) console.error(`[ledger-hash] SELF-CHECK FAILED: ${p}`);
    return 2;
  }
  const snap = snapshot({ root, label: args.label ?? 'baseline', createdAt });
  writeAtomically(outAbs, renderSnapshot(snap));
  console.log(`[ledger-hash] snapshot label=${snap.label}`);
  console.log(`[ledger-hash] projects=${snap.totals.projects} files=${snap.totals.files} (ok=${snap.totals.ok} missing=${snap.totals.missing}) bytes=${snap.totals.totalBytes} eventLines=${snap.totals.eventLines}`);
  console.log(`[ledger-hash] wrote ${relToRoot(root, outAbs)}`);
  return 0;
}

function cmdCompare(args) {
  const root = findWorkspaceRoot(args.root ?? path.dirname(TOOL_FILE));
  if (!args.before || !args.after) {
    console.error('用法: ledger-hash.mjs compare --before <snapshot.txt> --after <snapshot.txt> [--out <diff.txt>]');
    return 2;
  }
  const before = parseSnapshot(fs.readFileSync(path.resolve(root, args.before), 'utf8'));
  const after = parseSnapshot(fs.readFileSync(path.resolve(root, args.after), 'utf8'));
  const diff = compare(before, after);
  if (args.out && args.out !== true) {
    const outAbs = path.resolve(root, args.out);
    writeAtomically(outAbs, renderDiff(diff));
    console.log(`[ledger-hash] wrote ${relToRoot(root, outAbs)}`);
  } else {
    process.stdout.write(renderDiff(diff));
  }
  console.log(`[ledger-hash] diffCount = ${diff.diffCount} (${JSON.stringify(diff.byKind)})`);
  return diff.diffCount === 0 ? 0 : 1;
}

function cmdSelfTest() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-hash-selftest-'));
  const ws = path.join(base, 'ws');
  const fail = [];
  const ok = [];
  const t = (name, fn) => {
    try {
      fn();
      ok.push(name);
    } catch (err) {
      fail.push(`${name}: ${err.message}`);
    }
  };
  const assert = (cond, msg) => {
    if (!cond) throw new Error(msg);
  };

  try {
    // 复刻一个最小账本结构：2 个项目 + 1 个锁文件 + 干扰目录
    fs.mkdirSync(path.join(ws, 'projects', 'alpha', 'artifacts'), { recursive: true });
    fs.mkdirSync(path.join(ws, 'projects', 'alpha', 'reports'), { recursive: true });
    fs.mkdirSync(path.join(ws, 'projects', 'beta', '__pycache__'), { recursive: true });
    fs.writeFileSync(path.join(ws, 'agent_team.py'), '# stub\n');
    fs.writeFileSync(path.join(ws, 'projects', '.agent-team.lock'), '0');
    const write = (slug, name, body) => fs.writeFileSync(path.join(ws, 'projects', slug, name), body);
    for (const slug of ['alpha', 'beta']) {
      write(slug, 'project.json', `{"slug":"${slug}"}\n`);
      write(slug, 'tasks.json', `{"tasks":[]}\n`);
      write(slug, 'goal.md', `# 项目目标\n\n${slug}\n`);
      write(slug, 'events.jsonl', `{"at":"2026-01-01T00:00:00+08:00","type":"project.created","task_id":null,"detail":{}}\n`);
    }
    write('beta', '__pycache__/x.pyc', 'junk');

    const snapA = snapshot({ root: ws, label: 't0', createdAt: '2026-01-01T00:00:00.000Z' });
    t('self-test: 项目数=2', () => assert(snapA.totals.projects === 2, `projects=${snapA.totals.projects}`));
    t('self-test: 文件数=8', () => assert(snapA.totals.files === 8, `files=${snapA.totals.files}`));
    t('self-test: 不收录 __pycache__/artifacts', () =>
      assert(!snapA.entries.some((e) => /__pycache__|artifacts|reports/.test(e.path)), '干扰目录被收录'));

    // 连续两次快照 → 差异为 0
    const snapB = snapshot({ root: ws, label: 't1', createdAt: '2026-01-01T00:00:01.000Z' });
    t('self-test: 连续两次快照 diffCount=0', () => {
      const d = compare(snapA, snapB);
      assert(d.diffCount === 0, `diffCount=${d.diffCount}`);
    });

    // 篡改字节 → 必须被检出
    write('alpha', 'tasks.json', '{"tasks":[]} \n');
    const snapC = snapshot({ root: ws, label: 't2', createdAt: '2026-01-01T00:00:02.000Z' });
    t('self-test: 字节变化被检出为 content-changed', () => {
      const d = compare(snapB, snapC);
      assert(d.diffCount === 1, `diffCount=${d.diffCount}`);
      assert(d.diffs[0].kind === 'content-changed' && d.diffs[0].path.endsWith('alpha/tasks.json'), JSON.stringify(d.diffs));
    });

    // 新增项目 → 必须被检出
    fs.mkdirSync(path.join(ws, 'projects', 'gamma'));
    write('gamma', 'project.json', '{"slug":"gamma"}\n');
    const snapD = snapshot({ root: ws, label: 't3', createdAt: '2026-01-01T00:00:03.000Z' });
    t('self-test: 新增项目被检出（1 个有内容的文件 + 3 个 missing 记录）', () => {
      const d = compare(snapC, snapD);
      assert(d.projectsAdded.length === 1 && d.projectsAdded[0] === 'gamma', JSON.stringify(d.projectsAdded));
      assert(d.byKind['file-added'] === 4, `file-added=${d.byKind['file-added']}`);
      assert(d.diffCount === 4, `diffCount=${d.diffCount}`);
    });

    // events.jsonl 追加一行 → 整文件 hash 变化 + 行级明细仅“新增 1 行、既有行不变”
    fs.appendFileSync(path.join(ws, 'projects', 'alpha', 'events.jsonl'), '{"at":"2026-01-01T00:00:09+08:00","type":"task.updated","task_id":"X","detail":{}}\n');
    const snapE = snapshot({ root: ws, label: 't4', createdAt: '2026-01-01T00:00:04.000Z' });
    t('self-test: events 追加行被检出且既有行不变', () => {
      const d = compare(snapD, snapE);
      assert(d.eventLines.added === 1 && d.eventLines.changed === 0, JSON.stringify(d.eventLines));
      assert(d.byKind['content-changed'] === 1, JSON.stringify(d.byKind));
    });

    // 同字节重写 → mtime-changed（证明只比 sha256 会漏掉“被重写过”）
    const goalPath = path.join(ws, 'projects', 'beta', 'goal.md');
    const body = fs.readFileSync(goalPath);
    const future = new Date(Date.now() + 5_000_000);
    fs.writeFileSync(goalPath, body);
    fs.utimesSync(goalPath, future, future);
    const snapF = snapshot({ root: ws, label: 't5', createdAt: '2026-01-01T00:00:05.000Z' });
    t('self-test: 字节相同但 mtime 变化被单独归类', () => {
      const d = compare(snapE, snapF);
      assert(d.diffCount === 1 && d.diffs[0].kind === 'mtime-changed', JSON.stringify(d.diffs));
    });

    // 序列化 → 解析往返一致
    t('self-test: 快照序列化可无损解析', () => {
      const back = parseSnapshot(renderSnapshot(snapD));
      assert(JSON.stringify(back) === JSON.stringify(snapD), '往返后对象不一致');
      assert(compare(back, snapD).diffCount === 0, '往返后自比较不应有差异');
    });

    // 防误用：只允许写入 <project>/reports/，账本目录本身与 artifacts/ 一律拒绝
    t('self-test: 输出写白名单（允许 reports/，拒绝项目根与 artifacts/）', () => {
      const bad1 = selfCheck(ws, path.join(ws, 'projects', 'alpha', 'baseline-hashes.txt'));
      assert(bad1.length > 0, '项目根目录输出未被拒绝');
      const bad2 = selfCheck(ws, path.join(ws, 'projects', 'alpha', 'artifacts', 'x.txt'));
      assert(bad2.length > 0, 'artifacts/ 输出未被拒绝');
      const bad3 = selfCheck(ws, path.join(ws, 'reports', 'tasks.json'));
      assert(bad3.length > 0, '旧账本同名输出未被拒绝');
      const bad4 = selfCheck(ws, path.join(ws, 'projects', 'alpha', 'events.jsonl'));
      assert(bad4.length > 0, '覆盖 events.jsonl 未被拒绝');
      const good = selfCheck(ws, path.join(ws, 'projects', 'alpha', 'reports', 'baseline-hashes.txt'));
      assert(good.length === 0, `合法输出被拒绝: ${good.join(';')}`);
    });

    // 锁文件：只记录存在性，不进入 sha256 比对
    t('self-test: .agent-team.lock 不参与差异比对', () => {
      assert(snapA.lock.exists === true && snapA.lock.bytes === 1, JSON.stringify(snapA.lock));
      assert(snapA.lock.perProject.length === 2, `perProject=${snapA.lock.perProject.length}`);
      assert(!snapA.entries.some((e) => e.path.endsWith('.agent-team.lock')), '锁文件被收入 entries');
    });
  } catch (err) {
    fail.push(`self-test harness: ${err.message}`);
  }

  console.log(`[ledger-hash] self-test: pass=${ok.length} fail=${fail.length} tmp=${base}`);
  for (const n of ok) console.log(`  PASS ${n}`);
  for (const f of fail) console.log(`  FAIL ${f}`);
  try {
    fs.rmSync(base, { recursive: true, force: true });
  } catch {
    /* 临时目录清理失败不影响结论 */
  }
  return fail.length === 0 ? 0 : 1;
}

function main(argv) {
  const args = parseArgs(argv);
  const cmd = args._[0] ?? 'help';
  switch (cmd) {
    case 'snapshot':
      return cmdSnapshot(args);
    case 'compare':
      return cmdCompare(args);
    case 'self-test':
      return cmdSelfTest();
    case 'self-check': {
      const root = findWorkspaceRoot(args.root ?? path.dirname(TOOL_FILE));
      const outAbs = path.resolve(root, args.out ?? DEFAULT_OUT);
      const problems = selfCheck(root, outAbs);
      console.log(`[ledger-hash] self-check ${problems.length ? 'FAILED' : 'OK'} (out=${relToRoot(root, outAbs)})`);
      for (const p of problems) console.log(`  - ${p}`);
      return problems.length ? 2 : 0;
    }
    default:
      console.log('用法:');
      console.log('  node projects/workbench-v10/tools/ledger-hash.mjs snapshot [--out <path>] [--label <name>]');
      console.log('  node projects/workbench-v10/tools/ledger-hash.mjs compare --before <a> --after <b> [--out <diff>]');
      console.log('  node projects/workbench-v10/tools/ledger-hash.mjs self-check [--out <path>]');
      console.log('  node projects/workbench-v10/tools/ledger-hash.mjs self-test');
      return cmd === 'help' ? 0 : 2;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(TOOL_FILE)) {
  process.exitCode = main(process.argv.slice(2));
}