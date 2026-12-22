const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { test } = require('node:test')
const ts = require('typescript')

const root = resolve(__dirname, '..')

test('declares the promise that a request returns', () => {
  const consumer = join(__dirname, 'consumer.ts')
  const options = {
    strict: true,
    noEmit: true,
    target: ts.ScriptTarget.ES2020,
    module: ts.ModuleKind.CommonJS,
    types: ['node'],
  }
  const host = ts.createCompilerHost(options)
  const { getSourceFile, fileExists } = host
  const source = `
    import { ApiMoney } from '../dist'
    declare const client: ApiMoney
    const promise: Promise<unknown> = client.request('GET', '/accounts')
    client.request('GET', '/accounts').then((accounts) => accounts.length, (error) => error.code)
    export const read = async () => (await promise, (await client.request('POST', '/a', {})).id)
  `
  host.fileExists = (file) => file === consumer || fileExists(file)
  host.getSourceFile = (file, ...rest) =>
    file === consumer ? ts.createSourceFile(file, source, ts.ScriptTarget.ES2020) : getSourceFile(file, ...rest)
  const diagnostics = ts.getPreEmitDiagnostics(ts.createProgram([consumer], options, host))
  assert.deepEqual(
    diagnostics.map(({ code, messageText }) => `TS${code} ${ts.flattenDiagnosticMessageText(messageText, '\n')}`),
    [],
  )
})

test('is tested against a fresh build', () => {
  const dir = mkdtempSync(join(tmpdir(), 'api-money-'))
  try {
    for (const file of ['package.json', 'tsconfig.json', 'src'])
      cpSync(join(root, file), join(dir, file), { recursive: true })
    symlinkSync(join(root, 'node_modules'), join(dir, 'node_modules'), 'junction')
    mkdirSync(join(dir, 'dist'))
    writeFileSync(join(dir, 'dist/index.js'), "throw new Error('stale build')")
    mkdirSync(join(dir, 'test'))
    writeFileSync(join(dir, 'test/probe.test.js'), "require('../dist')")
    const { NODE_TEST_CONTEXT, ...env } = process.env
    const { status, stdout, stderr } = spawnSync('npm test', { cwd: dir, env, encoding: 'utf8', shell: true })
    assert.equal(status, 0, stdout + stderr)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
