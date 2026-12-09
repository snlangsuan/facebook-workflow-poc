import crypto from 'node:crypto'

import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'

import type { TInstagramWebhookPayload } from '#/features/instagram/v1/instagram.type'

const { instagramService } = await import('#/features/instagram/v1/instagram.service')
const { fakeRtdb } = await import('~/__test__/setup')
const { envVariables } = await import('#/factory')
const { stubInstagramApi } = await import('~/__test__/helpers/instagram-api')

function sign(body: string, secret: string): string {
  return `sha256=${crypto.createHmac('sha256', secret).update(body).digest('hex')}`
}

const BODY = '{"object":"instagram","entry":[]}'
const SECRETS = [
  { name: 'INSTAGRAM_APP_SECRET', secret: 'instagram-test-secret' },
  { name: 'FACEBOOK_APP_SECRET', secret: 'facebook-test-secret' },
]

describe('instagramService.isWebhookVerificationValid', () => {
  test('accepts subscribe mode with the configured token', () => {
    expect(instagramService.isWebhookVerificationValid('subscribe', 'instagram-test-verify-token')).toBe(true)
  })

  test('rejects a wrong token', () => {
    expect(instagramService.isWebhookVerificationValid('subscribe', 'wrong-token')).toBe(false)
  })

  test('rejects a missing token', () => {
    expect(instagramService.isWebhookVerificationValid('subscribe', undefined)).toBe(false)
  })

  test('rejects a mode other than subscribe', () => {
    expect(instagramService.isWebhookVerificationValid('unsubscribe', 'instagram-test-verify-token')).toBe(false)
  })
})

describe('instagramService.getSigningSecrets', () => {
  test('returns the Instagram secret first, then the Facebook secret', () => {
    const secrets = instagramService.getSigningSecrets()
    expect(secrets).toHaveLength(2)
    expect(secrets.map((s) => s.name)).toEqual(['INSTAGRAM_APP_SECRET', 'FACEBOOK_APP_SECRET'])
  })
})

describe('instagramService.verifyWebhookSignature', () => {
  test('accepts a body signed with the Instagram app secret', () => {
    const result = instagramService.verifyWebhookSignature(BODY, sign(BODY, 'instagram-test-secret'), SECRETS)
    expect(result.valid).toBe(true)
    expect(result.matchedSecret).toBe('INSTAGRAM_APP_SECRET')
  })

  test('accepts a body signed with the Facebook app secret and reports it', () => {
    const result = instagramService.verifyWebhookSignature(BODY, sign(BODY, 'facebook-test-secret'), SECRETS)
    expect(result.valid).toBe(true)
    expect(result.matchedSecret).toBe('FACEBOOK_APP_SECRET')
  })

  test('rejects a body signed with an unknown secret', () => {
    const result = instagramService.verifyWebhookSignature(BODY, sign(BODY, 'attacker-secret'), SECRETS)
    expect(result.valid).toBe(false)
    expect(result.matchedSecret).toBeUndefined()
  })

  test('rejects a body that was changed after signing', () => {
    const signature = sign(BODY, 'instagram-test-secret')
    const result = instagramService.verifyWebhookSignature(`${BODY} `, signature, SECRETS)
    expect(result.valid).toBe(false)
  })

  test('rejects a missing signature header', () => {
    const result = instagramService.verifyWebhookSignature(BODY, undefined, SECRETS)
    expect(result.valid).toBe(false)
    expect(result.reason).toContain('missing')
  })

  test('rejects a header without the sha256= prefix', () => {
    const header = sign(BODY, 'instagram-test-secret').replace('sha256=', 'sha1=')
    expect(instagramService.verifyWebhookSignature(BODY, header, SECRETS).valid).toBe(false)
  })

  test('rejects a non-hex signature without throwing', () => {
    expect(instagramService.verifyWebhookSignature(BODY, 'sha256=not-hex-at-all', SECRETS).valid).toBe(false)
  })

  test('rejects everything when no secret is configured', () => {
    const result = instagramService.verifyWebhookSignature(BODY, sign(BODY, 'instagram-test-secret'), [])
    expect(result.valid).toBe(false)
    expect(result.reason).toContain('INSTAGRAM_APP_SECRET')
  })
})

describe('instagramService.summarizeWebhook', () => {
  test('lists messaging and change events without message text', () => {
    const payload: TInstagramWebhookPayload = {
      object: 'instagram',
      entry: [
        {
          id: '17841400000000000',
          time: 1765000000,
          messaging: [
            {
              sender: { id: '111' },
              recipient: { id: '17841400000000000' },
              timestamp: 1765000000,
              message: { mid: 'm1', text: 'private customer text' },
            },
          ],
          changes: [{ field: 'comments', value: { id: 'c1', text: 'private comment text' } }],
        },
      ],
    }

    const summary = instagramService.summarizeWebhook(payload)

    expect(summary.object).toBe('instagram')
    expect(summary.entries).toBe(1)
    expect(summary.events).toEqual(['messaging:message@17841400000000000', 'comments@17841400000000000'])
    expect(JSON.stringify(summary)).not.toContain('private')
  })

  test('handles an empty entry list', () => {
    const summary = instagramService.summarizeWebhook({ object: 'instagram', entry: [] })
    expect(summary.entries).toBe(0)
    expect(summary.events).toHaveLength(0)
  })
})

