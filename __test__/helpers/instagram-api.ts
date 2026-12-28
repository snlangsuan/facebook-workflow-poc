import { spyOn } from 'bun:test'

export interface IRecordedCall {
  url: string
  method: string
  body: string
}

export interface IInstagramApiOverrides {
  shortLived?: { status: number; body: unknown }
  longLived?: { status: number; body: unknown }
  profile?: { status: number; body: unknown }
  subscribe?: { status: number; body: unknown }
  mediaList?: { status: number; body: unknown }
  media?: { status: number; body: unknown }
  comments?: { status: number; body: unknown }
  reply?: { status: number; body: unknown }
  createComment?: { status: number; body: unknown }
  moderateComment?: { status: number; body: unknown }
  userProfile?: { status: number; body: unknown }
  sendMessage?: { status: number; body: unknown }
}

export const DEFAULT_RESPONSES = {
  shortLived: {
    status: 200,
    body: {
      data: [
        {
          access_token: 'short-lived-token',
          user_id: '1020',
          permissions: 'instagram_business_basic,instagram_business_manage_messages,instagram_business_manage_comments',
        },
      ],
    },
  },
  longLived: { status: 200, body: { access_token: 'long-lived-token', token_type: 'bearer', expires_in: 5183944 } },
  profile: {
    status: 200,
    body: {
      user_id: '17841400000000001',
      username: 'demo_shop',
      name: 'Demo Shop',
      profile_picture_url: 'https://cdn.example.test/p.jpg',
      account_type: 'Business',
      id: '99',
    },
  },
  subscribe: { status: 200, body: { success: true } },
  mediaList: {
    status: 200,
    body: {
      data: [
        {
          id: '18000000000000001',
          caption: 'New arrivals this week',
          media_type: 'IMAGE',
          media_url: 'https://cdn.example.test/m1.jpg',
          permalink: 'https://www.instagram.com/p/AAA/',
          timestamp: '2026-12-01T10:00:00+0000',
          comments_count: 3,
          like_count: 12,
        },
        { id: '18000000000000002', media_type: 'VIDEO', thumbnail_url: 'https://cdn.example.test/t2.jpg' },
      ],
      paging: {
        cursors: { before: 'BEFORE', after: 'AFTER_CURSOR' },
        next: 'https://graph.instagram.com/v25.0/17841400000000001/media?after=AFTER_CURSOR',
      },
    },
  },
  media: {
    status: 200,
    body: {
      id: '18000000000000001',
      caption: 'New arrivals this week',
      media_type: 'IMAGE',
      media_url: 'https://cdn.example.test/m1.jpg',
      permalink: 'https://www.instagram.com/p/AAA/',
      timestamp: '2026-12-01T10:00:00+0000',
      comments_count: 3,
      like_count: 12,
    },
  },
  comments: {
    status: 200,
    body: {
      data: [
        {
          id: '17900000000000001',
          text: 'Is this available in blue?',
          timestamp: '2026-12-02T09:00:00+0000',
          username: 'customer_one',
          like_count: 1,
          hidden: false,
          replies: {
            data: [
              {
                id: '17900000000000003',
                text: 'Thanks!',
                timestamp: '2026-12-02T09:10:00+0000',
                username: 'customer_one',
              },
              {
                id: '17900000000000002',
                text: 'Yes it is!',
                timestamp: '2026-12-02T09:05:00+0000',
                username: 'demo_shop',
              },
            ],
          },
        },
        { id: '17900000000000004', text: 'Love it', timestamp: '2026-12-01T12:00:00+0000', username: 'customer_two' },
      ],
      paging: { cursors: { after: 'C_AFTER' } },
    },
  },
  reply: { status: 200, body: { id: '17900000000000099' } },
  createComment: { status: 200, body: { id: '17900000000000098' } },
  moderateComment: { status: 200, body: { success: true } },
  userProfile: {
    status: 200,
    body: { name: 'Customer One', username: 'customer_one', profile_pic: 'https://cdn.example.test/u1.jpg' },
  },
  sendMessage: { status: 200, body: { recipient_id: '9001', message_id: 'mid.sent.1' } },
}

function jsonResponse(response: { status: number; body: unknown }): Response {
  return new Response(JSON.stringify(response.body), {
    status: response.status,
    headers: { 'content-type': 'application/json' },
  })
}

export function stubInstagramApi(overrides: IInstagramApiOverrides = {}): {
  calls: IRecordedCall[]
  restore: () => void
} {
  const responses = { ...DEFAULT_RESPONSES, ...overrides }
  const calls: IRecordedCall[] = []
  const spy = spyOn(globalThis, 'fetch').mockImplementation((async (
    input: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response> => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    calls.push({ url, method, body: typeof init?.body === 'string' ? init.body : '' })
    if (url.startsWith('https://api.instagram.com/oauth/access_token')) {
      return jsonResponse(responses.shortLived)
    }
    if (url.startsWith('https://graph.instagram.com/access_token')) {
      return jsonResponse(responses.longLived)
    }
    if (url.includes('/subscribed_apps')) {
      return jsonResponse(responses.subscribe)
    }
    if (url.includes('graph.instagram.com/') && url.includes('/me?')) {
      return jsonResponse(responses.profile)
    }
    const parsedUrl = new URL(url)
    const path = parsedUrl.pathname
    if (/\/messages$/.test(path)) {
      return jsonResponse(responses.sendMessage)
    }
    if (parsedUrl.searchParams.get('fields')?.includes('profile_pic')) {
      return jsonResponse(responses.userProfile)
    }
    if (/\/media$/.test(path)) {
      return jsonResponse(responses.mediaList)
    }
    if (/\/comments$/.test(path)) {
      return jsonResponse(method === 'POST' ? responses.createComment : responses.comments)
    }
    if (/\/replies$/.test(path)) {
      return jsonResponse(responses.reply)
    }
    if (/^\/v[\d.]+\/\d+$/.test(path)) {
      return jsonResponse(method === 'GET' ? responses.media : responses.moderateComment)
    }
    return jsonResponse({ status: 404, body: { error: { message: `unexpected test URL ${url}` } } })
  }) as typeof fetch)
  return { calls, restore: (): void => spy.mockRestore() }
}
