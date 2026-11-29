// 按操作者裁定：本机没有真实的总指挥会话，就不要保留这条绑定——
// 它会从作者宿主机沿用过来，看起来像“已设置全局指挥官”，实际是一个 1 字节的空壳会话。
// 只用公开动作 session-root-unbind 解除绑定，不直接改库。
const base = process.argv[2] ?? process.env.DSH_WEB_URL ?? 'http://127.0.0.1:58521'
const { hostClient } = await import('./../gui-api-probe.mjs')
const client = hostClient(base)

const body = {
  contractVersion: 1,
  action: 'session-root-unbind',
  operationId: 'unbind-phantom-overall-20261129',
  workspaceId: '95fc8c0e-60ab-4edc-8b66-ac265ac27e9a',
  slot: 'overall-commander',
  sessionId: 'session-820b5059-7e97-44ec-8200-a2a5be2919e3',
  bindingId: 'b2640a36-ee94-40bc-8ed8-23e2c819702e',
  expectedRevision: 1,
}

const response = await client.call('/api/agent-team', { method: 'POST', body: JSON.stringify(body) })
console.log('unbind status', response.status)
console.log(JSON.stringify(response.json?.data ?? response.json, null, 2).slice(0, 900))

const status = await client.call('/api/agent-team', {
  method: 'POST',
  body: JSON.stringify({ action: 'collab-status', workspaceId: '92ab26c6-5281-4d56-9cb8-3247acdde1db' }),
})
const rows = status.json?.rows ?? []
console.log('collab-status', status.status, 'rows', rows.length)
for (const row of rows) {
  console.log(JSON.stringify({ id: row.workspaceId?.slice(0, 8), title: row.title, overall: row.overallCommander, station: row.station, project: row.projectCommander?.sessionId ?? null }))
}
