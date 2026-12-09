import crypto from 'node:crypto'

import ApplicationException from '#/common/exceptions/application.exception'
import ObjectNotFoundException from '#/common/exceptions/object.not.found.exception'
import { logger } from '#/common/libs/logger.lib'
import { EHttpStatusCode } from '#/common/types/response.type'
import { formatToIso, getUtcTime } from '#/common/utils/datetime.util'
import { envVariables } from '#/factory'
import { instagramRepository } from '#/features/instagram/v1/instagram.repository'
import {
  instagramApiCommentListSchema,
  instagramApiCreatedSchema,
  instagramApiErrorSchema,
  instagramApiMediaListSchema,
  instagramApiMediaSchema,
  instagramCommentWebhookValueSchema,
  instagramLongLivedTokenResponseSchema,
  instagramProfileResponseSchema,
  instagramShortLivedTokenResponseSchema,
} from '#/features/instagram/v1/instagram.schema'

import type {
  IInstagramAuthorizeRequest,
  IInstagramCommentEvent,
  IInstagramHttpResult,
  IInstagramSignatureResult,
  IInstagramSigningSecret,
  TInstagramApiComment,
  TInstagramApiMedia,
  TInstagramApiReply,
  TInstagramCommentResponse,
  TInstagramConnectionRecord,
  TInstagramConnectionResponse,
  TInstagramCreatedReplyResponse,
  TInstagramLongLivedTokenResponse,
  TInstagramMediaDetailResponse,
  TInstagramMediaPageResponse,
  TInstagramMediaResponse,
  TInstagramOAuthState,
  TInstagramProfile,
  TInstagramReplyResponse,
  TInstagramShortLivedToken,
  TInstagramWebhookPayload,
  TInstagramWebhookSummary,
} from '#/features/instagram/v1/instagram.type'

const SIGNATURE_PREFIX = 'sha256='
const PLACEHOLDER_SECRETS = new Set(['', '<secret>'])
const MESSAGING_ENVELOPE_KEYS = new Set(['sender', 'recipient', 'timestamp'])

const AUTHORIZE_URL = 'https://www.instagram.com/oauth/authorize'
const SHORT_LIVED_TOKEN_URL = 'https://api.instagram.com/oauth/access_token'
const GRAPH_URL = 'https://graph.instagram.com'
const PROFILE_FIELDS = 'user_id,username,name,profile_picture_url,account_type'
const WEBHOOK_FIELDS = 'comments,messages'
const OAUTH_STATE_TTL_MINUTES = 10
const CODE_FRAGMENT_SUFFIX = '#_'
const CALLBACK_PATH = '/demo/api/v1/instagram/callback'
const MEDIA_FIELDS = 'id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,comments_count,like_count'
const REPLY_FIELDS = 'id,text,timestamp,username,like_count,hidden'
const COMMENT_FIELDS = `${REPLY_FIELDS},replies{${REPLY_FIELDS}}`
const MEDIA_PAGE_SIZE = '24'
const COMMENT_PAGE_SIZE = '50'
const COMMENTS_FIELD = 'comments'
const EXPIRED_TOKEN_CODE = 190

function errorCode(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    return String(error.code)
  }
  return undefined
}

async function requestJson(url: string, init?: RequestInit): Promise<IInstagramHttpResult> {
  let res: Response
  let text: string
  try {
    res = await fetch(url, init)
    text = await res.text()
  } catch (error) {
    logger.error(
      {
        host: new URL(url).host,
        errorName: error instanceof Error ? error.name : 'unknown',
        errorCode: errorCode(error),
      },
      '❌ [INSTAGRAM] could not reach the Instagram API',
    )
    throw new ApplicationException('Could not reach Instagram. Please try again.')
  }
  let body: unknown = null
  if (text) {
    try {
      body = JSON.parse(text)
    } catch {
      body = { error_message: text.slice(0, 200) }
    }
  }
  return { ok: res.ok, status: res.status, body }
}

function describeApiError(body: unknown): string {
  const parsed = instagramApiErrorSchema.safeParse(body)
  if (!parsed.success) {
    return 'unexpected response'
  }
  if (parsed.data.error_message) {
    return parsed.data.error_message
  }
  const { error } = parsed.data
  if (typeof error === 'string') {
    return error
  }
  return error?.message ?? 'unexpected response'
}

function apiErrorCode(body: unknown): number | undefined {
  const parsed = instagramApiErrorSchema.safeParse(body)
  if (!parsed.success || typeof parsed.data.error !== 'object') {
    return undefined
  }
  return parsed.data.error.code
}

