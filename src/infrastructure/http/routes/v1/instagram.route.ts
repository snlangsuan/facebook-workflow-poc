import { Hono } from 'hono'

import { zValidator } from '#/core/middlewares/validator.middleware'
import { instagramController } from '#/features/instagram/v1/instagram.controller'
import { receiveInstagramWebhookSpec, verifyInstagramWebhookSpec } from '#/features/instagram/v1/instagram.openapi'
import { instagramWebhookVerifyQuerySchema } from '#/features/instagram/v1/instagram.schema'

export const instagramRouter = new Hono()

instagramRouter.get(
  '/webhook',
  verifyInstagramWebhookSpec,
  zValidator('query', instagramWebhookVerifyQuerySchema),
  instagramController.verifyWebhook,
)

instagramRouter.post('/webhook', receiveInstagramWebhookSpec, instagramController.receiveWebhook)