describe('instagramService.summarizeWebhook (Instagram Login comment shape)', () => {
  test('reads field and value placed directly on the entry', () => {
    const summary = instagramService.summarizeWebhook({
      object: 'instagram',
      entry: [{ id: '178', field: 'comments', value: { id: 'c1' }, messaging: [], changes: [] }],
    })
    expect(summary.events).toEqual(['comments@178'])
  })
})

describe('instagramService login flow', () => {
  beforeEach(() => {
    fakeRtdb.reset()
  })

  test('buildAuthorizeUrl targets the Instagram consent screen with every required parameter', () => {
    const url = new URL(instagramService.buildAuthorizeUrl('state-123'))
    expect(url.origin + url.pathname).toBe('https://www.instagram.com/oauth/authorize')
    expect(url.searchParams.get('client_id')).toBe('ig-test-app-id')
    expect(url.searchParams.get('redirect_uri')).toBe('https://example.test/demo/api/v1/instagram/callback')
    expect(url.searchParams.get('response_type')).toBe('code')
    expect(url.searchParams.get('scope')).toBe(
      'instagram_business_basic,instagram_business_manage_messages,instagram_business_manage_comments',
    )
    expect(url.searchParams.get('state')).toBe('state-123')
    expect(url.searchParams.get('force_reauth')).toBe('true')
  })

  test('createAuthorizeUrl stores a one-time state bound to the user', async () => {
    const request = await instagramService.createAuthorizeUrl('user-a')
    const state = new URL(request.url).searchParams.get('state') ?? ''
    expect(state).toHaveLength(36)
    expect(request.state).toBe(state)

    const first = await instagramService.resolveCallbackState(state)
    expect(first?.user_id).toBe('user-a')
    expect(await instagramService.resolveCallbackState(state)).toBeNull()
  })

  test('resolveCallbackState rejects an unknown state', async () => {
    expect(await instagramService.resolveCallbackState('does-not-exist')).toBeNull()
  })

  test('resolveCallbackState rejects a state older than 10 minutes', async () => {
    await fakeRtdb.ref('instagram_oauth_states/old').set({ user_id: 'user-a', created_at: '2020-01-01T00:00:00.000Z' })
    expect(await instagramService.resolveCallbackState('old')).toBeNull()
  })

  test('exchangeCodeForShortLivedToken sends the code and secret, strips #_ and unwraps data[]', async () => {
    const api = stubInstagramApi()
    try {
      const token = await instagramService.exchangeCodeForShortLivedToken('abc123#_')
      expect(token.access_token).toBe('short-lived-token')
      expect(token.permissions).toHaveLength(3)
      const body = new URLSearchParams(api.calls[0]?.body)
      expect(api.calls[0]?.method).toBe('POST')
      expect(body.get('code')).toBe('abc123')
      expect(body.get('client_secret')).toBe('instagram-test-secret')
      expect(body.get('grant_type')).toBe('authorization_code')
      expect(body.get('redirect_uri')).toBe('https://example.test/demo/api/v1/instagram/callback')
    } finally {
      api.restore()
    }
  })

  test('exchangeCodeForShortLivedToken accepts an unwrapped response', async () => {
    const api = stubInstagramApi({
      shortLived: { status: 200, body: { access_token: 'flat-token', user_id: 1020, permissions: ['a', 'b'] } },
    })
    try {
      const token = await instagramService.exchangeCodeForShortLivedToken('abc')
      expect(token.access_token).toBe('flat-token')
      expect(token.user_id).toBe('1020')
      expect(token.permissions).toEqual(['a', 'b'])
    } finally {
      api.restore()
    }
  })

  test('exchangeCodeForShortLivedToken surfaces the Instagram error message', async () => {
    const api = stubInstagramApi({
      shortLived: {
        status: 400,
        body: {
          error_type: 'OAuthException',
          code: 400,
          error_message: 'Matching code was not found or was already used',
        },
      },
    })
    try {
      await expect(instagramService.exchangeCodeForShortLivedToken('used')).rejects.toThrow(
        'Matching code was not found or was already used',
      )
    } finally {
      api.restore()
    }
  })

  test('completeLogin saves the account, subscribes webhooks and never returns the token', async () => {
    const api = stubInstagramApi()
    try {
      const connection = await instagramService.completeLogin('user-a', 'abc')
      expect(connection.igUserId).toBe('17841400000000001')
      expect(connection.username).toBe('demo_shop')
      expect(connection.subscribed).toBe(true)
      expect(JSON.stringify(connection)).not.toContain('long-lived-token')

      const subscribeCall = api.calls.find((call) => call.url.includes('/subscribed_apps'))
      expect(subscribeCall?.method).toBe('POST')
      expect(subscribeCall?.url).toContain('/v25.0/17841400000000001/subscribed_apps')
      expect(subscribeCall?.url).toContain('subscribed_fields=comments%2Cmessages')

      const stored = fakeRtdb.dump() as Record<string, Record<string, Record<string, { access_token: string }>>>
      expect(stored.instagram_connections?.['user-a']?.['17841400000000001']?.access_token).toBe('long-lived-token')
    } finally {
      api.restore()
    }
  })

  test('completeLogin still saves the account when the webhook subscription fails', async () => {
    const api = stubInstagramApi({
      subscribe: { status: 400, body: { error: { message: 'Webhooks not configured', code: 100 } } },
    })
    try {
      const connection = await instagramService.completeLogin('user-a', 'abc')
      expect(connection.subscribed).toBe(false)
      expect(await instagramService.listConnections('user-a')).toHaveLength(1)
    } finally {
      api.restore()
    }
  })

  test('completeLogin keeps the original connection date on reconnect', async () => {
    const api = stubInstagramApi()
    try {
      await fakeRtdb.ref('instagram_connections/user-a/17841400000000001').set({
        user_id: 'user-a',
        ig_user_id: '17841400000000001',
        username: 'old_name',
        access_token: 'old-token',
        token_expires_at: '2020-03-01T00:00:00.000Z',
        created_at: '2020-01-01T00:00:00.000Z',
        updated_at: '2020-01-01T00:00:00.000Z',
      })
      const connection = await instagramService.completeLogin('user-a', 'abc')
      expect(connection.createdAt).toBe('2020-01-01T00:00:00.000Z')
      expect(connection.username).toBe('demo_shop')
    } finally {
      api.restore()
    }
  })

  test('a network failure is reported without the request URL, secret or token', async () => {
    const failure = Object.assign(new Error('Unable to connect. Is the computer able to access the url?'), {
      code: 'ConnectionRefused',
      path: 'https://graph.instagram.com/access_token?client_secret=instagram-test-secret&access_token=short-lived-token',
    })
    const spy = spyOn(globalThis, 'fetch').mockImplementation((async (): Promise<Response> => {
      throw failure
    }) as unknown as typeof fetch)
    try {
      const error: unknown = await instagramService
        .exchangeForLongLivedToken('short-lived-token')
        .catch((e: unknown) => e)
      expect(error).toBeInstanceOf(Error)
      const serialized = JSON.stringify(error, Object.getOwnPropertyNames(error))
      expect(serialized).toContain('Could not reach Instagram')
      expect(serialized).not.toContain('instagram-test-secret')
      expect(serialized).not.toContain('short-lived-token')
    } finally {
      spy.mockRestore()
    }
  })

  test('listConnections and disconnect are scoped to the user', async () => {
    const api = stubInstagramApi()
    try {
      await instagramService.completeLogin('user-a', 'abc')
      expect(await instagramService.listConnections('user-b')).toHaveLength(0)
      expect(await instagramService.disconnect('user-b', '17841400000000001')).toBe(false)
      expect(await instagramService.disconnect('user-a', '17841400000000001')).toBe(true)
      expect(await instagramService.listConnections('user-a')).toHaveLength(0)
    } finally {
      api.restore()
    }
  })
})

