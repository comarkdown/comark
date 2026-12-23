import { eventNames } from './event-names.ts'

/**
 * Sentinel returned by {@link validateProp} to signal "drop this attribute".
 * A dedicated symbol (rather than `false`) keeps rejection distinguishable
 * from a prop whose real value is the boolean `false` (#367).
 */
export const REJECTED_PROP = Symbol('comark:rejected-prop')

export const unsafeTags = ['object']

/**
 * Whether `tag` is a valid element name: an ASCII letter followed by letters,
 * digits, `_`, `:`, `.` or `-`. This is the HTML parser's tag grammar, so a
 * component name (`Card`, `my-button`, `svg:rect`) passes while a value that
 * carries markup (`img src=x onerror=...`) does not. Char-code scan, no
 * allocation, for serializer and sanitizer hot paths.
 */
export function isValidTagName(tag: string): boolean {
  const length = tag.length
  if (length === 0) return false
  const first = tag.charCodeAt(0)
  if (!((first >= 65 && first <= 90) || (first >= 97 && first <= 122))) return false
  for (let i = 1; i < length; i++) {
    const code = tag.charCodeAt(i)
    if (
      (code >= 65 && code <= 90) ||
      (code >= 97 && code <= 122) ||
      (code >= 48 && code <= 57) ||
      code === 95 /* _ */ ||
      code === 58 /* : */ ||
      code === 46 /* . */ ||
      code === 45 /* - */
    ) {
      continue
    }
    return false
  }
  return true
}

// `innerHTML` / `dangerouslySetInnerHTML` / `textContent` are DOM sinks that
// turn a string prop into raw markup or overwrite an element's children.
// Framework renderers receive resolved props verbatim, so markdown-authored
// values would otherwise bypass tag filtering (raw HTML has its own explicit
// path via the `html` plugin and does not need these).
export const unsafeAttributes = [
  'srcdoc',
  'formaction',
  'innerhtml',
  'outerhtml',
  'dangerouslysetinnerhtml',
  'textcontent',
]

export const unsafeProtocols = ['javascript:', 'vbscript:']

// Raster image MIME types that are safe as `data:` URLs by default; the
// `dataImageTypes` option replaces the list. SVG is excluded: an SVG document runs
// script when a browser loads it as a document, and it is never a plain raster
// image. Covers markdown-exit's validateLink set (gif, png, jpeg, webp) and adds
// the other raster formats browsers decode inline.
const DATA_IMAGE_MIMES = [
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
  'image/avif',
  'image/bmp',
  'image/x-icon',
  'image/vnd.microsoft.icon',
]

function isAsciiSpaceCode(code: number): boolean {
  return code === 32 || code === 9 || code === 10 || code === 12 || code === 13
}

function toLowerAsciiCode(code: number): number {
  return code >= 65 && code <= 90 ? code + 32 : code
}

/**
 * Whether the MIME type at `body[start..end]` is one of `mimes`. Compared
 * case-insensitively and trimmed without slicing, for the sanitizer hot path.
 */
function isAllowedDataImageMime(body: string, start: number, end: number, mimes: readonly string[]): boolean {
  while (start < end && isAsciiSpaceCode(body.charCodeAt(start))) start++
  while (end > start && isAsciiSpaceCode(body.charCodeAt(end - 1))) end--
  for (let m = 0; m < mimes.length; m++) {
    const mime = mimes[m]
    if (end - start !== mime.length) continue
    let match = true
    for (let i = 0; i < mime.length; i++) {
      if (toLowerAsciiCode(body.charCodeAt(start + i)) !== toLowerAsciiCode(mime.charCodeAt(i))) {
        match = false
        break
      }
    }
    if (match) return true
  }
  return false
}

/**
 * Whether `url` is a known-unsafe protocol. A `data:` URL passes only with
 * `allowDataImage` and a MIME type in `dataImageTypes`.
 */
function isUnsafeProtocol(
  url: URL,
  allowDataImage: boolean,
  dataImageTypes: readonly string[] = DATA_IMAGE_MIMES
): boolean {
  if (unsafeProtocols.includes(url.protocol)) return true
  if (url.protocol !== 'data:') return false
  if (!allowDataImage) return true

  const body = url.href.slice('data:'.length)
  let end = 0
  while (end < body.length && body[end] !== ',' && body[end] !== ';') end++
  return !isAllowedDataImageMime(body, 0, end, dataImageTypes)
}

export interface PropsValidationOptions {
  /** Applies at parse time. Check destinations in renderer-only data such as `data.links` before rendering. */
  allowedLinkPrefixes?: string[]
  allowedImagePrefixes?: string[]
  allowedProtocols?: string[]
  defaultOrigin?: string
  allowDataImages?: boolean
  /**
   * MIME types a `data:` URL may have where the element loads it as an image.
   * Replaces the default raster list, so list the raster types to keep too.
   */
  dataImageTypes?: string[]
}

function rewriteToDefaultOrigin(urlStr: string, defaultOrigin: string): string {
  try {
    const parsed = new URL(urlStr)
    const origin = new URL(defaultOrigin)
    parsed.protocol = origin.protocol
    parsed.host = origin.host
    return parsed.href
  } catch {
    return defaultOrigin
  }
}

// Named entities relevant to URL smuggling: the full HTML5 table is huge,
// and these are the ones that can hide a scheme or whitespace inside it.
const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  colon: ':',
  sol: '/',
  bsol: '\\',
  Tab: '\t',
  NewLine: '\n',
}

/**
 * Decode HTML entities until stable. Browsers entity-decode attribute values
 * before navigating, so validation must inspect the decoded form. Stripping
 * entities instead would let `javascript&#58;alert(1)` pass as a relative URL.
 * Repeating the pass catches nested encodings like `&amp;#58;`.
 */
