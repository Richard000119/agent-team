// Read-only ASAR evidence extraction; never imports or executes host modules.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const archive = path.join(process.env.LOCALAPPDATA, 'Programs/DSH Desktop/resources/app.asar');
const fd = fs.openSync(archive, 'r');
try {
  const lead = Buffer.alloc(16); fs.readSync(fd, lead, 0, 16, 0);
  const headerBytes = Buffer.alloc(lead.readUInt32LE(12));
  fs.readSync(fd, headerBytes, 0, headerBytes.length, 16);
  const tree = JSON.parse(headerBytes);
  const base = 8 + lead.readUInt32LE(4);
  const packages = ['dsh-api-session-controller','dsh-client-ui-session','dsh-tools','dsh-tool-subagent','dsh-agent-loop','dsh-api-gateway','dsh-agent','dsh-session','dsh-working-directory','dsh-client-connection','dsh-api-remote-access'];
  const records = [];
  visit(tree.files.node_modules.files['dsh-desktop-workbenches'], 'desktop-workbenches');
  function visit(node, rel) {
    if (node.files) { for (const [name, child] of Object.entries(node.files)) visit(child, `${rel}/${name}`); return; }
    if (!/\.(js|ts|json)$/.test(rel) || rel.endsWith('.map')) return;
    if (node.unpacked || node.link) return;
    const bytes = Buffer.alloc(node.size); fs.readSync(fd, bytes, 0, bytes.length, base + Number(node.offset));
    const dest = path.join(__dirname, 'host-source', rel);
    fs.mkdirSync(path.dirname(dest), {recursive:true}); fs.writeFileSync(dest, bytes);
    records.push({file:rel, size:node.size, sha256:crypto.createHash('sha256').update(bytes).digest('hex')});
  }
  for (const name of packages) visit(tree.files.node_modules.files['@deepseek-ai'].files[name], name);
  fs.writeFileSync(path.join(__dirname,'source-manifest.json'), JSON.stringify({archive, readOnlySource:true, extractedAt:new Date().toISOString(), files:records}, null, 2));
  console.log(`Read-only extracted ${records.length} evidence files`);
} finally { fs.closeSync(fd); }

