import crypto from 'node:crypto'

import { beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'

const { instagramRouter } = await import('#/infrastructure/http/routes/v1/instagram.route')
const { instagramService } = await import('#/features/instagram/v1/instagram.service')
const { sseBroker } = await import('#/features/interactions/v1/interaction.service')
const { fakeRtdb } = await import('~/__test__/setup')
const { stubInstagramApi } = await import('~/__test__/helpers/instagram-api')

const app = new Hono()
app.route('/demo/api/v1/instagram', instagramRouter)

const BASE = 'http://localhost/demo/api/v1/instagram'
const IG_ID = '17841400000000001'
const MEDIA_ID = '18000000000000001'
const COMMENT_ID = '17900000000000001'

function auth(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` }
}

async function seedConnection(userId: string, igUserId: string = IG_ID): Promise<void> {
  await fakeRtdb.ref(`instagram_connections/${userId}/${igUserId}`).set({
    user_id: userId,
    ig_user_id: igUserId,
    username: 'demo_shop',
    access_token: `token-of-${userId}`,
    token_expires_at: '2099-01-01T00:00:00.000Z',
    subscribed: true,
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
  })
}

async function postReply(token: string, message: unknown, commentId: string = COMMENT_ID): Promise<Response> {
  return app.request(`${BASE}/connections/${IG_ID}/comments/${commentId}/replies`, {
    method: 'POST',
    headers: { ...auth(token), 'content-type': 'application/json' },
    body: JSON.stringify({ message }),
  })
}

beforeEach(async () => {
  fakeRtdb.reset()
  await seedConnection('user-a')
})

describe('GET /instagram/connections/:igUserId/media', () => {
  test('requires a signed-in user', async () => {
    const res = await app.request(`${BASE}/connections/${IG_ID}/media`)
    expect(res.status).toBe(401)
  })

  test('returns 404 for an account another user connected, without calling Instagram', async () => {
    const api = stubInstagramApi()
    try {
      const res = await app.request(`${BASE}/connections/${IG_ID}/media`, { headers: auth('token-user-b') })
      expect(res.status).toBe(404)
      expect(api.calls).toHaveLength(0)
    } finally {
      api.restore()
    }
  })

  test("lists the account's posts with the stored token and the next-page cursor", async () => {
    const api = stubInstagramApi()
    try {
      const res = await app.request(`${BASE}/connections/${IG_ID}/media`, { headers: auth('token-user-a') })
      expect(res.status).toBe(200)
      const body = (await res.json()) as { items: Array<Record<string, unknown>>; nextCursor: string | null }
      expect(body.nextCursor).toBe('AFTER_CURSOR')
      expect(body.items).toHaveLength(2)
      expect(body.items[0]).toEqual({
        id: MEDIA_ID,
        caption: 'New arrivals this week',
        mediaType: 'IMAGE',
        mediaUrl: 'https://cdn.example.test/m1.jpg',
        thumbnailUrl: null,
        permalink: 'https://www.instagram.com/p/AAA/',
        timestamp: '2026-12-01T10:00:00+0000',
        commentsCount: 3,
        likeCount: 12,
      })
      expect(body.items[1]).toMatchObject({ caption: '', mediaType: 'VIDEO', commentsCount: 0, likeCount: null })

      const call = new URL(api.calls[0]?.url ?? '')
      expect(call.origin + call.pathname).toBe(`https://graph.instagram.com/v25.0/${IG_ID}/media`)
      expect(call.searchParams.get('access_token')).toBe('token-of-user-a')
      expect(call.searchParams.get('fields')).toContain('comments_count')
      expect(call.searchParams.has('after')).toBe(false)
    } finally {
      api.restore()
    }
  })

  test('passes the cursor through for the next page and reports the last page', async () => {
    const api = stubInstagramApi({
      mediaList: { status: 200, body: { data: [], paging: { cursors: { after: 'X' } } } },
    })
    try {
      const res = await app.request(`${BASE}/connections/${IG_ID}/media?after=AFTER_CURSOR`, {
        headers: auth('token-user-a'),
      })
      const body = (await res.json()) as { nextCursor: string | null }
      expect(body.nextCursor).toBeNull()
      expect(new URL(api.calls[0]?.url ?? '').searchParams.get('after')).toBe('AFTER_CURSOR')
    } finally {
      api.restore()
    }
  })

  test('asks the user to reconnect when the Instagram token has expired', async () => {
    const api = stubInstagramApi({
      mediaList: { status: 400, body: { error: { message: 'Error validating access token', code: 190 } } },
    })
    try {
      const res = await app.request(`${BASE}/connections/${IG_ID}/media`, { headers: auth('token-user-a') })
      expect(res.status).toBe(401)
      const body = (await res.json()) as { error: string }
      expect(body.error).toContain('connect it again')
      expect(JSON.stringify(body)).not.toContain('token-of-user-a')
    } finally {
      api.restore()
    }
  })

  test("returns Instagram's reason as a 400 for other refusals", async () => {
    const api = stubInstagramApi({
      mediaList: { status: 400, body: { error: { message: 'Application request limit reached', code: 4 } } },
    })
    try {
      const res = await app.request(`${BASE}/connections/${IG_ID}/media`, { headers: auth('token-user-a') })
      expect(res.status).toBe(400)
      expect(((await res.json()) as { error: string }).error).toContain('Application request limit reached')
    } finally {
      api.restore()
    }
  })

  test('rejects an id that is not numeric', async () => {
    const res = await app.request(`${BASE}/connections/..%2Fme/media`, { headers: auth('token-user-a') })
    expect(res.status).toBe(400)
  })
})