function decodeHtmlEntities(value: string): string {
  if (!value.includes('&')) return value
  let result = value
  for (let pass = 0; pass < 10; pass++) {
    const decoded = result
      .replace(/&#x([0-9a-f]+);?/gi, (match, hex) => {
        const code = Number.parseInt(hex, 16)
        return code <= 0x10ffff ? String.fromCodePoint(code) : match
      })
      .replace(/&#(\d+);?/g, (match, dec) => {
        const code = Number.parseInt(dec, 10)
        return code <= 0x10ffff ? String.fromCodePoint(code) : match
      })
      .replace(/&([a-z]+);?/gi, (match, name) => NAMED_ENTITIES[name] ?? match)
    if (decoded === result) break
    result = decoded
  }
  return result
}

function decodePercent(value: string): string {
  if (!value.includes('%')) return value
  try {
    return decodeURIComponent(value)
  } catch {
    // Malformed percent-encoding: inspect the raw value instead of throwing
    return value
  }
}

// Dummy origin used to unmask scheme-relative (//host) and backslash
// (\\host) URLs: resolved against it, those land on the attacker's origin,
// while genuinely relative paths stay on the dummy origin.
const DUMMY_BASE = 'http://comark.invalid'

type UrlVerdict = 'allow' | 'reject' | 'outside-prefixes'

/** Check one reading of a URL against the protocol and prefix rules. */
function checkUrl(
  candidate: string,
  mode: 'link' | 'image',
  options: PropsValidationOptions,
  allowDataImage: boolean
): UrlVerdict {
  const { allowedLinkPrefixes = ['*'], allowedImagePrefixes = ['*'], allowedProtocols = ['*'] } = options

  let url: URL
  try {
    // Parse without a base: throws for relative URLs, succeeds for absolute
    url = new URL(candidate)
  } catch {
    let resolved: URL
    try {
      resolved = new URL(candidate, DUMMY_BASE)
    } catch {
      // Unparseable even with a base, so it has a scheme (`https://a.com:::/x`).
      // The browser cannot load it, but a markdown renderer reading the output
      // may normalize it into one that loads, past the prefix check it skipped.
      const allowedPrefixes = mode === 'link' ? allowedLinkPrefixes : allowedImagePrefixes
      return allowedPrefixes.includes('*') && allowedProtocols.includes('*') ? 'allow' : 'reject'
    }
    if (resolved.origin === DUMMY_BASE) return 'allow'
    // Scheme-relative/backslash form: check it as the absolute URL it
    // resolves to in the browser
    url = resolved
  }

  if (isUnsafeProtocol(url, allowDataImage, options.dataImageTypes)) return 'reject'

  if (!allowedProtocols.includes('*') && !allowedProtocols.includes(url.protocol.replace(':', ''))) {
    return 'reject'
  }

  const allowedPrefixes = mode === 'link' ? allowedLinkPrefixes : allowedImagePrefixes
  if (!allowedPrefixes.includes('*') && !allowedPrefixes.some((prefix) => matchesAllowedPrefix(url, prefix))) {
    return 'outside-prefixes'
  }

  return 'allow'
}

function validateUrl(
  value: string,
  mode: 'link' | 'image',
  options: PropsValidationOptions,
  allowDataImage: boolean
): string | typeof REJECTED_PROP {
  // Without a `:` (or an entity or percent-escape that could decode to one) there is no scheme, and
  // only the prefix and protocol lists can reject a scheme-less or scheme-relative URL.
  if (
    !value.includes(':') &&
    !value.includes('&') &&
    !value.includes('%') &&
    isWildcard(options.allowedProtocols) &&
    isWildcard(mode === 'link' ? options.allowedLinkPrefixes : options.allowedImagePrefixes)
  ) {
    return value
  }

  // Every way the value may be read must pass. The browser decodes entities but
  // keeps percent-escapes, so `https://a.com%2F@evil.com` loads from evil.com;
  // servers and client routers may percent-decode, so `javascript%3A...` and
  // `/allowed/..%2F..%2Fother` are checked decoded too.
  const browserForm = decodeHtmlEntities(value)
  const percentForm = decodePercent(value)
  // Without escapes to decode, a reading equals one already computed, so reuse it
  const readings = new Set([
    browserForm,
    percentForm === value ? browserForm : decodeHtmlEntities(percentForm),
    browserForm === value ? percentForm : decodePercent(browserForm),
  ])

  let outsidePrefixes = false
  for (const reading of readings) {
    const verdict = checkUrl(reading, mode, options, allowDataImage)
    if (verdict === 'reject') return REJECTED_PROP
    if (verdict === 'outside-prefixes') outsidePrefixes = true
  }

  if (outsidePrefixes) {
    return options.defaultOrigin ? rewriteToDefaultOrigin(browserForm, options.defaultOrigin) : REJECTED_PROP
  }

  return value
}

function isWildcard(list: string[] | undefined): boolean {
  return list === undefined || list.includes('*')
}

function isAsciiWhitespace(char: string): boolean {
  return char === ' ' || char === '\t' || char === '\n' || char === '\f' || char === '\r'
}

/**
 * Validate every image candidate in a `srcset`, following the HTML spec's
 * candidate parsing: a URL runs to the next whitespace (trailing commas end
 * the candidate), then descriptors run to the next comma outside parentheses.
 * The browser may load any candidate, so one rejected URL rejects the whole
 * attribute; `defaultOrigin` rewrites are spliced back in place.
 */
/** Checks one image URL: returns it (possibly rewritten) or {@link REJECTED_PROP}. */
type ImageUrlCheck = (url: string) => string | typeof REJECTED_PROP

/** The parse-time image URL check: protocol, prefix and `defaultOrigin` rules. */
function imageUrlCheck(options: PropsValidationOptions): ImageUrlCheck {
  return (url) => validateUrl(url, 'image', options, options.allowDataImages !== false)
}

/**
 * The render-time image URL check: no allowlist is visible there, so only the
 * protocol floor applies, as for bound URL props. Keeps the prefix rules out of
 * the renderers.
 */
const floorImageUrl: ImageUrlCheck = (url) => (isUnsafeUrlValue(url, 'src') ? REJECTED_PROP : url)

