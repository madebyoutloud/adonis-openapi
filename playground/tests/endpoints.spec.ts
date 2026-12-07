import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { request, type IncomingHttpHeaders } from 'node:http'
import { createServer, type AddressInfo } from 'node:net'
import { promisify } from 'node:util'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ui } from '../../packages/openapi/src/ui.js'

const exec = promisify(execFile)
const root = new URL('../', import.meta.url)

/**
 * Passed explicitly, so the test does not depend on a local `.env` file.
 */
const env = {
  ...process.env,
  NO_COLOR: '1',
  NODE_ENV: 'development',
  HOST: 'localhost',
  LOG_LEVEL: 'warn',
  APP_KEY: 'playground-test-app-key-32-chars',
}

const DOCS = ['/docs', '/openapi.json']

/**
 * Patterns of the docs routes, per domain.
 */
async function docsRoutes(extra: Record<string, string> = {}) {
  const { stdout } = await exec('node', ['ace', 'list:routes', '--json'], {
    cwd: root,
    env: { ...env, PORT: '3333', APP_URL: 'http://localhost:3333', ...extra },
  })
  const domains: { domain: string, routes: { pattern: string }[] }[] = JSON.parse(stdout)

  return Object.fromEntries(domains.map((group) => [
    group.domain,
    group.routes
      .map(({ pattern }) => pattern)
      .filter((pattern) => DOCS.some((path) => pattern.endsWith(path)))
      .toSorted(),
  ]))
}

function freePort() {
  return new Promise<number>((resolve, reject) => {
    const server = createServer()

    server.on('error', reject)
    server.listen(0, () => {
      const { port } = server.address() as AddressInfo
      server.close(() => resolve(port))
    })
  })
}

function get(port: number, path: string, host = 'localhost', headers: Record<string, string> = {}) {
  return new Promise<{ status: number, body: string, headers: IncomingHttpHeaders }>((resolve, reject) => {
    const req = request({ port, path, headers: { host, ...headers } }, (response) => {
      let body = ''

      response.setEncoding('utf8')
      response.on('data', (chunk) => (body += chunk))
      response.on('end', () => resolve({ status: response.statusCode!, body, headers: response.headers }))
    })

    req.on('error', reject)
    req.end()
  })
}

/**
 * Boots the playground server for the tests of the enclosing `describe`.
 */
function serve(extra: Record<string, string>) {
  const server = { port: 0 }
  let child: ChildProcess

  beforeAll(async () => {
    server.port = await freePort()
    child = spawn('node', ['--import', '@poppinss/ts-exec', 'bin/server.ts'], {
      cwd: root,
      env: { ...env, PORT: String(server.port), APP_URL: 'https://api.example.com', ...extra },
      stdio: 'ignore',
    })

    for (let attempt = 0; ; attempt++) {
      try {
        return void (await get(server.port, '/health'))
      } catch (error) {
        if (attempt === 200 || child.exitCode !== null) throw error
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
    }
  })

  afterAll(() => {
    child?.kill()
  })

  return server
}

describe('endpoints', () => {
  it('registers the docs routes automatically by default', async () => {
    expect(await docsRoutes()).toEqual({
      root: ['/docs', '/openapi.json'],
    })
  })

  it('registers the docs routes in the group registerRoutes() returns', async () => {
    expect(await docsRoutes({ OPENAPI_ROUTES: 'prefix' })).toEqual({
      root: ['/internal/docs', '/internal/openapi.json'],
    })
  })

  it('registers the docs routes on the domain of a group registerRoutes() is called in', async () => {
    expect(await docsRoutes({ OPENAPI_ROUTES: 'domain' })).toEqual({
      'root': [],
      'docs.localhost': ['/docs', '/openapi.json'],
    })
  })

  describe('registered under a prefix', () => {
    // A reverse proxy mounts the app under `/backend`
    const server = serve({ OPENAPI_ROUTES: 'prefix', APP_URL: 'https://example.com/backend/' })

    it('loads the spec from the prefixed route, under the path of APP_URL, on the page origin', async () => {
      const { status, body } = await get(server.port, '/internal/docs')

      expect(status).toBe(200)
      expect(body).toContain('data-url="/backend/internal/openapi.json"')
    })

    it('serves the spec as JSON with an ETag, and 304 when it matches', async () => {
      const first = await get(server.port, '/internal/openapi.json')

      expect(first.status).toBe(200)
      expect(first.headers['content-type']).toBe('application/json; charset=utf-8')
      expect(JSON.parse(first.body).info.title).toBe('Playground')
      expect(first.headers.etag).toMatch(/^"[\w-]+"$/)

      const second = await get(server.port, '/internal/openapi.json', 'localhost', {
        'if-none-match': first.headers.etag!,
      })

      expect(second.status).toBe(304)
      expect(second.body).toBe('')
    })

    it('is not served on the default paths', async () => {
      expect((await get(server.port, '/docs')).status).toBe(404)
      expect((await get(server.port, '/openapi.json')).status).toBe(404)
    })
  })

  describe('registered on a domain other than APP_URL', () => {
    const server = serve({ OPENAPI_ROUTES: 'domain' })

    it('loads the spec from the page origin', async () => {
      const { status, body } = await get(server.port, '/docs', 'docs.localhost')

      expect(status).toBe(200)
      expect(body).toContain('data-url="/openapi.json"')
    })

    it('is not served on other hosts', async () => {
      expect((await get(server.port, '/docs')).status).toBe(404)
    })
  })
})

describe('scalar ui', () => {
  it('loads the latest Scalar bundle by default', () => {
    const page = ui.scalar('/openapi.json')

    expect(page).toContain('<script src="https://cdn.jsdelivr.net/npm/@scalar/api-reference"></script>')
    expect(page).not.toContain('integrity=')
  })

  it('loads a pinned Scalar bundle with an integrity hash', () => {
    const page = ui.scalar('/openapi.json', {
      cdn: 'https://cdn.jsdelivr.net/npm/@scalar/api-reference@1.72.3/dist/browser/standalone.js',
      integrity: 'sha384-abc',
    })

    expect(page).toContain(
      '<script src="https://cdn.jsdelivr.net/npm/@scalar/api-reference@1.72.3/dist/browser/standalone.js"' +
      ' integrity="sha384-abc" crossorigin="anonymous"></script>',
    )
  })

  it('escapes attribute values', () => {
    expect(ui.scalar('/a"b.json')).toContain('data-url="/a&quot;b.json"')
  })
})
