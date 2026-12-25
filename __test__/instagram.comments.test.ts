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

describe('commenting on a post and moderating comments', () => {
  const COMMENT_URL = `${BASE}/connections/${IG_ID}/comments/${COMMENT_ID}`
  const NEW_COMMENT_URL = `${BASE}/connections/${IG_ID}/media/${MEDIA_ID}/comments`
  const VISIBILITY_URL = `${COMMENT_URL}/visibility`

  function jsonRequest(token: string, body: unknown): RequestInit {
    return {
      method: 'POST',
      headers: { ...auth(token), 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }
  }

  test('posts a new comment on the post and remembers it as the account', async () => {
    const api = stubInstagramApi()
    try {
      const res = await app.request(NEW_COMMENT_URL, jsonRequest('token-user-a', { message: '  Open until 8pm  ' }))
      expect(res.status).toBe(201)
      expect(await res.json()).toEqual({ id: '17900000000000098' })
      expect(api.calls).toHaveLength(1)
      const url = new URL(api.calls[0]?.url ?? '')
      expect(api.calls[0]?.method).toBe('POST')
      expect(url.origin + url.pathname).toBe(`https://graph.instagram.com/v25.0/${MEDIA_ID}/comments`)
      expect(url.searchParams.get('message')).toBe('Open until 8pm')
      expect(url.searchParams.get('access_token')).toBe('token-of-user-a')
      const stored = await fakeRtdb.ref(`instagram_comment_authors/${IG_ID}/17900000000000098`).once('value')
      expect(stored.val()).toMatchObject({ from_id: IG_ID, username: 'demo_shop' })
    } finally {
      api.restore()
    }
  })

  test.each([true, false])('sends hide=%p to Instagram', async (hidden) => {
    const api = stubInstagramApi()
    try {
      const res = await app.request(VISIBILITY_URL, jsonRequest('token-user-a', { hidden }))
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ success: true })
      const url = new URL(api.calls[0]?.url ?? '')
      expect(api.calls[0]?.method).toBe('POST')
      expect(url.pathname).toBe(`/v25.0/${COMMENT_ID}`)
      expect(url.searchParams.get('hide')).toBe(String(hidden))
    } finally {
      api.restore()
    }
  })

  test('deletes the comment on Instagram and forgets its author', async () => {
    const path = `instagram_comment_authors/${IG_ID}/${COMMENT_ID}`
    await fakeRtdb.ref(path).set({ comment_id: COMMENT_ID, ig_user_id: IG_ID, username: 'fan_one', created_at: 'x' })
    const api = stubInstagramApi()
    try {
      const res = await app.request(COMMENT_URL, { method: 'DELETE', headers: auth('token-user-a') })
      expect(res.status).toBe(200)
      expect(api.calls).toHaveLength(1)
      expect(api.calls[0]?.method).toBe('DELETE')
      expect(new URL(api.calls[0]?.url ?? '').pathname).toBe(`/v25.0/${COMMENT_ID}`)
      expect((await fakeRtdb.ref(path).once('value')).val()).toBeNull()
    } finally {
      api.restore()
    }
  })

  test('rejects invalid payloads without calling Instagram', async () => {
    const api = stubInstagramApi()
    try {
      expect((await app.request(NEW_COMMENT_URL, jsonRequest('token-user-a', { message: '  ' }))).status).toBe(400)
      expect((await app.request(VISIBILITY_URL, jsonRequest('token-user-a', { hidden: 'yes' }))).status).toBe(400)
      expect((await app.request(VISIBILITY_URL, jsonRequest('token-user-a', {}))).status).toBe(400)
      expect(api.calls).toHaveLength(0)
    } finally {
      api.restore()
    }
  })

  test("requires sign-in and refuses another user's account", async () => {
    const api = stubInstagramApi()
    try {
      expect((await app.request(COMMENT_URL, { method: 'DELETE' })).status).toBe(401)
      const responses = await Promise.all([
        app.request(COMMENT_URL, { method: 'DELETE', headers: auth('token-user-b') }),
        app.request(VISIBILITY_URL, jsonRequest('token-user-b', { hidden: true })),
        app.request(NEW_COMMENT_URL, jsonRequest('token-user-b', { message: 'hello' })),
      ])
      expect(responses.map((res) => res.status)).toEqual([404, 404, 404])
      expect(api.calls).toHaveLength(0)
    } finally {
      api.restore()
    }
  })

  test('reports a refusal and keeps the remembered author', async () => {
    const path = `instagram_comment_authors/${IG_ID}/${COMMENT_ID}`
    await fakeRtdb.ref(path).set({ comment_id: COMMENT_ID, ig_user_id: IG_ID, username: 'fan_one', created_at: 'x' })
    const refusal = { status: 400, body: { error: { message: 'Unsupported request', code: 100 } } }
    const api = stubInstagramApi({ createComment: refusal, moderateComment: refusal })
    try {
      const removed = await app.request(COMMENT_URL, { method: 'DELETE', headers: auth('token-user-a') })
      expect(removed.status).toBe(400)
      expect(((await removed.json()) as { error: string }).error).toContain('Unsupported request')
      expect((await app.request(VISIBILITY_URL, jsonRequest('token-user-a', { hidden: true }))).status).toBe(400)
      expect((await app.request(NEW_COMMENT_URL, jsonRequest('token-user-a', { message: 'hi' }))).status).toBe(400)
      expect((await fakeRtdb.ref(path).once('value')).val()).toMatchObject({ username: 'fan_one' })
    } finally {
      api.restore()
    }
  })

  test('does not treat a 200 without success as done', async () => {
    const api = stubInstagramApi({ moderateComment: { status: 200, body: { success: false } } })
    try {
      const res = await app.request(COMMENT_URL, { method: 'DELETE', headers: auth('token-user-a') })
      expect(res.status).toBe(400)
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

describe('comment authors and duplicate replies', () => {
  interface ICommentBody {
    id: string
    username: string
    isOwn: boolean
    replies: Array<{ id: string; username: string; isOwn: boolean }>
  }

  async function openPost(): Promise<ICommentBody[]> {
    const res = await app.request(`${BASE}/connections/${IG_ID}/media/${MEDIA_ID}`, { headers: auth('token-user-a') })
    expect(res.status).toBe(200)
    return ((await res.json()) as { comments: ICommentBody[] }).comments
  }

  function signedComment(value: Record<string, unknown>, igUserId: string = IG_ID): RequestInit {
    const body = JSON.stringify({ object: 'instagram', entry: [{ id: igUserId, time: 1, field: 'comments', value }] })
    const signature = crypto.createHmac('sha256', 'instagram-test-secret').update(body).digest('hex')
    return {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-hub-signature-256': `sha256=${signature}` },
      body,
    }
  }

  test("the account's own replies are not listed again as top-level comments", async () => {
    const api = stubInstagramApi({
      comments: {
        status: 200,
        body: {
          data: [
            { id: '301', text: 'Hi', timestamp: '2026-12-09T09:29:15+0000', username: 'demo_shop' },
            {
              id: '303',
              text: 'second',
              timestamp: '2026-12-09T09:30:00+0000',
              username: 'demo_shop',
              parent_id: '200',
            },
            {
              id: '200',
              text: 'Nice',
              timestamp: '2026-12-09T09:28:59+0000',
              username: 'fan_one',
              replies: {
                data: [
                  { id: '301', text: 'Hi', timestamp: '2026-12-09T09:29:15+0000' },
                  { id: '303', text: 'second', timestamp: '2026-12-09T09:30:00+0000' },
                ],
              },
            },
          ],
        },
      },
    })
    try {
      const comments = await openPost()
      expect(comments.map((c) => c.id)).toEqual(['200'])
      expect(comments[0]?.username).toBe('fan_one')
      expect(comments[0]?.replies).toEqual([
        expect.objectContaining({ id: '301', username: 'demo_shop', isOwn: true }),
        expect.objectContaining({ id: '303', username: 'demo_shop', isOwn: true }),
      ])
    } finally {
      api.restore()
    }
  })

  test('uses from{id,username} when username is missing, and from.id to recognise the account', async () => {
    const api = stubInstagramApi({
      comments: {
        status: 200,
        body: {
          data: [
            {
              id: '200',
              text: 'Nice',
              from: { id: '555', username: 'fan_one' },
              replies: { data: [{ id: '301', text: 'Thanks', from: { id: IG_ID } }] },
            },
          ],
        },
      },
    })
    try {
      const [comment] = await openPost()
      expect(comment).toMatchObject({ username: 'fan_one', isOwn: false })
      expect(comment?.replies[0]).toMatchObject({ username: 'demo_shop', isOwn: true })
      const fields = new URL(api.calls.find((c) => c.url.includes('/comments'))?.url ?? '').searchParams.get('fields')
      expect(fields).toContain('from{id,username}')
      expect(fields).toContain('parent_id')
    } finally {
      api.restore()
    }
  })

  test('falls back to the usernames remembered from comment webhooks', async () => {
    const webhook = await app.request(
      `${BASE}/webhook`,
      signedComment({ id: '200', text: 'Nice', from: { id: '555', username: 'fan_one' }, media: { id: MEDIA_ID } }),
    )
    expect(webhook.status).toBe(200)
    const api = stubInstagramApi({
      comments: {
        status: 200,
        body: {
          data: [
            { id: '200', text: 'Nice' },
            { id: '201', text: 'no name anywhere' },
          ],
        },
      },
    })
    try {
      const comments = await openPost()
      expect(comments.map((c) => [c.id, c.username])).toEqual([
        ['200', 'fan_one'],
        ['201', ''],
      ])
    } finally {
      api.restore()
    }
  })

  test('does not remember commenters for an account nobody has connected', async () => {
    await app.request(
      `${BASE}/webhook`,
      signedComment({ id: '200', from: { id: '555', username: 'fan_one' } }, '17841400000000999'),
    )
    expect((fakeRtdb.dump() as Record<string, unknown>).instagram_comment_authors).toBeUndefined()
  })

  test('a reply sent from the dashboard shows as the account even when Instagram omits its author', async () => {
    const api = stubInstagramApi({
      reply: { status: 200, body: { id: '17900000000000099' } },
      comments: {
        status: 200,
        body: {
          data: [
            {
              id: COMMENT_ID,
              text: 'Is this available?',
              username: 'fan_one',
              replies: { data: [{ id: '17900000000000099', text: 'Yes!' }] },
            },
          ],
        },
      },
    })
    try {
      expect((await postReply('token-user-a', 'Yes!')).status).toBe(201)
      const [comment] = await openPost()
      expect(comment?.replies[0]).toMatchObject({ username: 'demo_shop', isOwn: true })
    } finally {
      api.restore()
    }
  })

  test('retries with the basic fields if Instagram refuses the detailed ones', async () => {
    let commentCalls = 0
    const api = stubInstagramApi()
    api.restore()
    const spy = spyOn(globalThis, 'fetch').mockImplementation((async (
      input: string | URL | Request,
    ): Promise<Response> => {
      const url = new URL(String(input))
      if (url.pathname.endsWith('/comments')) {
        commentCalls += 1
        if (url.searchParams.get('fields')?.includes('from{')) {
          return Response.json(
            { error: { message: '(#100) Tried accessing nonexisting field (from)', code: 100 } },
            { status: 400 },
          )
        }
        return Response.json({ data: [{ id: '200', text: 'Nice', username: 'fan_one' }] })
      }
      return Response.json({ id: MEDIA_ID, caption: 'x', media_type: 'IMAGE' })
    }) as typeof fetch)
    try {
      const comments = await openPost()
      expect(commentCalls).toBe(2)
      expect(comments[0]?.username).toBe('fan_one')
    } finally {
      spy.mockRestore()
    }
  })

  test('other Instagram errors are not retried', async () => {
    const api = stubInstagramApi({
      comments: { status: 400, body: { error: { message: 'Application request limit reached', code: 4 } } },
    })
    try {
      const res = await app.request(`${BASE}/connections/${IG_ID}/media/${MEDIA_ID}`, { headers: auth('token-user-a') })
      expect(res.status).toBe(400)
      expect(api.calls.filter((c) => c.url.includes('/comments'))).toHaveLength(1)
    } finally {
      api.restore()
    }
  })

  test('remembered commenters are deleted when the last user disconnects', async () => {
    await app.request(`${BASE}/webhook`, signedComment({ id: '200', from: { id: '555', username: 'fan_one' } }))
    expect(await instagramService.disconnect('user-a', IG_ID)).toBe(true)
    const stored = fakeRtdb.dump() as Record<string, Record<string, unknown> | undefined>
    expect(stored.instagram_comment_authors?.[IG_ID]).toBeUndefined()
  })
})
