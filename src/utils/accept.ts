import type { int } from '@verifyscript/core'
export interface Accept {
  type: string
  params: Record<string, string>
  q: number
}

/**
 * @ensures result === (char === 32 || char === 9 || char === 10 || char === 13)
 */
const isWhitespace = (char: int): boolean => char === 32 || char === 9 || char === 10 || char === 13

/**
 * @requires 0 <= startIndex
 * @ensures start: 0 <= result
 * @ensures stop: implies(result < acceptHeader.length, !(acceptHeader.charCodeAt(result) === 32 || acceptHeader.charCodeAt(result) === 9 || acceptHeader.charCodeAt(result) === 10 || acceptHeader.charCodeAt(result) === 13))
 */
const consumeWhitespace = (acceptHeader: string, startIndex: int): int => {
  /**
   * @invariant 0 <= startIndex
   * @decreases acceptHeader.length - startIndex
   */
  while (startIndex < acceptHeader.length) {
    if (!isWhitespace(acceptHeader.charCodeAt(startIndex))) {
      break
    }
    startIndex++
  }
  return startIndex
}

/**
 * @requires 0 <= startIndex && startIndex <= acceptHeader.length
 * @ensures bounds: 0 <= result && result <= acceptHeader.length
 * @ensures stop: implies(result > 0, !(acceptHeader.charCodeAt(result - 1) === 32 || acceptHeader.charCodeAt(result - 1) === 9 || acceptHeader.charCodeAt(result - 1) === 10 || acceptHeader.charCodeAt(result - 1) === 13))
 */
const ignoreTrailingWhitespace = (acceptHeader: string, startIndex: int): int => {
  /**
   * @invariant 0 <= startIndex && startIndex <= acceptHeader.length
   * @decreases startIndex
   */
  while (startIndex > 0) {
    if (!isWhitespace(acceptHeader.charCodeAt(startIndex - 1))) {
      break
    }
    startIndex--
  }
  return startIndex
}

/**
 * @requires 0 <= startIndex
 * @ensures semicolon: implies(result[1], 1 <= result[0] && result[0] <= acceptHeader.length && acceptHeader.charCodeAt(result[0] - 1) === 59)
 */
const skipInvalidParam = (acceptHeader: string, startIndex: int): [int, boolean] => {
  /**
   * @invariant 0 <= startIndex
   * @decreases acceptHeader.length - startIndex
   */
  while (startIndex < acceptHeader.length) {
    const char = acceptHeader.charCodeAt(startIndex)
    if (char === 59) {
      // ';' => next param
      return [startIndex + 1, true]
    }
    if (char === 44) {
      // ',' => next accept value
      return [startIndex + 1, false]
    }
    startIndex++
  }
  return [startIndex, false]
}

/**
 * @requires 0 <= startIndex && acceptHeader.length < 0x7fffffff
 * @ensures forward: startIndex <= result
 * @ensures bounds: implies(startIndex <= acceptHeader.length, result <= acceptHeader.length + 1)
 */
const skipInvalidAcceptValue = (acceptHeader: string, startIndex: int): int => {
  let i = startIndex
  let inQuotes = false
  /**
   * @invariant startIndex <= i && implies(startIndex <= acceptHeader.length, i <= acceptHeader.length + 1)
   * @decreases acceptHeader.length + 1 - i
   */
  while (i < acceptHeader.length) {
    const char = acceptHeader.charCodeAt(i)
    if (inQuotes && char === 92) {
      // '\' => escape
      i++
    } else if (char === 34) {
      // '"' => toggle quotes
      inQuotes = !inQuotes
    } else if (!inQuotes && char === 44) {
      // ',' => next accept value
      return i + 1
    }
    i++
  }
  return i
}

