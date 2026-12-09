import { logger } from '#/common/libs/logger.lib'
import { successResponseSchema } from '#/common/schemas/share.schema'
import { instagramWebhookPayloadSchema } from '#/features/instagram/v1/instagram.schema'
import { instagramService } from '#/features/instagram/v1/instagram.service'

import type { QueryInputSchema } from '#/common/types/app.type'
import type { TInstagramWebhookVerifyQuery } from '#/features/instagram/v1/instagram.type'
import type { Context, Env, Input } from 'hono'

const INSTAGRAM_OBJECT = 'instagram'

export const instagramController = {
  verifyWebhook: async <
    E extends Env,
    P extends string,
    I extends Input & QueryInputSchema<TInstagramWebhookVerifyQuery>,
  >(
    c: Context<E, P, I>,
  ) => {
    const query = c.req.valid('query')
    const mode = query['hub.mode']
    const challenge = query['hub.challenge']

    if (!instagramService.isVerifyTokenConfigured()) {
      logger.warn({ mode }, '❌ [INSTAGRAM] webhook verification refused: INSTAGRAM_VERIFY_TOKEN is not set')
      return c.text('Forbidden', 403)
    }

    const verified = instagramService.isWebhookVerificationValid(mode, query['hub.verify_token'])
    logger.info({ mode, verified, hasChallenge: Boolean(challenge) }, '🔑 [INSTAGRAM] webhook verification request')

    if (verified && challenge) {
      return c.text(challenge)
    }
    return c.text('Forbidden', 403)
  },

  receiveWebhook: async <E extends Env, P extends string, I extends Input>(c: Context<E, P, I>) => {
    const rawBody = await c.req.text()
    const signature = instagramService.verifyWebhookSignature(
      rawBody,
      c.req.header('x-hub-signature-256'),
      instagramService.getSigningSecrets(),
    )

    if (!signature.valid) {
      logger.warn(
        { reason: signature.reason, bodyBytes: rawBody.length },
        '❌ [INSTAGRAM] webhook signature INVALID (401)',
      )
      return c.json({ success: false, error: 'Invalid signature' }, 401)
    }

    let json: unknown
    try {
      json = JSON.parse(rawBody)
    } catch {
      logger.warn({ bodyBytes: rawBody.length }, '⚠️ [INSTAGRAM] webhook invalid JSON (400)')
      return c.json({ success: false, error: 'Invalid JSON payload' }, 400)
    }

    const parsed = instagramWebhookPayloadSchema.safeParse(json)
    if (!parsed.success || parsed.data.object !== INSTAGRAM_OBJECT) {
      logger.warn(
        { object: parsed.success ? parsed.data.object : undefined },
        '⚠️ [INSTAGRAM] webhook ignored: not an instagram event (400)',
      )
      return c.json({ success: false, error: 'Unknown event payload' }, 400)
    }

    logger.info(
      { matchedSecret: signature.matchedSecret, ...instagramService.summarizeWebhook(parsed.data) },
      '📥 [INSTAGRAM] webhook received',
    )
    return c.json(successResponseSchema.parse({ success: true }))
  },
}
