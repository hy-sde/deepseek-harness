/** Sidebar shell style contracts shared with its slot-owned controls. */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const css = readFileSync(fileURLToPath(new URL('../src/client/SidebarRoot.module.css', import.meta.url)), 'utf8')

/**
 * Declarations of one exact selector, keyed by property.
 * @param selector - exact selector text.
 * @returns the normalized declarations, or undefined when absent.
 */
function declarations(selector: string): Map<string, string> | undefined {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, ' ')
  for (const [, selectorList = '', body = ''] of withoutComments.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selectorList.split(',').map(value => value.trim()).includes(selector)) continue
    const found = new Map<string, string>()
    for (const part of body.split(';')) {
      const colon = part.indexOf(':')
      if (colon === -1) continue
      found.set(part.slice(0, colon).trim(), part.slice(colon + 1).trim().replace(/\s+/g, ' '))
    }
    return found
  }
  return undefined
}

describe('SidebarRoot.module.css', () => {
  it('uses a compact expanded navigation gap without shrinking the collapsed rail spacing', () => {
    expect(declarations('.panelStrip')?.get('gap')).toBe('2px')
    expect(declarations('.collapsed .panelStrip')?.get('gap')).toBe('12px')
    expect(declarations('.footRow')?.get('gap')).toBe('2px')
  })

  it('shares and cancels the wide shell trailing padding structurally', () => {
    const root = declarations('.root')
    expect(root?.get('--dsh-sidebar-inline-padding')).toBe('8px')
    expect(root?.get('--dsh-sidebar-row-padding')).toBe('12px')
    expect(root?.get('--dsh-sidebar-label-gap')).toBe('6px')
    expect(root?.get('--dsh-sidebar-paint-inset')).toBe('3px')
    expect(root?.get('padding')).toBe('6px var(--dsh-sidebar-inline-padding)')
    expect(declarations('.scrollArea')?.get('margin-left')).toBe('-4px')
    expect(declarations('.scrollArea')?.get('margin-right')).toBe(
      'calc(2px - var(--dsh-sidebar-inline-padding))',
    )
    expect(declarations('.collapsed .scrollArea')?.get('margin')).toBe('0')
  })

  it('bounds the expanded region as one viewport with its own scroll hand-off', () => {
    expect(declarations('.scrollRegion')?.get('min-height')).toBe('0')
    expect(declarations('.root:not(.collapsed) .scrollRegion')?.get('container-type')).toBe('size')
    expect(declarations('.scrollArea')?.get('overflow-y')).toBe('auto')
    expect(declarations('.root:not(.collapsed) .scrollArea')?.get('container-type')).toBe('scroll-state')
  })

  it('keeps the reviewed expanded spacing separate from rail and caption controls', () => {
    expect(declarations('.logoRow')?.get('padding')).toBe('8px 0 8px 8px')
    expect(declarations('.logoRow')?.get('margin-bottom')).toBe('0')
    expect(declarations('.newSession')?.get('width')).toBe('36px')
    expect(declarations('.newSession')?.get('height')).toBe('36px')
    expect(declarations(":global(html[data-platform='darwin']:not([data-fullscreen])) .root:not(.collapsed) > .topStrip > .toggle")?.get('transform')).toBe('translateX(4px)')
    expect(css).not.toContain(':not(.fading)')
    expect(declarations('.topStrip')?.get('height')).toBe('52px')
    expect(declarations('.root.collapsed')?.get('padding')).toBe('18px 10px 6px')
  })

  it('moves the upper controls while the foot only fades', () => {
    const animation = 'rail-in 150ms var(--ds-ease-in-out) backwards'
    for (const selector of [
      '.railIn .iconButton',
      '.railIn .panelStrip',
      '.railIn .regionArea',
    ]) {
      expect(declarations(selector)?.get('animation')).toBe(animation)
    }
    expect(declarations('.railIn .footArea')?.get('animation')).toBe(
      'rail-fade-in 150ms var(--ds-ease-in-out) backwards',
    )
    expect(css).toMatch(
      /@keyframes rail-in\s*\{\s*from\s*\{\s*opacity: 0;\s*transform: translateX\(49px\);\s*}\s*}/,
    )
    expect(css).toMatch(/@keyframes rail-fade-in\s*\{\s*from\s*\{\s*opacity: 0;\s*}\s*}/)
  })

  it('stacks the collapsed foot row and keeps the rail anchor shared', () => {
    expect(declarations('.collapsed .logoRow')?.get('justify-content')).toBe('flex-start')
    expect(declarations('.collapsed .footRow')?.get('flex-direction')).toBe('column')
    expect(declarations('.collapsed .newSession')?.get('margin-bottom')).toBe('12px')
  })

  it('keeps full-size brand artwork with a compact mark-to-name gap', () => {
    expect(declarations('.brandIdentity')?.get('gap')).toBe('5px')
    expect(declarations('.brandIdentity')?.get('height')).toBe('24px')
    expect(declarations('.brandName')?.get('height')).toBe('24px')
    expect(declarations('.brandName')?.get('line-height')).toBe('24px')
    expect(declarations('.brandName')?.get('font-size')).toBe('18px')
    expect(declarations('.fallbackBrandName')?.get('font-size')).toBe('17px')
    expect(declarations('.fallbackBrandName')?.get('white-space')).toBe('nowrap')
  })

  it('renders panel trailing content as a badge over each strip row icon', () => {
    const trailing = declarations('.panelTrailing')
    expect(trailing?.get('position')).toBe('absolute')
    expect(trailing?.get('right')).toBe('5px')
    expect(trailing?.get('top')).toBe('5px')
    expect(trailing?.get('display')).toBe('inline-flex')
    expect(trailing?.get('color')).toBe('var(--dsw-alias-label-tertiary)')
    expect(trailing?.get('font-size')).toBe('12px')
    expect(trailing?.get('line-height')).toBe('18px')
    expect(trailing?.get('font-variant-numeric')).toBe('tabular-nums')
    // The strip's rows are always icon-sized, so no expanded-row flow layout applies.
    expect(trailing?.has('margin-left')).toBe(false)
    expect(declarations('.panelRow')?.get('position')).toBe('relative')
  })

  it('fades the quiet scrollbar thumb after the pointer leaves and keeps the delay under reduced motion', () => {
    const quiet = declarations('.root.quietBars')
    expect(quiet?.get('--dsh-scrollbar-thumb')).toBe('transparent')
    expect(quiet?.get('--dsh-scrollbar-thumb-hover')).toBe('transparent')
    expect(quiet?.get('transition')).toBe(
      '--dsh-scrollbar-thumb 200ms linear 500ms, --dsh-scrollbar-thumb-hover 200ms linear 500ms',
    )
    expect(css).toMatch(
      /\/\* The delay is not motion: keep it and drop only the fade\. \*\/\s*\.root\.quietBars\s*\{\s*transition-duration: 0s;\s*\}/,
    )
  })
})
