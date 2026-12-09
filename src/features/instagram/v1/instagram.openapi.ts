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

export const instagramAuthorizeSpec = describeRoute({
  tags: ['Instagram'],
  summary: 'Create an Instagram login URL for the signed-in user',
  responses: {
    200: {
      description: 'URL of the Instagram consent screen to open in the browser',
    },
    503: {
      description: 'INSTAGRAM_APP_ID / INSTAGRAM_APP_SECRET are not set',
    },
  },
})

export const instagramCallbackSpec = describeRoute({
  tags: ['Instagram'],
  summary: 'OAuth callback: exchange the code for a long-lived token and save the account',
  responses: {
    302: {
      description: 'Redirect back to the dashboard with the login result',
    },
  },
})

export const listInstagramConnectionsSpec = describeRoute({
  tags: ['Instagram'],
  summary: "List the signed-in user's connected Instagram accounts",
  responses: {
    200: {
      description: 'Connected Instagram accounts (tokens are never returned)',
    },
  },
})

export const deleteInstagramConnectionSpec = describeRoute({
  tags: ['Instagram'],
  summary: 'Disconnect an Instagram account',
  responses: {
    200: {
      description: 'Account disconnected',
    },
    404: {
      description: 'Account not connected for this user',
    },
  },
})
