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

export const instagramMediaParamPayloadSchema = z.object({
  igUserId: z.string().regex(/^\d+$/),
  mediaId: z.string().regex(/^\d+$/),
})

export const instagramCommentParamPayloadSchema = z.object({
  igUserId: z.string().regex(/^\d+$/),
  commentId: z.string().regex(/^\d+$/),
})

export const instagramMediaListQuerySchema = z.object({
  after: z.string().min(1).max(512).optional(),
})

export const instagramReplyPayloadSchema = z.object({
  message: z.string().trim().min(1).max(2200),
})

const instagramPagingSchema = z
  .object({
    cursors: z.object({ after: z.string().optional() }).optional(),
    next: z.string().optional(),
  })
  .optional()

export const instagramApiMediaSchema = z.object({
  id: z.string(),
  caption: z.string().optional(),
  media_type: z.string().optional(),
  media_url: z.string().optional(),
  thumbnail_url: z.string().optional(),
  permalink: z.string().optional(),
  timestamp: z.string().optional(),
  comments_count: z.number().optional(),
  like_count: z.number().optional(),
})

export const instagramApiMediaListSchema = z.object({
  data: z.array(instagramApiMediaSchema).default([]),
  paging: instagramPagingSchema,
})

export const instagramApiReplySchema = z.object({
  id: z.string(),
  text: z.string().optional(),
  timestamp: z.string().optional(),
  username: z.string().optional(),
  like_count: z.number().optional(),
  hidden: z.boolean().optional(),
})

export const instagramApiCommentSchema = instagramApiReplySchema.extend({
  replies: z.object({ data: z.array(instagramApiReplySchema).default([]) }).optional(),
})

export const instagramApiCommentListSchema = z.object({
  data: z.array(instagramApiCommentSchema).default([]),
  paging: instagramPagingSchema,
})

export const instagramApiCreatedSchema = z.object({
  id: z.string(),
})

export const instagramCommentWebhookValueSchema = z.object({
  id: z.string(),
  parent_id: z.string().optional(),
  media: z.object({ id: z.string() }).optional(),
})

export const instagramMediaResponseSchema = z.object({
  id: z.string(),
  caption: z.string(),
  mediaType: z.string(),
  mediaUrl: z.string().nullable(),
  thumbnailUrl: z.string().nullable(),
  permalink: z.string().nullable(),
  timestamp: z.string().nullable(),
  commentsCount: z.number(),
  likeCount: z.number().nullable(),
})

export const instagramMediaPageResponseSchema = z.object({
  items: z.array(instagramMediaResponseSchema),
  nextCursor: z.string().nullable(),
})

export const instagramReplyResponseSchema = z.object({
  id: z.string(),
  text: z.string(),
  username: z.string(),
  timestamp: z.string().nullable(),
  likeCount: z.number(),
  hidden: z.boolean(),
  isOwn: z.boolean(),
})

export const instagramCommentResponseSchema = instagramReplyResponseSchema.extend({
  replies: z.array(instagramReplyResponseSchema),
})

export const instagramMediaDetailResponseSchema = z.object({
  media: instagramMediaResponseSchema,
  comments: z.array(instagramCommentResponseSchema),
  hasMoreComments: z.boolean(),
})

export const instagramCreatedReplyResponseSchema = z.object({
  id: z.string(),
})
