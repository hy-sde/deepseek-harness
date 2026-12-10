/** All menu renderers share material ownership, including custom listbox containers. */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { bracketPairs, callAt, headCalls, ownCalls } from './builder-markup.ts'
import { packageStylesheets, parseRules } from './stylesheet-scan.ts'

const packages = fileURLToPath(new URL('../../../', import.meta.url))

/** Roles that announce a container as a menu, and so owe the shared material. */
const MENU_ROLES: readonly string[] = ['menu', 'listbox']

/**
 * Menu containers built as JSX: a `role` attribute on anything but a
 * `MenuSurface`, or inside one.
 * @param source - module text.
 * @returns the offending role names, in source order.
 */
function jsxMenuViolations(source: string): string[] {
  const ast = ts.createSourceFile('menu.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const failures: string[] = []
  const visit = (node: ts.Node, insideSurface: boolean): void => {
    const opening = ts.isJsxElement(node) ? node.openingElement : ts.isJsxSelfClosingElement(node) ? node : undefined
    const surface = opening?.tagName.getText(ast) === 'MenuSurface'
    if (opening !== undefined) {
      const role = opening.attributes.properties.find(attribute => ts.isJsxAttribute(attribute) && attribute.name.getText(ast) === 'role')
      if (role !== undefined && ts.isJsxAttribute(role) && role.initializer !== undefined
        && ts.isStringLiteral(role.initializer) && MENU_ROLES.includes(role.initializer.text)
        && !surface && !insideSurface) failures.push(role.initializer.text)
    }
    ts.forEachChild(node, (child) => { visit(child, insideSurface || surface) })
  }
  visit(ast, false)
  return failures
}

/** A role set through a builder's `attr` call, its literal value captured. */
const BUILDER_ROLE = /\.attr\s*\(\s*(['"])role\1\s*,\s*(['"])(menu|listbox)\2\s*\)/g

/**
 * The element chains a module binds to a name, so a surface can render one as
 * its content through that name (`const content = h.div…`).
 * @param source - module text.
 * @param pairs - the module's bracket pairs.
 * @returns each bound name with the span of the chain it builds.
 */
function namedValueSpans(
  source: string,
  pairs: ReadonlyMap<number, number>,
): { name: string; start: number; end: number }[] {
  return [...source.matchAll(/(?:const|let)\s+([\w$]+)\s*=\s*/g)].flatMap((match) => {
    const valueStart = match.index + match[0].length
    const firstCall = /\.([A-Za-z_$][\w$]*)\s*\(/.exec(source.slice(valueStart))
    if (firstCall === null) return []
    const call = callAt(source, pairs, valueStart + firstCall.index)
    if (call === undefined) return []
    const calls = ownCalls(source, pairs, call)
    return [{ name: match[1]!, start: calls[0]!.start, end: calls[calls.length - 1]!.end }]
  })
}

/**
 * Menu containers built as call chains. A role owns shared material when it
 * sits inside a `menuSurface(...)` chain, when its own chain renders one as a
 * child, or when it is bound to a name the surface renders as its content —
 * the three forms of the JSX rule that a menu announcer lives in the surface.
 * @param source - module text.
 * @returns the offending role names, in source order.
 */
function builderMenuViolations(source: string): string[] {
  const pairs = bracketPairs(source)
  const surfaces = headCalls(source, pairs, 'menuSurface').map((head) => {
    const calls = ownCalls(source, pairs, head)
    return {
      start: calls[0]!.start,
      end: calls[calls.length - 1]!.end,
      args: calls.map(call => call.args).join(' '),
    }
  })
  const named = namedValueSpans(source, pairs)
  const failures: string[] = []
  for (const match of source.matchAll(BUILDER_ROLE)) {
    const role = match[3]!
    const call = callAt(source, pairs, match.index)
    if (call === undefined) {
      failures.push(role)
      continue
    }
    const chain = ownCalls(source, pairs, call)
    const start = chain[0]!.start
    const rendersSurface = named.some(span => match.index >= span.start && match.index <= span.end
      && surfaces.some(surface => new RegExp(String.raw`\b${span.name}\b`).test(surface.args)))
    const shared = surfaces.some(surface =>
      (start > surface.start && start < surface.end)
      || chain.some(candidate => candidate.args.includes('menuSurface')))
      || rendersSurface
    if (!shared) failures.push(role)
  }
  return failures
}

/**
 * Every menu container in one module, in both markup forms.
 * @param source - module text.
 * @param tsx - true when the module holds JSX, so the element tree is read too.
 * @returns the offending role names, in source order.
 */
function menuViolations(source: string, tsx: boolean): string[] {
  return tsx ? [...jsxMenuViolations(source), ...builderMenuViolations(source)] : builderMenuViolations(source)
}

function sourceFiles(): string[] {
  const files: string[] = []
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const file = join(dir, entry.name)
      if (entry.isDirectory()) walk(file)
      else if (entry.isFile() && (entry.name.endsWith('.tsx') || entry.name.endsWith('.ts'))) files.push(file)
    }
  }
  for (const group of readdirSync(packages, { withFileTypes: true }).filter(entry => entry.isDirectory())) {
    for (const pkg of readdirSync(join(packages, group.name), { withFileTypes: true }).filter(entry => entry.isDirectory())) {
      const src = join(packages, group.name, pkg.name, 'src')
      if (existsSync(src)) walk(src)
    }
  }
  return files
}

function materialOverrides(css: string, selectors: ReadonlySet<string>): string[] {
  return parseRules(css).flatMap((rule) => {
    const targetsMenu = rule.selectors.some(selector => !selector.includes('::') && [...selector.matchAll(/\.([\w-]+)/g)]
      .some(match => selectors.has(match[1]!)))
    return targetsMenu ? rule.declarations
      .filter(([name]) => ['background', 'background-color', 'backdrop-filter', 'anchor-name'].includes(name))
      .map(([name]) => `${rule.selectors.join(', ')}: ${name}`) : []
  })
}

describe('shared menu material', () => {
  it('rejects custom menu and listbox containers without MenuSurface', () => {
    expect(menuViolations('<div role="menu" />', true)).toEqual(['menu'])
    expect(menuViolations('<section><div role="listbox" /></section>', true)).toEqual(['listbox'])
    expect(menuViolations('<MenuSurface role="menu" />', true)).toEqual([])
    expect(menuViolations('<MenuSurface><div role="listbox" /></MenuSurface>', true)).toEqual([])
    expect(menuViolations("h.div.attr('role', 'menu')", false)).toEqual(['menu'])
    expect(menuViolations("menuSurface(h, {}).children(h.div.attr('role', 'listbox'))", false)).toEqual([])
    expect(menuViolations("menuSurface(h, {}).children(h.div).attr('role', 'menu')", false)).toEqual([])
    expect(menuViolations("menu.child(menuSurface(h, {})).attr('role', 'menu')", false)).toEqual([])
    expect(menuViolations("const content = h.div.attr('role', 'listbox')\nmenuSurface(h, {}).children(content)", false))
      .toEqual([])
    expect(menuViolations("const content = h.div.attr('role', 'listbox')", false)).toEqual(['listbox'])
    expect(menuViolations("h.div.attr('role', 'menuitemradio')", false)).toEqual([])
  })

  it('requires shared material outside the schedule-owned menu and clock picker', () => {
    // The clock picker's columns are a listbox inside the shared dialog panel,
    // which owns its own material; every other container must be a menuSurface.
    expect(sourceFiles().flatMap((file) => {
      const source = readFileSync(file, 'utf8')
      // A module that names neither role cannot declare one, so the scan skips
      // the parse for every file but the candidates.
      if (!MENU_ROLES.some(role => source.includes(role))) return []
      return menuViolations(source, file.endsWith('.tsx'))
        .map(role => `${relative(packages, file).replaceAll('\\', '/')}: ${role}`)
    })).toEqual([
      'client/ui-schedule/src/client/ClockPicker.ts: listbox',
    ])
  })

  it('rejects local material overrides, including state rules', () => {
    expect(materialOverrides('.menu { background: white; backdrop-filter: none; }', new Set(['menu'])))
      .toEqual(['.menu: background', '.menu: backdrop-filter'])
    expect(materialOverrides('.menu:hover { background-color: white; }', new Set(['menu'])))
      .toEqual(['.menu:hover: background-color'])
    expect(materialOverrides('.menu { padding: 4px; } .item { background: red; }', new Set(['menu'])))
      .toEqual([])
  })

  it('keeps menu consumer classes from replacing the material', () => {
    const failures: string[] = []
    for (const file of sourceFiles()) {
      if (file.endsWith('MenuSurface.tsx')) continue
      const source = readFileSync(file, 'utf8')
      // A consumer names the surface in one of the two forms the builders use.
      if (!source.includes('menuSurface') && !source.includes('MenuSurface')) continue
      const pairs = bracketPairs(source)
      const classes = new Set<string>()
      // A builder hands the surface its classes in the props object, where the
      // `css.*` tokens next to `className` are the surface's own classes.
      for (const head of headCalls(source, pairs, 'menuSurface')) {
        for (const match of head.args.matchAll(/css\.([\w]+)/g)) classes.add(match[1]!)
      }
      const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
      const visit = (node: ts.Node): void => {
        if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && node.tagName.getText(ast) === 'MenuSurface') {
          const attribute = node.attributes.properties.find(prop => ts.isJsxAttribute(prop) && prop.name.getText(ast) === 'className')
          for (const match of attribute?.getText(ast).matchAll(/css\.([\w]+)/g) ?? []) classes.add(match[1]!)
        }
        ts.forEachChild(node, visit)
      }
      visit(ast)
      if (classes.size === 0) continue
      const sheet = source.match(/import css from ['"](.+\.css)['"]/)?.[1]
      if (sheet === undefined) continue
      const css = readFileSync(resolve(dirname(file), sheet), 'utf8')
      failures.push(...materialOverrides(css, classes).map(failure => `${file}: ${failure}`))
    }
    expect(failures).toEqual([])
  })

  it('keeps menu fill and blur tokens owned by the theme on every platform', () => {
    const failures = packageStylesheets().flatMap(file => parseRules(readFileSync(file, 'utf8'))
      .flatMap(rule => rule.declarations.filter(([name]) =>
        (['--dsw-specific-menu', '--dsw-menu-surface-fill'].includes(name) && !file.endsWith('/ui-theme/src/styles/design-platform.css'))
        || (name === '--dsw-menu-backdrop-filter' && !file.endsWith('/ui-theme/src/styles/gradient-shadow-text.css'))))
      .map(([name]) => `${file}: ${name}`))
    expect(failures).toEqual([])
  })
})