function validateSrcset(value: string, check: ImageUrlCheck): string | typeof REJECTED_PROP {
  let result = ''
  let last = 0
  let i = 0
  const length = value.length

  while (i < length) {
    while (i < length && (isAsciiWhitespace(value[i]) || value[i] === ',')) i++
    if (i >= length) break

    const start = i
    while (i < length && !isAsciiWhitespace(value[i])) i++
    let end = i
    const endsWithComma = value[end - 1] === ','
    while (end > start && value[end - 1] === ',') end--

    if (!endsWithComma) {
      let depth = 0
      while (i < length) {
        const char = value[i]
        if (char === '(') depth++
        else if (char === ')' && depth > 0) depth--
        else if (char === ',' && depth === 0) break
        i++
      }
    }

    if (end === start) continue
    const url = value.slice(start, end)
    const validated = check(url)
    if (validated === REJECTED_PROP) return REJECTED_PROP
    if (validated !== url) {
      result += value.slice(last, start) + validated
      last = end
    }
  }

  return last === 0 ? value : result + value.slice(last)
}

const CSS_ESCAPE = /\\(?:([0-9a-f]{1,6})(?:\r\n|[ \t\n\r\f])?|(\r\n|[\n\r\f])|([\s\S]))/gi

function decodeCssEscapes(text: string): string {
  if (!text.includes('\\')) return text
  return text.replace(CSS_ESCAPE, (_, hex: string, newline: string, char: string) => {
    if (newline) return '' // line continuation in a string
    if (!hex) return char
    const code = Number.parseInt(hex, 16)
    return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : '\uFFFD'
  })
}

// One CSS token per match, split the way the browser splits them: a comment, a
// quoted string, a name (escapes included, so `u\72l` is one name), or one
// other character.
const CSS_TOKEN =
  /\/\*[\s\S]*?(?:\*\/|$)|"(?:[^"\\\n\r\f]|\\[\s\S])*"?|'(?:[^'\\\n\r\f]|\\[\s\S])*'?|(?:[\w\u0080-\uffff-]|\\(?:[0-9a-f]{1,6}(?:\r\n|[ \t\n\r\f])?|[^\n\r\f]))+|[\s\S]/gi
const CSS_URL_REST = /(?:[^)\\]|\\[\s\S])*/y

/**
 * Every URL an inline style can load: the argument of an unquoted `url(...)`,
 * and every quoted string. Strings outside `url()` / `image-set()` are never
 * fetched, so checking them too costs at most a stray reject, and the scan does
 * not need to track which function it is in.
 */
function styleUrls(css: string): string[] {
  const urls: string[] = []
  CSS_TOKEN.lastIndex = 0
  for (let match = CSS_TOKEN.exec(css); match; match = CSS_TOKEN.exec(css)) {
    const token = match[0]
    const quote = token[0]
    if (quote === '"' || quote === "'") {
      const closed = token.length > 1 && token.endsWith(quote)
      urls.push(decodeCssEscapes(token.slice(1, closed ? -1 : undefined)).trim())
      continue
    }
    if (css[CSS_TOKEN.lastIndex] !== '(' || decodeCssEscapes(token).toLowerCase() !== 'url') continue

    let start = CSS_TOKEN.lastIndex + 1
    while (/[ \t\n\r\f]/.test(css[start] ?? '')) start++
    // `url("...")` is a function with a string argument: the string token is next
    if (css[start] === '"' || css[start] === "'") continue
    CSS_URL_REST.lastIndex = start
    CSS_URL_REST.test(css)
    urls.push(decodeCssEscapes(css.slice(start, CSS_URL_REST.lastIndex)).trim())
    CSS_TOKEN.lastIndex = CSS_URL_REST.lastIndex + 1
  }
  return urls
}

/**
 * Check every URL an inline style loads against the image URL rules: `url()`
 * in `background`, `mask`, `cursor`, etc. is fetched like an `<img src>`. One
 * disallowed URL drops the style; it is never rewritten to `defaultOrigin`.
 */
function validateStyle(value: string, check: ImageUrlCheck): string | typeof REJECTED_PROP {
  // The browser decodes entities before CSS sees them: `url(&quot;...&quot;)`
  const css = decodeHtmlEntities(value)
  if (!css.includes('(')) return value
  for (const url of styleUrls(css)) {
    if (url && check(url) !== url) return REJECTED_PROP
  }
  return value
}

/**
 * Whether `url` matches an allowed prefix. Absolute-URL prefixes compare by
 * parsed origin plus a path-segment boundary, so a lookalike host such as
 * `https://myapp.com.evil.com` never matches the prefix `https://myapp.com`.
 * Non-URL prefixes (unusual) fall back to a raw string prefix match.
 */
function matchesAllowedPrefix(url: URL, prefix: string): boolean {
  const normalized = prefix.toLowerCase()
  if (!normalized.includes('://')) {
    return url.href.toLowerCase().startsWith(normalized)
  }
  let prefixUrl: URL
  try {
    prefixUrl = new URL(normalized)
  } catch {
    return url.href.toLowerCase().startsWith(normalized)
  }
  if (url.origin.toLowerCase() !== prefixUrl.origin.toLowerCase()) return false
  const prefixPath = prefixUrl.pathname
  if (prefixPath === '/') return true
  const path = url.pathname.toLowerCase()
  return path === prefixPath || path.startsWith(prefixPath.endsWith('/') ? prefixPath : `${prefixPath}/`)
}

/**
 * Whether `value` is a known-unsafe URL. `key`, when known, is the normalized
 * prop name: a `data:` image is only safe on a key that loads it as an image
 * (`src`-like, `srcset`, `poster`); on `href`, `to`, `action` and the like it is
 * a document, so it is rejected. `tag`, when known, narrows a plain `src` to the
 * elements that load an image (`<img>`, ...), so a document or media element
 * (`<iframe>`, `<script>`, ...) rejects a data image too. Without a key the
 * floor is strict.
 */
export function isUnsafeUrlValue(value: string, key?: string, tag?: string): boolean {
  if (!value.includes(':') && !value.includes('&') && !value.includes('%')) return false

  let decoded = value
  try {
    decoded = decodeURIComponent(value)
  } catch {
    // Malformed percent-encoding: inspect the raw value
  }
  const sanitized = decodeHtmlEntities(decoded)

  let url: URL
  try {
    url = new URL(sanitized)
  } catch {
    return false
  }
  const allowDataImage =
    key !== undefined &&
    (tag !== undefined ? loadsImage(tag, key) : key === 'poster' || key.endsWith('src') || key.endsWith('srcset'))
  return isUnsafeProtocol(url, allowDataImage)
}

