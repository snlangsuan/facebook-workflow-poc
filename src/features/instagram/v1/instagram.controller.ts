import { deleteCookie, getCookie, setCookie } from 'hono/cookie'

import ApplicationException from '#/common/exceptions/application.exception'
import { HttpException } from '#/common/exceptions/http.exception'
import { logger } from '#/common/libs/logger.lib'
import { successResponseSchema } from '#/common/schemas/share.schema'
import {
  instagramAuthorizeResponseSchema,
  instagramConnectionItemResponseSchema,
  instagramConversationDetailResponseSchema,
  instagramConversationItemResponseSchema,
  instagramCreatedReplyResponseSchema,
  instagramMediaDetailResponseSchema,
  instagramMediaPageResponseSchema,
  instagramMessageResponseSchema,
  instagramWebhookPayloadSchema,
} from '#/features/instagram/v1/instagram.schema'
import { instagramService } from '#/features/instagram/v1/instagram.service'
import { sseBroker } from '#/features/interactions/v1/interaction.service'

import type { JsonInputSchema, ParamInputSchema, QueryInputSchema } from '#/common/types/app.type'
import type {
  TInstagramCallbackQuery,
  TInstagramCommentParamPayload,
  TInstagramCommentVisibilityPayload,
  TInstagramConnectionParamPayload,
  TInstagramConversationParamPayload,
  TInstagramMediaListQuery,
  TInstagramMediaParamPayload,
  TInstagramReplyPayload,
  TInstagramSendMessagePayload,
  TInstagramWebhookPayload,
  TInstagramWebhookVerifyQuery,
} from '#/features/instagram/v1/instagram.type'
import type { Context, Env, Input } from 'hono'

const INSTAGRAM_OBJECT = 'instagram'
const DASHBOARD_PATH = '/demo/'
const STATE_COOKIE = 'instagram_oauth_state'
const COOKIE_PATH = '/demo'
const STATE_COOKIE_MAX_AGE_SECONDS = 600
const COMMENT_EVENT = 'instagram_comment'
const MESSAGE_EVENT = 'instagram_message'

function currentUserId(c: { get: (key: string) => unknown }): string {
  const userId = c.get('user_id')
  return typeof userId === 'string' ? userId : ''
}

function redirectToDashboard(c: Context, params: Record<string, string>): Response {
  return c.redirect(`${DASHBOARD_PATH}?${new URLSearchParams(params).toString()}`)
}

