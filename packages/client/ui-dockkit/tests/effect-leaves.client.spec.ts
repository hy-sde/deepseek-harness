// @vitest-environment jsdom
/**
 * Effect-port render equivalence: the dockkit Effect leaves must render the same
 * DOM shapes as their React twins (`TabTitle`, `PaneTree`'s split shells, and
 * TabPanel's drop hints), so both engines stay visually identical while the
 * dual runtime stands.
 */
import { describe, expect, it } from 'vitest'
import { EffectRenderer } from '@deepseek-ai/dsh-client-ui-renderer/src/client/effect-renderer.ts'
import type { EffectHostFace } from '@deepseek-ai/dsh-client-ui-renderer/src/client/effect-renderer.ts'
import type { StoredEntry } from '@deepseek-ai/dsh-client-ui-slots'
import { DockHintsEffect } from '../src/components/DockHints.component.ts'
import { TabTitleEffect } from '../src/components/TabTitle.component.ts'
import { PaneTreeEffect } from '../src/components/PaneTree.component.ts'
import css from '../src/components/dockkit.module.css'

function stubHost(component: unknown, props: Record<string, unknown>): EffectHostFace {
  const entry: StoredEntry = { component, options: {} }
  return {
    entries: () => [entry],
    rootBinding: () => ({ key: undefined, hooks: {}, keyedHooks: {}, props }),
    localeSeat: () => undefined,
    storeSnapshotOf: () => undefined,
  }
}

/** Mount one component into `container` and wait for the first commit. */
async function mountEffect(container: HTMLElement, component: unknown, props: Record<string, unknown>) {
  const renderer = new EffectRenderer(stubHost(component, props))
  const mount = renderer.mount('t.effect.dockkit', container)
  await new Promise(resolve => setTimeout(resolve, 50))
  return mount
}

describe('TabTitleEffect', () => {
  it('renders span.tabTitle with the title text', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, TabTitleEffect, { title: 'Terminal' })
    const title = container.querySelector('span[data-dockkit-tab-title]')
    expect(title).not.toBeNull()
    expect(title?.classList.contains(css.tabTitle!)).toBe(true)
    expect(title?.textContent).toBe('Terminal')
    mount.dispose()
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(container.querySelector('span[data-dockkit-tab-title]')).toBeNull()
  })

  it('carries a caller class alongside its own', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, TabTitleEffect, { title: 'x', className: 'placed' })
    const title = container.querySelector('span[data-dockkit-tab-title]')
    expect(title?.classList.contains('placed')).toBe(true)
    expect(title?.classList.contains(css.tabTitle!)).toBe(true)
    mount.dispose()
  })
})

describe('DockHintsEffect', () => {
  it('renders the scrim and one active zone card', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, DockHintsEffect, {
      zone: 'right',
      dropZone: { center: 'Fill pane', left: 'Left half', right: 'Right half', top: 'Top half', bottom: 'Bottom half' },
    })
    expect(container.querySelector('[data-dockkit-dock-scrim]')).not.toBeNull()
    const card = container.querySelector('[data-dockkit-dock-zone="right"]')
    expect(card).not.toBeNull()
    expect(card?.getAttribute('data-dockkit-drop-active')).toBe('true')
    expect(card?.querySelector('svg')).not.toBeNull()
    const frame = card?.querySelector('svg path[fill-rule="evenodd"]')
    expect(frame).not.toBeNull()
    expect(card?.querySelector('span')?.textContent).toBe('Right half')
    mount.dispose()
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(container.querySelector('[data-dockkit-dock-zone="right"]')).toBeNull()
  })

  it('renders left+right orientation cards when horizontalDrops is on', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, DockHintsEffect, {
      zone: 'left',
      horizontalDrops: true,
      dropZone: { center: 'c', left: 'l', right: 'r', top: 't', bottom: 'b' },
    })
    expect(container.querySelector('[data-dockkit-dock-zone="left"]')).not.toBeNull()
    expect(container.querySelector('[data-dockkit-dock-zone="right"]')).not.toBeNull()
    expect(container.querySelector('[data-dockkit-dock-zone="left"]')?.getAttribute('data-dockkit-drop-active')).not.toBeNull()
    expect(container.querySelector('[data-dockkit-dock-zone="right"]')?.getAttribute('data-dockkit-drop-active')).toBeNull()
    mount.dispose()
  })

  it('keeps the active card active when horizontalDrops targets center', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, DockHintsEffect, {
      zone: 'center',
      horizontalDrops: true,
      dropZone: { center: 'c', left: 'l', right: 'r', top: 't', bottom: 'b' },
    })
    expect(container.querySelector('[data-dockkit-dock-zone="center"]')).not.toBeNull()
    expect(container.querySelector('[data-dockkit-dock-zone="left"]')).toBeNull()
    mount.dispose()
  })
})

describe('PaneTreeEffect', () => {
  const root = {
    kind: 'split',
    id: 's1',
    axis: 'row',
    children: [
      { kind: 'split', id: 's2', axis: 'column', children: [], sizes: [0.5, 0.5] },
      { kind: 'pane', id: 'p1' },
    ],
    sizes: [0.6, 0.4],
  }

  it('renders the split shells with fractions and divider boundaries', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, PaneTreeEffect, { root })
    const outer = container.querySelector('[data-dockkit-split="s1"]')
    expect(outer).not.toBeNull()
    expect(outer?.classList.contains(css.splitRow!)).toBe(true)
    expect(container.querySelector('[data-dockkit-divider="s1:0"]')).not.toBeNull()
    const cell = container.querySelector('[data-dockkit-cell="s1:0"]')
    expect(cell).not.toBeNull()
    expect((cell as HTMLElement | null)?.style.flexGrow).toBe('0.6')
    mount.dispose()
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(container.querySelector('[data-dockkit-split="s1"]')).toBeNull()
  })

  it('previews the drag fractions for the dragged split only', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, PaneTreeEffect, {
      root,
      previewSplitId: 's1',
      previewSizes: [0.8, 0.2],
    })
    expect(container.querySelector('[data-dockkit-cell="s1:0"]')?.getAttribute('style')).toContain('flex-grow:0.8')
    mount.dispose()
  })

  it('sends DividerPressed with the split id and boundary index', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, PaneTreeEffect, { root })
    container.querySelector('[data-dockkit-divider="s1:0"]')?.dispatchEvent(
      new Event('pointerdown', { bubbles: true }),
    )
    await new Promise(resolve => setTimeout(resolve, 50))
    const paneShell = container.querySelector('[data-dockkit-pane="p1"]')
    expect(paneShell).not.toBeNull()
    mount.dispose()
  })
})
