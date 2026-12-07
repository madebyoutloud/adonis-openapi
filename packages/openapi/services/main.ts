import app from '@adonisjs/core/services/app'
import type { OpenAPI } from '../src/openapi.js'

// eslint-disable-next-line import/no-mutable-exports
let openapi: OpenAPI

/**
 * Resolved once the app is booted, so it is ready in `start/routes.ts`.
 */
await app.booted(async () => {
  openapi = await app.container.make('openapi')
})

export { openapi as default }