function errorResponse(c: Context, error: unknown): Response {
  if (error instanceof HttpException) {
    return c.json({ success: false, error: error.message }, error.statusCode)
  }
  logger.error(error, '❌ [INSTAGRAM] request failed')
  return c.json({ success: false, error: 'Something went wrong. Please try again.' }, 500)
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
      try {
        await instagramService.rememberCommentAuthors(payload)
      } catch (error) {
        logger.error(
          { errorName: error instanceof Error ? error.name : 'unknown' },
          '❌ [INSTAGRAM] could not store a comment author',
        )
      }
      for (const event of instagramService.extractCommentEvents(payload)) {
        sseBroker.broadcast(COMMENT_EVENT, event, event.igUserId)
      }
      try {
        for (const event of await instagramService.recordMessagingEvents(payload)) {
          sseBroker.broadcast(MESSAGE_EVENT, event, event.igUserId)
        }
      } catch (error) {
        logger.error(
          { errorName: error instanceof Error ? error.name : 'unknown' },
          '❌ [INSTAGRAM] could not store a direct message',
        )
      }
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
  listMedia: async <
    E extends Env,
    P extends string,
    I extends Input & ParamInputSchema<TInstagramConnectionParamPayload> & QueryInputSchema<TInstagramMediaListQuery>,
  >(
    c: Context<E, P, I>,
  ) => {
    const { igUserId } = c.req.valid('param')
    const { after } = c.req.valid('query')
    try {
      const page = await instagramService.listMedia(currentUserId(c), igUserId, after)
      return c.json(instagramMediaPageResponseSchema.parse(page))
    } catch (error) {
      return errorResponse(c, error)
    }
  },

  getMedia: async <E extends Env, P extends string, I extends Input & ParamInputSchema<TInstagramMediaParamPayload>>(
    c: Context<E, P, I>,
  ) => {
    const { igUserId, mediaId } = c.req.valid('param')
    try {
      const detail = await instagramService.getMediaDetail(currentUserId(c), igUserId, mediaId)
      return c.json(instagramMediaDetailResponseSchema.parse(detail))
    } catch (error) {
      return errorResponse(c, error)
    }
  },

  replyToComment: async <
    E extends Env,
    P extends string,
    I extends Input & ParamInputSchema<TInstagramCommentParamPayload> & JsonInputSchema<TInstagramReplyPayload>,
  >(
    c: Context<E, P, I>,
  ) => {
    const { igUserId, commentId } = c.req.valid('param')
    const { message } = c.req.valid('json')
    try {
      const reply = await instagramService.replyToComment(currentUserId(c), igUserId, commentId, message)
      return c.json(instagramCreatedReplyResponseSchema.parse(reply), 201)
    } catch (error) {
      return errorResponse(c, error)
    }
  },

  createComment: async <
    E extends Env,
    P extends string,
    I extends Input & ParamInputSchema<TInstagramMediaParamPayload> & JsonInputSchema<TInstagramReplyPayload>,
  >(
    c: Context<E, P, I>,
  ) => {
    const { igUserId, mediaId } = c.req.valid('param')
    const { message } = c.req.valid('json')
    try {
      const comment = await instagramService.createComment(currentUserId(c), igUserId, mediaId, message)
      return c.json(instagramCreatedReplyResponseSchema.parse(comment), 201)
    } catch (error) {
      return errorResponse(c, error)
    }
  },

  setCommentVisibility: async <
    E extends Env,
    P extends string,
    I extends Input &
      ParamInputSchema<TInstagramCommentParamPayload> &
      JsonInputSchema<TInstagramCommentVisibilityPayload>,
  >(
    c: Context<E, P, I>,
  ) => {
    const { igUserId, commentId } = c.req.valid('param')
    const { hidden } = c.req.valid('json')
    try {
      await instagramService.setCommentHidden(currentUserId(c), igUserId, commentId, hidden)
      return c.json(successResponseSchema.parse({ success: true }))
    } catch (error) {
      return errorResponse(c, error)
    }
  },

  deleteComment: async <
    E extends Env,
    P extends string,
    I extends Input & ParamInputSchema<TInstagramCommentParamPayload>,
  >(
    c: Context<E, P, I>,
  ) => {
    const { igUserId, commentId } = c.req.valid('param')
    try {
      await instagramService.deleteComment(currentUserId(c), igUserId, commentId)
      return c.json(successResponseSchema.parse({ success: true }))
    } catch (error) {
      return errorResponse(c, error)
    }
  },

  listConversations: async <
    E extends Env,
    P extends string,
    I extends Input & ParamInputSchema<TInstagramConnectionParamPayload>,
  >(
    c: Context<E, P, I>,
  ) => {
    const { igUserId } = c.req.valid('param')
    try {
      const conversations = await instagramService.listConversations(currentUserId(c), igUserId)
      return c.json(instagramConversationItemResponseSchema.parse(conversations))
    } catch (error) {
      return errorResponse(c, error)
    }
  },

  getConversation: async <
    E extends Env,
    P extends string,
    I extends Input & ParamInputSchema<TInstagramConversationParamPayload>,
  >(
    c: Context<E, P, I>,
  ) => {
    const { igUserId, igsid } = c.req.valid('param')
    try {
      const detail = await instagramService.getConversationDetail(currentUserId(c), igUserId, igsid)
      return c.json(instagramConversationDetailResponseSchema.parse(detail))
    } catch (error) {
      return errorResponse(c, error)
    }
  },

  sendMessage: async <
    E extends Env,
    P extends string,
    I extends Input &
      ParamInputSchema<TInstagramConversationParamPayload> &
      JsonInputSchema<TInstagramSendMessagePayload>,
  >(
    c: Context<E, P, I>,
  ) => {
    const { igUserId, igsid } = c.req.valid('param')
    const { text } = c.req.valid('json')
    try {
      const message = await instagramService.sendMessage(currentUserId(c), igUserId, igsid, text)
      sseBroker.broadcast(MESSAGE_EVENT, { igUserId, igsid }, igUserId)
      return c.json(instagramMessageResponseSchema.parse(message), 201)
    } catch (error) {
      return errorResponse(c, error)
    }
  },
}
