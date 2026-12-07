import fs from 'node:fs'
import type { ApplicationService } from '@adonisjs/core/types'
import type { Route, RouteGroup, Router } from '@adonisjs/core/http'
import type { OpenAPIV3_1 } from 'openapi-types'
import defu from 'defu'
import type { OpenAPIConfig, ResolvedOpenAPIConfig } from './types.js'
import { meta } from './meta.js'
import { ui } from './ui.js'

/**
 * Serves the OpenAPI document and the docs UI. Resolve it from the container
 * as `openapi`, or import `@outloud/adonis-openapi/services/main`.
 */
export class OpenAPI {
  private spec?: OpenAPIV3_1.Document | Promise<OpenAPIV3_1.Document>
  private group?: RouteGroup
  readonly config: ResolvedOpenAPIConfig

  constructor(
    protected app: ApplicationService,
    protected router: Router,
    config: OpenAPIConfig,
  ) {
    this.config = defu(config, {
      endpoints: { ui: '/docs', spec: '/openapi.json', register: true },
    })
  }

  /**
   * Registers the spec and UI routes in a route group and returns it, to place
   * them like any other route in `start/routes.ts`. Needs `endpoints.register:
   * false`. The group is empty when `enabled` is false. The routes are not
   * named, which keeps them out of the Tuyau registry.
   */
  registerRoutes(): RouteGroup {
    if (this.group) {
      throw new Error(
        'The OpenAPI routes are already registered. Set "endpoints.register" to false in config/openapi.ts ' +
        'when you call "openapi.registerRoutes()" yourself.',
      )
    }

    this.group = this.router.group(() => {
      if (this.config.enabled) {
        this.registerDocsRoute(this.registerSpecRoute())
      }
    })

    return this.group
  }

  /**
   * The document served by the spec route. Generated on every call in
   * development, read once from `.adonisjs/openapi.json` otherwise.
   */
  async getDocument(): Promise<OpenAPIV3_1.Document> {
    if (this.app.inDev) {
      return await this.generate()
    }

    if (!this.spec) {
      this.spec = this.generate()
      this.spec = await this.spec
    }

    return await this.spec
  }

  private async generate(): Promise<OpenAPIV3_1.Document> {
    let spec: OpenAPIV3_1.Document

    if (this.app.inDev) {
      const { Generator } = await import('@outloud/adonis-openapi-generator')

      spec = await new Generator(this.app.appRoot, {
        config: this.config.generator,
        meta,
      }).generate()
    } else {
      const filePath = this.app.makePath('.adonisjs/openapi.json')
      spec = JSON.parse(await fs.promises.readFile(filePath, 'utf-8'))
    }

    return defu(this.config.document, spec) as OpenAPIV3_1.Document
  }

  private registerSpecRoute() {
    return this.router.get(this.config.endpoints.spec, () => this.getDocument())
  }

  private registerDocsRoute(spec: Route) {
    const provider = ui[this.config.provider]

    return this.router.get(this.config.endpoints.ui, () => provider(this.specUrl(spec), this.config.scalar))
  }

  /**
   * URL the UI page loads the spec from: the spec route's pattern under the
   * path of `APP_URL`, without its origin, so the request stays same-origin
   * (and sends the session cookie) on any host. Read per request, because the
   * group `registerRoutes()` returns gets its prefix afterwards.
   */
  private specUrl(spec: Route) {
    const appUrl = process.env.APP_URL
    const url = appUrl && URL.canParse(appUrl) ? new URL(appUrl) : undefined
    const prefix = url?.protocol.startsWith('http') ? url.pathname.replace(/\/+$/, '') : ''

    return `${prefix}${spec.toJSON().pattern}`
  }
}

declare module '@adonisjs/core/types' {
  export interface ContainerBindings {
    openapi: OpenAPI
  }
}
