import crypto from 'node:crypto'

import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

const { instagramRouter } = await import('#/infrastructure/http/routes/v1/instagram.route')

const app = new Hono()
app.route('/demo/api/v1/instagram', instagramRouter)

const WEBHOOK_URL = 'http://localhost/demo/api/v1/instagram/webhook'

function sign(body: string, secret: string): string {
  return `sha256=${crypto.createHmac('sha256', secret).update(body).digest('hex')}`
}

function verifyUrl(params: Record<string, string>): string {
  return `${WEBHOOK_URL}?${new URLSearchParams(params).toString()}`
}

async function postWebhook(body: string, signature?: string): Promise<Response> {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (signature) {
    headers['x-hub-signature-256'] = signature
  }
  return app.request(WEBHOOK_URL, { method: 'POST', headers, body })
}

const COMMENT_EVENT = JSON.stringify({
  object: 'instagram',
  entry: [
    {
      id: '17841400000000000',
      time: 1765000000,
      changes: [{ field: 'comments', value: { id: 'c1', text: 'hello', media: { id: 'm1' } } }],
    },
  ],
})

describe('GET /demo/api/v1/instagram/webhook (Meta verification)', () => {
  test('echoes hub.challenge when the verify token matches', async () => {
    const res = await app.request(
      verifyUrl({
        'hub.mode': 'subscribe',
        'hub.verify_token': 'instagram-test-verify-token',
        'hub.challenge': '1158201444',
      }),
    )
    expect(res.status).toBe(200)
    expect(await res.text()).toBe('1158201444')
  })

  test('returns 403 when the verify token is wrong', async () => {
    const res = await app.request(
      verifyUrl({ 'hub.mode': 'subscribe', 'hub.verify_token': 'wrong', 'hub.challenge': '1158201444' }),
    )
    expect(res.status).toBe(403)
    expect(await res.text()).not.toContain('1158201444')
  })

  test('returns 403 when the challenge is missing', async () => {
    const res = await app.request(
      verifyUrl({ 'hub.mode': 'subscribe', 'hub.verify_token': 'instagram-test-verify-token' }),
    )
    expect(res.status).toBe(403)
  })

  test('returns 403 with no query parameters', async () => {
    const res = await app.request(WEBHOOK_URL)
    expect(res.status).toBe(403)
  })
})

describe('POST /demo/api/v1/instagram/webhook (event delivery)', () => {
  test('acknowledges an event signed with the Instagram app secret', async () => {
    const res = await postWebhook(COMMENT_EVENT, sign(COMMENT_EVENT, 'instagram-test-secret'))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true })
  })

  test('acknowledges an event signed with the Facebook app secret', async () => {
    const res = await postWebhook(COMMENT_EVENT, sign(COMMENT_EVENT, 'facebook-test-secret'))
    expect(res.status).toBe(200)
  })

  test('rejects an unsigned event with 401', async () => {
    const res = await postWebhook(COMMENT_EVENT)
    expect(res.status).toBe(401)
  })

  test('rejects an event signed with another secret with 401', async () => {
    const res = await postWebhook(COMMENT_EVENT, sign(COMMENT_EVENT, 'attacker-secret'))
    expect(res.status).toBe(401)
  })

  test('rejects a signed body that is not JSON with 400', async () => {
    const body = 'not json'
    const res = await postWebhook(body, sign(body, 'instagram-test-secret'))
    expect(res.status).toBe(400)
  })

  test('rejects a signed Facebook Page event with 400', async () => {
    const body = JSON.stringify({ object: 'page', entry: [] })
    const res = await postWebhook(body, sign(body, 'instagram-test-secret'))
    expect(res.status).toBe(400)
  })
})

describe('POST /demo/api/v1/instagram/webhook (Instagram Login payload shapes)', () => {
  test('accepts a comment with field and value on the entry', async () => {
    const body = JSON.stringify({
      object: 'instagram',
      entry: [{ id: '178', time: '1765000000', field: 'comments', value: { id: 'c1', text: 'hi' } }],
    })
    const res = await postWebhook(body, sign(body, 'instagram-test-secret'))
    expect(res.status).toBe(200)
  })

  test('accepts a payload wrapped in an array', async () => {
    const body = JSON.stringify([
      { object: 'instagram', entry: [{ id: '178', messaging: [{ sender: { id: '1' }, message: { mid: 'm' } }] }] },
    ])
    const res = await postWebhook(body, sign(body, 'instagram-test-secret'))
    expect(res.status).toBe(200)
  })

  test('rejects an empty array', async () => {
    const body = '[]'
    const res = await postWebhook(body, sign(body, 'instagram-test-secret'))
    expect(res.status).toBe(400)
  })
})
