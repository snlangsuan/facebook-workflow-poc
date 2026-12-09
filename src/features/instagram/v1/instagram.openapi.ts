import { describeRoute } from 'hono-openapi'

export const verifyInstagramWebhookSpec = describeRoute({
  tags: ['Instagram'],
  summary: 'Verify the Instagram webhook subscription (hub.challenge)',
  responses: {
    200: {
      description: 'Verify token matched; the hub.challenge value is echoed back',
    },
    403: {
      description: 'Verify token missing, not configured, or not matching',
    },
  },
})

export const receiveInstagramWebhookSpec = describeRoute({
  tags: ['Instagram'],
  summary: 'Receive Instagram webhook events (comments, messages)',
  responses: {
    200: {
      description: 'Event acknowledged',
    },
    400: {
      description: 'Invalid JSON or not an instagram event',
    },
    401: {
      description: 'Invalid X-Hub-Signature-256 signature',
    },
  },
})
