// 只读探针：列出宿主认识的工作区，供现场验收挑三目标。
import { hostClient } from '../gui-api-probe.mjs'

const base = process.argv[2] ?? process.env.DSH_WEB_URL ?? 'http://127.0.0.1:63364'
const client = hostClient(base)
const overview = await client.call('/api/agent-team', { method: 'POST', body: JSON.stringify({ action: 'overview' }) })
const json = overview.json ?? {}
const projects = json.projects ?? json.data?.projects ?? []
console.log(`status=${overview.status} projects=${projects.length}`)
for (const row of projects) {
  console.log(`  ${row.workspaceId}  ${row.displayName ?? row.name ?? ''}  ${row.path ?? ''}`)
}
const sessions = await client.call('/api/agent-team', { method: 'POST', body: JSON.stringify({ action: 'sessions' }) })
console.log(`sessions status=${sessions.status} keys=${Object.keys(sessions.json ?? {}).join(',')}`)
