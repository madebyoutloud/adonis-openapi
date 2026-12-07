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
     * Whether the provider registers the spec and UI routes. Set it to `false`
     * to register them yourself with `openapi.registerRoutes()` in
     * `start/routes.ts`, which returns a route group:
     *
     * ```ts
     * import openapi from '@outloud/adonis-openapi/services/main'
     *
     * openapi.registerRoutes()
     *   .domain(env.get('ADMIN_DOMAIN'))
     *   .use(middleware.auth())
     * ```
     *
     * @default true
     */
    register?: boolean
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
     *
     * @deprecated Set `register: false` and call `.use(...)` on the group
     * `openapi.registerRoutes()` returns in `start/routes.ts` instead.
     */
    middleware?: () => EndpointsMiddleware | Promise<EndpointsMiddleware>
  }
  document: Omit<OpenAPIV3_1.Document, 'openapi'>
  generator: GeneratorConfig
}

type Endpoints = NonNullable<OpenAPIConfig['endpoints']>

/**
 * The config with its defaults applied, as `openapi.config` exposes it.
 */
export interface ResolvedOpenAPIConfig extends Omit<OpenAPIConfig, 'endpoints'> {
  endpoints: Required<Omit<Endpoints, 'middleware'>> & Pick<Endpoints, 'middleware'>
}
