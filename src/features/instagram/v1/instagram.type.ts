import { z } from 'zod'

import {
  instagramAuthorizeResponseSchema,
  instagramCallbackQuerySchema,
  instagramConnectionItemResponseSchema,
  instagramConnectionParamPayloadSchema,
  instagramConnectionRecordSchema,
  instagramConnectionResponseSchema,
  instagramLongLivedTokenResponseSchema,
  instagramOAuthStateSchema,
  instagramProfileSchema,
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
