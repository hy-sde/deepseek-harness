/**
 * Reader for markup modules built as call chains (`h.div.class(...).children(...)`)
 * rather than JSX. The package-wide markup scans must read both forms while the
 * UI migration is in flight, and a chain's calls carry the element's classes,
 * attributes and nested children the scans assert on.
 */

/** One `.name(args)` call of a markup builder chain, with the offsets that bound it. */
export interface BuilderCall {
  /** Method name, such as `class` or `attr`. */
  readonly name: string
  /** Argument text between the call's parentheses. */
  readonly args: string
  /** Offset of the dot before the method name. */
  readonly start: number
  /** Offset of the call's closing parenthesis. */
  readonly end: number
}

/** Characters after which a `/` opens a regular-expression literal. */
const REGEX_PREFIX = new Set(['(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '<', '>', '~', '^'])

/** Keywords a `/` may follow to open a regular-expression literal. */
const REGEX_KEYWORD = /^(?:return|typeof|instanceof|in|of|new|delete|void|case|do|else|yield|await)$/

/**
 * The call each bracket of a module pairs with. Strings, template literals
 * (interpolations included) and comments are skipped, so a bracket inside one
 * pairs nothing and a chain's calls are bounded by their own parentheses.
 * @param source - module text.
 * @returns both directions of every matched pair, keyed by offset.
 */
export function bracketPairs(source: string): ReadonlyMap<number, number> {
  const pairs = new Map<number, number>()
  // One bracket stack per code region; `${` opens a region inside a template,
  // whose closing `}` has no bracket of its own to pair with.
  const regions: (number[] | 'template')[] = [[]]
  let index = 0
  // The last significant code character and the identifier it ended, which
  // tell a regular-expression literal from a division.
  let previous: string | undefined
  let tail = ''
  while (index < source.length) {
    const region = regions[regions.length - 1]
    if (region === undefined) return pairs
    const character = source[index]!
    if (region === 'template') {
      if (character === '\\') index += 2
      else if (character === '`') {
        regions.pop()
        index += 1
        previous = '`'
        tail = ''
      } else if (character === '$' && source[index + 1] === '{') {
        regions.push([])
        index += 2
      } else index += 1
      continue
    }
    if (character === '/' && source[index + 1] === '/') {
      const newline = source.indexOf('\n', index)
      index = newline === -1 ? source.length : newline + 1
      continue
    }
    if (character === '/' && source[index + 1] === '*') {
      const close = source.indexOf('*/', index + 2)
      index = close === -1 ? source.length : close + 2
      continue
    }
    // A `/` after an operator or an opening bracket starts a literal; after a
    // value it is division. Without the split a bracket inside the pattern
    // (`/[)]/`) would pair with code outside it.
    if (character === '/' && (previous === undefined || REGEX_PREFIX.has(previous) || REGEX_KEYWORD.test(tail))) {
      index += 1
      let inClass = false
      while (index < source.length) {
        const step = source[index]!
        if (step === '\\') {
          index += 2
          continue
        }
        if (step === '[') inClass = true
        else if (step === ']') inClass = false
        else if (step === '/' && !inClass) {
          index += 1
          break
        } else if (step === '\n') break
        index += 1
      }
      while (index < source.length && /[a-z]/i.test(source[index]!)) index += 1
      previous = '/'
      tail = ''
      continue
    }
    if (character === '"' || character === "'") {
      index += 1
      while (index < source.length && source[index] !== character) index += source[index] === '\\' ? 2 : 1
      index += 1
      previous = character
      tail = ''
      continue
    }
    if (character === '`') {
      regions.push('template')
      index += 1
      continue
    }
    if (character === '(' || character === '[' || character === '{') {
      region.push(index)
      index += 1
      previous = character
      tail = ''
      continue
    }
    if (character === ')' || character === ']' || character === '}') {
      const opening = region.pop()
      index += 1
      if (opening === undefined) {
        // A stray closing bracket pairs nothing; the outermost region is never
        // popped, so a misread pattern cannot empty the stack.
        if (regions.length > 1) regions.pop()
        previous = character
        tail = ''
        continue
      }
      pairs.set(opening, index - 1)
      pairs.set(index - 1, opening)
      previous = character
      tail = ''
      continue
    }
    if (!/\s/.test(character)) {
      previous = character
      tail = /[\w$]/.test(character) ? tail + character : ''
    }
    index += 1
  }
  return pairs
}

/**
 * The call whose dot sits at `dot`, read forward through its balanced arguments.
 * @param source - module text.
 * @param pairs - the module's bracket pairs.
 * @param dot - offset of the dot before a method name.
 * @returns the call, or undefined when the dot does not start one.
 */
export function callAt(source: string, pairs: ReadonlyMap<number, number>, dot: number): BuilderCall | undefined {
  const head = /^\.([A-Za-z_$][\w$]*)\s*\(/.exec(source.slice(dot))
  if (head === null) return undefined
  const opening = dot + head[0].length - 1
  const closing = pairs.get(opening)
  if (closing === undefined) return undefined
  return { name: head[1]!, args: source.slice(opening + 1, closing), start: dot, end: closing }
}

/**
 * The call ending just before `dot`, read backward from its closing parenthesis.
 * @param source - module text.
 * @param pairs - the module's bracket pairs.
 * @param dot - offset of the dot before the call that follows it.
 * @returns the preceding call, or undefined when the text before `dot` ends something else.
 */
export function callBefore(source: string, pairs: ReadonlyMap<number, number>, dot: number): BuilderCall | undefined {
  let closing = dot - 1
  while (closing >= 0 && /\s/.test(source[closing]!)) closing -= 1
  if (source[closing] !== ')') return undefined
  const opening = pairs.get(closing)
  if (opening === undefined) return undefined
  let nameStart = opening
  while (nameStart > 0 && /\s/.test(source[nameStart - 1]!)) nameStart -= 1
  let nameEnd = nameStart
  while (nameEnd > 0 && /[\w$]/.test(source[nameEnd - 1]!)) nameEnd -= 1
  if (nameEnd === nameStart || source[nameEnd - 1] !== '.') return undefined
  return { name: source.slice(nameEnd, nameStart), args: source.slice(opening + 1, closing), start: nameEnd - 1, end: closing }
}

/**
 * Every call of the element chain that owns one call. A child element passed to
 * `children(...)` belongs to the nested chain, so its own calls are not read
 * here: the chain's head is where the calls before it stop.
 * @param source - module text.
 * @param pairs - the module's bracket pairs.
 * @param seed - a call of the chain.
 * @returns the chain's own calls, in source order.
 */
export function ownCalls(
  source: string,
  pairs: ReadonlyMap<number, number>,
  seed: BuilderCall,
): BuilderCall[] {
  const calls = [seed]
  let earlier = callBefore(source, pairs, seed.start)
  while (earlier !== undefined) {
    calls.unshift(earlier)
    earlier = callBefore(source, pairs, earlier.start)
  }
  let cursor = seed.end + 1
  for (;;) {
    while (cursor < source.length && /\s/.test(source[cursor]!)) cursor += 1
    if (source[cursor] !== '.') break
    const later = callAt(source, pairs, cursor)
    if (later === undefined) break
    calls.push(later)
    cursor = later.end + 1
  }
  return calls
}

/**
 * The first argument of one call, as authored.
 * @param args - the call's argument text.
 * @returns the argument text, without surrounding whitespace.
 */
export function firstArgument(args: string): string {
  const comma = args.indexOf(',')
  return (comma === -1 ? args : args.slice(0, comma)).trim()
}

/**
 * Every call that opens a chain standing on a bare identifier, the form used to
 * build an element without a preceding dot (`menuSurface(h, props)`).
 * @param source - module text.
 * @param pairs - the module's bracket pairs.
 * @param name - the identifier to find.
 * @returns one head call per occurrence, in source order.
 */
export function headCalls(
  source: string,
  pairs: ReadonlyMap<number, number>,
  name: string,
): BuilderCall[] {
  const pattern = new RegExp(String.raw`\b${name}\s*\(`, 'g')
  return [...source.matchAll(pattern)].flatMap((match) => {
    const opening = match.index + match[0].length - 1
    const closing = pairs.get(opening)
    if (closing === undefined) return []
    return [{ name, args: source.slice(opening + 1, closing), start: match.index, end: closing }]
  })
}
