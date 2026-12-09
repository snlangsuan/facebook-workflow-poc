import { mock } from 'bun:test'

import { createFakeRtdb } from '~/__test__/helpers/fake-rtdb'

Object.assign(process.env, {
  NODE_ENV: 'test',
  BASE_URL: 'https://example.test',
  GOOGLE_PROJECT_ID: 'test-project',
  GOOGLE_AUTH_CLIENT_EMAIL: 'test@example.test',
  GOOGLE_AUTH_PRIVATE_KEY: 'test-key',
  FACEBOOK_APP_SECRET: 'facebook-test-secret',
  FACEBOOK_GRAPH_VERSION: 'v25.0',
  INSTAGRAM_APP_ID: 'ig-test-app-id',
  INSTAGRAM_APP_SECRET: 'instagram-test-secret',
  INSTAGRAM_VERIFY_TOKEN: 'instagram-test-verify-token',
})

export const TEST_FIREBASE_TOKENS: Record<string, string> = {
  'token-user-a': 'user-a',
  'token-user-b': 'user-b',
}

export const fakeRtdb = createFakeRtdb()

void mock.module('#/common/libs/firebase.lib', () => ({
  rtdb: fakeRtdb,
  db: {},
  firebase: {
    auth: (): { verifyIdToken: (token: string) => Promise<{ uid: string }> } => ({
      verifyIdToken: async (token: string): Promise<{ uid: string }> => {
        const uid = TEST_FIREBASE_TOKENS[token]
        if (!uid) {
          throw new Error('invalid test token')
        }
        return { uid }
      },
    }),
  },
}))
