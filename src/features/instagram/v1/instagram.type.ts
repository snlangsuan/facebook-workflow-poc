import { z } from 'zod'

import {
  instagramApiCommentSchema,
  instagramApiUserProfileSchema,
  instagramApiMediaSchema,
  instagramApiReplySchema,
  instagramAuthorizeResponseSchema,
  instagramCallbackQuerySchema,
  instagramCommentAuthorRecordSchema,
  instagramCommentParamPayloadSchema,
  instagramCommentResponseSchema,
  instagramCommentVisibilityPayloadSchema,
  instagramConnectionItemResponseSchema,
  instagramConnectionParamPayloadSchema,
  instagramConnectionRecordSchema,
  instagramConnectionResponseSchema,
  instagramConversationDetailResponseSchema,
  instagramConversationParamPayloadSchema,
  instagramConversationRecordSchema,
  instagramConversationResponseSchema,
  instagramCreatedReplyResponseSchema,
  instagramLongLivedTokenResponseSchema,
  instagramMediaDetailResponseSchema,
  instagramMediaListQuerySchema,
  instagramMediaPageResponseSchema,
  instagramMediaParamPayloadSchema,
  instagramMediaResponseSchema,
  instagramMessageRecordSchema,
  instagramMessageResponseSchema,
  instagramMessagingEventSchema,
  instagramOAuthStateSchema,
  instagramProfileSchema,
  instagramReplyPayloadSchema,
  instagramReplyResponseSchema,
  instagramSendMessagePayloadSchema,
  instagramShortLivedTokenSchema,
  instagramWebhookPayloadSchema,
  instagramWebhookSummarySchema,
  instagramWebhookVerifyQuerySchema,
} from '#/features/instagram/v1/instagram.schema'

export type TInstagramWebhookVerifyQuery = z.infer<typeof instagramWebhookVerifyQuerySchema>
export type TInstagramWebhookPayload = z.infer<typeof instagramWebhookPayloadSchema>
export type TInstagramWebhookSummary = z.infer<typeof instagramWebhookSummarySchema>
export type TInstagramCallbackQuery = z.infer<typeof instagramCallbackQuerySchema>
export type TInstagramConnectionParamPayload = z.infer<typeof instagramConnectionParamPayloadSchema>
export type TInstagramAuthorizeResponse = z.infer<typeof instagramAuthorizeResponseSchema>
export type TInstagramOAuthState = z.infer<typeof instagramOAuthStateSchema>
export type TInstagramConnectionRecord = z.infer<typeof instagramConnectionRecordSchema>
export type TInstagramConnectionResponse = z.infer<typeof instagramConnectionResponseSchema>
export type TInstagramConnectionItemResponse = z.infer<typeof instagramConnectionItemResponseSchema>
export type TInstagramShortLivedToken = z.infer<typeof instagramShortLivedTokenSchema>
export type TInstagramLongLivedTokenResponse = z.infer<typeof instagramLongLivedTokenResponseSchema>
export type TInstagramProfile = z.infer<typeof instagramProfileSchema>
export type TInstagramMediaParamPayload = z.infer<typeof instagramMediaParamPayloadSchema>
export type TInstagramCommentParamPayload = z.infer<typeof instagramCommentParamPayloadSchema>
export type TInstagramMediaListQuery = z.infer<typeof instagramMediaListQuerySchema>
export type TInstagramReplyPayload = z.infer<typeof instagramReplyPayloadSchema>
export type TInstagramCommentVisibilityPayload = z.infer<typeof instagramCommentVisibilityPayloadSchema>
export type TInstagramApiMedia = z.infer<typeof instagramApiMediaSchema>
export type TInstagramApiReply = z.infer<typeof instagramApiReplySchema>
export type TInstagramApiComment = z.infer<typeof instagramApiCommentSchema>
export type TInstagramMediaResponse = z.infer<typeof instagramMediaResponseSchema>
export type TInstagramMediaPageResponse = z.infer<typeof instagramMediaPageResponseSchema>
export type TInstagramReplyResponse = z.infer<typeof instagramReplyResponseSchema>
export type TInstagramCommentResponse = z.infer<typeof instagramCommentResponseSchema>
export type TInstagramMediaDetailResponse = z.infer<typeof instagramMediaDetailResponseSchema>
export type TInstagramCreatedReplyResponse = z.infer<typeof instagramCreatedReplyResponseSchema>
export type TInstagramCommentAuthorRecord = z.infer<typeof instagramCommentAuthorRecordSchema>
export type TInstagramConversationParamPayload = z.infer<typeof instagramConversationParamPayloadSchema>
export type TInstagramSendMessagePayload = z.infer<typeof instagramSendMessagePayloadSchema>
export type TInstagramMessagingEvent = z.infer<typeof instagramMessagingEventSchema>
export type TInstagramMessageRecord = z.infer<typeof instagramMessageRecordSchema>
export type TInstagramConversationRecord = z.infer<typeof instagramConversationRecordSchema>
export type TInstagramApiUserProfile = z.infer<typeof instagramApiUserProfileSchema>
export type TInstagramConversationResponse = z.infer<typeof instagramConversationResponseSchema>
export type TInstagramMessageResponse = z.infer<typeof instagramMessageResponseSchema>
export type TInstagramConversationDetailResponse = z.infer<typeof instagramConversationDetailResponseSchema>

export interface IInstagramSigningSecret {
  name: string
  secret: string
}

export interface IInstagramSignatureResult {
  valid: boolean
  reason: string
  matchedSecret?: string
}

export interface IInstagramAuthorizeRequest {
  url: string
  state: string
}

export interface IInstagramHttpResult {
  ok: boolean
  status: number
  body: unknown
}

export interface IInstagramCommentEvent {
  igUserId: string
  mediaId: string | null
  commentId: string
}

export interface IInstagramMessageEvent {
  igUserId: string
  igsid: string
}

export interface IInstagramCommentAuthorContext {
  igUserId: string
  ownUsername: string
  knownUsernames: Map<string, string>
  cachedAuthors: Map<string, TInstagramCommentAuthorRecord>
}

export interface IInstagramResolvedAuthor {
  username: string
  isOwn: boolean
}
