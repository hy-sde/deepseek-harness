/**
 * Window drag-region ownership, asserted against the CSS and the markup on disk.
 * The shell declares `-webkit-app-region: drag` exactly once — ui-web base.css,
 * for any element that marks itself `data-window-drag` — so a chrome row's own box
 * is the window's draggable geometry and no fixed band has to match any row's
 * height. CHROME_ROWS pairs every row's mark with its sheet and its pinned
 * geometry, so a row that stops marking itself, an unmarked row added to the
 * composition, and a mark on a container that owns no chrome row all fail here.
 * Electron composes app-regions from window geometry in DOM order, ignoring
 * stacking: a drag rule on a content container overrides the no-drag of any
 * overlay mounted earlier, so its text and labels drag the window instead of
 * receiving clicks. Controls inside chrome rows opt out through ui-web base.css;
 * covering boxes outside those rows subtract themselves explicitly. Composed
 * geometry itself is the browser lane's claim — ui-theme cannot see layout.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { packageFiles, packageStylesheets, parseRules, type CssRule } from './stylesheet-scan.ts'

/** The one stylesheet allowed to declare a darwin window drag region, relative to packages/. */
const SHELL_SHEET = 'client/web/src/base.css'

/** The mark that stylesheet's rule selects, as authored. */
const SHELL_DRAG_SELECTOR = "html[data-platform='darwin'] [data-window-drag]"

/** The frame's Windows caption row, relative to packages/; the other platform's chrome. */
const WINDOWS_CAPTION = 'client/ui-layout/src/client/AppFrame.module.css'

/** That caption row's selector, as authored. */
const WINDOWS_CAPTION_SELECTOR = ':global([data-windows-titlebar]) .frame::before'

/** The mark a chrome row puts on the element that owns its drag. */
const DRAG_MARK = 'data-window-drag'

/** Workspace root of the package tree, so the manifest can name files outside this package. */
const PACKAGES_DIR = fileURLToPath(new URL('../../../', import.meta.url))

const SIDEBAR = 'client/ui-sidebar/src/client/SidebarRoot.module.css'
const CONVERSATION = 'client/ui-conversation/src/client/skeleton/ConversationRoot.module.css'
const DOCKKIT = 'client/ui-dockkit/src/components/dockkit.module.css'

/**
 * One chrome row: the sheet that lays it out, the markup that marks it, and the
 * geometry this manifest pins. A row whose pinned declaration changes fails on
 * the change; a row added to the composition without a mark or a manifest entry
 * fails in the markup scan below.
 */
interface ChromeRow {
  /** Stylesheet declaring the row's geometry, relative to packages/. */
  readonly file: string
  /** Class selector of the row's rule, in the sheet's source form. */
  readonly selector: string
  /** Markup module that builds the row's element with `data-window-drag`, relative to packages/. */
  readonly markup: string
  /** Height declaration to read, as `[property, value]` exactly as authored; omitted for content-sized rows. */
  readonly height?: readonly [property: string, value: string]
  /** Top inset that belongs to the row's own box, as `[property, value]`. */
  readonly inset?: readonly [property: string, value: string]
}

const CHROME_ROWS: readonly ChromeRow[] = [
  {
    file: SIDEBAR,
    selector: '.topStrip',
    markup: 'client/ui-sidebar/src/client/SidebarRoot.ts',
    height: ['height', '52px'],
  },
  {
    file: SIDEBAR,
    selector: '.logoRow',
    markup: 'client/ui-sidebar/src/client/SidebarRoot.ts',
    height: ['height', '60px'],
  },
  {
    file: CONVERSATION,
    selector: '.header',
    markup: 'client/ui-conversation/src/client/skeleton/ConversationHeader.ts',
    height: ['min-height', '76px'],
  },
  {
    file: DOCKKIT,
    selector: '.tabStrip',
    markup: 'client/ui-dockkit/src/components/TabPanel.ts',
    height: ['height', '28px'],
    inset: ['padding', '10px 6px 0 var(--dsh-dockkit-strip-inline-start, 10px)'],
  },
]

/**
 * Whether a rule declares a window drag region. Matches the prefixed and
 * unprefixed property and tolerates `!important`, so a creative spelling cannot
 * slip a drag surface past this check.
 * @param rule - one flattened rule.
 * @returns true when the rule declares a drag region.
 */
function declaresDrag(rule: CssRule): boolean {
  return rule.declarations
    .some(([property, value]) => /^(-webkit-)?app-region$/.test(property) && /^drag(\s|!|$)/.test(value))
}