describe('GET /instagram/connections/:igUserId/media/:mediaId', () => {
  test('returns the post with comments newest first and each thread oldest first', async () => {
    const api = stubInstagramApi()
    try {
      const res = await app.request(`${BASE}/connections/${IG_ID}/media/${MEDIA_ID}`, {
        headers: auth('token-user-a'),
      })
      expect(res.status).toBe(200)
      const body = (await res.json()) as {
        media: { id: string }
        comments: Array<{
          id: string
          username: string
          isOwn: boolean
          replies: Array<{ id: string; isOwn: boolean }>
        }>
        hasMoreComments: boolean
      }
      expect(body.media.id).toBe(MEDIA_ID)
      expect(body.hasMoreComments).toBe(false)
      expect(body.comments.map((c) => c.id)).toEqual([COMMENT_ID, '17900000000000004'])
      expect(body.comments[0]?.isOwn).toBe(false)
      expect(body.comments[0]?.replies.map((r) => r.id)).toEqual(['17900000000000002', '17900000000000003'])
      expect(body.comments[0]?.replies[0]?.isOwn).toBe(true)
      expect(body.comments[1]?.replies).toEqual([])

      const commentsCall = api.calls.find((call) => new URL(call.url).pathname.endsWith('/comments'))
      const params = new URL(commentsCall?.url ?? '').searchParams
      expect(params.get('fields')).toContain('replies{')
      expect(params.get('access_token')).toBe('token-of-user-a')
    } finally {
      api.restore()
    }
  })

  test('says when there are more comments than one page', async () => {
    const api = stubInstagramApi({
      comments: { status: 200, body: { data: [], paging: { next: 'https://graph.instagram.com/next' } } },
    })
    try {
      const res = await app.request(`${BASE}/connections/${IG_ID}/media/${MEDIA_ID}`, {
        headers: auth('token-user-a'),
      })
      expect(((await res.json()) as { hasMoreComments: boolean }).hasMoreComments).toBe(true)
    } finally {
      api.restore()
    }
  })

  test("returns 404 for another user's account", async () => {
    const api = stubInstagramApi()
    try {
      const res = await app.request(`${BASE}/connections/${IG_ID}/media/${MEDIA_ID}`, {
        headers: auth('token-user-b'),
      })
      expect(res.status).toBe(404)
      expect(api.calls).toHaveLength(0)
    } finally {
      api.restore()
    }
  })
})

