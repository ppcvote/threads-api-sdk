const { test, beforeEach, afterEach } = require('node:test')
const assert = require('node:assert/strict')
const { ThreadsApiError, ThreadsClient, ThreadsAuth } = require('..')

// Nothing here reaches the network: fetch answers from a queue and records each call.
const realFetch = globalThis.fetch
const realSetTimeout = globalThis.setTimeout
const REQUEST_TIMEOUT = 12_345
const AUTH_TIMEOUT = 30_000
let calls, waits, replies

const json = (body, status = 200) => new Response(JSON.stringify(body), { status })
const finished = () => json({ id: 'draft', status: 'FINISHED' })
const client = () => new ThreadsClient({ userId: '123', accessToken: 'token', timeout: REQUEST_TIMEOUT })

beforeEach(() => {
  calls = []
  waits = []
  replies = []
  globalThis.fetch = async (url, { method = 'GET', body } = {}) => {
    const { origin, pathname, searchParams } = new URL(url)
    calls.push([method, origin + pathname, Object.fromEntries(body ?? searchParams)])
    const reply = replies.shift()
    if (!reply) throw new Error(`Unexpected request: ${method} ${pathname}`)
    if (reply instanceof Error) throw reply
    return reply
  }
  // Skip the publish waits, and never fire the request timeouts.
  globalThis.setTimeout = (fn, ms) => {
    if (ms === REQUEST_TIMEOUT || ms === AUTH_TIMEOUT) return undefined
    waits.push(ms)
    return realSetTimeout(fn, 0)
  }
})

afterEach(() => {
  globalThis.fetch = realFetch
  globalThis.setTimeout = realSetTimeout
})

const API = 'https://graph.threads.net/v1.0'
const statusCall = (id) => ['GET', `${API}/${id}`, { fields: 'status,error_message', access_token: 'token' }]

test('publish creates a draft, waits until it is ready, then publishes it', async () => {
  replies = [json({ id: 'draft' }), finished(), json({ id: 'post' })]
  assert.deepEqual(await client().publish('Hello!'), { id: 'post' })
  assert.deepEqual(calls, [
    ['POST', `${API}/123/threads`, { media_type: 'TEXT', text: 'Hello!', access_token: 'token' }],
    statusCall('draft'),
    ['POST', `${API}/123/threads_publish`, { creation_id: 'draft', access_token: 'token' }],
  ])
  assert.deepEqual(waits, [3_000])
})

test('image and location posts send their own parameters', async () => {
  replies = [json({ id: 'a' }), finished(), json({ id: 'p1' }), json({ id: 'b' }), finished(), json({ id: 'p2' })]
  await client().publishImage('Look', 'https://example.com/a.jpg?x=1&y=2')
  await client().publishWithLocation('Here', '987')
  assert.deepEqual(calls[0][2], {
    media_type: 'IMAGE', text: 'Look', image_url: 'https://example.com/a.jpg?x=1&y=2', access_token: 'token',
  })
  assert.deepEqual(calls[3][2], { media_type: 'TEXT', text: 'Here', location_id: '987', access_token: 'token' })
})

test('a thread is a post followed by replies, each to the previous part', async () => {
  replies = ['1', '2', '3'].flatMap((n) => [json({ id: `draft${n}` }), finished(), json({ id: `post${n}` })])
  let last = await client().publish('1/3')
  for (const text of ['2/3', '3/3']) last = await client().reply(last.id, text)
  assert.equal(last.id, 'post3')
  const created = calls.filter(([, url]) => url.endsWith('/123/threads')).map(([, , body]) => [body.text, body.reply_to_id])
  assert.deepEqual(created, [['1/3', undefined], ['2/3', 'post1'], ['3/3', 'post2']])
})

test('publish keeps waiting while the container is in progress or a check fails', async () => {
  replies = [
    json({ id: 'draft' }),
    json({ status: 'IN_PROGRESS' }),
    new Error('socket closed'),
    json({ error: { message: 'try later' } }, 500),
    finished(),
    json({ id: 'post' }),
  ]
  assert.deepEqual(await client().publish('Hello!'), { id: 'post' })
  assert.deepEqual(waits, [3_000, 27_000, 60_000, 60_000])
})

test('publish never posts a container that failed, expired or did not get ready', async () => {
  for (const status of ['ERROR', 'EXPIRED']) {
    replies = [json({ id: 'draft' }), json({ status, error_message: 'BAD_IMAGE' })]
    await assert.rejects(client().publish('x'), { message: `[Threads API] Text post container ${status}: BAD_IMAGE` })
  }
  waits = []
  replies = [json({ id: 'draft' }), ...Array.from({ length: 6 }, () => json({ status: 'IN_PROGRESS' }))]
  await assert.rejects(client().publish('x'), /draft was not ready in time \(last status: IN_PROGRESS\)/)
  assert.ok(waits.reduce((a, b) => a + b) <= 300_000)
  assert.ok(!calls.some(([, url]) => url.endsWith('threads_publish')))
})

