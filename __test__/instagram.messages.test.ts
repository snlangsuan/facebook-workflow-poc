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
const CUSTOMER = '9001'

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

function messagingEvent(overrides: {
  sender?: string
  recipient?: string
  timestamp?: number
  message: Record<string, unknown>
}): Record<string, unknown> {
  return {
    sender: { id: overrides.sender ?? CUSTOMER },
    recipient: { id: overrides.recipient ?? IG_ID },
    timestamp: overrides.timestamp ?? Date.parse('2026-12-09T08:00:00Z'),
    message: overrides.message,
  }
}

function signedWebhook(messaging: Array<Record<string, unknown>>, igUserId: string = IG_ID): RequestInit {
  const body = JSON.stringify({ object: 'instagram', entry: [{ id: igUserId, time: 1765000000, messaging }] })
  const signature = crypto.createHmac('sha256', 'instagram-test-secret').update(body).digest('hex')
  return {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-hub-signature-256': `sha256=${signature}` },
    body,
  }
}

async function receive(messaging: Array<Record<string, unknown>>, igUserId: string = IG_ID): Promise<Response> {
  return app.request(`${BASE}/webhook`, signedWebhook(messaging, igUserId))
}

interface IConversationBody {
  igsid: string
  username: string | null
  name: string | null
  profilePic: string | null
  lastText: string
  lastDirection: string
  lastMessageAt: string
  unreadCount: number
  replyWindowEndsAt: string | null
}

interface IDetailBody {
  conversation: IConversationBody
  messages: Array<{ mid: string; direction: string; text: string; deleted: boolean; attachments: unknown[] }>
}

async function listConversations(token: string = 'token-user-a'): Promise<IConversationBody[]> {
  const res = await app.request(`${BASE}/connections/${IG_ID}/conversations`, { headers: auth(token) })
  expect(res.status).toBe(200)
  return (await res.json()) as IConversationBody[]
}

async function openConversation(token: string = 'token-user-a', igsid: string = CUSTOMER): Promise<Response> {
  return app.request(`${BASE}/connections/${IG_ID}/conversations/${igsid}`, { headers: auth(token) })
}

async function send(text: unknown, token: string = 'token-user-a', igsid: string = CUSTOMER): Promise<Response> {
  return app.request(`${BASE}/connections/${IG_ID}/conversations/${igsid}/messages`, {
    method: 'POST',
    headers: { ...auth(token), 'content-type': 'application/json' },
    body: JSON.stringify({ text }),
  })
}

beforeEach(async () => {
  fakeRtdb.reset()
  await seedConnection('user-a')
})