// Attributes browsers navigate to or load as a URL, beyond the `*href` /
// `*src` / `*url` / `*link` names matched by URL_PROP_SUFFIX. `to` is the
// Vue Router / NuxtLink destination, which ends up as an `<a href>`.
const URL_PROPS = new Set(['to', 'action', 'poster', 'cite', 'background', 'ping', 'longdesc'])
const URL_PROP_SUFFIX = /(?:href|src|url|uri|link)s?$/
/** A nested `path` / `href` / `url` / `to` key, or a hierarchical absolute URL, is a navigation destination. */
const ROUTE_URL_KEY = /^(?:path|href|url|to)$/
const ABSOLUTE_URL = /^[a-z][\w+.-]*:\/\//i

/**
 * Whether a normalized prop name carries a URL. Matching by name (rather than
 * checking every string value) keeps prose such as
 * `title="JavaScript: the good parts"` intact: it parses as a `javascript:`
 * URL, but is never navigated to.
 */
function isUrlProp(name: string): boolean {
  return URL_PROPS.has(name) || URL_PROP_SUFFIX.test(name)
}

// Elements whose `src` loads a document or media stream, never an image: a
// `data:` URL there is a page, script, or media, so it must be rejected. `srcset`
// and `poster` are image-only whatever the element.
const DATA_UNSAFE_SRC_TAGS = new Set([
  'iframe',
  'frame',
  'frameset',
  'embed',
  'object',
  'script',
  'audio',
  'video',
  'track',
  'portal',
  'base',
])

/**
 * Whether a URL prop loads an image, so a `data:` image is safe there. `srcset`
 * and `poster` only ever load images. A plain `src` does too, except on an
 * element that loads a document or media (`iframe`, `embed`, `script`, `audio`,
 * `video`, ...), where any `data:` URL must be rejected.
 */
function loadsImage(tag: string | undefined, name: string): boolean {
  if (name.endsWith('srcset') || name === 'poster') return true
  // Tags reach here as authored (`iFrame`), so classify on the lowercased name.
  return name.endsWith('src') && !(tag !== undefined && DATA_UNSAFE_SRC_TAGS.has(tag.toLowerCase()))
}

/**
 * Lowercase and strip everything that does not change which DOM property a
 * renderer writes: binding prefixes (`:`, `v-bind:`), Vue's force-prop/attr
 * prefixes (`.innerHTML`, `^onclick`), and `:` / `-` / `_` separators
 * (`xlink:href`, `label-html`). `@x` / `v-on:x` become `onx`.
 */
function normalizePropName(attribute: string): string {
  let name = normalizedNames.get(attribute)
  if (name === undefined) {
    name = attribute
      .toLowerCase()
      .replace(/^(?:v-bind:|[:.^])+/, '')
      .replace(/^(?:@|v-on:)/, 'on')
      .replace(/[:_-]/g, '')
    // Documents repeat a handful of prop names; the cap bounds memory for adversarial input.
    if (normalizedNames.size >= MAX_NORMALIZED_NAMES) normalizedNames.clear()
    normalizedNames.set(attribute, name)
  }
  return name
}

const MAX_NORMALIZED_NAMES = 1024
const normalizedNames = new Map<string, string>()

/**
 * The plain prop name a `:binding` or `v-bind:` writes when it carries a URL,
 * `srcset`, or `style`, or `undefined` otherwise. The security plugin resolves
 * such bindings at parse time to enforce its options, which no renderer sees.
 */
export function urlBindingPropName(key: string): string | undefined {
  if (!/^(?::|v-bind:)/.test(key)) return undefined
  const name = normalizePropName(key)
  return isUrlProp(name) || name.endsWith('srcset') || name === 'style' ? name : undefined
}

/**
 * Bounds for walking a route/link object at parse or render time. Renderer data
 * and YAML aliases can build cyclic or fan-out graphs, so the walk is iterative,
 * visits each object once, and stops once the depth or node budget is exceeded.
 */
const MAX_BOUND_URL_DEPTH = 16
const MAX_BOUND_URL_NODES = 1024

/**
 * Whether a URL-prop binding value would be coerced or smuggled by a renderer.
 * Every string in a route object must clear the protocol floor, so `{ path: 'javascript:...' }` is
 * dropped. `tag`, when known, lets a `data:` image pass only on an element that
 * loads one. A function, symbol or bigint anywhere is unsafe too.
 */
function isUnsafeBoundUrlValue(root: unknown, key?: string, tag?: string): boolean {
  if (typeof root === 'string') return isUnsafeUrlValue(root, key, tag)
  if (root === null || typeof root !== 'object') return true
  return hasUnsafeBoundString(root, (value) => isUnsafeUrlValue(value, key, tag), true)
}

/**
 * Whether a bound object graph holds a string `isUnsafe` rejects, or (when `strict`) a
 * value that is not a string, number, boolean, null, undefined or object. Renderer data
 * and YAML aliases can build cyclic or fan-out graphs, so the walk is breadth-first,
 * visits each object once, and counts as unsafe past the depth or node budget.
 */
function hasUnsafeBoundString(root: object, isUnsafe: (value: string) => boolean, strict: boolean): boolean {
  const seen = new Set<object>()
  let level: object[] = [root]
  for (let depth = 0; level.length > 0; depth++) {
    if (depth >= MAX_BOUND_URL_DEPTH) return true
    const next: object[] = []
    for (const value of level) {
      if (seen.has(value)) continue
      seen.add(value)
      if (seen.size > MAX_BOUND_URL_NODES) return true
      for (const item of Object.values(value)) {
        if (typeof item === 'string') {
          if (isUnsafe(item)) return true
        } else if (item !== null && typeof item === 'object') {
          if (!seen.has(item)) next.push(item)
        } else if (strict && item !== null && item !== undefined) {
          if (typeof item !== 'number' && typeof item !== 'boolean') return true
        }
      }
    }
    level = next
  }
  return false
}

