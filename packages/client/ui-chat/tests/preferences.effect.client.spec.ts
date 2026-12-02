// @vitest-environment jsdom
/**
 * Render-equivalence and behavior specs for the M6 ui-chat settings twins:
 * PreferenceRowEffect (the shared selector), PerformanceUsageRowEffect,
 * LinkOpeningRowEffect, and TranscriptViewRowEffect must produce the same DOM
 * shapes as their React twins and report choices through the same callback
 * faces.
 */
import { cleanup } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EffectRenderer, type EffectHostFace } from '@deepseek-ai/dsh-client-ui-renderer/src/client/effect-renderer.ts'
import cssRow from '../src/client/settings/PreferenceRow.module.css'
import { PreferenceRowEffect } from '../src/client/settings/PreferenceRow.component.ts'
import { PerformanceUsageRowEffect } from '../src/client/settings/PerformanceUsageRow.component.ts'
import { LinkOpeningRowEffect } from '../src/client/settings/LinkOpeningRow.component.ts'
import { TranscriptViewRowEffect } from '../src/client/settings/TranscriptViewRow.component.ts'

afterEach(cleanup)

const t = (key: string) => {
  const table: Record<string, string> = {
    'settings.performance.title': 'Performance and usage',
    'settings.performance.description': 'Choose how much detail the view shows.',
    'settings.performance.compact': 'Compact',
    'settings.performance.detailed': 'Detailed',
    'settings.links.title': 'Link destination',
    'settings.links.description': 'Choose where links open.',
    'settings.links.sidebar': 'Sidebar',
    'settings.links.newTab': 'New tab',
    'settings.transcript.title': 'Work details',
    'settings.transcript.description': 'Choose how runs are presented.',
    'settings.transcript.compact': 'Compact',
    'settings.transcript.standard': 'Standard',
    'settings.transcript.detailed': 'Detailed',
    'settings.transcript.verbose': 'Verbose',
    'settings.collapse.title': 'Collapse timing',
    'settings.collapse.description': 'Choose when running work collapses.',
    'settings.collapse.completion': 'On completion',
    'settings.collapse.nextInput': 'On next input',
    'settings.foldedReplies.title': 'Folded replies',
    'settings.foldedReplies.description': 'Choose which replies fold.',
    'settings.foldedReplies.all': 'All',
    'settings.foldedReplies.final': 'Final only',
  }
  return table[key] ?? key
}

function stubHost(component: unknown, props: Record<string, unknown>): EffectHostFace {
  const entry: { component: unknown; options: Record<string, never> } = { component, options: {} }
  return {
    entries: () => [entry],
    rootBinding: () => ({ key: undefined, hooks: {}, keyedHooks: {}, props }),
    localeSeat: () => undefined,
    storeSnapshotOf: () => undefined,
  }
}

async function mountEffect(container: HTMLElement, component: unknown, props: Record<string, unknown>) {
  const renderer = new EffectRenderer(stubHost(component, props))
  const mount = renderer.mount('chat.effect.twins', container)
  await new Promise(resolve => setTimeout(resolve, 50))
  return mount
}

afterEach(async () => {
  await new Promise(resolve => setTimeout(resolve, 20))
  document.body.replaceChildren()
})

function click(element: Element | null | undefined): void {
  element?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
}

describe('PreferenceRowEffect', () => {
  const props = {
    title: 'Work details',
    description: 'Choose how runs are presented.',
    value: 'standard',
    selectedLabel: 'Standard',
    options: [
      { id: 'compact', label: 'Compact' },
      { id: 'standard', label: 'Standard' },
      { id: 'detailed', label: 'Detailed' },
    ],
    onSelect: (value: string) => void value,
  }

  it('renders the row and opens the inline menu with the marked selection', async () => {
    const onSelect = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, PreferenceRowEffect, { ...props, onSelect })
    const row = container.querySelector(`div.${cssRow.row}`)
    expect(row?.querySelector(`div.${cssRow.title}`)?.textContent).toBe('Work details')
    const selector = row?.querySelector(`button.${cssRow.selector}`)
    expect(selector?.getAttribute('aria-expanded')).toBe('false')
    click(selector)
    await new Promise(resolve => setTimeout(resolve, 50))
    const items = [...(container.querySelectorAll('[role=menuitem]') ?? [])]
    expect(items.map(item => item.textContent)).toEqual(['Compact', 'Standard', 'Detailed'])
    expect(items[1]?.getAttribute('aria-checked')).toBe('true')
    click(items[2])
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(onSelect).toHaveBeenCalledWith('detailed')
    expect(container.querySelector('[role=menu]')).toBeNull()
    mount.dispose()
  })

  it('keeps aria-expanded in sync with the model across toggles', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, PreferenceRowEffect, { ...props, onSelect: vi.fn() })
    const selector = container.querySelector(`button.${cssRow.selector}`)
    click(selector)
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(selector?.getAttribute('aria-expanded')).toBe('true')
    mount.send({ _tag: 'Select', id: 'compact' })
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(container.querySelector(`button.${cssRow.selector}`)?.getAttribute('aria-expanded')).toBe('false')
    mount.dispose()
  })
})