describe('receiving DMs by webhook', () => {
  test('stores an incoming DM, looks up the sender once and broadcasts it', async () => {
    const api = stubInstagramApi()
    const spy = spyOn(sseBroker, 'broadcast')
    try {
      const res = await receive([messagingEvent({ message: { mid: 'mid.in.1', text: 'Hi, is this in stock?' } })])
      expect(res.status).toBe(200)
      expect(spy.mock.calls).toContainEqual(['instagram_message', { igUserId: IG_ID, igsid: CUSTOMER }, IG_ID])

      const profileCall = new URL(api.calls[0]?.url ?? '')
      expect(profileCall.pathname).toBe(`/v25.0/${CUSTOMER}`)
      expect(profileCall.searchParams.get('access_token')).toBe('token-of-user-a')

      const [conversation] = await listConversations()
      expect(conversation).toEqual({
        igsid: CUSTOMER,
        username: 'customer_one',
        name: 'Customer One',
        profilePic: 'https://cdn.example.test/u1.jpg',
        lastText: 'Hi, is this in stock?',
        lastDirection: 'in',
        lastMessageAt: '2026-12-09T08:00:00.000Z',
        unreadCount: 1,
        replyWindowEndsAt: '2026-12-10T08:00:00.000Z',
      })

      await receive([
        messagingEvent({ timestamp: Date.parse('2026-12-09T08:01:00Z'), message: { mid: 'mid.in.2', text: 'Hello?' } }),
      ])
      expect(api.calls).toHaveLength(1)
      const [updated] = await listConversations()
      expect(updated?.unreadCount).toBe(2)
      expect(updated?.lastText).toBe('Hello?')
    } finally {
      spy.mockRestore()
      api.restore()
    }
  })

  test('the same webhook delivered twice is stored once', async () => {
    const api = stubInstagramApi()
    try {
      const event = messagingEvent({ message: { mid: 'mid.in.1', text: 'once' } })
      await receive([event])
      await receive([event])
      const detail = (await (await openConversation()).json()) as IDetailBody
      expect(detail.messages).toHaveLength(1)
      expect(detail.conversation.unreadCount).toBe(0)
    } finally {
      api.restore()
    }
  })

  test('an echo of a reply sent from the Instagram app is stored as outgoing without bumping unread', async () => {
    const api = stubInstagramApi()
    try {
      await receive([messagingEvent({ message: { mid: 'mid.in.1', text: 'hi' } })])
      await receive([
        messagingEvent({
          sender: IG_ID,
          recipient: CUSTOMER,
          timestamp: Date.parse('2026-12-09T08:05:00Z'),
          message: { mid: 'mid.echo.1', text: 'Hello from the app', is_echo: true },
        }),
      ])
      const [conversation] = await listConversations()
      expect(conversation?.unreadCount).toBe(1)
      expect(conversation?.lastDirection).toBe('out')
      expect(conversation?.replyWindowEndsAt).toBe('2026-12-10T08:00:00.000Z')
    } finally {
      api.restore()
    }
  })

  test('attachments, unsupported messages and unsend are kept as such', async () => {
    const api = stubInstagramApi()
    try {
      await receive([
        messagingEvent({
          message: {
            mid: 'mid.photo',
            attachments: [{ type: 'image', payload: { url: 'https://cdn.example.test/x.jpg' } }],
          },
        }),
        messagingEvent({
          timestamp: Date.parse('2026-12-09T08:02:00Z'),
          message: { mid: 'mid.odd', is_unsupported: true },
        }),
        messagingEvent({ timestamp: Date.parse('2026-12-09T08:03:00Z'), message: { mid: 'mid.gone', text: 'oops' } }),
      ])
      await receive([messagingEvent({ message: { mid: 'mid.gone', is_deleted: true } })])

      const detail = (await (await openConversation()).json()) as IDetailBody
      expect(detail.messages.map((m) => m.mid)).toEqual(['mid.photo', 'mid.odd', 'mid.gone'])
      expect(detail.messages[0]?.attachments).toEqual([{ type: 'image', url: 'https://cdn.example.test/x.jpg' }])
      expect(detail.messages[2]).toMatchObject({ text: '', deleted: true })
    } finally {
      api.restore()
    }
  })

  test('still stores the DM when the sender profile cannot be read', async () => {
    const api = stubInstagramApi({
      userProfile: {
        status: 400,
        body: { error: { message: 'User consent is required to access user profile', code: 230 } },
      },
    })
    try {
      await receive([messagingEvent({ message: { mid: 'mid.in.1', text: 'hi' } })])
      const [conversation] = await listConversations()
      expect(conversation).toMatchObject({ username: null, lastText: 'hi', unreadCount: 1 })
    } finally {
      api.restore()
    }
  })

  test('does not store DMs for an account nobody has connected, or read receipts', async () => {
    const api = stubInstagramApi()
    const spy = spyOn(sseBroker, 'broadcast')
    try {
      await receive(
        [messagingEvent({ recipient: '17841400000000999', message: { mid: 'm', text: 'x' } })],
        '17841400000000999',
      )
      await receive([{ sender: { id: CUSTOMER }, recipient: { id: IG_ID }, read: { mid: 'mid.in.1' } }])
      expect(spy).not.toHaveBeenCalled()
      expect((fakeRtdb.dump() as Record<string, unknown>).instagram_messages).toBeUndefined()
    } finally {
      spy.mockRestore()
      api.restore()
    }
  })
})

describe('reading conversations', () => {
  test('returns 404 for an account another user connected', async () => {
    const res = await app.request(`${BASE}/connections/${IG_ID}/conversations`, { headers: auth('token-user-b') })
    expect(res.status).toBe(404)
    expect((await openConversation('token-user-b')).status).toBe(404)
  })

  test('requires a signed-in user', async () => {
    const res = await app.request(`${BASE}/connections/${IG_ID}/conversations`)
    expect(res.status).toBe(401)
  })

  test('lists the most recent conversation first and marks one read when opened', async () => {
    const api = stubInstagramApi()
    try {
      await receive([messagingEvent({ sender: '9001', message: { mid: 'a', text: 'older' } })])
      await receive([
        messagingEvent({
          sender: '9002',
          timestamp: Date.parse('2026-12-09T09:00:00Z'),
          message: { mid: 'b', text: 'newer' },
        }),
      ])
      expect((await listConversations()).map((c) => c.igsid)).toEqual(['9002', '9001'])

      const opened = (await (await openConversation('token-user-a', '9001')).json()) as IDetailBody
      expect(opened.conversation.unreadCount).toBe(0)
      expect((await listConversations()).find((c) => c.igsid === '9001')?.unreadCount).toBe(0)
    } finally {
      api.restore()
    }
  })

  test('returns 404 for a conversation that does not exist', async () => {
    expect((await openConversation('token-user-a', '123')).status).toBe(404)
  })
})