/**
 * Whether walking `value` would expand past the depth or node budget. Counts
 * every occurrence (not unique nodes), so it also bounds `validateProp()`'s
 * recursion on a YAML-alias DAG, where few objects expand to many paths.
 */
export function exceedsBoundWalk(root: object, countPrimitives = false): boolean {
  let visited = 0
  let level: object[] = [root]
  for (let depth = 0; level.length > 0; depth++) {
    if (depth >= MAX_BOUND_URL_DEPTH) return true
    const next: object[] = []
    for (const value of level) {
      if (countPrimitives && Array.isArray(value) && value.length > MAX_BOUND_URL_NODES - visited) return true
      for (const key in value) {
        if (!Object.prototype.hasOwnProperty.call(value, key)) continue
        const item = (value as Record<string, unknown>)[key]
        const nested = item !== null && typeof item === 'object'
        if ((countPrimitives || nested) && ++visited > MAX_BOUND_URL_NODES) return true
        if (nested) next.push(item)
      }
    }
    level = next
  }
  return false
}

/**
 * Bounded structural equality between a resolved `:binding` value and the value
 * `validateProp()` returned for it. A sanitizer that dropped or changed a nested
 * value (a style array, a route object) leaves the live binding resolving to its
 * unsanitized original, so `checkBoundProps()` rejects such a binding. Counts
 * visits like {@link exceedsBoundWalk}, so a shared or deep value is compared
 * within the same budget; exceeding it counts as changed.
 */
export function isBoundResultEqual(a: unknown, b: unknown, budget = { n: 0 }): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (++budget.n > MAX_BOUND_URL_NODES) return false
  const aKeys = Object.keys(a)
  const bKeys = Object.keys(b)
  if (aKeys.length !== bKeys.length) return false
  for (let i = 0; i < aKeys.length; i++) {
    const key = aKeys[i]
    if (key !== bKeys[i]) return false
    if (!isBoundResultEqual((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key], budget)) {
      return false
    }
  }
  return true
}

/**
 * Whether a bound `style` value loads a disallowed URL. A style object or array
 * may nest further objects, so every string at any depth is checked like a string
 * style, within the budget of {@link hasUnsafeBoundString}.
 */
function isUnsafeBoundStyleValue(root: unknown): boolean {
  if (typeof root === 'string') return isUnsafeStyleString(root)
  if (root === null || typeof root !== 'object') return false
  return hasUnsafeBoundString(root, isUnsafeStyleString, false)
}

function isUnsafeStyleString(value: string): boolean {
  return validateStyle(value, floorImageUrl) === REJECTED_PROP
}

// The collection has already passed exceedsBoundWalk, including shared and cyclic references.
function hasUnsafeLinkProps(value: object, tag?: string, parent?: string): boolean {
  for (const [key, item] of Object.entries(value)) {
    const name = normalizePropName(key)
    if (isUnsafePropName(name) || isComponentSelectorViolation(key, item)) return true
    if ((isUrlProp(name) || name === 'path') && Array.isArray(item)) return true
    // Check route data without treating query or parameter names as component props.
    if (parent === 'to' && (name === 'query' || name === 'params') && item !== null && typeof item === 'object') {
      if (isUnsafeBoundUrlValue(item)) return true
      continue
    }
    if ((name === 'style' || name.endsWith('srcset')) && isUnsafeBoundValue(name, item, tag)) return true
    if (typeof item === 'string') {
      if (['label', 'title', 'description', 'arialabel', 'alt'].includes(name)) continue
      if (isUnsafeUrlValue(item, name, tag)) return true
    } else if (item !== null && typeof item === 'object') {
      if (hasUnsafeLinkProps(item, tag, name)) return true
    } else if (item != null && typeof item !== 'number' && typeof item !== 'boolean') return true
  }
  return false
}

/**
 * Whether a resolved `:binding` value is unsafe to hand a renderer. Parse-time
 * validation only sees the literal path, so the resolved value is checked at
 * render time even without the security plugin: a URL or `srcset` binding that
 * an attribute would coerce (`setAttribute`) is dropped, and route and style
 * objects pass after their nested values are checked. `tag`, when known, is the
 * element the binding lands on, so a `data:` image is allowed only where the
 * element loads an image.
 */
export function isUnsafeBoundValue(key: string, value: unknown, tag?: string): boolean {
  const name = normalizePropName(key)
  const isSrcset = name.endsWith('srcset')
  const isStyle = name === 'style'
  if (!isUrlProp(name) && !isSrcset && !isStyle) return false
  // A number stringifies to a safe attribute value.
  if (typeof value === 'number') return false
  if (isStyle) return isUnsafeBoundStyleValue(value)
  if (isSrcset) return typeof value !== 'string' || validateSrcset(value, floorImageUrl) === REJECTED_PROP
  // `links` carries a collection. Scalar URL attributes would join arrays into a single URL.
  if (Array.isArray(value)) {
    const isLinkCollection = name === 'links' && !exceedsBoundWalk(value, true)
    if (!isLinkCollection) return true
    for (const link of value) {
      if (typeof link === 'string') {
        if (isUnsafeUrlValue(link)) return true
      } else if (!link || typeof link !== 'object' || Array.isArray(link) || hasUnsafeLinkProps(link, tag)) return true
    }
    return false
  }
  return isUnsafeBoundUrlValue(value, name, tag)
}

/**
 * Whether a normalized prop name is an event handler: `on` and a DOM event name, as browsers only
 * run handlers they know. `online` or `onboarding` are data. Vue modifiers (`@click.once`) are
 * ignored, and `onwebkit*` and `onmoz*` names always count. `onms*` handlers only ran in IE and
 * EdgeHTML, so `onMsgId` is data.
 */
function isEventHandlerName(name: string): boolean {
  if (!name.startsWith('on')) return false
  const dot = name.indexOf('.')
  const event = dot === -1 ? name.slice(2) : name.slice(2, dot)
  return eventNames.has(event) || /^(?:webkit|moz)/.test(event)
}

