import { Hono } from 'hono'

import { authMiddleware } from '#/core/middlewares/auth.middleware'
import { zValidator } from '#/core/middlewares/validator.middleware'
import { instagramController } from '#/features/instagram/v1/instagram.controller'
import {
  deleteInstagramConnectionSpec,
  getInstagramConversationSpec,
  getInstagramMediaSpec,
  instagramAuthorizeSpec,
  instagramCallbackSpec,
  listInstagramConnectionsSpec,
  listInstagramConversationsSpec,
  listInstagramMediaSpec,
  receiveInstagramWebhookSpec,
  replyToInstagramCommentSpec,
  sendInstagramMessageSpec,
  verifyInstagramWebhookSpec,
} from '#/features/instagram/v1/instagram.openapi'
import {
  instagramCallbackQuerySchema,
  instagramCommentParamPayloadSchema,
  instagramConnectionParamPayloadSchema,
  instagramConversationParamPayloadSchema,
  instagramMediaListQuerySchema,
  instagramMediaParamPayloadSchema,
  instagramReplyPayloadSchema,
  instagramSendMessagePayloadSchema,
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

instagramRouter.get(
  '/connections/:igUserId/media',
  listInstagramMediaSpec,
  authMiddleware(),
  zValidator('param', instagramConnectionParamPayloadSchema),
  zValidator('query', instagramMediaListQuerySchema),
  instagramController.listMedia,
)

instagramRouter.get(
  '/connections/:igUserId/media/:mediaId',
  getInstagramMediaSpec,
  authMiddleware(),
  zValidator('param', instagramMediaParamPayloadSchema),
  instagramController.getMedia,
)

instagramRouter.post(
  '/connections/:igUserId/comments/:commentId/replies',
  replyToInstagramCommentSpec,
  authMiddleware(),
  zValidator('param', instagramCommentParamPayloadSchema),
  zValidator('json', instagramReplyPayloadSchema),
  instagramController.replyToComment,
)

instagramRouter.get(
  '/connections/:igUserId/conversations',
  listInstagramConversationsSpec,
  authMiddleware(),
  zValidator('param', instagramConnectionParamPayloadSchema),
  instagramController.listConversations,
)

instagramRouter.get(
  '/connections/:igUserId/conversations/:igsid',
  getInstagramConversationSpec,
  authMiddleware(),
  zValidator('param', instagramConversationParamPayloadSchema),
  instagramController.getConversation,
)

instagramRouter.post(
  '/connections/:igUserId/conversations/:igsid/messages',
  sendInstagramMessageSpec,
  authMiddleware(),
  zValidator('param', instagramConversationParamPayloadSchema),
  zValidator('json', instagramSendMessagePayloadSchema),
  instagramController.sendMessage,
)
