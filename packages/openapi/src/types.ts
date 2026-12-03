import type { OpenAPIV3_1 } from 'openapi-types'
import type { MiddlewareFn, ParsedNamedMiddleware } from '@adonisjs/core/types/http'
import type { GeneratorConfig } from '@outloud/adonis-openapi-generator'
import type { ScalarOptions } from './ui.js'

/** Mirrors `OneOrMore` from `@poppinss/utils/types` (not a direct dependency). */
type OneOrMore<T> = T | T[]

type EndpointsMiddleware = OneOrMore<MiddlewareFn | ParsedNamedMiddleware>

export interface OpenAPIConfig {
  enabled: boolean
  provider: 'scalar'
  scalar?: ScalarOptions
  endpoints?: {
    /** @default '/docs' */
    ui?: string
    /** @default '/openapi.json' */
    spec?: string
    /**
     * Serve both routes only on this domain, e.g. a separate admin host. They
     * are registered on the root domain otherwise, and AdonisJS matches a
     * request for a domain that has routes of its own only against those, so
     * an app that scopes its admin routes to a domain must scope the docs too:
     *
     * ```ts
     * endpoints: { domain: env.get('ADMIN_DOMAIN') }
     * ```
     */
    domain?: string
    /**
     * Factory returning middleware applied to both the spec and UI routes,
     * e.g. auth to avoid serving the docs publicly. A factory (rather than a
     * plain value) because named middleware lives in `#start/kernel`, which is
     * evaluated after config files — a top-level import would crash the boot:
     *
     * ```ts
     * endpoints: {
     *   middleware: async () => {
     *     const { middleware } = await import('#start/kernel')
     *     return [middleware.auth()]
     *   },
     * }
     * ```
     */
    middleware?: () => EndpointsMiddleware | Promise<EndpointsMiddleware>
  }
  document: Omit<OpenAPIV3_1.Document, 'openapi'>
  generator: GeneratorConfig
}
