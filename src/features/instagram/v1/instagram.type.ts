import { z } from 'zod'

import {
  instagramWebhookPayloadSchema,
  instagramWebhookSummarySchema,
  instagramWebhookVerifyQuerySchema,
} from '#/features/instagram/v1/instagram.schema'

export type TInstagramWebhookVerifyQuery = z.infer<typeof instagramWebhookVerifyQuerySchema>
export type TInstagramWebhookPayload = z.infer<typeof instagramWebhookPayloadSchema>
export type TInstagramWebhookSummary = z.infer<typeof instagramWebhookSummarySchema>

export interface IInstagramSigningSecret {
  name: string
  secret: string
}

export interface IInstagramSignatureResult {
  valid: boolean
  reason: string
  matchedSecret?: string
}
