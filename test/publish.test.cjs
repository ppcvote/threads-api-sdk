const test = require('node:test')
const assert = require('node:assert/strict')
const { ThreadsClient } = require('..')

test('publish creates a text draft and publishes its ID', async () => {
  const originalFetch = globalThis.fetch
  const requests = []
  globalThis.fetch = async (url, { method, body }) => {
    requests.push([method, new URL(url).pathname, Object.fromEntries(body)])
    return new Response(JSON.stringify({ id: requests.length === 1 ? 'draft' : 'post' }))
  }

  try {
    const client = new ThreadsClient({ userId: '123', accessToken: 'token' })
    assert.deepEqual(await client.publish('Hello!'), { id: 'post' })
    assert.deepEqual(requests, [
      ['POST', '/v1.0/123/threads', { media_type: 'TEXT', text: 'Hello!', access_token: 'token' }],
      ['POST', '/v1.0/123/threads_publish', { creation_id: 'draft', access_token: 'token' }],
    ])
  } finally {
    globalThis.fetch = originalFetch
  }
})