test('publish stops at once when the token is rejected during a status check', async () => {
  replies = [json({ id: 'draft' }), json({ error: { message: 'Invalid OAuth 2.0 Access Token', code: 190 } }, 400)]
  await assert.rejects(client().publish('x'), (error) =>
    error instanceof ThreadsApiError && error.status === 400 && error.code === 190)
  assert.deepEqual(waits, [3_000])
  assert.equal(calls.length, 2)
})

test('getInsights reads the insights endpoint and fills missing metrics with 0', async () => {
  replies = [json({ data: [
    { name: 'views', period: 'lifetime', values: [{ value: 100 }] },
    { name: 'likes', period: 'lifetime', values: [{ value: 7 }] },
    { name: 'shares', period: 'lifetime', values: [{ value: 2 }] },
  ] })]
  assert.deepEqual(await client().getInsights('55'), { views: 100, likes: 7, replies: 0, reposts: 0, quotes: 0, shares: 2 })
  assert.deepEqual(calls, [
    ['GET', `${API}/55/insights`, { metric: 'views,likes,replies,reposts,quotes,shares', access_token: 'token' }],
  ])
})

test('read and delete calls use the documented endpoints', async () => {
  const cases = [
    [(c) => c.getProfile(), 'GET', '/me', {}],
    [(c) => c.getPublicProfile('meta'), 'GET', '/profile_lookup', { username: 'meta' }],
    [(c) => c.getUserPosts('meta', 5), 'GET', '/profile_posts', { username: 'meta', limit: '5' }],
    [(c) => c.search('a & b', { searchType: 'RECENT', limit: 500 }), 'GET', '/keyword_search', { q: 'a & b', search_type: 'RECENT', limit: '100' }],
    [(c) => c.searchLocations('Taipei'), 'GET', '/location_search', { q: 'Taipei' }],
    [(c) => c.getMentions(), 'GET', '/123/mentions', { limit: '25' }],
    [(c) => c.delete('55'), 'DELETE', '/55', {}],
  ]
  for (const [run, method, path, params] of cases) {
    calls = []
    replies = [json({ success: true, data: [] })]
    await run(client())
    assert.equal(calls[0][0], method)
    assert.equal(calls[0][1], API + path)
    for (const [key, value] of Object.entries({ ...params, access_token: 'token' })) {
      assert.equal(calls[0][2][key], value, `${path} ${key}`)
    }
  }
})

test('tokens are exchanged and refreshed, and a 64-bit user ID keeps every digit', async () => {
  replies = [new Response('{"access_token":"short","token_type":"bearer","user_id":17841405793187218123}')]
  assert.deepEqual(await ThreadsAuth.exchangeCode('code', 'app', 'secret', 'https://example.com/cb'), {
    access_token: 'short', user_id: '17841405793187218123',
  })
  const long = { access_token: 'long', token_type: 'bearer', expires_in: 5183944 }
  replies = [json(long), json({ ...long, access_token: 'fresh' })]
  assert.deepEqual(await ThreadsAuth.exchangeForLongLived('short', 'secret'), long)
  assert.equal((await ThreadsAuth.refreshToken('long')).access_token, 'fresh')
  assert.deepEqual(calls, [
    ['POST', 'https://graph.threads.net/oauth/access_token', {
      client_id: 'app', client_secret: 'secret', grant_type: 'authorization_code', redirect_uri: 'https://example.com/cb', code: 'code',
    }],
    ['GET', 'https://graph.threads.net/access_token', { grant_type: 'th_exchange_token', client_secret: 'secret', access_token: 'short' }],
    ['GET', 'https://graph.threads.net/refresh_access_token', { grant_type: 'th_refresh_token', access_token: 'long' }],
  ])
})

test('errors carry the HTTP status and the message from Threads', async () => {
  replies = [json({ error: { message: 'Invalid OAuth 2.0 Access Token', code: 190 } }, 400)]
  await assert.rejects(client().publish('x'), { message: '[Threads API] Text post create failed (400): Invalid OAuth 2.0 Access Token' })

  replies = [json({ error_type: 'OAuthException', code: 400, error_message: 'Matching code was not found or was already used' }, 400)]
  await assert.rejects(ThreadsAuth.exchangeCode('used', 'app', 'secret', 'https://example.com/cb'), /\(400\): Matching code was not found/)

  replies = [new Response('<html>', { status: 502, statusText: 'Bad Gateway' })]
  await assert.rejects(client().getInsights('55'), /Get insights failed \(502\): Bad Gateway/)

  replies = [json({})]
  await assert.rejects(client().publish('x'), /returned no creation_id/)
})
