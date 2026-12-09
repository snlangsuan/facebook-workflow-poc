import { Hono } from 'hono'

import { connectionsRouter } from '#/infrastructure/http/routes/v1/connections.route'
import { instagramRouter } from '#/infrastructure/http/routes/v1/instagram.route'
import { interactionsRouter } from '#/infrastructure/http/routes/v1/interactions.route'
import { tiktokRouter } from '#/infrastructure/http/routes/v1/tiktok.route'

export const v1Router = new Hono()

v1Router.get('/health', (c) => c.json({ status: 'ok', version: '1.0.0' }))

v1Router.route('/connections', connectionsRouter)
v1Router.route('/interactions', interactionsRouter)
v1Router.route('/tiktok', tiktokRouter)
v1Router.route('/instagram', instagramRouter)
