const assert = require('node:assert/strict')
const { createHmac } = require('node:crypto')
const { createServer } = require('node:http')
const { after, before, beforeEach, test } = require('node:test')
const { inspect } = require('node:util')
const { ApiMoney } = require('../dist')

// A local server stands for the API: these tests never leave the machine
let server
let received
let reply

const createClient = () => {
  const client = new ApiMoney({ accessKey: 'access', secretKey: 'secret', mode: 'dev', version: 1 })
  client.baseUrl = `http://127.0.0.1:${server.address().port}/api/`
  return client
}

const assertSigned = (body) => {
  const [scheme, value] = received.headers.authorization.split(' ')
  const [accessKey, timestamp, version, signature] = value.split(':')
  assert.equal(scheme, 'AUTH')
  assert.equal(accessKey, 'access')
  assert.equal(version, '1')
  assert.ok(Math.abs(Date.now() - Number(timestamp)) < 5000)
  assert.equal(
    signature,
    createHmac('sha256', 'secret').update(`access:${timestamp}:1:${body}`).digest('hex'),
  )
}

before(async () => {
  server = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    received = { method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks).toString() }
    res.writeHead(reply.status, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(reply.body))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
})

beforeEach(() => {
  received = undefined
  reply = { status: 200, body: { id: 'ok' } }
})

after(() => server.close())

test('targets the test or the production API', () => {
  const config = { accessKey: 'a', secretKey: 's', version: 1 }
  assert.equal(new ApiMoney({ ...config, mode: 'dev' }).baseUrl, 'https://test-emoney-services.w-ha.com/api/')
  assert.equal(new ApiMoney({ ...config, mode: 'prod' }).baseUrl, 'https://emoney-services.w-ha.com/api/')
})

test('signs the JSON body that it sends', async () => {
  const data = { subscriber: { firstname: 'Zoé' }, amount: 1.5 }
  assert.deepEqual(await createClient().request('POST', '/accounts/standard', data), { id: 'ok' })
  assert.equal(received.method, 'POST')
  assert.equal(received.url, '/api/accounts/standard')
  assert.equal(received.headers['content-type'], 'application/json')
  assert.equal(received.body, JSON.stringify(data))
  assertSigned(received.body)
})

test('sends a body that is already JSON as it is', async () => {
  await createClient().request('POST', 'accounts', ' {"a": 1} ')
  assert.equal(received.body, ' {"a": 1} ')
  assertSigned(received.body)
})

// Computed with version 1.2.30: the API refuses a request when its signature changes
for (const [name, data, signature] of [
  ['an object', { subscriber: { firstname: 'Zoé "O"\nParis' }, amount: 1.5, citizen_us: false }, '88c9cbbcfcec49da63e23c56aaaff1a2260c0500a66cf6f4e2fe863538efaa1a'],
  ['JSON text', ' {"a": 1} ', '51e2a0cd0973777780bbe8c0c2d97c8f3b8b1ca8a6f0ff81d5301a630e6dc258'],
  ['a JSON string', '"Zoé"', '9f5c24ce262b417289c4b0d6b6f6098cc6ed16b8cd5e1f404541da91aba6cbba'],
  ['null', null, '697f3ad19e84d10eae147a06c391cdb84be012360be92e13bd136dd3c94d4388'],
  ['an array', [1, 'é'], '18a18d22221d0b7582a8ab3c5fddcc01d0214b9d42a5d788cc16ee3f049f892f'],
  ['no body', undefined, 'de08988e0d3197b64a2b5d6ae28f077f309e4d96d8d9dff59f08388cc4251f5b'],
  ['an empty string', '', 'de08988e0d3197b64a2b5d6ae28f077f309e4d96d8d9dff59f08388cc4251f5b'],
]) {
  test(`keeps the signature of ${name}`, async (t) => {
    t.mock.method(Date, 'now', () => 1700000000000)
    await createClient().request('POST', '/accounts', data)
    assert.equal(received.headers.authorization, `AUTH access:1700000000000:1:${signature}`)
  })
}

test('signs nothing after the last colon without a body', async () => {
  for (const data of [undefined, '']) {
    await createClient().request('GET', '/accounts', data)
    assert.equal(received.url, '/api/accounts')
    assert.equal(received.body, '')
    assertSigned('')
  }
})

test('refuses a string that is not JSON before sending it', async () => {
  for (const data of ['Zoé "O"\nParis', '{"email": "zoe@example.invalid",}', ' ']) {
    await assert.rejects(createClient().request('POST', '/accounts', data), (error) => {
      assert.ok(error instanceof TypeError)
      assert.match(error.message, /not valid JSON/)
      assert.doesNotMatch(inspect(error), /Zoé|zoe@/)
      return true
    })
    assert.equal(received, undefined)
  }
})

test('rejects with the body of an error response', async () => {
  reply = { status: 401, body: { code: '1002' } }
  await assert.rejects(createClient().request('GET', '/accounts'), (error) => {
    assert.deepEqual(error, { code: '1002' })
    return true
  })
})

test('rejects with the error when no response comes', { timeout: 5000 }, async () => {
  const client = createClient()
  client.baseUrl = 'http://127.0.0.1:1/api/'
  await assert.rejects(client.request('GET', '/accounts'), { code: 'ECONNREFUSED' })
})

test('rejects with the error when the connection drops during the response', async () => {
  for (const status of [200, 500]) {
    const dropping = createServer((_, res) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': 100 })
      res.write('{"id":', () => res.socket.destroy())
    })
    await new Promise((resolve) => dropping.listen(0, '127.0.0.1', resolve))
    try {
      const client = createClient()
      client.baseUrl = `http://127.0.0.1:${dropping.address().port}/api/`
      await assert.rejects(client.request('POST', '/accounts', { email: 'zoe@example.invalid' }), (error) => {
        assert.equal(error?.code, 'ERR_BAD_RESPONSE')
        for (const text of [inspect(error, { depth: 10 }), JSON.stringify(error), JSON.stringify({ ...error })])
          assert.doesNotMatch(text, /zoe@example|AUTH access/)
        return true
      })
    } finally {
      dropping.close()
    }
  }
})

test('does not show the request when the error is printed or serialized', async () => {
  const client = createClient()
  client.baseUrl = 'http://127.0.0.1:1/api/'
  const error = await client.request('POST', '/accounts', { email: 'zoe@example.invalid' }).catch((e) => e)
  for (const text of [inspect(error, { depth: 10 }), JSON.stringify(error), JSON.stringify({ ...error })]) {
    assert.match(text, /ECONNREFUSED/)
    assert.doesNotMatch(text, /zoe@example|AUTH access/)
  }
  // The caller that needs it still finds the request
  assert.equal(error.config.data, '{"email":"zoe@example.invalid"}')
})
