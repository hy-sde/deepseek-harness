// @vitest-environment jsdom
/**
 * Render-equivalence and behavior specs for the M6 ui-conversation twins:
 * EnterBehaviorRowEffect and TodoPanelEffect must produce the same DOM shapes
 * as their React twins (tag names, CSS-module classes, data attributes, menu
 * semantics) and report the same dispatch intents through messages/callbacks.
 */
import { cleanup } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EffectRenderer, type EffectHostFace } from '@deepseek-ai/dsh-client-ui-renderer/src/client/effect-renderer.ts'
import { EnterBehaviorRowEffect } from '../src/client/settings/EnterBehaviorRow.component.ts'
import { TodoPanelEffect } from '../src/client/skeleton/TodoPanel.component.ts'
import { en } from '../src/client/locales.ts'
import cssRow from '../src/client/settings/EnterBehaviorRow.module.css'
import cssDot from '@deepseek-ai/dsh-client-ui-primitives/src/StateDot.module.css'
import cssTodo from '../src/client/skeleton/TodoPanel.module.css'

afterEach(cleanup)

const t = (key: keyof typeof en, params?: Record<string, number>) => {
  const template = en[key]
  if (params === undefined) return template
  return template.replace(/\{(\w+)\}/g, (hit, name: string) =>
    String(params[name] ?? hit),
  )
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
  const mount = renderer.mount('conversation.effect.twins', container)
  await new Promise(resolve => setTimeout(resolve, 50))
  return mount
}

afterEach(async () => {
  await new Promise(resolve => setTimeout(resolve, 20))
  document.body.replaceChildren()
})

describe('EnterBehaviorRowEffect', () => {
  it('renders the row with the selector pill and chevron glyph', async () => {
    const onSelect = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, EnterBehaviorRowEffect, {
      behavior: 'queue',
      onSelect,
      t,
    })
    const row = container.querySelector(`div.${cssRow.row}`)
    expect(row).not.toBeNull()
    expect(row?.querySelector(`div.${cssRow.title}`)?.textContent).toBe(en['settings.enter.title'])
    expect(row?.querySelector(`div.${cssRow.desc}`)?.textContent).toBe(en['settings.enter.description'])
    const selector = row?.querySelector(`button.${cssRow.selector}`)
    expect(selector?.getAttribute('type')).toBe('button')
    expect(selector?.getAttribute('aria-haspopup')).toBe('menu')
    expect(selector?.getAttribute('aria-expanded')).toBe('false')
    expect(selector?.querySelector('svg[data-icon]')?.getAttribute('data-icon')).toContain('chevron-down')
    expect(container.querySelector('[role=menu]')).toBeNull()
    mount.dispose()
  })

  it('opens the inline menu on the pill and selects through the owner callback', async () => {
    const onSelect = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, EnterBehaviorRowEffect, {
      behavior: 'queue',
      onSelect,
      t,
    })
    const selector = container.querySelector(`button.${cssRow.selector}`)
    selector?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await new Promise(resolve => setTimeout(resolve, 50))
    const menu = container.querySelector('[role=menu]')
    expect(menu).not.toBeNull()
    const items = [...(menu?.querySelectorAll('[role=menuitem]') ?? [])]
    expect(items).toHaveLength(2)
    expect(items[0]?.getAttribute('aria-checked')).toBe('true')
    expect(items[1]?.getAttribute('aria-checked')).toBe('false')
    expect(items[1]?.textContent).toBe(en['settings.enter.steer'])
    items[1]?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(onSelect).toHaveBeenCalledWith('steer')
    expect(container.querySelector('[role=menu]')).toBeNull()
    mount.dispose()
  })

  it('closes the open menu on Escape without dispatching', async () => {
    const onSelect = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, EnterBehaviorRowEffect, {
      behavior: 'steer',
      onSelect,
      t,
    })
    container.querySelector(`button.${cssRow.selector}`)?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await new Promise(resolve => setTimeout(resolve, 50))
    const menu = container.querySelector('[role=menu]')
    expect(menu).not.toBeNull()
    menu?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(container.querySelector('[role=menu]')).toBeNull()
    expect(onSelect).not.toHaveBeenCalled()
    mount.dispose()
  })
})

describe('TodoPanelEffect', () => {
  const todos = [
    { content: 'Read the log', status: 'completed' },
    { content: 'Patch the runtime', status: 'in_progress' },
    { content: 'File the report', status: 'pending' },
  ] as const

  it('renders nothing without todos and the collapsed header with them', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const empty = await mountEffect(container, TodoPanelEffect, { todos: [], t })
    expect(container.querySelector(`section.${cssTodo.root}`)).toBeNull()
    empty.dispose()
    container.textContent = ''
    const mount = await mountEffect(container, TodoPanelEffect, { todos: [...todos], t })
    const section = container.querySelector(`section.${cssTodo.root}`)
    expect(section?.getAttribute('data-testid')).toBe('todo-panel')
    const header = section?.querySelector(`button.${cssTodo.header}`)
    expect(header?.getAttribute('aria-expanded')).toBe('false')
    expect(section?.querySelector(`ul.${cssTodo.list}`)).toBeNull()
    mount.dispose()
  })

  it('expands to the status list and marks the active item', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, TodoPanelEffect, { todos: [...todos], t })
    container.querySelector(`button.${cssTodo.header}`)?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await new Promise(resolve => setTimeout(resolve, 50))
    const items = [...(container.querySelectorAll(`li.${cssTodo.item}`) ?? [])]
    expect(items).toHaveLength(3)
    expect(items[0]?.getAttribute('data-status')).toBe('completed')
    expect(items[1]?.getAttribute('data-status')).toBe('in_progress')
    expect(items[1]?.querySelector(`svg.${cssDot.spinner}[data-state=ongoing]`)).not.toBeNull()
    expect(items[2]?.querySelector(`.${cssTodo.content}`)?.textContent).toBe('File the report')
    expect(items[1]?.querySelector(`span.${cssTodo.glyph}`)?.getAttribute('aria-label')).toBe(en['todo.status.inProgress'])
    mount.dispose()
  })

  it('collapses again after a second header toggle', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, TodoPanelEffect, { todos: [...todos], t })
    mount.send({ _tag: 'ToggleCollapsed' })
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(container.querySelector(`ul.${cssTodo.list}`)).not.toBeNull()
    expect(container.querySelector(`button.${cssTodo.header}`)?.getAttribute('aria-expanded')).toBe('true')
    mount.send({ _tag: 'ToggleCollapsed' })
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(container.querySelector(`ul.${cssTodo.list}`)).toBeNull()
    mount.dispose()
  })

  it('summarizes per-status counts with zero segments omitted', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const onlyDone = [
      { content: 'a', status: 'completed' },
      { content: 'b', status: 'completed' },
    ] as const
    const mount = await mountEffect(container, TodoPanelEffect, { todos: [...onlyDone], t })
    const progress = container.querySelector(`span.${cssTodo.progress}`)
    expect(progress?.textContent).toBe(
      [en['todo.progress.done'].replace('{done}', '2')].join('\u2002·\u2002'),
    )
    mount.dispose()
  })
})