describe('instagramService.redirectUri', () => {
  const originalBaseUrl = envVariables.BASE_URL
  const originalOverride = envVariables.INSTAGRAM_REDIRECT_URI

  afterEach(() => {
    envVariables.BASE_URL = originalBaseUrl
    envVariables.INSTAGRAM_REDIRECT_URI = originalOverride
  })

  const expected = 'https://studio.example.test/demo/api/v1/instagram/callback'

  test.each([
    ['site root', 'https://studio.example.test'],
    ['site root with a trailing slash', 'https://studio.example.test/'],
    ['the /demo app path', 'https://studio.example.test/demo'],
    ['the /demo app path with a trailing slash', 'https://studio.example.test/demo/'],
  ])('adds /demo only once when BASE_URL is the %s', (_label: string, baseUrl: string) => {
    envVariables.BASE_URL = baseUrl
    envVariables.INSTAGRAM_REDIRECT_URI = undefined
    expect(instagramService.redirectUri()).toBe(expected)
  })

  test('keeps a path that merely starts with demo', () => {
    envVariables.BASE_URL = 'https://studio.example.test/demos'
    envVariables.INSTAGRAM_REDIRECT_URI = undefined
    expect(instagramService.redirectUri()).toBe('https://studio.example.test/demos/demo/api/v1/instagram/callback')
  })

  test('uses INSTAGRAM_REDIRECT_URI as-is when set', () => {
    envVariables.BASE_URL = 'https://studio.example.test/demo'
    envVariables.INSTAGRAM_REDIRECT_URI = 'https://other.example.test/cb'
    expect(instagramService.redirectUri()).toBe('https://other.example.test/cb')
  })

  test('the authorize URL carries the corrected redirect URI', () => {
    envVariables.BASE_URL = 'https://studio.example.test/demo'
    envVariables.INSTAGRAM_REDIRECT_URI = undefined
    const url = new URL(instagramService.buildAuthorizeUrl('state-1'))
    expect(url.searchParams.get('redirect_uri')).toBe(expected)
  })
})
