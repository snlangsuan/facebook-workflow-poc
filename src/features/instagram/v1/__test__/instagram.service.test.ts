import crypto from 'node:crypto'

import { describe, expect, test } from 'bun:test'

import type { TInstagramWebhookPayload } from '#/features/instagram/v1/instagram.type'

Object.assign(process.env, {
  NODE_ENV: 'test',
  BASE_URL: 'https://example.test',
  GOOGLE_PROJECT_ID: 'test-project',
  GOOGLE_AUTH_CLIENT_EMAIL: 'test@example.test',
  GOOGLE_AUTH_PRIVATE_KEY: 'test-key',
  FACEBOOK_APP_SECRET: 'facebook-test-secret',
  INSTAGRAM_APP_SECRET: 'instagram-test-secret',
  INSTAGRAM_VERIFY_TOKEN: 'instagram-test-verify-token',
})

const { instagramService } = await import('#/features/instagram/v1/instagram.service')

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