/** Whether a normalized prop name is an event handler or a markup sink, whatever its value. */
function isUnsafePropName(name: string): boolean {
  // `*Html` / `*-html` props (`innerHTML`, Nuxt UI's `labelHtml`, `v-html`)
  // are markup sinks: components render them with `v-html` or equivalents.
  return isEventHandlerName(name) || name.endsWith('html') || unsafeAttributes.includes(name)
}

/**
 * Whether a normalized data key is an event handler or a DOM markup sink. A `*Html` data key such as
 * `descriptionHtml` reaches a component only through a binding, whose own name `isUnsafePropName()` checks.
 */
function isUnsafeDataKey(name: string): boolean {
  return isEventHandlerName(name) || unsafeAttributes.includes(name)
}

/** Always rejected: an event handler, markup sink, or the VNode marker. */
const UNSAFE_PROP = 0
/** A literal prop whose string value `validateProp()` returns as-is. */
const PLAIN_PROP = 1
/** A literal `style`, whose string value only needs `validateStyle()`. */
const STYLE_PROP = 2
/** A binding, tag selector, or URL-like prop: every value takes the full path. */
const CHECKED_PROP = 3

/** Classify a raw prop key by what `validateProp()` does with it, cached like `normalizePropName()`. */
function propKind(attribute: string): number {
  let kind = propKinds.get(attribute)
  if (kind === undefined) {
    const name = normalizePropName(attribute)
    if (isUnsafePropName(name) || isVNodeMarkerKey(attribute)) kind = UNSAFE_PROP
    else if (
      /^(?::|v-bind:)/.test(attribute) ||
      tagSelectors.includes(name) ||
      name === 'tag' ||
      name === 'attributename' ||
      name.endsWith('srcset') ||
      isUrlProp(name)
    ) {
      kind = CHECKED_PROP
    } else kind = name === 'style' ? STYLE_PROP : PLAIN_PROP
    if (propKinds.size >= MAX_NORMALIZED_NAMES) propKinds.clear()
    propKinds.set(attribute, kind)
  }
  return kind
}

const propKinds = new Map<string, number>()

/** Props that pick the element or component a renderer creates. */
const tagSelectors = ['as', 'is']

/** Whether prop `key` is a tag selector: `as`, `is`, or one of their bindings. */
export function isTagSelector(key: string): boolean {
  return tagSelectors.includes(normalizePropName(key))
}

/**
 * Keys that make Vue treat a plain object as a component, a VNode (`__v_isVNode`), or a built-in
 * (Teleport, Suspense, KeepAlive). JSON can't carry functions, so a JSON object with these is never legit.
 */
const componentOptionKeys = new Set([
  'template',
  'render',
  'ssrrender',
  'setup',
  'extends',
  'mixins',
  '__v_isvnode',
  '__isteleport',
  '__issuspense',
  '__iskeepalive',
])

// DOM sinks that turn a string/object prop into raw markup (`innerHTML`,
// `dangerouslySetInnerHTML`) or overwrite an element's children
// (`textContent`). Framework renderers hand resolved attributes to
// `h()`/`createElement`/spreads verbatim, so these keys are never forwarded
// from document attributes; raw HTML has its own explicit path.
const htmlSinkProps = new Set(['innerhtml', 'dangerouslysetinnerhtml', 'textcontent'])

/** Whether `key` writes an HTML sink. Vue's `.prop` / `^attr` prefixes still write the named DOM property. */
export function isHtmlSinkKey(key: string): boolean {
  return htmlSinkProps.has(key.replace(/^[.^]/, '').toLowerCase())
}

/** Whether attribute `key` is Vue's VNode marker: `h(tag, props)` renders a props bag that has it as a forged child. */
export function isVNodeMarkerKey(key: string): boolean {
  if (!key.includes('__')) return false
  return key.replace(/^(?::|v-bind:)/, '').toLowerCase() === '__v_isvnode'
}

/**
 * Whether a decoded prop value is unsafe to hand a renderer: `as` / `is` must be
 * strings, `tag` must not be an object, and no object at any depth may carry component options or
 * an HTML sink key. Components pass object props on to `h(tag, prop)` or spread
 * them onto elements, so a nested `innerHTML` reaches the DOM like a top-level one.
 * Applied to markdown-authored values only.
 */
export function isUnsafeRendererProp(attribute: string, value: unknown): boolean {
  return isComponentSelectorViolation(attribute, value) || hasUnsafeObjectKeys(value)
}

// A selector string ends up as an element name, so it must be a plain tag or component name: Vue's
// server renderer writes anything else (`img src=x onerror=...`) into the opening tag. These tags also
// run or load code from their content or attributes.
const SAFE_SELECTOR_NAME = /^[a-z][\w-]*$/i
const unsafeSelectorTags = new Set([
  'script',
  'style',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'base',
  'link',
  'meta',
  'noscript',
])

function isUnsafeSelectorName(value: string): boolean {
  return !SAFE_SELECTOR_NAME.test(value) || unsafeSelectorTags.has(value.toLowerCase())
}

/**
 * `as` and `is` name the element or component to render, so only a string (or nothing) may reach them:
 * Vue mounts any object, arrays included, as a component, and React throws on a non-string element type.
 * `tag` is often a data prop (`tag: [vue, nuxt]`) and no renderer resolves it as a component name, so it
 * only must not be an object or a function.
 */
function isComponentSelectorViolation(attribute: string, value: unknown): boolean {
  const name = normalizePropName(attribute)
  if (tagSelectors.includes(name)) return value != null && (typeof value !== 'string' || isUnsafeSelectorName(value))
  if (name !== 'tag') return false
  return typeof value === 'function' || (typeof value === 'object' && value !== null && !Array.isArray(value))
}

/**
 * Whether `value` is an object with a component-option key of its own. Only one level: the
 * sanitizers already walk every nested object, so checking subtrees here would make them quadratic.
 */
function ownsComponentOptions(value: unknown): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  for (const key of Object.keys(value)) {
    if (componentOptionKeys.has(key.toLowerCase())) return true
  }
  return false
}

/** Whether `value` is an object with an HTML sink key of its own. */
function ownsHtmlSink(value: object): boolean {
  if (Array.isArray(value)) return false
  for (const key of Object.keys(value)) {
    if (isHtmlSinkKey(key)) return true
  }
  return false
}

