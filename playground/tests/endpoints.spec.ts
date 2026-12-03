import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { request } from 'node:http'
import { createServer, type AddressInfo } from 'node:net'
import { promisify } from 'node:util'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { specUrl, ui } from '../../packages/openapi/src/ui.js'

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

const DOCS = ['/openapi.json', '/docs']

async function routes(extra: Record<string, string> = {}) {
  const { stdout } = await exec('node', ['ace', 'list:routes', '--json'], {
    cwd: root,
    env: { ...env, PORT: '3333', APP_URL: 'http://localhost:3333', ...extra },
  })
  const domains: { domain: string, routes: { pattern: string }[] }[] = JSON.parse(stdout)

  return Object.fromEntries(domains.map((group) => [group.domain, group.routes.map(({ pattern }) => pattern)]))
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

function get(port: number, path: string, host: string) {
  return new Promise<{ status: number, body: string }>((resolve, reject) => {
    const req = request({ port, path, headers: { host } }, (response) => {
      let body = ''

      response.setEncoding('utf8')
      response.on('data', (chunk) => (body += chunk))
      response.on('end', () => resolve({ status: response.statusCode!, body }))
    })

    req.on('error', reject)
    req.end()
  })
}

describe('endpoints', () => {
  it('registers the docs routes on the root domain by default', async () => {
    const table = await routes()

    expect(table.root).toEqual(expect.arrayContaining(DOCS))
  })

  it('scopes the docs routes to endpoints.domain', async () => {
    const table = await routes({ OPENAPI_DOMAIN: 'docs.localhost' })

    expect(table['docs.localhost']).toEqual(DOCS)
    expect(table.root).not.toEqual(expect.arrayContaining(['/docs']))
    expect(table.root).not.toEqual(expect.arrayContaining(['/openapi.json']))
  })

  describe('served on a domain other than APP_URL', () => {
    let server: ChildProcess
    let port: number

    beforeAll(async () => {
      port = await freePort()
      server = spawn('node', ['--import', '@poppinss/ts-exec', 'bin/server.ts'], {
        cwd: root,
        env: { ...env, PORT: String(port), APP_URL: 'https://api.example.com', OPENAPI_DOMAIN: 'docs.localhost' },
        stdio: 'ignore',
      })

      for (let attempt = 0; ; attempt++) {
        try {
          return void (await get(port, '/health', 'localhost'))
        } catch (error) {
          if (attempt === 200 || server.exitCode !== null) throw error
          await new Promise((resolve) => setTimeout(resolve, 100))
        }
      }
    })

    afterAll(() => {
      server?.kill()
    })

    it('loads the spec from the page origin', async () => {
      const { status, body } = await get(port, '/docs', 'docs.localhost')

      expect(status).toBe(200)
      expect(body).toContain('data-url="/openapi.json"')
    })

    it('is not served on other hosts', async () => {
      const { status } = await get(port, '/docs', 'localhost')

      expect(status).toBe(404)
    })
  })
})

describe('scalar ui', () => {
  it('drops the origin of APP_URL and keeps its path', () => {
    expect(specUrl('/openapi.json')).toBe('/openapi.json')
    expect(specUrl('/openapi.json', 'https://api.example.com')).toBe('/openapi.json')
    expect(specUrl('/openapi.json', 'https://example.com/backend/')).toBe('/backend/openapi.json')
    expect(specUrl('/openapi.json', 'localhost:3333')).toBe('/openapi.json')
  })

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
