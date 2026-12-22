const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { test } = require('node:test')

const root = resolve(__dirname, '..')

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
