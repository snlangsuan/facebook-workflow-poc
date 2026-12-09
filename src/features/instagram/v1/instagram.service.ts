import crypto from 'node:crypto'

import { envVariables } from '#/factory'

import type {
  IInstagramSignatureResult,
  IInstagramSigningSecret,
  TInstagramWebhookPayload,
  TInstagramWebhookSummary,
} from '#/features/instagram/v1/instagram.type'

const SIGNATURE_PREFIX = 'sha256='
const PLACEHOLDER_SECRETS = new Set(['', '<secret>'])
const MESSAGING_ENVELOPE_KEYS = new Set(['sender', 'recipient', 'timestamp'])

export const instagramService = {
  isWebhookVerificationValid(mode: string | undefined, token: string | undefined): boolean {
    const expectedToken = envVariables.INSTAGRAM_VERIFY_TOKEN
    if (!expectedToken) {
      return false
    }
    return mode === 'subscribe' && token === expectedToken
  },

  isVerifyTokenConfigured(): boolean {
    return Boolean(envVariables.INSTAGRAM_VERIFY_TOKEN)
  },

  getSigningSecrets(): IInstagramSigningSecret[] {
    const candidates: IInstagramSigningSecret[] = [
      { name: 'INSTAGRAM_APP_SECRET', secret: envVariables.INSTAGRAM_APP_SECRET ?? '' },
      { name: 'FACEBOOK_APP_SECRET', secret: envVariables.FACEBOOK_APP_SECRET },
    ]
    return candidates.filter((candidate) => !PLACEHOLDER_SECRETS.has(candidate.secret))
  },

  verifyWebhookSignature(
    rawBody: string,
    signatureHeader: string | undefined,
    secrets: IInstagramSigningSecret[],
  ): IInstagramSignatureResult {
    if (secrets.length === 0) {
      return { valid: false, reason: 'no app secret configured (set INSTAGRAM_APP_SECRET)' }
    }
    if (!signatureHeader || !signatureHeader.startsWith(SIGNATURE_PREFIX)) {
      return { valid: false, reason: 'missing or malformed X-Hub-Signature-256 header' }
    }

    const received = Buffer.from(signatureHeader.slice(SIGNATURE_PREFIX.length), 'hex')
    for (const { name, secret } of secrets) {
      const expected = crypto.createHmac('sha256', secret).update(rawBody).digest()
      if (expected.length === received.length && crypto.timingSafeEqual(expected, received)) {
        return { valid: true, reason: 'ok', matchedSecret: name }
      }
    }
    return { valid: false, reason: 'signature mismatch (check INSTAGRAM_APP_SECRET)' }
  },

  summarizeWebhook(payload: TInstagramWebhookPayload): TInstagramWebhookSummary {
    const events: string[] = []
    for (const entry of payload.entry) {
      const accountId = entry.id ?? 'unknown'
      for (const item of entry.messaging) {
        const kind = Object.keys(item).find((key) => !MESSAGING_ENVELOPE_KEYS.has(key)) ?? 'unknown'
        events.push(`messaging:${kind}@${accountId}`)
      }
      for (const change of entry.changes) {
        events.push(`${change.field}@${accountId}`)
      }
    }
    return { object: payload.object, entries: payload.entry.length, events }
  },
}
