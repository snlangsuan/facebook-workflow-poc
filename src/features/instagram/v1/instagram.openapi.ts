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

export const listInstagramMediaSpec = describeRoute({
  tags: ['Instagram'],
  summary: "List a connected account's posts (newest first, 24 per page)",
  responses: {
    200: {
      description: 'Posts and the cursor for the next page',
    },
    400: {
      description: 'Instagram refused the request',
    },
    401: {
      description: 'Not signed in, or the Instagram login expired',
    },
    404: {
      description: 'Account not connected for this user',
    },
  },
})

export const getInstagramMediaSpec = describeRoute({
  tags: ['Instagram'],
  summary: 'Get a post with its latest comments and their replies',
  responses: {
    200: {
      description: 'The post and up to 50 top-level comments, newest first',
    },
    400: {
      description: 'Instagram refused the request',
    },
    401: {
      description: 'Not signed in, or the Instagram login expired',
    },
    404: {
      description: 'Account not connected for this user',
    },
  },
})

export const replyToInstagramCommentSpec = describeRoute({
  tags: ['Instagram'],
  summary: 'Reply to a comment as the connected account',
  responses: {
    201: {
      description: 'Reply posted; returns the new comment id',
    },
    400: {
      description: 'Empty message, or Instagram refused the reply (for example a hidden comment)',
    },
    401: {
      description: 'Not signed in, or the Instagram login expired',
    },
    404: {
      description: 'Account not connected for this user',
    },
  },
})

export const createInstagramCommentSpec = describeRoute({
  tags: ['Instagram'],
  summary: 'Comment on a post as the connected account',
  responses: {
    201: {
      description: 'Comment posted; returns the new comment id',
    },
    400: {
      description: 'Empty message, or Instagram refused the comment',
    },
    401: {
      description: 'Not signed in, or the Instagram login expired',
    },
    404: {
      description: 'Account not connected for this user',
    },
  },
})

export const setInstagramCommentVisibilitySpec = describeRoute({
  tags: ['Instagram'],
  summary: "Hide or unhide a comment on the connected account's post",
  responses: {
    200: {
      description: 'Visibility changed',
    },
    400: {
      description: 'Invalid payload, or Instagram refused the change',
    },
    401: {
      description: 'Not signed in, or the Instagram login expired',
    },
    404: {
      description: 'Account not connected for this user',
    },
  },
})

export const deleteInstagramCommentSpec = describeRoute({
  tags: ['Instagram'],
  summary: "Delete a comment on the connected account's post",
  responses: {
    200: {
      description: 'Comment deleted from Instagram',
    },
    400: {
      description: 'Instagram refused to delete the comment',
    },
    401: {
      description: 'Not signed in, or the Instagram login expired',
    },
    404: {
      description: 'Account not connected for this user',
    },
  },
})

export const listInstagramConversationsSpec = describeRoute({
  tags: ['Instagram'],
  summary: 'List direct-message conversations received since the account was connected',
  responses: {
    200: {
      description: 'Conversations, most recent first, with unread counts and when the 24-hour reply window ends',
    },
    404: {
      description: 'Account not connected for this user',
    },
  },
})

export const getInstagramConversationSpec = describeRoute({
  tags: ['Instagram'],
  summary: 'Get a conversation and its messages, and mark it read',
  responses: {
    200: {
      description: 'The conversation and its messages, oldest first',
    },
    404: {
      description: 'Account not connected for this user, or no such conversation',
    },
  },
})

export const sendInstagramMessageSpec = describeRoute({
  tags: ['Instagram'],
  summary: 'Send a direct-message reply as the connected account',
  responses: {
    201: {
      description: 'Message sent',
    },
    400: {
      description: 'Empty or over 1000 bytes, or Instagram refused it (for example outside the 24-hour window)',
    },
    401: {
      description: 'Not signed in, or the Instagram login expired',
    },
    404: {
      description: 'Account not connected for this user, or no such conversation',
    },
  },
})