const getNextParam = (
  acceptHeader: string,
  startIndex: number
): [number, string | undefined, string | undefined, boolean] => {
  startIndex = consumeWhitespace(acceptHeader, startIndex)
  let i = startIndex
  let key: string | undefined
  let value: string | undefined
  let hasNext = false
  while (i < acceptHeader.length) {
    const char = acceptHeader.charCodeAt(i)
    if (char === 61) {
      // '=' => end of key
      key = acceptHeader.slice(startIndex, ignoreTrailingWhitespace(acceptHeader, i))
      i++
      break
    }
    if (char === 59) {
      // ';' => invalid empty param, continue parsing params
      return [i + 1, undefined, undefined, true]
    }
    if (char === 44) {
      // ',' => invalid empty param, move to next accept value
      return [i + 1, undefined, undefined, false]
    }
    i++
  }
  if (key === undefined) {
    return [i, undefined, undefined, false]
  }

  i = consumeWhitespace(acceptHeader, i)
  if (acceptHeader.charCodeAt(i) === 61) {
    // '=' is invalid as a value, so return undefined
    const skipResult = skipInvalidParam(acceptHeader, i + 1)
    return [skipResult[0], key, undefined, skipResult[1]]
  }

  let inQuotes = false
  const paramStartIndex = i
  while (i < acceptHeader.length) {
    const char = acceptHeader.charCodeAt(i)

    if (inQuotes && char === 92) {
      // '\' => escape
      i++
    } else if (char === 34) {
      // '"' => start of quotes
      if (inQuotes) {
        let nextIndex = consumeWhitespace(acceptHeader, i + 1)
        const nextChar = acceptHeader.charCodeAt(nextIndex)
        if (nextIndex < acceptHeader.length && !(nextChar === 59 || nextChar === 44)) {
          // not ';' or ',' => invalid trailing chars
          const skipResult = skipInvalidParam(acceptHeader, nextIndex)
          return [skipResult[0], key, undefined, skipResult[1]]
        }
        value = acceptHeader.slice(paramStartIndex + 1, i)
        if (value.includes('\\')) {
          value = value.replace(/\\(.)/g, '$1')
        }
        if (nextChar === 44) {
          // ',' => end of accept value
          return [nextIndex + 1, key, value, false]
        }
        if (nextChar === 59) {
          // ';' => has next param
          hasNext = true
          nextIndex++
        }
        i = nextIndex
        break
      }
      inQuotes = true
    } else if (!inQuotes && (char === 59 || char === 44)) {
      // ';' or ',' => end of value
      value = acceptHeader.slice(paramStartIndex, ignoreTrailingWhitespace(acceptHeader, i))
      if (char === 59) {
        // ';' => has next param
        hasNext = true
      }
      i++
      break
    }
    i++
  }
  return [
    i,
    key,
    value ?? acceptHeader.slice(paramStartIndex, ignoreTrailingWhitespace(acceptHeader, i)),
    hasNext,
  ]
}

const getNextAcceptValue = (
  acceptHeader: string,
  startIndex: number
): [number, Accept | undefined] => {
  const accept: Accept = {
    type: '',
    params: Object.create(null),
    q: 1,
  }
  startIndex = consumeWhitespace(acceptHeader, startIndex)
  let i = startIndex
  while (i < acceptHeader.length) {
    const char = acceptHeader.charCodeAt(i)
    if (char === 59 || char === 44) {
      // ';' or ',' => end of type
      accept.type = acceptHeader.slice(startIndex, ignoreTrailingWhitespace(acceptHeader, i))
      i++
      if (char === 44) {
        // ',' => end of value
        return [i, accept.type ? accept : undefined]
      }
      if (!accept.type) {
        return [skipInvalidAcceptValue(acceptHeader, i), undefined]
      }
      break // parse params
    }
    i++
  }
  if (!accept.type) {
    accept.type = acceptHeader.slice(
      startIndex,
      ignoreTrailingWhitespace(acceptHeader, acceptHeader.length)
    )
    return [acceptHeader.length, accept.type ? accept : undefined]
  }

  let param: string | undefined
  let value: string | undefined
  let hasNext: boolean
  while (i < acceptHeader.length) {
    ;[i, param, value, hasNext] = getNextParam(acceptHeader, i)
    if (param && value) {
      accept.params[param] = value
    }
    if (!hasNext) {
      break
    }
  }

  return [i, accept] as [number, Accept]
}

export const parseAccept = (acceptHeader: string): Accept[] => {
  if (!acceptHeader) {
    return []
  }

  const values: Accept[] = []
  let i = 0
  let accept: Accept | undefined
  let requiresSort = false // in many cases, accept values are already sorted by quality (e.g. "text/html, application/json;q=0.9, */*;q=0.8")
  let lastAccept: Accept | undefined
  while (i < acceptHeader.length) {
    ;[i, accept] = getNextAcceptValue(acceptHeader, i)
    if (accept) {
      // The "q" parameter is case-insensitive (RFC 9110 §12.4.2). `params` keeps
      // the name as it was sent, so both spellings are checked here.
      accept.q = parseQuality(accept.params.q ?? accept.params.Q)
      values.push(accept)
      if (lastAccept && lastAccept.q < accept.q) {
        // find higher quality accept value, so we need to sort
        requiresSort = true
      }
      lastAccept = accept
    }
  }
  if (requiresSort) {
    values.sort((a, b) => b.q - a.q)
  }

  return values
}

/**
 * @ensures range: 0 <= result && result <= 1
 * @ensures defaultQuality: implies(qVal === undefined || qVal === '', result === 1)
 * @ensures nanToken: implies(qVal === 'NaN', result === 0)
 */
const parseQuality = (qVal?: string): number => {
  if (qVal === undefined) {
    return 1
  }
  if (qVal === '') {
    return 1
  }
  if (qVal === 'NaN') {
    return 0
  }

  const num = Number(qVal)
  if (Number.isNaN(num)) {
    return 1
  }
  // A qvalue is 0-1 (RFC 9110 12.4.2). Clamp rather than reject, but clamp each side to the
  // bound it is past: sending a negative q below every real one instead of above them, which
  // is what `-Infinity` already did.
  if (num < 0) {
    return 0
  }
  if (num > 1) {
    return 1
  }

  return num
}
