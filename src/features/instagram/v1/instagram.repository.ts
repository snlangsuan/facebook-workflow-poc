import crypto from 'node:crypto'

import { rtdb } from '#/common/libs/firebase.lib'
import { logger } from '#/common/libs/logger.lib'
import {
  instagramCommentAuthorRecordSchema,
  instagramConnectionRecordSchema,
  instagramConversationRecordSchema,
  instagramMessageRecordSchema,
  instagramOAuthStateSchema,
} from '#/features/instagram/v1/instagram.schema'

import type {
  TInstagramCommentAuthorRecord,
  TInstagramConnectionRecord,
  TInstagramConversationRecord,
  TInstagramMessageRecord,
  TInstagramOAuthState,
} from '#/features/instagram/v1/instagram.type'

const STATE_ROOT = 'instagram_oauth_states'
const CONNECTION_ROOT = 'instagram_connections'
const CONVERSATION_ROOT = 'instagram_conversations'
const MESSAGE_ROOT = 'instagram_messages'
const COMMENT_AUTHOR_ROOT = 'instagram_comment_authors'

function messageKey(mid: string): string {
  return crypto.createHash('sha256').update(mid).digest('hex')
}

async function readValue(path: string): Promise<unknown> {
  const snapshot = await rtdb.ref(path).once('value')
  const value: unknown = snapshot.val()
  return value === undefined ? null : value
}

function objectValues(value: unknown): unknown[] {
  return value && typeof value === 'object' ? Object.values(value) : []
}

function parseConnection(value: unknown): TInstagramConnectionRecord | null {
  const parsed = instagramConnectionRecordSchema.safeParse(value)
  if (!parsed.success) {
    logger.warn({ issues: parsed.error.issues.length }, '⚠️ [INSTAGRAM] skipping malformed stored connection')
    return null
  }
  return parsed.data
}

export const instagramRepository = {
  async saveOAuthState(state: string, record: TInstagramOAuthState): Promise<void> {
    await rtdb.ref(`${STATE_ROOT}/${state}`).set(record)
  },

  async consumeOAuthState(state: string): Promise<TInstagramOAuthState | null> {
    const ref = rtdb.ref(`${STATE_ROOT}/${state}`)
    const snapshot = await ref.once('value')
    const value: unknown = snapshot.val()
    if (value === null || value === undefined) {
      return null
    }
    await ref.remove()
    const parsed = instagramOAuthStateSchema.safeParse(value)
    return parsed.success ? parsed.data : null
  },

  async getConnection(userId: string, igUserId: string): Promise<TInstagramConnectionRecord | null> {
    const snapshot = await rtdb.ref(`${CONNECTION_ROOT}/${userId}/${igUserId}`).once('value')
    const value: unknown = snapshot.val()
    return value === null || value === undefined ? null : parseConnection(value)
  },

  async listConnections(userId: string): Promise<TInstagramConnectionRecord[]> {
    const snapshot = await rtdb.ref(`${CONNECTION_ROOT}/${userId}`).once('value')
    const value: unknown = snapshot.val()
    if (!value || typeof value !== 'object') {
      return []
    }
    return Object.values(value)
      .map((item: unknown) => parseConnection(item))
      .filter((item): item is TInstagramConnectionRecord => item !== null)
  },

  async saveConnection(record: TInstagramConnectionRecord): Promise<void> {
    await rtdb.ref(`${CONNECTION_ROOT}/${record.user_id}/${record.ig_user_id}`).set(record)
  },

  async deleteConnection(userId: string, igUserId: string): Promise<void> {
    await rtdb.ref(`${CONNECTION_ROOT}/${userId}/${igUserId}`).remove()
  },
  async findConnectionsByIgUserId(igUserId: string): Promise<TInstagramConnectionRecord[]> {
    const users = objectValues(await readValue(CONNECTION_ROOT))
    return users
      .map((connections: unknown) =>
        connections && typeof connections === 'object' && igUserId in connections
          ? parseConnection((connections as Record<string, unknown>)[igUserId])
          : null,
      )
      .filter((item): item is TInstagramConnectionRecord => item !== null)
  },

  async getConversation(igUserId: string, igsid: string): Promise<TInstagramConversationRecord | null> {
    const parsed = instagramConversationRecordSchema.safeParse(
      await readValue(`${CONVERSATION_ROOT}/${igUserId}/${igsid}`),
    )
    return parsed.success ? parsed.data : null
  },

  async listConversations(igUserId: string): Promise<TInstagramConversationRecord[]> {
    return objectValues(await readValue(`${CONVERSATION_ROOT}/${igUserId}`))
      .map((item: unknown) => instagramConversationRecordSchema.safeParse(item))
      .filter((parsed) => parsed.success)
      .map((parsed) => parsed.data)
  },

  async saveConversation(record: TInstagramConversationRecord): Promise<void> {
    await rtdb.ref(`${CONVERSATION_ROOT}/${record.ig_user_id}/${record.igsid}`).set(record)
  },

  async getMessage(igUserId: string, igsid: string, mid: string): Promise<TInstagramMessageRecord | null> {
    const parsed = instagramMessageRecordSchema.safeParse(
      await readValue(`${MESSAGE_ROOT}/${igUserId}/${igsid}/${messageKey(mid)}`),
    )
    return parsed.success ? parsed.data : null
  },

  async listMessages(igUserId: string, igsid: string): Promise<TInstagramMessageRecord[]> {
    return objectValues(await readValue(`${MESSAGE_ROOT}/${igUserId}/${igsid}`))
      .map((item: unknown) => instagramMessageRecordSchema.safeParse(item))
      .filter((parsed) => parsed.success)
      .map((parsed) => parsed.data)
  },

  async saveMessage(record: TInstagramMessageRecord): Promise<void> {
    await rtdb.ref(`${MESSAGE_ROOT}/${record.ig_user_id}/${record.igsid}/${messageKey(record.mid)}`).set(record)
  },

  async getCommentAuthor(igUserId: string, commentId: string): Promise<TInstagramCommentAuthorRecord | null> {
    const parsed = instagramCommentAuthorRecordSchema.safeParse(
      await readValue(`${COMMENT_AUTHOR_ROOT}/${igUserId}/${commentId}`),
    )
    return parsed.success ? parsed.data : null
  },

  async saveCommentAuthor(record: TInstagramCommentAuthorRecord): Promise<void> {
    await rtdb.ref(`${COMMENT_AUTHOR_ROOT}/${record.ig_user_id}/${record.comment_id}`).set(record)
  },

  async deleteCommentAuthor(igUserId: string, commentId: string): Promise<void> {
    await rtdb.ref(`${COMMENT_AUTHOR_ROOT}/${igUserId}/${commentId}`).remove()
  },

  async deleteAccountData(igUserId: string): Promise<void> {
    await rtdb.ref(`${CONVERSATION_ROOT}/${igUserId}`).remove()
    await rtdb.ref(`${MESSAGE_ROOT}/${igUserId}`).remove()
    await rtdb.ref(`${COMMENT_AUTHOR_ROOT}/${igUserId}`).remove()
  },
}
