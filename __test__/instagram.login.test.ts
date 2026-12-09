import { beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

const { instagramRouter } = await import('#/infrastructure/http/routes/v1/instagram.route')
const { fakeRtdb } = await import('~/__test__/setup')
const { stubInstagramApi } = await import('~/__test__/helpers/instagram-api')

const app = new Hono()
app.route('/demo/api/v1/instagram', instagramRouter)

const BASE = 'http://localhost/demo/api/v1/instagram'

function auth(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` }
}

async function startLogin(token: string): Promise<string> {
  const res = await app.request(`${BASE}/authorize`, { method: 'POST', headers: auth(token) })
  expect(res.status).toBe(200)
  const body = (await res.json()) as { url: string }
  return new URL(body.url).searchParams.get('state') ?? ''
}

function redirectParams(res: Response): URLSearchParams {
  const location = res.headers.get('location') ?? ''
  expect(location.startsWith('/demo/?')).toBe(true)
  return new URL(location, 'http://localhost').searchParams
}

beforeEach(() => {
  fakeRtdb.reset()
})

describe('POST /instagram/authorize', () => {
  test('requires a signed-in user', async () => {
    const res = await app.request(`${BASE}/authorize`, { method: 'POST' })
    expect(res.status).toBe(401)
  })

  test('rejects an invalid Firebase token', async () => {
    const res = await app.request(`${BASE}/authorize`, { method: 'POST', headers: auth('forged') })
    expect(res.status).toBe(401)
  })

  test('returns an Instagram consent URL and stores the state for that user', async () => {
    const state = await startLogin('token-user-a')
    const stored = fakeRtdb.dump() as Record<string, Record<string, { user_id: string }>>
    expect(stored.instagram_oauth_states?.[state]?.user_id).toBe('user-a')
  })
})

describe('GET /instagram/callback', () => {
  test('connects the account and redirects to the dashboard', async () => {
    const api = stubInstagramApi()
    try {
      const state = await startLogin('token-user-a')
      const res = await app.request(`${BASE}/callback?code=abc&state=${state}`)
      expect(res.status).toBe(302)
      const params = redirectParams(res)
      expect(params.get('instagram')).toBe('connected')
      expect(params.get('username')).toBe('demo_shop')
    } finally {
      api.restore()
    }
  })

  test('a state cannot be replayed', async () => {
    const api = stubInstagramApi()
    try {
      const state = await startLogin('token-user-a')
      await app.request(`${BASE}/callback?code=abc&state=${state}`)
      const replay = await app.request(`${BASE}/callback?code=abc&state=${state}`)
      expect(redirectParams(replay).get('instagram')).toBe('error')
      expect(api.calls.filter((call) => call.url.startsWith('https://api.instagram.com'))).toHaveLength(1)
    } finally {
      api.restore()
    }
  })

  test('an unknown state is refused without calling Instagram', async () => {
    const api = stubInstagramApi()
    try {
      const res = await app.request(`${BASE}/callback?code=abc&state=made-up`)
      const params = redirectParams(res)
      expect(params.get('instagram')).toBe('error')
      expect(params.get('reason')).toContain('expired')
      expect(api.calls).toHaveLength(0)
    } finally {
      api.restore()
    }
  })

  test('a cancelled login shows Instagram’s reason', async () => {
    const state = await startLogin('token-user-a')
    const res = await app.request(
      `${BASE}/callback?error=access_denied&error_reason=user_denied&error_description=The+user+denied+your+request&state=${state}`,
    )
    const params = redirectParams(res)
    expect(params.get('instagram')).toBe('error')
    expect(params.get('reason')).toBe('The user denied your request')
  })

  test('a missing code is reported', async () => {
    const state = await startLogin('token-user-a')
    const params = redirectParams(await app.request(`${BASE}/callback?state=${state}`))
    expect(params.get('instagram')).toBe('error')
    expect(params.get('reason')).toContain('authorization code')
  })

  test('an Instagram API failure is reported to the dashboard', async () => {
    const api = stubInstagramApi({
      longLived: { status: 400, body: { error: { message: 'Invalid OAuth access token', code: 190 } } },
    })
    try {
      const state = await startLogin('token-user-a')
      const params = redirectParams(await app.request(`${BASE}/callback?code=abc&state=${state}`))
      expect(params.get('instagram')).toBe('error')
      expect(params.get('reason')).toContain('Invalid OAuth access token')
    } finally {
      api.restore()
    }
  })
})

describe('GET and DELETE /instagram/connections', () => {
  async function connectAs(token: string): Promise<void> {
    const api = stubInstagramApi()
    try {
      const state = await startLogin(token)
      await app.request(`${BASE}/callback?code=abc&state=${state}`)
    } finally {
      api.restore()
    }
  }

  test('lists only the caller’s accounts and never exposes the token', async () => {
    await connectAs('token-user-a')

    const mine = await app.request(`${BASE}/connections`, { headers: auth('token-user-a') })
    expect(mine.status).toBe(200)
    const text = await mine.text()
    expect(text).not.toContain('long-lived-token')
    const list = JSON.parse(text) as Array<{ igUserId: string; username: string; subscribed: boolean }>
    expect(list).toHaveLength(1)
    expect(list[0]?.username).toBe('demo_shop')
    expect(list[0]?.subscribed).toBe(true)

    const others = await app.request(`${BASE}/connections`, { headers: auth('token-user-b') })
    expect(await others.json()).toEqual([])
  })

  test('requires a signed-in user to list', async () => {
    const res = await app.request(`${BASE}/connections`)
    expect(res.status).toBe(401)
  })

  test('another user cannot disconnect the account', async () => {
    await connectAs('token-user-a')
    const res = await app.request(`${BASE}/connections/17841400000000001`, {
      method: 'DELETE',
      headers: auth('token-user-b'),
    })
    expect(res.status).toBe(404)
  })

  test('the owner can disconnect the account', async () => {
    await connectAs('token-user-a')
    const res = await app.request(`${BASE}/connections/17841400000000001`, {
      method: 'DELETE',
      headers: auth('token-user-a'),
    })
    expect(res.status).toBe(200)
    const list = await app.request(`${BASE}/connections`, { headers: auth('token-user-a') })
    expect(await list.json()).toEqual([])
  })

  test('a non-numeric account id is rejected', async () => {
    const res = await app.request(`${BASE}/connections/..%2Fother`, {
      method: 'DELETE',
      headers: auth('token-user-a'),
    })
    expect(res.status).toBe(400)
  })
})
