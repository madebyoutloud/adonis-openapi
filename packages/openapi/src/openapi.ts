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
  private spec?: Promise<OpenAPIV3_1.Document>
  private group?: RouteGroup
  /**
   * Path of `APP_URL`, for apps a reverse proxy mounts under a prefix. Only
   * `http(s)` URLs count: `localhost:3333` parses with `localhost:` as protocol.
   */
  private basePath: string
  private cachedSpecUrl?: string
  readonly config: ResolvedOpenAPIConfig

  constructor(
    protected app: ApplicationService,
    protected router: Router,
    config: OpenAPIConfig,
  ) {
    this.config = defu(config, {
      endpoints: { ui: '/docs', spec: '/openapi.json', register: true },
    })

    const appUrl = process.env.APP_URL
    const url = appUrl && URL.canParse(appUrl) ? new URL(appUrl) : undefined
    this.basePath = url?.protocol.startsWith('http') ? url.pathname.replace(/\/+$/, '') : ''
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

    this.spec ??= this.read()

    return await this.spec
  }

  private async generate(): Promise<OpenAPIV3_1.Document> {
    const { Generator } = await import('@outloud/adonis-openapi-generator')
    const spec = await new Generator(this.app.appRoot, {
      config: this.config.generator,
      meta,
    }).generate()

    return this.merge(spec)
  }

  private async read(): Promise<OpenAPIV3_1.Document> {
    const filePath = this.app.makePath('.adonisjs/openapi.json')

    return this.merge(JSON.parse(await fs.promises.readFile(filePath, 'utf-8')))
  }

  private merge(spec: OpenAPIV3_1.Document): OpenAPIV3_1.Document {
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
   * (and sends the session cookie) on any host. Computed on the first request,
   * once the router is committed, because the group `registerRoutes()` returns
   * gets its prefix after the route is created. `getPattern()` would miss it.
   */
  private specUrl(spec: Route) {
    this.cachedSpecUrl ??= `${this.basePath}${spec.toJSON().pattern}`

    return this.cachedSpecUrl
  }
}

declare module '@adonisjs/core/types' {
  export interface ContainerBindings {
    openapi: OpenAPI
  }
}
