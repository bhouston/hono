import type { int } from '@rattlescript/core'
import type { Context } from '../../context'
import { parseAccept } from '../../utils/accept'
import type { AcceptHeader } from '../../utils/headers'

export interface Accept {
  type: string
  params: Record<string, string>
  q: number
}

export interface acceptsConfig {
  header: AcceptHeader
  supports: string[]
  default: string
}

export interface acceptsOptions extends acceptsConfig {
  match?: (accepts: Accept[], config: acceptsConfig) => string
}

/**
 * @ensures same: implies(acceptType === supportedType, result)
 * @ensures any: implies((acceptType.toLowerCase() === '*' || acceptType.toLowerCase() === '*\/*') && supportedType.toLowerCase() !== acceptType.toLowerCase(), !result)
 * @ensures exact: implies(!acceptType.toLowerCase().endsWith('/*'), result === (acceptType.toLowerCase() === supportedType.toLowerCase()))
 */
const matchType = (acceptType: string, supportedType: string): boolean => {
  // Media types and language tags are both case-insensitive (RFC 9110 §8.3.1,
  // RFC 4647 §2.1), so compare them case-folded. `defaultMatch` returns the
  // caller's own `supports` entry, so its casing is preserved.
  const accept = acceptType.toLowerCase()
  const supported = supportedType.toLowerCase()

  if (accept === supported) {
    return true
  }
  if (accept === '*/*' || accept === '*') {
    return false
  }
  if (accept.endsWith('/*')) {
    const [acceptMain] = accept.split('/')
    const [supportedMain] = supported.split('/')
    return acceptMain === supportedMain
  }
  return false
}

/**
 * @ensures any: implies(type === '*' || type === '*\/*', result === 1)
 * @ensures subtype: implies(type.endsWith('/*') && type !== '*\/*', result === 2)
 * @ensures exact: implies(type !== '*' && !type.endsWith('/*'), result === 3)
 */
const getSpecificity = (type: string): int => {
  if (type === '*/*' || type === '*') {
    return 1
  }
  if (type.endsWith('/*')) {
    return 2
  }
  return 3
}

export const defaultMatch = (accepts: Accept[], config: acceptsConfig): string => {
  const { supports, default: defaultSupport } = config
  // An exact media type determines its quality even when a subtype wildcard
  // has a higher q (RFC 9110 §12.5.1). Keep q=0 entries here so a wildcard
  // cannot re-enable a type the client explicitly rejected.
  const exactTypes = new Set(
    accepts
      .filter((accept) => getSpecificity(accept.type) === 3)
      .map((accept) => accept.type.toLowerCase())
  )
  // A quality value of 0 means "not acceptable" (RFC 9110 §12.5.1), so such
  // entries must never match, the same rule the compress middleware applies.
  const sortedAccepts = accepts
    .filter((accept) => accept.q > 0)
    .sort((a, b) => {
      if (b.q !== a.q) {
        return b.q - a.q
      }
      return getSpecificity(b.type) - getSpecificity(a.type)
    })

  for (const accept of sortedAccepts) {
    const matched = supports.find(
      (supported) =>
        matchType(accept.type, supported) &&
        (getSpecificity(accept.type) !== 2 || !exactTypes.has(supported.toLowerCase()))
    )
    if (matched) {
      return matched
    }
  }
  return defaultSupport
}

/**
 * Match the accept header with the given options.
 *
 * @param {Context} c - The context of the request.
 * @param {acceptsOptions} options - The options for matching the accept header.
 * @returns {string} The matched supported value or the default value.
 *
 * @example
 * ```ts
 * app.get('/users', (c) => {
 *   const lang = accepts(c, {
 *     header: 'Accept-Language',
 *     supports: ['en', 'zh'],
 *     default: 'en',
 *   })
 * })
 * ```
 */
export const accepts = (c: Context, options: acceptsOptions): string => {
  const acceptHeader = c.req.header(options.header)
  if (!acceptHeader) {
    return options.default
  }
  const accepts = parseAccept(acceptHeader)
  const match = options.match || defaultMatch

  return match(accepts, options)
}
