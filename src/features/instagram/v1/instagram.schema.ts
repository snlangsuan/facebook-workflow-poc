import { z } from 'zod'

export const instagramWebhookVerifyQuerySchema = z.object({
  'hub.mode': z.string().optional(),
  'hub.challenge': z.string().optional(),
  'hub.verify_token': z.string().optional(),
})

export const instagramWebhookChangeSchema = z.object({
  field: z.string(),
  value: z.unknown().optional(),
})

export const instagramWebhookEntrySchema = z.object({
  id: z.string().optional(),
  time: z.number().optional(),
  messaging: z.array(z.record(z.string(), z.unknown())).default([]),
  changes: z.array(instagramWebhookChangeSchema).default([]),
})

export const instagramWebhookPayloadSchema = z.object({
  object: z.string(),
  entry: z.array(instagramWebhookEntrySchema).default([]),
})

export const instagramWebhookSummarySchema = z.object({
  object: z.string(),
  entries: z.number(),
  events: z.array(z.string()),
})
