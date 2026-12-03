import fs from 'node:fs'
import type { ApplicationService } from '@adonisjs/core/types'
import type { OpenAPIV3_1 } from 'openapi-types'
import type { Router } from '@adonisjs/core/http'
import type { ResourceActionNames } from '@adonisjs/core/types/http'
import defu from 'defu'
import type { OpenAPIConfig } from '../src/types.js'
import { registerRouteMacros, type RouteResourceOpenApiOptions } from '../src/bindings.js'
import { meta } from '../src/meta.js'
import { specUrl, ui } from '../src/ui.js'

export default class OpenAPIProvider {
  private spec?: OpenAPIV3_1.Document | Promise<OpenAPIV3_1.Document>
  private declare config: OpenAPIConfig

  constructor(protected app: ApplicationService) {}

  get specPath() {
    return this.config.endpoints?.spec ?? '/openapi.json'
  }

  register() {
    registerRouteMacros(meta)
  }

  async boot() {
    this.config = this.app.config.get<OpenAPIConfig>('openapi')
  }

  /**
   * Routes are registered in `start` (not `boot`) so the `endpoints.middleware`
   * factory can import `#start/kernel`: container services only resolve once the
   * app is booted, and `start` runs right after — still before preloads and the
   * router commit.
   */
  async start() {
    if (!this.config.enabled) {
      return
    }

    const router = await this.app.container.make('router')
    const routes = [this.registerSpecRoute(router), this.registerDocsRoute(router)]
    const domain = this.config.endpoints?.domain
    const middleware = await this.config.endpoints?.middleware?.()

    if (domain) {
      routes.forEach((route) => route.domain(domain))
    }

    if (middleware) {
      routes.forEach((route) => route.use(middleware))
    }
  }

  private async getSpec(): Promise<OpenAPIV3_1.Document> {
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

  private async getCachedSpec(): Promise<OpenAPIV3_1.Document> {
    if (!this.spec) {
      this.spec = this.getSpec()
      this.spec = await this.spec
    }

    return await this.spec
  }

  private registerSpecRoute(router: Router) {
    return router.get(this.specPath, async () => {
      if (this.app.inDev) {
        return await this.getSpec()
      }

      return await this.getCachedSpec()
    })
  }

  private registerDocsRoute(router: Router) {
    const path = this.config.endpoints?.ui ?? '/docs'
    const provider = ui[this.config.provider]
    const url = specUrl(this.specPath, process.env.APP_URL)

    return router.get(path, () => provider(url, this.config.scalar))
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
