import fs from 'node:fs'
import { createHash } from 'node:crypto'
import type { ApplicationService } from '@adonisjs/core/types'
import type { Route, RouteGroup, Router } from '@adonisjs/core/http'
import type { OpenAPIV3_1 } from 'openapi-types'
import defu from 'defu'
import type { OpenAPIConfig, ResolvedOpenAPIConfig } from './types.js'
import { meta } from './meta.js'
import { ui } from './ui.js'

interface SpecResponse {
  body: Buffer
  etag: string
}

/**
 * Serves the OpenAPI document and the docs UI. Resolve it from the container
 * as `openapi`, or import `@outloud/adonis-openapi/services/main`.
 */
export class OpenAPI {
  private cachedSpec?: Promise<SpecResponse>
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
   * The spec route's response body and its ETag. Generated on every request in
   * development. Otherwise read once from `.adonisjs/openapi.json` and kept
   * serialized: a Buffer takes a fraction of the heap of the parsed document
   * and is sent as is, with no JSON serialization or hashing per request.
   */
  private async spec(): Promise<SpecResponse> {
    if (this.app.inDev) {
      return this.serialize(await this.generate())
    }

    this.cachedSpec ??= this.read().then((document) => this.serialize(document))

    return await this.cachedSpec
  }

  private async generate(): Promise<OpenAPIV3_1.Document> {
    const { Generator } = await import('@outloud/adonis-openapi-generator')

    return await new Generator(this.app.appRoot, {
      config: this.config.generator,
      meta,
    }).generate()
  }

  private async read(): Promise<OpenAPIV3_1.Document> {
    const filePath = this.app.makePath('.adonisjs/openapi.json')

    return JSON.parse(await fs.promises.readFile(filePath, 'utf-8'))
  }

  /**
   * Merges `config.document` on top of the generated document.
   */
  private serialize(document: OpenAPIV3_1.Document): SpecResponse {
    const body = Buffer.from(JSON.stringify(defu(this.config.document, document)))
    const hash = createHash('sha256').update(body)

    return { body, etag: `"${hash.digest('base64url')}"` }
  }

  private registerSpecRoute() {
    return this.router.get(this.config.endpoints.spec, async ({ response }) => {
      const { body, etag } = await this.spec()

      response.header('Etag', etag).header('Content-Type', 'application/json; charset=utf-8')

      if (response.fresh()) {
        return response.status(304).send(null)
      }

      // `false`: the ETag is set, do not let `http.generateEtag` hash the body again
      response.send(body, false)
    })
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