describe('sending a DM reply', () => {
  test('sends with a bearer token and JSON body, and stores the reply', async () => {
    const api = stubInstagramApi()
    try {
      await receive([messagingEvent({ message: { mid: 'mid.in.1', text: 'hi' } })])
      api.calls.length = 0

      const res = await send('  Yes, we have it!  ')
      expect(res.status).toBe(201)
      expect(await res.json()).toMatchObject({ mid: 'mid.sent.1', direction: 'out', text: 'Yes, we have it!' })

      expect(api.calls).toHaveLength(1)
      const call = api.calls[0]
      const url = new URL(call?.url ?? '')
      expect(call?.method).toBe('POST')
      expect(url.pathname).toBe(`/v25.0/${IG_ID}/messages`)
      expect(url.search).toBe('')
      expect(JSON.parse(call?.body ?? '{}')).toEqual({
        recipient: { id: CUSTOMER },
        message: { text: 'Yes, we have it!' },
      })

      const detail = (await (await openConversation()).json()) as IDetailBody
      expect(detail.messages.map((m) => m.direction)).toEqual(['in', 'out'])
      expect(detail.conversation.lastDirection).toBe('out')

      await receive([
        messagingEvent({
          sender: IG_ID,
          recipient: CUSTOMER,
          message: { mid: 'mid.sent.1', text: 'Yes, we have it!', is_echo: true },
        }),
      ])
      const afterEcho = (await (await openConversation()).json()) as IDetailBody
      expect(afterEcho.messages).toHaveLength(2)
    } finally {
      api.restore()
    }
  })

  test('the access token is not in the request URL', async () => {
    const api = stubInstagramApi()
    try {
      await receive([messagingEvent({ message: { mid: 'mid.in.1', text: 'hi' } })])
      await send('hello')
      const sendCall = api.calls.find((call) => call.url.endsWith('/messages'))
      expect(sendCall?.url).not.toContain('token-of-user-a')
    } finally {
      api.restore()
    }
  })

  test('refuses an empty message, or one over 1000 bytes, without calling Instagram', async () => {
    const api = stubInstagramApi()
    try {
      await receive([messagingEvent({ message: { mid: 'mid.in.1', text: 'hi' } })])
      api.calls.length = 0
      expect((await send('   ')).status).toBe(400)
      expect((await send('ก'.repeat(334))).status).toBe(400)
      expect((await send('ก'.repeat(333))).status).toBe(201)
      expect(api.calls).toHaveLength(1)
    } finally {
      api.restore()
    }
  })

  test("refuses to message someone who hasn't messaged the account, or through another user's account", async () => {
    const api = stubInstagramApi()
    try {
      expect((await send('hi', 'token-user-a', '123')).status).toBe(404)
      await receive([messagingEvent({ message: { mid: 'mid.in.1', text: 'hi' } })])
      api.calls.length = 0
      expect((await send('hi', 'token-user-b')).status).toBe(404)
      expect(api.calls).toHaveLength(0)
    } finally {
      api.restore()
    }
  })

  test("returns Instagram's reason when the 24-hour window has closed", async () => {
    const api = stubInstagramApi({
      sendMessage: {
        status: 400,
        body: { error: { message: 'This message is sent outside of allowed window.', code: 10 } },
      },
    })
    try {
      await receive([messagingEvent({ message: { mid: 'mid.in.1', text: 'hi' } })])
      const res = await send('late reply')
      expect(res.status).toBe(400)
      expect(((await res.json()) as { error: string }).error).toContain('outside of allowed window')
      const detail = (await (await openConversation()).json()) as IDetailBody
      expect(detail.messages).toHaveLength(1)
    } finally {
      api.restore()
    }
  })
})

describe('disconnecting', () => {
  test("deletes the account's stored DMs when the last user disconnects it", async () => {
    const api = stubInstagramApi()
    try {
      await seedConnection('user-b')
      await receive([messagingEvent({ message: { mid: 'mid.in.1', text: 'hi' } })])

      expect(await instagramService.disconnect('user-a', IG_ID)).toBe(true)
      let stored = fakeRtdb.dump() as Record<string, Record<string, unknown> | undefined>
      expect(stored.instagram_messages?.[IG_ID]).toBeDefined()

      expect(await instagramService.disconnect('user-b', IG_ID)).toBe(true)
      stored = fakeRtdb.dump() as Record<string, Record<string, unknown> | undefined>
      expect(stored.instagram_messages?.[IG_ID]).toBeUndefined()
      expect(stored.instagram_conversations?.[IG_ID]).toBeUndefined()
    } finally {
      api.restore()
    }
  })
})
