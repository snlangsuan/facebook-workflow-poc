import { rtdb } from '#/common/libs/firebase.lib'
import { logger } from '#/common/libs/logger.lib'
import { instagramConnectionRecordSchema, instagramOAuthStateSchema } from '#/features/instagram/v1/instagram.schema'

import type { TInstagramConnectionRecord, TInstagramOAuthState } from '#/features/instagram/v1/instagram.type'

const STATE_ROOT = 'instagram_oauth_states'
const CONNECTION_ROOT = 'instagram_connections'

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
}
