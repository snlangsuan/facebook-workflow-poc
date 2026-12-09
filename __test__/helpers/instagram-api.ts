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
    calls.push({ url, method: init?.method ?? 'GET', body: typeof init?.body === 'string' ? init.body : '' })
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
    return jsonResponse({ status: 404, body: { error: { message: `unexpected test URL ${url}` } } })
  }) as typeof fetch)
  return { calls, restore: (): void => spy.mockRestore() }
}