/**
 * Selectors of a sheet's drag rules.
 * @param css - stylesheet text.
 * @returns the declaring selectors, in source order.
 */
function dragSelectors(css: string): string[] {
  return parseRules(css)
    .filter(declaresDrag)
    .map(rule => rule.selectors.join(', '))
}

/**
 * Every sheet in the package tree that declares a window drag region.
 * @returns one entry per declaring sheet, sorted by path, selectors in source order.
 */
function dragOwners(): { file: string; selectors: string[] }[] {
  return packageStylesheets()
    .flatMap((file) => {
      const selectors = dragSelectors(readFileSync(file, 'utf8'))
      return selectors.length === 0 ? [] : [{ file: underPackages(file), selectors }]
    })
    .sort((left, right) => left.file.localeCompare(right.file))
}

/** One `.name(args)` call of a markup builder chain, with the offsets that bound it. */
interface ChainCall {
  /** Method name, such as `class` or `attr`. */
  readonly name: string
  /** Argument text between the call's parentheses. */
  readonly args: string
  /** Offset of the dot before the method name. */
  readonly start: number
  /** Offset of the call's closing parenthesis. */
  readonly end: number
}

/** What one builder chain puts on the element it builds. */
interface MarkedChain {
  /** Class tokens the chain's own `class(...)` calls add, in source order. */
  readonly classes: readonly string[]
}

/**
 * The call each bracket of a module pairs with. Strings, template literals
 * (interpolations included) and comments are skipped, so a bracket inside one
 * pairs nothing and a chain's calls are bounded by their own parentheses.
 * @param source - module text.
 * @returns both directions of every matched pair, keyed by offset.
 */
