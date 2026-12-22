const assert = require('node:assert/strict')
const { execFileSync, spawnSync } = require('node:child_process')
const { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { afterEach, beforeEach, test } = require('node:test')

const script = resolve(__dirname, '../scripts/publish.sh')
let dir
let env

const git = (...args) => execFileSync('git', args, { cwd: dir, env, stdio: 'pipe' })
const commit = (file, text) => {
  writeFileSync(join(dir, file), text)
  git('add', file)
  git('commit', '--quiet', '--message', file)
}

// Runs the script with a registry that gives an answer, or none. Nothing leaves the machine
const publish = (answer) => {
  const curl = answer === 'timeout' ? 'printf 000\nexit 28' : `printf ${answer}`
  writeFileSync(join(dir, 'bin/curl'), `#!/bin/sh\n${curl}\n`, { mode: 0o755 })
  writeFileSync(join(dir, 'bin/npm'), '#!/bin/sh\necho "RAN npm $*"\n', { mode: 0o755 })
  const { status, stdout } = spawnSync('bash', [script], { cwd: dir, env, encoding: 'utf8' })
  return { status, published: stdout.includes('RAN npm publish'), stdout }
}
const assertStopped = ({ status, published, stdout }, message) => {
  assert.equal(status, 1)
  assert.equal(published, false)
  assert.match(stdout, message)
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'publish-'))
  mkdirSync(join(dir, 'bin'))
  writeFileSync(join(dir, 'gitconfig'), '')
  env = {
    PATH: `${join(dir, 'bin')}:${process.env.PATH}`,
    HOME: dir,
    GIT_CONFIG_GLOBAL: join(dir, 'gitconfig'),
    GIT_AUTHOR_NAME: 'test',
    GIT_AUTHOR_EMAIL: 'test@example.invalid',
    GIT_COMMITTER_NAME: 'test',
    GIT_COMMITTER_EMAIL: 'test@example.invalid',
  }
  git('init', '--quiet')
  commit('package.json', '{"name": "sample", "version": "1.3.0"}')
  git('tag', 'v1.3.0')
})

afterEach(() => rmSync(dir, { recursive: true, force: true }))

test('publishes the tagged release that npm does not have', () => {
  const { status, published } = publish('404')
  assert.deepEqual({ status, published }, { status: 0, published: true })
})

test('publishes nothing when npm has the version', () => {
  commit('other.txt', 'later')
  const { status, published } = publish('200')
  assert.deepEqual({ status, published }, { status: 0, published: false })
})

for (const answer of ['timeout', '500', '429', '403', '302']) {
  test(`stops when the registry answers ${answer}`, () => {
    assertStopped(publish(answer), /Cannot tell whether npm has/)
  })
}

test('stops when the code is not the one of the tag', () => {
  commit('other.txt', 'unreleased')
  assertStopped(publish('404'), /Use "Run workflow" on the tag v1\.3\.0/)
  git('tag', '--delete', 'v1.3.0')
  assertStopped(publish('404'), /not the code of v1\.3\.0/)
})

test('is the only thing that publishes in the workflow', () => {
  const workflow = readFileSync(resolve(__dirname, '../.github/workflows/release.yml'), 'utf8')
  assert.match(workflow, /run: scripts\/publish\.sh\n/)
  assert.doesNotMatch(workflow, /npm (view|publish)/)
})
