import { deleteCookie, getCookie, setCookie } from 'hono/cookie'

import ApplicationException from '#/common/exceptions/application.exception'
import { logger } from '#/common/libs/logger.lib'
import { successResponseSchema } from '#/common/schemas/share.schema'
import {
  instagramAuthorizeResponseSchema,
  instagramConnectionItemResponseSchema,
  instagramWebhookPayloadSchema,
} from '#/features/instagram/v1/instagram.schema'
import { instagramService } from '#/features/instagram/v1/instagram.service'

import type { ParamInputSchema, QueryInputSchema } from '#/common/types/app.type'
import type {
  TInstagramCallbackQuery,
  TInstagramConnectionParamPayload,
  TInstagramWebhookPayload,
  TInstagramWebhookVerifyQuery,
} from '#/features/instagram/v1/instagram.type'
import type { Context, Env, Input } from 'hono'

const INSTAGRAM_OBJECT = 'instagram'
const DASHBOARD_PATH = '/demo/'
const STATE_COOKIE = 'instagram_oauth_state'
const COOKIE_PATH = '/demo'
const STATE_COOKIE_MAX_AGE_SECONDS = 600

function currentUserId(c: { get: (key: string) => unknown }): string {
  const userId = c.get('user_id')
  return typeof userId === 'string' ? userId : ''
}

function redirectToDashboard(c: Context, params: Record<string, string>): Response {
  return c.redirect(`${DASHBOARD_PATH}?${new URLSearchParams(params).toString()}`)
}

function parseWebhookPayloads(json: unknown): TInstagramWebhookPayload[] | null {
  const items: unknown[] = Array.isArray(json) ? json : [json]
  const payloads: TInstagramWebhookPayload[] = []
  for (const item of items) {
    const parsed = instagramWebhookPayloadSchema.safeParse(item)
    if (!parsed.success || parsed.data.object !== INSTAGRAM_OBJECT) {
      return null
    }
    payloads.push(parsed.data)
  }
  return payloads.length > 0 ? payloads : null
}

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

    const payloads = parseWebhookPayloads(json)
    if (!payloads) {
      logger.warn({ bodyBytes: rawBody.length }, '⚠️ [INSTAGRAM] webhook ignored: not an instagram event (400)')
      return c.json({ success: false, error: 'Unknown event payload' }, 400)
    }

    for (const payload of payloads) {
      logger.info(
        { matchedSecret: signature.matchedSecret, ...instagramService.summarizeWebhook(payload) },
        '📥 [INSTAGRAM] webhook received',
      )
    }
    return c.json(successResponseSchema.parse({ success: true }))
  },

  authorize: async <E extends Env, P extends string, I extends Input>(c: Context<E, P, I>) => {
    if (!instagramService.isLoginConfigured()) {
      return c.json(
        { success: false, error: 'Instagram login is not configured. Set INSTAGRAM_APP_ID and INSTAGRAM_APP_SECRET.' },
        503,
      )
    }
    const { url, state } = await instagramService.createAuthorizeUrl(currentUserId(c))
    setCookie(c, STATE_COOKIE, state, {
      httpOnly: true,
      sameSite: 'Lax',
      path: COOKIE_PATH,
      maxAge: STATE_COOKIE_MAX_AGE_SECONDS,
      secure: instagramService.redirectUri().startsWith('https://'),
    })
    return c.json(instagramAuthorizeResponseSchema.parse({ url }))
  },

  callback: async <E extends Env, P extends string, I extends Input & QueryInputSchema<TInstagramCallbackQuery>>(
    c: Context<E, P, I>,
  ) => {
    const query = c.req.valid('query')
    const browserState = getCookie(c, STATE_COOKIE)
    deleteCookie(c, STATE_COOKIE, { path: COOKIE_PATH })

    if (!query.state || !browserState || browserState !== query.state) {
      logger.warn(
        { hasState: Boolean(query.state), hasBrowserState: Boolean(browserState) },
        '❌ [INSTAGRAM] callback state does not match this browser',
      )
      return redirectToDashboard(c, {
        instagram: 'error',
        reason: 'This Instagram login was not started from this browser. Please click Connect again.',
      })
    }

    const state = await instagramService.resolveCallbackState(query.state)

    if (query.error) {
      logger.warn({ error: query.error, reason: query.error_reason }, '⚠️ [INSTAGRAM] login cancelled or refused')
      return redirectToDashboard(c, {
        instagram: 'error',
        reason: query.error_description || query.error,
      })
    }
    if (!state) {
      return redirectToDashboard(c, {
        instagram: 'error',
        reason: 'Your Instagram login session expired. Please try again.',
      })
    }
    if (!query.code) {
      return redirectToDashboard(c, { instagram: 'error', reason: 'Instagram did not return an authorization code.' })
    }

    try {
      const connection = await instagramService.completeLogin(state.user_id, query.code)
      return redirectToDashboard(c, { instagram: 'connected', username: connection.username })
    } catch (error) {
      logger.error(error, '❌ [INSTAGRAM] login failed')
      const reason = error instanceof ApplicationException ? error.message : 'Could not connect the Instagram account.'
      return redirectToDashboard(c, { instagram: 'error', reason })
    }
  },

  listConnections: async <E extends Env, P extends string, I extends Input>(c: Context<E, P, I>) => {
    const connections = await instagramService.listConnections(currentUserId(c))
    return c.json(instagramConnectionItemResponseSchema.parse(connections))
  },

  deleteConnection: async <
    E extends Env,
    P extends string,
    I extends Input & ParamInputSchema<TInstagramConnectionParamPayload>,
  >(
    c: Context<E, P, I>,
  ) => {
    const { igUserId } = c.req.valid('param')
    const removed = await instagramService.disconnect(currentUserId(c), igUserId)
    if (!removed) {
      return c.json({ success: false, error: 'Instagram account not found' }, 404)
    }
    return c.json(successResponseSchema.parse({ success: true }))
  },
}
