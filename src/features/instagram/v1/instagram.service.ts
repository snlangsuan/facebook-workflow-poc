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
  instagramApiSentMessageSchema,
  instagramApiSuccessSchema,
  instagramApiUserProfileSchema,
  instagramCommentWebhookValueSchema,
  instagramMessagingEventSchema,
  instagramLongLivedTokenResponseSchema,
  instagramProfileResponseSchema,
  instagramShortLivedTokenResponseSchema,
} from '#/features/instagram/v1/instagram.schema'

import type {
  IInstagramAuthorizeRequest,
  IInstagramCommentAuthorContext,
  IInstagramCommentEvent,
  IInstagramMessageEvent,
  IInstagramResolvedAuthor,
  IInstagramHttpResult,
  IInstagramSignatureResult,
  IInstagramSigningSecret,
  TInstagramApiComment,
  TInstagramApiMedia,
  TInstagramApiReply,
  TInstagramApiUserProfile,
  TInstagramCommentAuthorRecord,
  TInstagramCommentResponse,
  TInstagramConnectionRecord,
  TInstagramConnectionResponse,
  TInstagramConversationDetailResponse,
  TInstagramConversationRecord,
  TInstagramConversationResponse,
  TInstagramCreatedReplyResponse,
  TInstagramLongLivedTokenResponse,
  TInstagramMediaDetailResponse,
  TInstagramMediaPageResponse,
  TInstagramMediaResponse,
  TInstagramMessageRecord,
  TInstagramMessageResponse,
  TInstagramMessagingEvent,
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
const DETAILED_REPLY_FIELDS = `${REPLY_FIELDS},from{id,username},parent_id`
const DETAILED_COMMENT_FIELDS = `${DETAILED_REPLY_FIELDS},replies{${DETAILED_REPLY_FIELDS}}`
const INVALID_PARAMETER_CODE = 100
const NUMERIC_ID = /^\d+$/
const MEDIA_PAGE_SIZE = '24'
const COMMENT_PAGE_SIZE = '50'
const COMMENTS_FIELD = 'comments'
const EXPIRED_TOKEN_CODE = 190
const USER_PROFILE_FIELDS = 'name,username,profile_pic'
const REPLY_WINDOW_HOURS = 24
const PROFILE_REFRESH_HOURS = 24
const PREVIEW_LENGTH = 200
const SECONDS_TIMESTAMP_LIMIT = 1e12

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

function directUsername(item: TInstagramApiReply): string {
  return item.username || item.from?.username || ''
}

function resolveAuthor(item: TInstagramApiReply, context: IInstagramCommentAuthorContext): IInstagramResolvedAuthor {
  const cached = context.cachedAuthors.get(item.id)
  const username = directUsername(item) || context.knownUsernames.get(item.id) || cached?.username || ''
  const fromId = item.from?.id ?? cached?.from_id ?? null
  const isOwn = fromId === context.igUserId || (username !== '' && username === context.ownUsername)
  return { username: username || (isOwn ? context.ownUsername : ''), isOwn }
}

function toReplyResponse(reply: TInstagramApiReply, context: IInstagramCommentAuthorContext): TInstagramReplyResponse {
  const author = resolveAuthor(reply, context)
  return {
    id: reply.id,
    text: reply.text ?? '',
    username: author.username,
    timestamp: reply.timestamp ?? null,
    likeCount: reply.like_count ?? 0,
    hidden: reply.hidden ?? false,
    isOwn: author.isOwn,
  }
}

function toCommentResponse(
  comment: TInstagramApiComment,
  context: IInstagramCommentAuthorContext,
): TInstagramCommentResponse {
  const replies = [...(comment.replies?.data ?? [])].sort(byOldestFirst)
  return {
    ...toReplyResponse(comment, context),
    replies: replies.map((reply) => toReplyResponse(reply, context)),
  }
}

function commentWebhookValues(payload: TInstagramWebhookPayload): Array<{ igUserId: string; value: unknown }> {
  const values: Array<{ igUserId: string; value: unknown }> = []
  for (const entry of payload.entry) {
    if (!entry.id) {
      continue
    }
    const igUserId = entry.id
    for (const change of entry.changes) {
      if (change.field === COMMENTS_FIELD) {
        values.push({ igUserId, value: change.value })
      }
    }
    if (entry.field === COMMENTS_FIELD) {
      values.push({ igUserId, value: entry.value })
    }
  }
  return values
}

function graphUrl(path: string, params: Record<string, string>): string {
  const query = new URLSearchParams(params).toString()
  return `${GRAPH_URL}/${envVariables.FACEBOOK_GRAPH_VERSION}/${path}${query ? `?${query}` : ''}`
}

function webhookTimeToIso(value: number | string | undefined): string {
  const numeric = typeof value === 'string' ? Number(value) : value
  if (!numeric || !Number.isFinite(numeric)) {
    return formatToIso()
  }
  return formatToIso(numeric < SECONDS_TIMESTAMP_LIMIT ? numeric * 1000 : numeric)
}

function previewText(record: TInstagramMessageRecord): string {
  if (record.text) {
    return record.text.slice(0, PREVIEW_LENGTH)
  }
  if (record.attachments.length > 0) {
    return 'Sent an attachment'
  }
  return record.unsupported ? 'Unsupported message' : ''
}

function isProfileStale(conversation: TInstagramConversationRecord): boolean {
  if (!conversation.profile_fetched_at) {
    return true
  }
  return getUtcTime(conversation.profile_fetched_at).add(PROFILE_REFRESH_HOURS, 'hour').isBefore(getUtcTime())
}

function emptyConversation(igUserId: string, igsid: string, at: string): TInstagramConversationRecord {
  return {
    ig_user_id: igUserId,
    igsid,
    username: null,
    name: null,
    profile_pic: null,
    profile_fetched_at: null,
    last_text: '',
    last_direction: 'in',
    last_message_at: at,
    last_incoming_at: null,
    unread_count: 0,
    updated_at: at,
  }
}

function withMessage(
  conversation: TInstagramConversationRecord,
  message: TInstagramMessageRecord,
): TInstagramConversationRecord {
  const isLatest = !getUtcTime(message.sent_at).isBefore(getUtcTime(conversation.last_message_at))
  const incoming = message.direction === 'in'
  const lastIncoming =
    incoming &&
    (!conversation.last_incoming_at || getUtcTime(message.sent_at).isAfter(getUtcTime(conversation.last_incoming_at)))
      ? message.sent_at
      : conversation.last_incoming_at
  return {
    ...conversation,
    last_text: isLatest ? previewText(message) : conversation.last_text,
    last_direction: isLatest ? message.direction : conversation.last_direction,
    last_message_at: isLatest ? message.sent_at : conversation.last_message_at,
    last_incoming_at: lastIncoming,
    unread_count: incoming ? conversation.unread_count + 1 : conversation.unread_count,
    updated_at: formatToIso(),
  }
}

function toConversationResponse(record: TInstagramConversationRecord): TInstagramConversationResponse {
  return {
    igsid: record.igsid,
    username: record.username,
    name: record.name,
    profilePic: record.profile_pic,
    lastText: record.last_text,
    lastDirection: record.last_direction,
    lastMessageAt: record.last_message_at,
    unreadCount: record.unread_count,
    replyWindowEndsAt: record.last_incoming_at
      ? formatToIso(getUtcTime(record.last_incoming_at).add(REPLY_WINDOW_HOURS, 'hour').valueOf())
      : null,
  }
}

function toMessageResponse(record: TInstagramMessageRecord): TInstagramMessageResponse {
  return {
    mid: record.mid,
    direction: record.direction,
    text: record.text,
    attachments: record.attachments,
    unsupported: record.unsupported,
    deleted: record.deleted,
    sentAt: record.sent_at,
  }
}

function byNewestMessage(a: TInstagramConversationRecord, b: TInstagramConversationRecord): number {
  return getUtcTime(b.last_message_at).valueOf() - getUtcTime(a.last_message_at).valueOf()
}

function bySentAt(a: TInstagramMessageRecord, b: TInstagramMessageRecord): number {
  return getUtcTime(a.sent_at).valueOf() - getUtcTime(b.sent_at).valueOf()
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
    const stillConnected = await instagramRepository.findConnectionsByIgUserId(igUserId)
    if (stillConnected.length === 0) {
      await instagramRepository.deleteAccountData(igUserId)
    }
    logger.info({ igUserId, inboxDeleted: stillConnected.length === 0 }, '🔌 [INSTAGRAM] account disconnected')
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
      instagramService.fetchComments(mediaId, connection.access_token),
    ])
    const media = instagramApiMediaSchema.safeParse(mediaResult.body)
    if (!mediaResult.ok || !media.success) {
      return rejectApiCall('open the post', mediaResult)
    }
    const comments = instagramApiCommentListSchema.safeParse(commentsResult.body)
    if (!commentsResult.ok || !comments.success) {
      return rejectApiCall('load the comments', commentsResult)
    }
    const all = comments.data.data
    const replies = all.flatMap((comment) => comment.replies?.data ?? [])
    const replyIds = new Set(replies.map((reply) => reply.id))
    const knownUsernames = new Map<string, string>()
    for (const item of [...all, ...replies]) {
      const username = directUsername(item)
      if (username) {
        knownUsernames.set(item.id, username)
      }
    }
    const unresolved = [...all, ...replies].filter((item) => !knownUsernames.has(item.id) || !item.from?.id)
    const cachedAuthors = new Map<string, TInstagramCommentAuthorRecord>()
    const cached = await Promise.all(unresolved.map((item) => instagramRepository.getCommentAuthor(igUserId, item.id)))
    for (const record of cached) {
      if (record) {
        cachedAuthors.set(record.comment_id, record)
      }
    }
    const context: IInstagramCommentAuthorContext = {
      igUserId,
      ownUsername: connection.username,
      knownUsernames,
      cachedAuthors,
    }
    const topLevel = all.filter((comment) => !comment.parent_id && !replyIds.has(comment.id))
    return {
      media: toMediaResponse(media.data),
      comments: topLevel.map((comment) => toCommentResponse(comment, context)),
      hasMoreComments: Boolean(comments.data.paging?.next),
    }
  },

  async fetchComments(mediaId: string, accessToken: string): Promise<IInstagramHttpResult> {
    const params = { limit: COMMENT_PAGE_SIZE, access_token: accessToken }
    const detailed = await requestJson(graphUrl(`${mediaId}/comments`, { ...params, fields: DETAILED_COMMENT_FIELDS }))
    if (detailed.ok || apiErrorCode(detailed.body) !== INVALID_PARAMETER_CODE) {
      return detailed
    }
    logger.warn(
      { reason: describeApiError(detailed.body) },
      '⚠️ [INSTAGRAM] detailed comment fields refused; retrying with the basic fields',
    )
    return requestJson(graphUrl(`${mediaId}/comments`, { ...params, fields: COMMENT_FIELDS }))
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
    await instagramService.rememberOwnComment(connection, parsed.data.id)
    logger.info({ igUserId, commentId, replyId: parsed.data.id }, '💬 [INSTAGRAM] replied to a comment')
    return { id: parsed.data.id }
  },

  async createComment(
    userId: string,
    igUserId: string,
    mediaId: string,
    message: string,
  ): Promise<TInstagramCreatedReplyResponse> {
    const connection = await instagramService.getAuthorizedConnection(userId, igUserId)
    const result = await requestJson(
      graphUrl(`${mediaId}/comments`, { message, access_token: connection.access_token }),
      { method: 'POST' },
    )
    const parsed = instagramApiCreatedSchema.safeParse(result.body)
    if (!result.ok || !parsed.success) {
      return rejectApiCall('post the comment', result)
    }
    await instagramService.rememberOwnComment(connection, parsed.data.id)
    logger.info({ igUserId, mediaId, commentId: parsed.data.id }, '💬 [INSTAGRAM] commented on a post')
    return { id: parsed.data.id }
  },

  async setCommentHidden(userId: string, igUserId: string, commentId: string, hidden: boolean): Promise<void> {
    const connection = await instagramService.getAuthorizedConnection(userId, igUserId)
    const result = await requestJson(
      graphUrl(commentId, { hide: String(hidden), access_token: connection.access_token }),
      { method: 'POST' },
    )
    if (!result.ok || !instagramApiSuccessSchema.safeParse(result.body).success) {
      return rejectApiCall(hidden ? 'hide the comment' : 'unhide the comment', result)
    }
    logger.info({ igUserId, commentId, hidden }, '🙈 [INSTAGRAM] changed comment visibility')
  },

  async deleteComment(userId: string, igUserId: string, commentId: string): Promise<void> {
    const connection = await instagramService.getAuthorizedConnection(userId, igUserId)
    const result = await requestJson(graphUrl(commentId, { access_token: connection.access_token }), {
      method: 'DELETE',
    })
    if (!result.ok || !instagramApiSuccessSchema.safeParse(result.body).success) {
      return rejectApiCall('delete the comment', result)
    }
    await instagramRepository.deleteCommentAuthor(igUserId, commentId)
    logger.info({ igUserId, commentId }, '🗑️ [INSTAGRAM] deleted a comment')
  },

  async rememberOwnComment(connection: TInstagramConnectionRecord, commentId: string): Promise<void> {
    await instagramRepository.saveCommentAuthor({
      comment_id: commentId,
      ig_user_id: connection.ig_user_id,
      from_id: connection.ig_user_id,
      username: connection.username,
      created_at: formatToIso(),
    })
  },

  extractCommentEvents(payload: TInstagramWebhookPayload): IInstagramCommentEvent[] {
    const events: IInstagramCommentEvent[] = []
    for (const { igUserId, value } of commentWebhookValues(payload)) {
      const parsed = instagramCommentWebhookValueSchema.safeParse(value)
      if (parsed.success) {
        events.push({ igUserId, mediaId: parsed.data.media?.id ?? null, commentId: parsed.data.id })
      }
    }
    return events
  },

  async rememberCommentAuthors(payload: TInstagramWebhookPayload): Promise<number> {
    let saved = 0
    const connected = new Map<string, boolean>()
    for (const { igUserId, value } of commentWebhookValues(payload)) {
      const parsed = instagramCommentWebhookValueSchema.safeParse(value)
      const username = parsed.success ? parsed.data.from?.username : undefined
      if (!parsed.success || !username || !NUMERIC_ID.test(parsed.data.id)) {
        continue
      }
      if (!connected.has(igUserId)) {
        const owners = await instagramRepository.findConnectionsByIgUserId(igUserId)
        connected.set(igUserId, owners.length > 0)
      }
      if (!connected.get(igUserId)) {
        continue
      }
      await instagramRepository.saveCommentAuthor({
        comment_id: parsed.data.id,
        ig_user_id: igUserId,
        from_id: parsed.data.from?.id ?? null,
        username,
        created_at: formatToIso(),
      })
      saved += 1
    }
    return saved
  },
  async getUserProfile(igsid: string, accessToken: string): Promise<TInstagramApiUserProfile | null> {
    try {
      const result = await requestJson(graphUrl(igsid, { fields: USER_PROFILE_FIELDS, access_token: accessToken }))
      const parsed = instagramApiUserProfileSchema.safeParse(result.body)
      if (!result.ok || !parsed.success) {
        logger.warn(
          { igsid, status: result.status, reason: describeApiError(result.body) },
          '⚠️ [INSTAGRAM] could not read the sender profile',
        )
        return null
      }
      return parsed.data
    } catch {
      return null
    }
  },

  async storeMessagingEvent(
    igUserId: string,
    event: TInstagramMessagingEvent,
    accessToken: string,
  ): Promise<IInstagramMessageEvent | null> {
    const outgoing = event.sender.id === igUserId || event.message.is_echo === true
    const igsid = outgoing ? event.recipient.id : event.sender.id
    if (igsid === igUserId) {
      return null
    }
    const existing = await instagramRepository.getMessage(igUserId, igsid, event.message.mid)
    if (event.message.is_deleted) {
      if (!existing) {
        return null
      }
      await instagramRepository.saveMessage({ ...existing, text: '', attachments: [], deleted: true })
      return { igUserId, igsid }
    }
    const record: TInstagramMessageRecord = {
      mid: event.message.mid,
      ig_user_id: igUserId,
      igsid,
      direction: outgoing ? 'out' : 'in',
      text: event.message.text ?? '',
      attachments: (event.message.attachments ?? []).map((attachment) => ({
        type: attachment.type ?? 'file',
        url: attachment.payload?.url ?? null,
      })),
      unsupported: event.message.is_unsupported ?? false,
      deleted: false,
      sent_at: existing?.sent_at ?? webhookTimeToIso(event.timestamp),
    }
    await instagramRepository.saveMessage(record)
    if (existing) {
      return { igUserId, igsid }
    }

    const current =
      (await instagramRepository.getConversation(igUserId, igsid)) ?? emptyConversation(igUserId, igsid, record.sent_at)
    let conversation = withMessage(current, record)
    if (record.direction === 'in' && isProfileStale(conversation)) {
      const profile = await instagramService.getUserProfile(igsid, accessToken)
      if (profile) {
        conversation = {
          ...conversation,
          username: profile.username ?? conversation.username,
          name: profile.name ?? conversation.name,
          profile_pic: profile.profile_pic ?? conversation.profile_pic,
          profile_fetched_at: formatToIso(),
        }
      }
    }
    await instagramRepository.saveConversation(conversation)
    return { igUserId, igsid }
  },

  async recordMessagingEvents(payload: TInstagramWebhookPayload): Promise<IInstagramMessageEvent[]> {
    const changed = new Map<string, IInstagramMessageEvent>()
    for (const entry of payload.entry) {
      if (!entry.id || entry.messaging.length === 0) {
        continue
      }
      const owners = await instagramRepository.findConnectionsByIgUserId(entry.id)
      const owner = owners[0]
      if (!owner) {
        logger.warn({ igUserId: entry.id }, '⚠️ [INSTAGRAM] message for an account nobody has connected; not stored')
        continue
      }
      for (const item of entry.messaging) {
        const parsed = instagramMessagingEventSchema.safeParse(item)
        if (!parsed.success) {
          continue
        }
        const event = await instagramService.storeMessagingEvent(entry.id, parsed.data, owner.access_token)
        if (event) {
          changed.set(`${event.igUserId}:${event.igsid}`, event)
        }
      }
    }
    return [...changed.values()]
  },

  async listConversations(userId: string, igUserId: string): Promise<TInstagramConversationResponse[]> {
    await instagramService.getAuthorizedConnection(userId, igUserId)
    const records = await instagramRepository.listConversations(igUserId)
    return records.sort(byNewestMessage).map(toConversationResponse)
  },

  async getConversationDetail(
    userId: string,
    igUserId: string,
    igsid: string,
  ): Promise<TInstagramConversationDetailResponse> {
    await instagramService.getAuthorizedConnection(userId, igUserId)
    const conversation = await instagramRepository.getConversation(igUserId, igsid)
    if (!conversation) {
      throw new ObjectNotFoundException('Conversation not found')
    }
    const messages = await instagramRepository.listMessages(igUserId, igsid)
    let current = conversation
    if (conversation.unread_count > 0) {
      current = { ...conversation, unread_count: 0, updated_at: formatToIso() }
      await instagramRepository.saveConversation(current)
    }
    return {
      conversation: toConversationResponse(current),
      messages: messages.sort(bySentAt).map(toMessageResponse),
    }
  },

  async sendMessage(userId: string, igUserId: string, igsid: string, text: string): Promise<TInstagramMessageResponse> {
    const connection = await instagramService.getAuthorizedConnection(userId, igUserId)
    const conversation = await instagramRepository.getConversation(igUserId, igsid)
    if (!conversation) {
      throw new ObjectNotFoundException('Conversation not found')
    }
    const result = await requestJson(graphUrl(`${igUserId}/messages`, {}), {
      method: 'POST',
      headers: { Authorization: `Bearer ${connection.access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ recipient: { id: igsid }, message: { text } }),
    })
    const parsed = instagramApiSentMessageSchema.safeParse(result.body)
    if (!result.ok || !parsed.success) {
      return rejectApiCall('send the message', result)
    }
    const record: TInstagramMessageRecord = {
      mid: parsed.data.message_id,
      ig_user_id: igUserId,
      igsid,
      direction: 'out',
      text,
      attachments: [],
      unsupported: false,
      deleted: false,
      sent_at: formatToIso(),
    }
    await instagramRepository.saveMessage(record)
    await instagramRepository.saveConversation(withMessage(conversation, record))
    logger.info({ igUserId, igsid, mid: record.mid }, '✉️ [INSTAGRAM] sent a direct message')
    return toMessageResponse(record)
  },
}