describe('PerformanceUsageRowEffect', () => {
  it('renders through the shared selector and dispatches the mode', async () => {
    const onSelect = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, PerformanceUsageRowEffect, {
      mode: 'compact',
      onSelect,
      t,
    })
    expect(container.querySelector(`div.${cssRow.title}`)?.textContent).toBe('Performance and usage')
    click(container.querySelector(`button.${cssRow.selector}`))
    await new Promise(resolve => setTimeout(resolve, 50))
    const items = [...(container.querySelectorAll('[role=menuitem]') ?? [])]
    expect(items.map(item => item.textContent)).toEqual(['Compact', 'Detailed'])
    click(items[1])
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(onSelect).toHaveBeenCalledWith('detailed')
    mount.dispose()
  })
})

describe('LinkOpeningRowEffect', () => {
  it('renders nothing without the built-in browser and the selector with it', async () => {
    const onSelect = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    const hidden = await mountEffect(container, LinkOpeningRowEffect, {
      linkOpening: 'sidebar',
      browserAvailable: false,
      onSelect,
      t,
    })
    expect(container.querySelector(`div.${cssRow.row}`)).toBeNull()
    hidden.dispose()
    container.textContent = ''
    const mount = await mountEffect(container, LinkOpeningRowEffect, {
      linkOpening: 'new-tab',
      browserAvailable: true,
      onSelect,
      t,
    })
    expect(container.querySelector(`div.${cssRow.title}`)?.textContent).toBe('Link destination')
    expect(container.querySelector(`button.${cssRow.selector}`)?.textContent).toContain('New tab')
    mount.dispose()
  })

  it('dispatches the chosen destination', async () => {
    const onSelect = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, LinkOpeningRowEffect, {
      linkOpening: 'sidebar',
      browserAvailable: true,
      onSelect,
      t,
    })
    click(container.querySelector(`button.${cssRow.selector}`))
    await new Promise(resolve => setTimeout(resolve, 50))
    const items = [...(container.querySelectorAll('[role=menuitem]') ?? [])]
    click(items[1])
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(onSelect).toHaveBeenCalledWith('new-tab')
    mount.dispose()
  })
})

describe('TranscriptViewRowEffect', () => {
  const props = {
    transcriptView: 'standard',
    collapseTiming: 'completion',
    foldedReplies: 'all',
    onSelectTranscriptView: vi.fn(),
    onSelectCollapseTiming: vi.fn(),
    onSelectFoldedReplies: vi.fn(),
    t,
  }

  it('renders the three stacked rows and dispatches each choice', async () => {
    const onSelectTranscriptView = vi.fn()
    const onSelectCollapseTiming = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, TranscriptViewRowEffect, {
      ...props,
      onSelectTranscriptView,
      onSelectCollapseTiming,
    })
    const rows = [...(container.querySelectorAll(`div.${cssRow.row}`) ?? [])]
    expect(rows).toHaveLength(3)
    expect(rows[0]?.querySelector(`div.${cssRow.title}`)?.textContent).toBe('Work details')
    expect(rows[1]?.querySelector(`div.${cssRow.title}`)?.textContent).toBe('Collapse timing')
    expect(rows[2]?.querySelector(`div.${cssRow.title}`)?.textContent).toBe('Folded replies')
    click(rows[0]?.querySelector(`button.${cssRow.selector}`))
    await new Promise(resolve => setTimeout(resolve, 50))
    const items = [...(container.querySelectorAll('[role=menuitem]') ?? [])]
    expect(items.map(item => item.textContent)).toEqual(['Compact', 'Standard', 'Detailed', 'Verbose'])
    click(items[0])
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(onSelectTranscriptView).toHaveBeenCalledWith('compact')
    click(rows[1]?.querySelector(`button.${cssRow.selector}`))
    await new Promise(resolve => setTimeout(resolve, 50))
    click([...(container.querySelectorAll('[role=menuitem]') ?? [])][1])
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(onSelectCollapseTiming).toHaveBeenCalledWith('next-input')
    mount.dispose()
  })

  it('omits the folded-replies row in verbose mode', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, TranscriptViewRowEffect, {
      ...props,
      transcriptView: 'verbose',
    })
    const rows = [...(container.querySelectorAll(`div.${cssRow.row}`) ?? [])]
    expect(rows).toHaveLength(2)
    expect(rows[1]?.querySelector(`div.${cssRow.title}`)?.textContent).toBe('Collapse timing')
    mount.dispose()
  })
})