// Results for objects already scanned at render time. Many bindings can resolve to one
// frontmatter object (`:a="frontmatter.big"` repeated, or YAML aliases), so each is scanned once.
// Weak keys: entries go away with the document. A value mutated after its first scan keeps its
// first result; documents are not expected to change between renders.
const unsafeObjectKeysCache = new WeakMap<object, boolean>()

function hasUnsafeObjectKeys(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false
  const cached = unsafeObjectKeysCache.get(value)
  if (cached !== undefined) return cached

  // Iterative with a visited set: cyclic or shared (YAML alias) values neither
  // overflow the stack nor get scanned twice.
  const seen = new Set<object>()
  const pending: unknown[] = [value]
  let found = false
  while (pending.length && !found) {
    const current = pending.pop()
    if (typeof current !== 'object' || current === null || seen.has(current)) continue
    const known = unsafeObjectKeysCache.get(current)
    if (known !== undefined) {
      found = known
      continue
    }
    seen.add(current)
    if (ownsComponentOptions(current) || ownsHtmlSink(current)) found = true
    else for (const item of Object.values(current)) pending.push(item)
  }
  // Only the root's result is certain: on an early exit, the other visited objects were
  // not all fully scanned, and a negative result holds only for a complete scan.
  unsafeObjectKeysCache.set(value, found)
  if (!found) for (const object of seen) unsafeObjectKeysCache.set(object, false)
  return found
}

/** A filter for tag selectors: `unsafeTags` and `blockedTags`, or any tag outside `allowedTags` when set. */
export function createTagFilter(blockedTags: string[] = [], allowedTags: string[] = []): (tag: string) => boolean {
  const blocked = new Set([...blockedTags, ...unsafeTags].map((tag) => tag.toLowerCase()))
  const allowed = new Set(allowedTags.map((tag) => tag.toLowerCase()))
  return (tag) => {
    const name = tag.toLowerCase()
    return blocked.has(name) || (allowed.size > 0 && !allowed.has(name))
  }
}

/**
 * Whether tag selector `key` can make a renderer create a tag `isFilteredTag` rejects.
 */
export function isUnsafeTagSelector(key: string, value: unknown, isFilteredTag: (tag: string) => boolean): boolean {
  if (typeof value !== 'string') return false
  if (!/^(?::|v-bind:)/.test(key)) return isFilteredTag(value)

  let decoded: unknown
  try {
    decoded = JSON.parse(value)
  } catch {
    return true
  }
  return typeof decoded === 'string' && isFilteredTag(decoded)
}

export function validateProp(
  attribute: string,
  value: unknown,
  options: PropsValidationOptions = {},
  tag?: string
): unknown {
  const kind = propKind(attribute)
  if (kind === UNSAFE_PROP) return REJECTED_PROP
  if (typeof value === 'string') {
    // The checks below can only return a plain string unchanged, or run `validateStyle()` on a `style`.
    if (kind === PLAIN_PROP) return value
    if (kind === STYLE_PROP) return validateStyle(value, imageUrlCheck(options))
  }

  const name = normalizePropName(attribute)

  // Renderers JSON-decode `:binding` strings before use, so validate the
  // decoded form; otherwise ':href' with '"javascript:..."' (a JSON-quoted
  // string) fails URL parsing and slips through as a "relative" URL, and a
  // JSON array/object would skip the nested checks.
  if (/^(?::|v-bind:)/.test(attribute) && typeof value === 'string') {
    let decoded: unknown = value
    try {
      decoded = JSON.parse(value)
    } catch {
      // Not JSON: a dot-path binding or literal, validated as-is
    }
    if (isComponentSelectorViolation(attribute, decoded)) return REJECTED_PROP
    if (typeof decoded === 'object' && decoded !== null) {
      const result = validateValue(name, decoded, options, tag)
      return result === REJECTED_PROP ? REJECTED_PROP : JSON.stringify(result)
    }
    const result = validateValue(name, typeof decoded === 'string' ? decoded : value, options, tag)
    // Keep the original value so bindings still resolve at render time. The
    // defaultOrigin rewrite only makes sense for literal URLs.
    return result === REJECTED_PROP ? REJECTED_PROP : value
  }

  if (isComponentSelectorViolation(attribute, value)) return REJECTED_PROP
  return validateValue(name, value, options, tag)
}

function validateString(
  name: string,
  value: string,
  options: PropsValidationOptions,
  tag: string | undefined
): string | typeof REJECTED_PROP {
  // SVG `<animate>` / `<set>` targeting `href` can rewrite a link to the
  // script URL in `values` / `from` / `to` / `by` once the animation runs.
  if (name === 'attributename') {
    return decodeHtmlEntities(value).toLowerCase().includes('href') ? REJECTED_PROP : value
  }
  // `srcset` and `<link imagesrcset>`: a list of image URLs
  if (name.endsWith('srcset')) return validateSrcset(value, imageUrlCheck(options))
  if (name === 'style') return validateStyle(value, imageUrlCheck(options))
  if (!isUrlProp(name)) return value
  // The prefix list is chosen by the prop name, as before: `*src` and `poster`
  // take `allowedImagePrefixes`. Whether a `data:` URL may load there is decided
  // separately by the element, so a media or document `src` rejects one.
  const mode = name.endsWith('src') || name === 'poster' ? 'image' : 'link'
  return validateUrl(value, mode, options, loadsImage(tag, name) && options.allowDataImages !== false)
}