function rejectApiCall(action: string, result: IInstagramHttpResult): never {
  const reason = describeApiError(result.body)
  const code = apiErrorCode(result.body)
  logger.warn({ status: result.status, code, reason }, `⚠️ [INSTAGRAM] ${action} failed`)
  if (code === EXPIRED_TOKEN_CODE) {
    throw new ApplicationException(
      'The Instagram login for this account has expired. Disconnect it and connect it again.',
      EHttpStatusCode.UNAUTHORIZED,
    )
  }
  throw new ApplicationException(`Instagram refused to ${action}: ${reason}`, EHttpStatusCode.BAD_REQUEST)
}

function byOldestFirst(a: TInstagramApiReply, b: TInstagramApiReply): number {
  return (a.timestamp ?? '').localeCompare(b.timestamp ?? '')
}

function toMediaResponse(media: TInstagramApiMedia): TInstagramMediaResponse {
  return {
    id: media.id,
    caption: media.caption ?? '',
    mediaType: media.media_type ?? 'IMAGE',
    mediaUrl: media.media_url ?? null,
    thumbnailUrl: media.thumbnail_url ?? null,
    permalink: media.permalink ?? null,
    timestamp: media.timestamp ?? null,
    commentsCount: media.comments_count ?? 0,
    likeCount: media.like_count ?? null,
  }
}

function toReplyResponse(reply: TInstagramApiReply, ownUsername: string): TInstagramReplyResponse {
  const username = reply.username ?? ''
  return {
    id: reply.id,
    text: reply.text ?? '',
    username,
    timestamp: reply.timestamp ?? null,
    likeCount: reply.like_count ?? 0,
    hidden: reply.hidden ?? false,
    isOwn: username !== '' && username === ownUsername,
  }
}

function toCommentResponse(comment: TInstagramApiComment, ownUsername: string): TInstagramCommentResponse {
  const replies = [...(comment.replies?.data ?? [])].sort(byOldestFirst)
  return {
    ...toReplyResponse(comment, ownUsername),
    replies: replies.map((reply) => toReplyResponse(reply, ownUsername)),
  }
}

function graphUrl(path: string, params: Record<string, string>): string {
  return `${GRAPH_URL}/${envVariables.FACEBOOK_GRAPH_VERSION}/${path}?${new URLSearchParams(params).toString()}`
}

