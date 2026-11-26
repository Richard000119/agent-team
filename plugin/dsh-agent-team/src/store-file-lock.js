import {open, readFile, rm} from 'node:fs/promises'

// Cross-process serialization; never steal a live writer's lock based on age.
export async function withStoreFileLock(path, action) {
  const deadline = Date.now() + 20000
  while (true) {
    try {
      const handle = await open(path, 'wx')
      try {await handle.writeFile(JSON.stringify({pid: process.pid, at: Date.now()}))}
      finally {await handle.close()}
      break
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
      try {
        const holder = JSON.parse(await readFile(path, 'utf8'))
        if (Number.isInteger(holder.pid) && holder.pid > 0 && Date.now() - holder.at > 2000) {
          let dead = false
          try {process.kill(holder.pid, 0)} catch (probe) {dead = probe.code === 'ESRCH'}
          if (dead) {await rm(path, {force: true}); continue}
        }
      } catch { /* an incomplete/unknown lock is not evidence of a dead writer */ }
      if (Date.now() > deadline) throw Object.assign(Error('持久存储写入被占用'), {code: 'STORAGE_UNAVAILABLE', status: 503})
      await new Promise(resolve => setTimeout(resolve, 15))
    }
  }
  try {return await action()} finally {await rm(path, {force: true})}
}