function validateValue(
  name: string,
  value: unknown,
  options: PropsValidationOptions,
  tag: string | undefined
): unknown {
  if (typeof value === 'string') return validateString(name, value, options, tag)

  // A non-string href/src can reach here as an array/object from the YAML
  // block-props JSON round-trip, and is stringified when set as an attribute.
  // Reject it instead of passing it through unvalidated (#367). Other URL
  // props (`to`, `link`, etc.) accept route/link objects, validated below.
  if (name === 'href' || name === 'xlinkhref' || name === 'src' || name === 'srcset') return REJECTED_PROP

  // Array items inherit the prop name: `:hrefs='["javascript:..."]'`.
  if (Array.isArray(value)) {
    const result: unknown[] = []
    for (const item of value) {
      const validated = validateValue(name, item, options, tag)
      if (validated !== REJECTED_PROP) result.push(validated)
    }
    return result
  }

  // Object keys are validated like top-level props, at any depth:
  // `:links='[{"to":"javascript:...","labelHtml":"<img onerror>"}]'`.
  if (typeof value === 'object' && value !== null) {
    if (ownsComponentOptions(value)) return REJECTED_PROP
    // Style object values are CSS: `{ backgroundImage: 'url(...)' }`
    if (name === 'style') {
      const check = imageUrlCheck(options)
      for (const item of Object.values(value)) {
        if (typeof item === 'string' && validateStyle(item, check) === REJECTED_PROP) return REJECTED_PROP
      }
    }
    const checkNested = isUrlProp(name)
    const entries: Array<[string, unknown]> = []
    for (const [key, item] of Object.entries(value)) {
      let validated = validateProp(key, item, options, tag)
      // A route or link object navigates to a nested `path` / `href` / `url` / `to`,
      // or to a hierarchical URL string, so both take the URL rules and
      // `allowedLinkPrefixes` applies below the top level too.
      if (
        validated !== REJECTED_PROP &&
        checkNested &&
        typeof item === 'string' &&
        (ROUTE_URL_KEY.test(key) || ABSOLUTE_URL.test(item))
      ) {
        validated = validateString('to', item, options, tag)
      }
      if (validated !== REJECTED_PROP) entries.push([key, validated])
    }
    // fromEntries defines a JSON `__proto__` key as an own property instead
    // of swapping the result's prototype
    return Object.fromEntries(entries)
  }

  return value
}

export function validateProps(
  type: string,
  props?: Record<string, any>,
  options: PropsValidationOptions = {}
): Record<string, any> {
  const tag = type.toLowerCase()
  if (unsafeTags.includes(tag)) {
    return {}
  }

  if (!props) return {}

  // Copy only once a prop is dropped or changed: most elements pass unchanged.
  let result: Record<string, any> | undefined
  const keys = Object.keys(props)
  for (let i = 0; i < keys.length; i++) {
    const name = keys[i]
    const value = props[name]
    let validated: unknown = value
    if (name === 'id' && !value) {
      validated = REJECTED_PROP
    } else if (name !== '$') {
      // `$` is parser metadata (`$.html`, `$.line`), not a prop
      validated = validateProp(name, value, options, tag)
      if (validated === REJECTED_PROP) {
        console.warn(`[comark/plugins/security] removing unsafe attribute: ${name}="${value}"`)
      }
    }
    if (result === undefined && validated !== value) {
      // Own data properties, so a JSON `__proto__` key stays a key instead of a prototype
      result = {}
      for (let j = 0; j < i; j++) Object.defineProperty(result, keys[j], ownProp(props[keys[j]]))
    }
    if (result !== undefined && validated !== REJECTED_PROP) {
      Object.defineProperty(result, name, ownProp(validated))
    }
  }

  return result ?? (keys.length ? props : {})
}

function ownProp(value: unknown): PropertyDescriptor {
  return { value, writable: true, enumerable: true, configurable: true }
}

export interface SanitizeDataOptions extends PropsValidationOptions {
  /** Tags an `as` or `is` value may not name. */
  blockedTags?: string[]
  /** When set, the only tags an `as` or `is` value may name. */
  allowedTags?: string[]
}

/**
 * Remove unsafe entries from `data`, such as frontmatter, in place, at any depth.
 */
export function sanitizeData(data: unknown, options: SanitizeDataOptions = {}): string[] {
  const isFilteredTag = createTagFilter(options.blockedTags, options.allowedTags)
  const removed: string[] = []

  const seen = new WeakMap<object, Set<string>>()
  // A YAML alias can put one object under many keys: check its own keys once.
  const ownsOptions = new WeakMap<object, boolean>()
  const isComponentObject = (value: unknown): boolean => {
    if (typeof value !== 'object' || value === null) return false
    let result = ownsOptions.get(value)
    if (result === undefined) ownsOptions.set(value, (result = ownsComponentOptions(value)))
    return result
  }

  // `key` is undefined for an array item: it inherits its array's name, as in `validateProp()`.
  const sanitizeEntry = (name: string, key: string | undefined, value: unknown): unknown => {
    if (key !== undefined) {
      if (isUnsafeDataKey(name)) return REJECTED_PROP
      if (tagSelectors.includes(name) && isUnsafeTagSelector(key, value, isFilteredTag)) return REJECTED_PROP
    }
    // Only component options, not prop types: frontmatter keys such as `tag: [vue, nuxt]` are data,
    // and a binding that hands one to a component goes through the renderer's type check.
    // Own keys only, array items too (`[{ template }]`): `walk` visits every nested object itself.
    if (isComponentObject(value)) return REJECTED_PROP
    // No element context in frontmatter: `src`-like keys keep the image policy.
    return typeof value === 'string' ? validateString(name, value, options, '') : value
  }

  const walk = (value: object, path: string, name: string): void => {
    const isArray = Array.isArray(value)
    const seenAs = isArray ? name : ''
    const names = seen.get(value)
    if (names?.has(seenAs)) return
    if (names) names.add(seenAs)
    else seen.set(value, new Set([seenAs]))

    let deleted = false
    for (const [key, child] of Object.entries(value)) {
      const at = path ? `${path}.${key}` : key
      const childName = isArray ? name : normalizePropName(key)
      const result = sanitizeEntry(childName, isArray ? undefined : key, child)
      if (result === REJECTED_PROP) {
        Reflect.deleteProperty(value, key)
        removed.push(at)
        deleted = true
      } else if (result !== child) {
        // `defaultOrigin` rewrote a URL.
        ;(value as Record<string, unknown>)[key] = result
      } else if (child !== null && typeof child === 'object') {
        walk(child, at, childName)
      }
    }

    if (deleted && isArray) {
      let length = 0
      for (let index = 0; index < value.length; index++) {
        if (index in value) value[length++] = value[index]
      }
      value.length = length
    }
  }
  if (data !== null && typeof data === 'object') walk(data, '', '')

  return removed
}
