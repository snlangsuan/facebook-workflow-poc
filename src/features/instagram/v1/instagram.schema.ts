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
  time: z.union([z.number(), z.string()]).optional(),
  field: z.string().optional(),
  value: z.unknown().optional(),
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

export const instagramCallbackQuerySchema = z.object({
  code: z.string().optional(),
  state: z.string().optional(),
  error: z.string().optional(),
  error_reason: z.string().optional(),
  error_description: z.string().optional(),
})

export const instagramConnectionParamPayloadSchema = z.object({
  igUserId: z.string().regex(/^\d+$/),
})

export const instagramAuthorizeResponseSchema = z.object({
  url: z.string(),
})

export const instagramOAuthStateSchema = z.object({
  user_id: z.string().min(1),
  created_at: z.string(),
})

export const instagramConnectionRecordSchema = z.object({
  user_id: z.string().min(1),
  ig_user_id: z.string().min(1),
  username: z.string(),
  name: z.string().nullable().default(null),
  profile_picture_url: z.string().nullable().default(null),
  account_type: z.string().nullable().default(null),
  access_token: z.string().min(1),
  token_expires_at: z.string(),
  permissions: z.array(z.string()).default([]),
  subscribed: z.boolean().default(false),
  created_at: z.string(),
  updated_at: z.string(),
})

export const instagramConnectionResponseSchema = z.object({
  igUserId: z.string(),
  username: z.string(),
  name: z.string().nullable(),
  profilePictureUrl: z.string().nullable(),
  accountType: z.string().nullable(),
  permissions: z.array(z.string()),
  subscribed: z.boolean(),
  tokenExpiresAt: z.string(),
  createdAt: z.string(),
})

export const instagramConnectionItemResponseSchema = z.array(instagramConnectionResponseSchema)

export const instagramShortLivedTokenSchema = z.object({
  access_token: z.string().min(1),
  user_id: z.union([z.string(), z.number()]).transform(String),
  permissions: z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((value) => (Array.isArray(value) ? value : (value ?? '').split(',').filter(Boolean))),
})

export const instagramShortLivedTokenResponseSchema = z.union([
  z.object({ data: z.array(instagramShortLivedTokenSchema).min(1) }).transform((body) => body.data[0]!),
  instagramShortLivedTokenSchema,
])

export const instagramLongLivedTokenResponseSchema = z.object({
  access_token: z.string().min(1),
  token_type: z.string().optional(),
  expires_in: z.number(),
})

export const instagramProfileSchema = z.object({
  user_id: z.union([z.string(), z.number()]).transform(String),
  username: z.string(),
  name: z.string().optional(),
  profile_picture_url: z.string().optional(),
  account_type: z.string().optional(),
})

export const instagramProfileResponseSchema = z.union([
  z.object({ data: z.array(instagramProfileSchema).min(1) }).transform((body) => body.data[0]!),
  instagramProfileSchema,
])

export const instagramApiErrorSchema = z.object({
  error_message: z.string().optional(),
  error: z
    .union([
      z.string(),
      z.object({
        message: z.string().optional(),
        type: z.string().optional(),
        code: z.number().optional(),
      }),
    ])
    .optional(),
})