describe('POST /instagram/connections/:igUserId/comments/:commentId/replies', () => {
  test('posts the reply as the connected account', async () => {
    const api = stubInstagramApi()
    try {
      const res = await postReply('token-user-a', '  Yes, it comes in blue!  ')
      expect(res.status).toBe(201)
      expect(await res.json()).toEqual({ id: '17900000000000099' })

      expect(api.calls).toHaveLength(1)
      const call = api.calls[0]
      const url = new URL(call?.url ?? '')
      expect(call?.method).toBe('POST')
      expect(url.pathname).toBe(`/v25.0/${COMMENT_ID}/replies`)
      expect(url.searchParams.get('message')).toBe('Yes, it comes in blue!')
      expect(url.searchParams.get('access_token')).toBe('token-of-user-a')
    } finally {
      api.restore()
    }
  })

  test('refuses an empty or oversized reply without calling Instagram', async () => {
    const api = stubInstagramApi()
    try {
      expect((await postReply('token-user-a', '   ')).status).toBe(400)
      expect((await postReply('token-user-a', 'x'.repeat(2201))).status).toBe(400)
      expect((await postReply('token-user-a', 42)).status).toBe(400)
      expect(api.calls).toHaveLength(0)
    } finally {
      api.restore()
    }
  })

  test("refuses to reply through another user's account", async () => {
    const api = stubInstagramApi()
    try {
      const res = await postReply('token-user-b', 'hello')
      expect(res.status).toBe(404)
      expect(api.calls).toHaveLength(0)
    } finally {
      api.restore()
    }
  })

  test("returns Instagram's reason when it refuses the reply", async () => {
    const api = stubInstagramApi({
      reply: { status: 400, body: { error: { message: 'Cannot reply to a hidden comment', code: 100 } } },
    })
    try {
      const res = await postReply('token-user-a', 'hello')
      expect(res.status).toBe(400)
      expect(((await res.json()) as { error: string }).error).toContain('Cannot reply to a hidden comment')
    } finally {
      api.restore()
    }
  })
})

describe('comment webhooks reach the dashboard live', () => {
  function signedWebhook(payload: unknown): RequestInit {
    const body = JSON.stringify(payload)
    const signature = crypto.createHmac('sha256', 'instagram-test-secret').update(body).digest('hex')
    return {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-hub-signature-256': `sha256=${signature}` },
      body,
    }
  }

  test('broadcasts each new comment scoped to the Instagram account', async () => {
    const spy = spyOn(sseBroker, 'broadcast')
    try {
      const res = await app.request(
        `${BASE}/webhook`,
        signedWebhook({
          object: 'instagram',
          entry: [
            {
              id: IG_ID,
              time: 1765000000,
              field: 'comments',
              value: { id: 'c1', text: 'hello', from: { id: 'u1', username: 'fan' }, media: { id: MEDIA_ID } },
            },
            {
              id: '17841400000000002',
              time: 1765000000,
              changes: [{ field: 'comments', value: { id: 'c2', media: { id: 'm2' } } }],
            },
          ],
        }),
      )
      expect(res.status).toBe(200)
      expect(spy.mock.calls).toEqual([
        ['instagram_comment', { igUserId: IG_ID, mediaId: MEDIA_ID, commentId: 'c1' }, IG_ID],
        ['instagram_comment', { igUserId: '17841400000000002', mediaId: 'm2', commentId: 'c2' }, '17841400000000002'],
      ])
    } finally {
      spy.mockRestore()
    }
  })

  test('does not broadcast messages or malformed comment values', async () => {
    const spy = spyOn(sseBroker, 'broadcast')
    try {
      await app.request(
        `${BASE}/webhook`,
        signedWebhook({
          object: 'instagram',
          entry: [
            { id: IG_ID, time: 1, messaging: [{ sender: { id: '1' }, message: { mid: 'm', text: 'hi' } }] },
            { id: IG_ID, time: 1, field: 'comments', value: { text: 'no id' } },
          ],
        }),
      )
      expect(spy).not.toHaveBeenCalled()
    } finally {
      spy.mockRestore()
    }
  })

  test("the live stream's owned set includes only this user's Instagram accounts", async () => {
    await seedConnection('user-b', '17841400000000002')
    expect([...(await instagramService.listOwnedAccountIds('user-a'))]).toEqual([IG_ID])
    expect([...(await instagramService.listOwnedAccountIds('user-b'))]).toEqual(['17841400000000002'])
    expect((await instagramService.listOwnedAccountIds('nobody')).size).toBe(0)
  })
})