function bracketPairs(source: string): ReadonlyMap<number, number> {
  const pairs = new Map<number, number>()
  // One bracket stack per code region; `${` opens a region inside a template,
  // whose closing `}` has no bracket of its own to pair with.
  const regions: (number[] | 'template')[] = [[]]
  let index = 0
  while (index < source.length) {
    const region = regions[regions.length - 1]!
    const character = source[index]!
    if (region === 'template') {
      if (character === '\\') index += 2
      else if (character === '`') {
        regions.pop()
        index += 1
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
    if (character === '"' || character === "'") {
      index += 1
      while (index < source.length && source[index] !== character) index += source[index] === '\\' ? 2 : 1
      index += 1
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
      continue
    }
    if (character === ')' || character === ']' || character === '}') {
      const opening = region.pop()
      index += 1
      if (opening === undefined) {
        regions.pop()
        continue
      }
      pairs.set(opening, index - 1)
      pairs.set(index - 1, opening)
      continue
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
function callAt(source: string, pairs: ReadonlyMap<number, number>, dot: number): ChainCall | undefined {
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
function callBefore(source: string, pairs: ReadonlyMap<number, number>, dot: number): ChainCall | undefined {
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
function ownCalls(source: string, pairs: ReadonlyMap<number, number>, seed: ChainCall): ChainCall[] {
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
 * The attribute names that mark a chrome row's drag surface, as authored: the
 * literal ui-web base.css selects, or the constant that module exports.
 */
const DRAG_MARK_ARGUMENTS: ReadonlySet<string> = new Set([`'${DRAG_MARK}'`, `"${DRAG_MARK}"`, 'DRAG_MARK'])

/**
 * The first argument of one call, as authored.
 * @param args - the call's argument text.
 * @returns the argument text, without surrounding whitespace.
 */
function firstArgument(args: string): string {
  const comma = args.indexOf(',')
  return (comma === -1 ? args : args.slice(0, comma)).trim()
}

/**
 * Every element chain in a module that marks itself as a window drag region.
 * A chain is read as the calls that build one element: `class(...)` calls give
 * its classes and an `attr('data-window-drag', ...)` call gives the mark. A mark
 * the module sets through a call this does not read, such as one bound to a
 * variable, is invisible here, which fails the manifest check below for the row
 * that switched to it.
 * @param source - module text.
 * @returns one entry per marked chain, in source order; a chain that sets the
 *   mark in two calls is one entry.
 */
function markedChains(source: string): MarkedChain[] {
  const pairs = bracketPairs(source)
  const chains = new Map<number, MarkedChain>()
  for (const match of source.matchAll(/\.attr\s*\(/g)) {
    const call = callAt(source, pairs, match.index)
    if (call?.name !== 'attr' || !DRAG_MARK_ARGUMENTS.has(firstArgument(call.args))) continue
    const calls = ownCalls(source, pairs, call)
    const classes = calls
      .filter(candidate => candidate.name === 'class')
      .flatMap(candidate => [...candidate.args.matchAll(/\b[\w$]+\.([A-Za-z_$][\w$]*)/g)].map(([, token = '']) => token))
    chains.set(calls[0]!.start, { classes })
  }
  return [...chains.values()]
}

/**
 * A package-relative path for a failure message.
 * @param file - absolute path under packages/.
 * @returns the path below packages/.
 */
function underPackages(file: string): string {
  return file.slice(file.lastIndexOf('/packages/') + '/packages/'.length)
}

/**
 * One declaration's authored value.
 * @param file - stylesheet path relative to packages/.
 * @param selector - selector of the declaring rule.
 * @param property - declaration name.
 * @returns the value text, or undefined when the rule or declaration is absent.
 */
function declaredValue(file: string, selector: string, property: string): string | undefined {
  const path = packageStylesheets().find(candidate => candidate.endsWith(`/${file}`))
  /* v8 ignore next -- the manifest names shipped stylesheets; a missing one is reported by the height assertion below. */
  if (path === undefined) return undefined
  const rule = parseRules(readFileSync(path, 'utf8')).find(candidate => candidate.selectors.includes(selector))
  return rule?.declarations.find(([name]) => name === property)?.[1]
}

describe('window drag-region ownership', () => {
  it('rejects a drag declaration and passes no-drag', () => {
    expect(dragSelectors('.a { -webkit-app-region: drag; }')).toEqual(['.a'])
    expect(dragSelectors('.a { -webkit-app-region: drag !important; }')).toEqual(['.a'])
    expect(dragSelectors('.a { app-region: drag; }')).toEqual(['.a'])
    expect(dragSelectors('.a { -webkit-app-region: no-drag; }')).toEqual([])
    expect(dragSelectors('.a { app-region: no-drag !important; }')).toEqual([])
  })

  it('declares the window drag surface in exactly two places', () => {
    // Rows mark themselves instead of each sheet declaring its own drag, so the
    // tree holds one darwin rule — the mark rule in the shell sheet — plus the
    // Windows caption row, which is that platform's own chrome. A third
    // declaration, a per-sheet row rule, or a darwin band on the frame fails here.
    expect(dragOwners()).toEqual([
      { file: WINDOWS_CAPTION, selectors: [WINDOWS_CAPTION_SELECTOR] },
      { file: SHELL_SHEET, selectors: [SHELL_DRAG_SELECTOR] },
    ])
  })

  it('declares every pinned chrome row at the height the manifest pins', () => {
    for (const row of CHROME_ROWS) {
      if (row.height === undefined) continue
      expect(declaredValue(row.file, row.selector, row.height[0]), `${row.selector} ${row.height[0]}`)
        .toBe(row.height[1])
      if (row.inset !== undefined) {
        expect(declaredValue(row.file, row.selector, row.inset[0]), `${row.selector} ${row.inset[0]}`)
          .toBe(row.inset[1])
      }
    }
  })

  it('marks its own window drag in every chrome row’s markup', () => {
    for (const row of CHROME_ROWS) {
      const marked = markedChains(readFileSync(join(PACKAGES_DIR, row.markup), 'utf8'))
        .filter(chain => chain.classes.includes(row.selector.slice(1)))
      expect(marked, `${row.markup} ${row.selector}`).toHaveLength(1)
    }
  })

  it('finds the drag mark on exactly the chrome rows the manifest names', () => {
    // A mark on any other element — a content container, a wrapper, a row that
    // has no manifest entry — would drag the window over something that is not
    // window chrome, so the two lists must match exactly.
    const found: string[] = []
    for (const file of packageFiles(name => name.endsWith('.ts') || name.endsWith('.tsx'))) {
      if (!file.includes('/src/')) continue
      const source = readFileSync(file, 'utf8')
      // A module that never names the mark cannot set it, so the scan skips the
      // parse for every file but the marked ones.
      if (!source.includes(DRAG_MARK) && !source.includes('DRAG_MARK')) continue
      for (const chain of markedChains(source)) {
        const row = CHROME_ROWS.find(candidate => file.endsWith(`/${candidate.markup}`)
          && chain.classes.includes(candidate.selector.slice(1)))
        found.push(row === undefined
          ? `${underPackages(file)} <unmatched ${DRAG_MARK} chain>`
          : `${row.markup} ${row.selector}`)
      }
    }
    expect(found.sort()).toEqual(CHROME_ROWS.map(row => `${row.markup} ${row.selector}`).sort())
  })
})