function toResponse(record: TInstagramConnectionRecord): TInstagramConnectionResponse {
  return {
    igUserId: record.ig_user_id,
    username: record.username,
    name: record.name,
    profilePictureUrl: record.profile_picture_url,
    accountType: record.account_type,
    permissions: record.permissions,
    subscribed: record.subscribed,
    tokenExpiresAt: record.token_expires_at,
    createdAt: record.created_at,
  }
}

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
      if (entry.field) {
        events.push(`${entry.field}@${accountId}`)
      }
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

  isLoginConfigured(): boolean {
    return Boolean(envVariables.INSTAGRAM_APP_ID) && Boolean(envVariables.INSTAGRAM_APP_SECRET)
  },

  redirectUri(): string {
    if (envVariables.INSTAGRAM_REDIRECT_URI) {
      return envVariables.INSTAGRAM_REDIRECT_URI
    }
    const siteRoot = envVariables.BASE_URL.replace(/\/+$/, '').replace(/\/demo$/, '')
    return `${siteRoot}${CALLBACK_PATH}`
  },

  buildAuthorizeUrl(state: string): string {
    const params = new URLSearchParams({
      client_id: envVariables.INSTAGRAM_APP_ID ?? '',
      redirect_uri: instagramService.redirectUri(),
      response_type: 'code',
      scope: envVariables.INSTAGRAM_SCOPE,
      state,
      force_reauth: 'true',
    })
    return `${AUTHORIZE_URL}?${params.toString()}`
  },

  async createAuthorizeUrl(userId: string): Promise<IInstagramAuthorizeRequest> {
    const state = crypto.randomUUID()
    await instagramRepository.saveOAuthState(state, { user_id: userId, created_at: formatToIso() })
    return { url: instagramService.buildAuthorizeUrl(state), state }
  },

  async resolveCallbackState(state: string): Promise<TInstagramOAuthState | null> {
    const record = await instagramRepository.consumeOAuthState(state)
    if (!record) {
      return null
    }
    const expiresAt = getUtcTime(record.created_at).add(OAUTH_STATE_TTL_MINUTES, 'minute')
    return expiresAt.isAfter(getUtcTime()) ? record : null
  },

  async exchangeCodeForShortLivedToken(code: string): Promise<TInstagramShortLivedToken> {
    const cleanCode = code.endsWith(CODE_FRAGMENT_SUFFIX) ? code.slice(0, -CODE_FRAGMENT_SUFFIX.length) : code
    const result = await requestJson(SHORT_LIVED_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: envVariables.INSTAGRAM_APP_ID ?? '',
        client_secret: envVariables.INSTAGRAM_APP_SECRET ?? '',
        grant_type: 'authorization_code',
        redirect_uri: instagramService.redirectUri(),
        code: cleanCode,
      }).toString(),
    })
    const parsed = instagramShortLivedTokenResponseSchema.safeParse(result.body)
    if (!result.ok || !parsed.success) {
      const reason = describeApiError(result.body)
      logger.error({ status: result.status, reason }, '❌ [INSTAGRAM] code exchange failed')
      throw new ApplicationException(`Instagram did not accept the login: ${reason}`)
    }
    return parsed.data
  },

  async exchangeForLongLivedToken(shortLivedToken: string): Promise<TInstagramLongLivedTokenResponse> {
    const url = `${GRAPH_URL}/access_token?${new URLSearchParams({
      grant_type: 'ig_exchange_token',
      client_secret: envVariables.INSTAGRAM_APP_SECRET ?? '',
      access_token: shortLivedToken,
    }).toString()}`
    const result = await requestJson(url)
    const parsed = instagramLongLivedTokenResponseSchema.safeParse(result.body)
    if (!result.ok || !parsed.success) {
      const reason = describeApiError(result.body)
      logger.error({ status: result.status, reason }, '❌ [INSTAGRAM] long-lived token exchange failed')
      throw new ApplicationException(`Could not get a long-lived Instagram token: ${reason}`)
    }
    return parsed.data
  },

  async getProfile(accessToken: string): Promise<TInstagramProfile> {
    const result = await requestJson(graphUrl('me', { fields: PROFILE_FIELDS, access_token: accessToken }))
    const parsed = instagramProfileResponseSchema.safeParse(result.body)
    if (!result.ok || !parsed.success) {
      const reason = describeApiError(result.body)
      logger.error({ status: result.status, reason }, '❌ [INSTAGRAM] profile fetch failed')
      throw new ApplicationException(`Could not read the Instagram profile: ${reason}`)
    }
    return parsed.data
  },

  async subscribeToWebhooks(igUserId: string, accessToken: string): Promise<boolean> {
    try {
      const result = await requestJson(
        graphUrl(`${igUserId}/subscribed_apps`, { subscribed_fields: WEBHOOK_FIELDS, access_token: accessToken }),
        { method: 'POST' },
      )
      const success =
        result.ok &&
        typeof result.body === 'object' &&
        result.body !== null &&
        'success' in result.body &&
        result.body.success === true
      if (!success) {
        logger.warn(
          { igUserId, status: result.status, reason: describeApiError(result.body) },
          '⚠️ [INSTAGRAM] webhook subscription failed',
        )
      }
      return success
    } catch (error) {
      logger.error(error, '❌ [INSTAGRAM] webhook subscription request failed')
      return false
    }
  },

  async completeLogin(userId: string, code: string): Promise<TInstagramConnectionResponse> {
    const shortLived = await instagramService.exchangeCodeForShortLivedToken(code)
    const longLived = await instagramService.exchangeForLongLivedToken(shortLived.access_token)
    const profile = await instagramService.getProfile(longLived.access_token)
    const subscribed = await instagramService.subscribeToWebhooks(profile.user_id, longLived.access_token)

    const existing = await instagramRepository.getConnection(userId, profile.user_id)
    const now = formatToIso()
    const record: TInstagramConnectionRecord = {
      user_id: userId,
      ig_user_id: profile.user_id,
      username: profile.username,
      name: profile.name ?? null,
      profile_picture_url: profile.profile_picture_url ?? null,
      account_type: profile.account_type ?? null,
      access_token: longLived.access_token,
      token_expires_at: formatToIso(getUtcTime().add(longLived.expires_in, 'second').valueOf()),
      permissions: shortLived.permissions,
      subscribed,
      created_at: existing?.created_at ?? now,
      updated_at: now,
    }
    await instagramRepository.saveConnection(record)
    logger.info(
      { igUserId: record.ig_user_id, username: record.username, subscribed, permissions: record.permissions },
      '✅ [INSTAGRAM] account connected',
    )
    return toResponse(record)
  },

  async listConnections(userId: string): Promise<TInstagramConnectionResponse[]> {
    const records = await instagramRepository.listConnections(userId)
    return records.map(toResponse)
  },

  async disconnect(userId: string, igUserId: string): Promise<boolean> {
    const existing = await instagramRepository.getConnection(userId, igUserId)
    if (!existing) {
      return false
    }
    await instagramRepository.deleteConnection(userId, igUserId)
    logger.info({ igUserId }, '🔌 [INSTAGRAM] account disconnected')
    return true
  },
  async getAuthorizedConnection(userId: string, igUserId: string): Promise<TInstagramConnectionRecord> {
    const connection = await instagramRepository.getConnection(userId, igUserId)
    if (!connection) {
      throw new ObjectNotFoundException('Instagram account not found')
    }
    return connection
  },

  async listOwnedAccountIds(userId: string): Promise<Set<string>> {
    const records = await instagramRepository.listConnections(userId)
    return new Set(records.map((record) => record.ig_user_id))
  },

  async listMedia(userId: string, igUserId: string, after?: string): Promise<TInstagramMediaPageResponse> {
    const connection = await instagramService.getAuthorizedConnection(userId, igUserId)
    const params: Record<string, string> = {
      fields: MEDIA_FIELDS,
      limit: MEDIA_PAGE_SIZE,
      access_token: connection.access_token,
    }
    if (after) {
      params.after = after
    }
    const result = await requestJson(graphUrl(`${igUserId}/media`, params))
    const parsed = instagramApiMediaListSchema.safeParse(result.body)
    if (!result.ok || !parsed.success) {
      return rejectApiCall('list the posts', result)
    }
    const nextCursor = parsed.data.paging?.next ? (parsed.data.paging.cursors?.after ?? null) : null
    return { items: parsed.data.data.map(toMediaResponse), nextCursor }
  },

  async getMediaDetail(userId: string, igUserId: string, mediaId: string): Promise<TInstagramMediaDetailResponse> {
    const connection = await instagramService.getAuthorizedConnection(userId, igUserId)
    const [mediaResult, commentsResult] = await Promise.all([
      requestJson(graphUrl(mediaId, { fields: MEDIA_FIELDS, access_token: connection.access_token })),
      requestJson(
        graphUrl(`${mediaId}/comments`, {
          fields: COMMENT_FIELDS,
          limit: COMMENT_PAGE_SIZE,
          access_token: connection.access_token,
        }),
      ),
    ])
    const media = instagramApiMediaSchema.safeParse(mediaResult.body)
    if (!mediaResult.ok || !media.success) {
      return rejectApiCall('open the post', mediaResult)
    }
    const comments = instagramApiCommentListSchema.safeParse(commentsResult.body)
    if (!commentsResult.ok || !comments.success) {
      return rejectApiCall('load the comments', commentsResult)
    }
    return {
      media: toMediaResponse(media.data),
      comments: comments.data.data.map((comment) => toCommentResponse(comment, connection.username)),
      hasMoreComments: Boolean(comments.data.paging?.next),
    }
  },

  async replyToComment(
    userId: string,
    igUserId: string,
    commentId: string,
    message: string,
  ): Promise<TInstagramCreatedReplyResponse> {
    const connection = await instagramService.getAuthorizedConnection(userId, igUserId)
    const result = await requestJson(
      graphUrl(`${commentId}/replies`, { message, access_token: connection.access_token }),
      { method: 'POST' },
    )
    const parsed = instagramApiCreatedSchema.safeParse(result.body)
    if (!result.ok || !parsed.success) {
      return rejectApiCall('post the reply', result)
    }
    logger.info({ igUserId, commentId, replyId: parsed.data.id }, '💬 [INSTAGRAM] replied to a comment')
    return { id: parsed.data.id }
  },

  extractCommentEvents(payload: TInstagramWebhookPayload): IInstagramCommentEvent[] {
    const events: IInstagramCommentEvent[] = []
    for (const entry of payload.entry) {
      if (!entry.id) {
        continue
      }
      const values: unknown[] = entry.changes
        .filter((change) => change.field === COMMENTS_FIELD)
        .map((change) => change.value)
      if (entry.field === COMMENTS_FIELD) {
        values.push(entry.value)
      }
      for (const value of values) {
        const parsed = instagramCommentWebhookValueSchema.safeParse(value)
        if (parsed.success) {
          events.push({ igUserId: entry.id, mediaId: parsed.data.media?.id ?? null, commentId: parsed.data.id })
        }
      }
    }
    return events
  },
}
