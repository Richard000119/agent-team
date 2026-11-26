// No plugin imports or persistent handles: isolate target-before-link deletion.
import { mkdtemp, mkdir, writeFile, symlink, unlink, readdir, lstat, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

console.log(process.execPath, process.version)
for (const targetFirst of [true, false]) {
  const root = await mkdtemp(join(tmpdir(), 'sess001-node-probe-'))
  const folder = join(root, 'artifacts')
  const target = join(root, 'outside.txt')
  const link = join(folder, 'escape.txt')
  await mkdir(folder)
  await writeFile(target, 'secret')
  await symlink(target, link, 'file')
  console.log({ targetFirst, before: await readdir(folder), isSymbolicLink: (await lstat(link)).isSymbolicLink() })
  if (targetFirst) {
    await unlink(target)
    console.log('after target unlink entries', await readdir(folder))
    try { console.log('lstat', await lstat(link)) } catch (error) { console.log('lstat error', error.code) }
  } else {
    await unlink(link)
  }
  try {
    await rm(root, { recursive: true, force: true })
    console.log('recursive rm OK')
  } catch (error) {
    console.log('recursive rm FAILED', error.code, error.path)
    await writeFile(target, 'restored')
    await unlink(link)
    await rm(root, { recursive: true, force: true })
    console.log('restore target + explicit link unlink + recursive rm OK')
  }
}
