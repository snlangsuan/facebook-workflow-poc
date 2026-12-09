import { Hono } from 'hono'

import { authMiddleware } from '#/core/middlewares/auth.middleware'
import { zValidator } from '#/core/middlewares/validator.middleware'
import { instagramController } from '#/features/instagram/v1/instagram.controller'
import {
  deleteInstagramConnectionSpec,
  instagramAuthorizeSpec,
  instagramCallbackSpec,
  listInstagramConnectionsSpec,
  receiveInstagramWebhookSpec,
  verifyInstagramWebhookSpec,
} from '#/features/instagram/v1/instagram.openapi'
import {
  instagramCallbackQuerySchema,
  instagramConnectionParamPayloadSchema,
  instagramWebhookVerifyQuerySchema,
} from '#/features/instagram/v1/instagram.schema'

export const instagramRouter = new Hono()

instagramRouter.get(
  '/webhook',
  verifyInstagramWebhookSpec,
  zValidator('query', instagramWebhookVerifyQuerySchema),
  instagramController.verifyWebhook,
)

instagramRouter.post('/webhook', receiveInstagramWebhookSpec, instagramController.receiveWebhook)

instagramRouter.post('/authorize', instagramAuthorizeSpec, authMiddleware(), instagramController.authorize)

instagramRouter.get(
  '/callback',
  instagramCallbackSpec,
  zValidator('query', instagramCallbackQuerySchema),
  instagramController.callback,
)

instagramRouter.get('/connections', listInstagramConnectionsSpec, authMiddleware(), instagramController.listConnections)

instagramRouter.delete(
  '/connections/:igUserId',
  deleteInstagramConnectionSpec,
  authMiddleware(),
  zValidator('param', instagramConnectionParamPayloadSchema),
  instagramController.deleteConnection,
)
