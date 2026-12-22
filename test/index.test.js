const assert = require('node:assert/strict')
const { createHmac } = require('node:crypto')
const { createServer } = require('node:http')
const { after, before, beforeEach, test } = require('node:test')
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

test('signs nothing after the last colon without a body', async () => {
  await createClient().request('GET', '/accounts')
  assert.equal(received.url, '/api/accounts')
  assert.equal(received.body, '')
  assertSigned('')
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
