import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { closeSync, cpSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const temp = mkdtempSync(join(root, '.install-'))
// npm skips prepack for git dependencies, so installing from GitHub needs prepare.
assert.equal(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts.prepare, 'npm run build')
const project = join(temp, 'project')
const consumer = join(temp, 'consumer')

function run(cwd, ...args) {
  const output = join(temp, 'stdout')
  const fd = openSync(output, 'w')
  try {
    execFileSync(process.execPath, args, {
      cwd,
      env: { ...process.env, NODE_PATH: '', NODE_OPTIONS: '', npm_config_offline: 'true' },
      stdio: ['inherit', fd, 'inherit'],
    })
  } catch (error) {
    console.error(readFileSync(output, 'utf8'))
    throw error
  } finally {
    closeSync(fd)
  }
  return readFileSync(output, 'utf8')
}

try {
  // A previous build must not hide a missing pack lifecycle hook.
  mkdirSync(project)
  for (const file of ['package.json', 'tsconfig.json', 'src', 'README.md', 'LICENSE']) {
    cpSync(join(root, file), join(project, file), { recursive: true })
  }
  const npm = process.env.npm_execpath
  const [pack] = JSON.parse(run(project, npm, 'pack', '--json', '--silent'))
  assert.deepEqual(pack.files.map(file => file.path).sort(), [
    'LICENSE', 'README.md', 'dist/index.d.ts', 'dist/index.js', 'package.json',
  ])

  mkdirSync(consumer)
  writeFileSync(join(consumer, 'package.json'), '{"private":true}')
  run(consumer, npm, 'install', '--offline', '--no-audit', '--no-fund', join(project, pack.filename))

  const example = `
    import { ThreadsClient, ThreadsAuth } from '@mindthread/threads-api'
    const client = new ThreadsClient({ userId: 'offline', accessToken: 'placeholder' })
    if (typeof client.publish !== 'function' || typeof ThreadsAuth.exchangeCode !== 'function') {
      throw new Error('Missing SDK methods')
    }
  `
  writeFileSync(join(consumer, 'example.mjs'), example)
  writeFileSync(join(consumer, 'check.mjs'), `
    import assert from 'node:assert/strict'
    import path from 'node:path'
    import Module, { createRequire } from 'node:module'
    const modules = path.resolve('node_modules')
    // Keep the CommonJS SDK from finding development dependencies in parent folders.
    const searchPaths = Module._nodeModulePaths
    Module._nodeModulePaths = dir => searchPaths(dir).filter(
      dir => dir === modules || dir.startsWith(modules + path.sep)
    )
    const require = createRequire(import.meta.url)
    assert.equal(require.resolve('@mindthread/threads-api'),
      path.join(modules, '@mindthread/threads-api/dist/index.js'))
    const sdk = require('@mindthread/threads-api')
    const { ThreadsClient, ThreadsAuth } = await import('@mindthread/threads-api')
    assert.equal(ThreadsClient, sdk.ThreadsClient)
    assert.equal(ThreadsAuth, sdk.ThreadsAuth)
    await import('./example.mjs')
  `)
  run(consumer, '--no-global-search-paths', 'check.mjs')

  writeFileSync(join(consumer, 'example.mts'), example + `
    import type { ThreadsClientConfig } from '@mindthread/threads-api'
    const config: ThreadsClientConfig = { userId: 'offline', accessToken: 'placeholder' }
    new ThreadsClient(config)
  `)
  // Type-check every README example, so the docs cannot drift from the code.
  const blocks = [...readFileSync(join(root, 'README.md'), 'utf8').matchAll(/```(?:javascript|typescript)\r?\n([\s\S]*?)```/g)]
  assert.ok(blocks.length, 'README examples not found')
  const readme = blocks.map(([, code], i) => {
    const complete = /new ThreadsClient\(/.test(code)
    const name = `readme-${i}.mts`
    writeFileSync(join(consumer, name), complete ? code : `
      import type { ThreadsClient } from '@mindthread/threads-api'
      declare const client: ThreadsClient
      declare const code: string, APP_ID: string, APP_SECRET: string, REDIRECT_URI: string
      ${code}
    `)
    return name
  })

  writeFileSync(join(consumer, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { strict: true, module: 'NodeNext', target: 'ES2022', lib: ['ES2022', 'DOM'], types: [], noEmit: true },
    files: ['example.mts', ...readme],
  }))
  const files = run(consumer, join(root, 'node_modules/typescript/bin/tsc'), '--listFiles')
  assert.ok(files.split(/\r?\n/).includes(
    join(consumer, 'node_modules/@mindthread/threads-api/dist/index.d.ts').replaceAll('\\', '/')
  ))
  console.log('Verified tarball contents, offline installation, ESM, CommonJS, TypeScript and README examples.')
} finally {
  rmSync(temp, { recursive: true, force: true })
}
