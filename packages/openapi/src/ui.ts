export interface ScalarOptions {
  proxy?: boolean | string
  /**
   * URL of the Scalar bundle the UI page loads.
   *
   * Defaults to the latest `@scalar/api-reference` on jsDelivr, which is
   * resolved on every page load: a new Scalar release changes the page without
   * a deploy. Pin a version and an explicit file to load the same code every
   * time, e.g.
   * `https://cdn.jsdelivr.net/npm/@scalar/api-reference@1.72.3/dist/browser/standalone.js`.
   */
  cdn?: string
  /**
   * Subresource Integrity hash of the `cdn` file (`sha384-…`). The browser
   * refuses to run the bundle if its bytes do not match.
   *
   * Needs a pinned `cdn` URL that points at a file: a bare package URL is
   * resolved by jsDelivr at request time and is not byte-stable.
   */
  integrity?: string
}

const DEFAULT_CDN = 'https://cdn.jsdelivr.net/npm/@scalar/api-reference'

const ESCAPES: Record<string, string> = { '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' }

function attribute(value: string) {
  return value.replace(/[&"<>]/g, (char) => ESCAPES[char]!)
}

/**
 * URL the UI page loads the spec from: `specPath` under the path of `appUrl`,
 * without its origin.
 *
 * The page and the spec are served by the same app, so the spec is always on
 * the page's origin. An absolute URL made the request cross-origin whenever the
 * page was opened on a host other than `APP_URL` (a separate admin domain, a
 * tunnel, a preview deployment): it then needs CORS, and even with it a spec
 * protected by `endpoints.middleware` gets no session cookie. The path is kept
 * for apps a reverse proxy mounts under a prefix.
 */
export function specUrl(specPath: string, appUrl?: string) {
  const url = appUrl && URL.canParse(appUrl) ? new URL(appUrl) : undefined
  const prefix = url?.protocol.startsWith('http') ? url.pathname.replace(/\/+$/, '') : ''

  return `${prefix}${specPath}`
}

function scalar(url: string, options: ScalarOptions = {}) {
  const proxyUrl = typeof options.proxy === 'string' ? options.proxy : 'https://proxy.scalar.com'
  const integrity = options.integrity
    ? ` integrity="${attribute(options.integrity)}" crossorigin="anonymous"`
    : ''

  return `<!doctype html>
    <html>
      <head>
        <title>API Reference</title>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </head>
      <body>
        <script
          id="api-reference"
          data-url="${attribute(url)}"
          ${options.proxy ? 'data-proxy-url="' + attribute(proxyUrl) + '"' : ''}></script>
        <script src="${attribute(options.cdn ?? DEFAULT_CDN)}"${integrity}></script>
      </body>
    </html>`
}

export const ui = {
  scalar,
}
