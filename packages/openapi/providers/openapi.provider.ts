import type { ApplicationService } from '@adonisjs/core/types'
import type { OpenAPIV3_1 } from 'openapi-types'
import type { ResourceActionNames } from '@adonisjs/core/types/http'
import type { OpenAPIConfig } from '../src/types.js'
import { registerRouteMacros, type RouteResourceOpenApiOptions } from '../src/bindings.js'
import { meta } from '../src/meta.js'
import { OpenAPI } from '../src/openapi.js'

export default class OpenAPIProvider {
  constructor(protected app: ApplicationService) {}

  register() {
    registerRouteMacros(meta)

    this.app.container.singleton('openapi', async (resolver) => {
      const router = await resolver.make('router')
      const config = this.app.config.get<OpenAPIConfig>('openapi')

      return new OpenAPI(this.app, router, config)
    })
  }

  /**
   * Routes are registered in `start` (not `boot`) so the `endpoints.middleware`
   * factory can import `#start/kernel`: container services only resolve once the
   * app is booted, and `start` runs right after — still before preloads and the
   * router commit.
   */
  async start() {
    const openapi = await this.app.container.make('openapi')
    const { enabled, endpoints } = openapi.config

    if (!enabled || !endpoints.register) {
      return
    }

    const group = openapi.registerRoutes()
    const middleware = await endpoints.middleware?.()

    if (middleware) {
      group.use(middleware)
    }
  }
}

declare module '@adonisjs/core/http' {
  export interface Route {
    openapi: (options: OpenAPIV3_1.OperationObject) => this
  }

  export interface RouteResource<ActionNames extends ResourceActionNames = ResourceActionNames> {
    openapi: (options: RouteResourceOpenApiOptions<ActionNames>) => this
  }

  export interface RouteGroup {
    openapi: (options: OpenAPIV3_1.OperationObject) => this
  }
}
