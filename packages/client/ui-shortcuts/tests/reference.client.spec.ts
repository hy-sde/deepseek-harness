// @vitest-environment jsdom
/** Searchable shortcut reference and its General Settings row, mounted as native components. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { makeTranslate, mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import type { ShortcutCatalogEntry, ShortcutCommandId, ShortcutFixedCatalogEntry } from '@deepseek-ai/dsh-client-shortcuts/client'
import { initialShortcutConfig, bindingIssue, normalizeBinding, presentBinding } from '@deepseek-ai/dsh-client-shortcuts/protocol'
import type { ShortcutConfigSnapshot, ShortcutSaveResult } from '@deepseek-ai/dsh-client-shortcuts/protocol'
import { ShortcutReference, ShortcutsRow } from '../src/client/Reference.ts'
import { createShortcutsStore } from '../src/client/store.ts'
import { en, zh } from '../src/client/locales.ts'
import { ShortcutRegistry } from '../../shortcuts/src/client/registry.ts'
import { apply as hostApply } from '../src/index.ts'
import { fixedCommands } from '../src/client/fixed.ts'

const describeBinding = (binding: Parameters<typeof normalizeBinding>[0]) => {
  const normalized = binding === null ? null : normalizeBinding(binding, 'macos')
  return { binding: normalized, keys: presentBinding(normalized, 'macos').keys,
    issue: normalized === null ? null : bindingIssue(normalized, 'web', 'macos'), conflicts: [] }
}

beforeEach(() => {
  vi.stubGlobal('CSS', { escape: (value: string) => value.replace(/[^a-zA-Z0-9_-]/g, character => `\\${character}`) })
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
})

const mounts: { dispose(): Promise<void> }[] = []
afterEach(async () => {
  for (const mount of mounts.splice(0)) await mount.dispose()
  vi.unstubAllGlobals()
})

/** The recovery action the unreadable-document alert names for the error and locale. */
function expectedRecovery(error: 'invalid' | 'future', dictionary: typeof en): string {
  if (error === 'future') return dictionary === en ? 'Upgrade Harness' : '升级 Harness'
  return dictionary === en ? 'Back up and repair' : '先备份并修复'
}

/** Elements the renderer gives each role the reference reports. */
const roleSelectors: Readonly<Record<string, string>> = {
  searchbox: 'input[type="search"]',
  listitem: 'li',
  heading: 'h2, h3',
  region: 'section',
  tooltip: '[role="tooltip"]',
  alert: '[role="alert"]',
  status: '[role="status"]',
  group: '[role="group"]',
}

const roleSelector = (role: string): string => roleSelectors[role] ?? `[role="${role}"], ${role}`

const normalize = (value: string | null): string => (value ?? '').replace(/\s+/g, ' ').trim()

/** Name assistive technology reads for an element: its label, its label reference, or its text. */
const accessibleName = (element: Element): string => {
  const label = element.getAttribute('aria-label')
  if (label !== null) return normalize(label)
  const labelledBy = element.getAttribute('aria-labelledby')
  if (labelledBy === null) return normalize(element.textContent)
  return normalize(labelledBy.split(/\s+/).map(id => document.getElementById(id)?.textContent ?? '').join(' '))
}

const queryRole = (root: ParentNode, role: string, name?: string): HTMLElement | undefined =>
  [...root.querySelectorAll<HTMLElement>(roleSelector(role))]
    .find(element => name === undefined || accessibleName(element) === name)

const queryAllRoles = (root: ParentNode, role: string, name?: string): HTMLElement[] =>
  [...root.querySelectorAll<HTMLElement>(roleSelector(role))]
    .filter(element => name === undefined || accessibleName(element) === name)

const getRole = (root: ParentNode, role: string, name?: string): HTMLElement => {
  const hit = queryRole(root, role, name)
  if (hit === undefined) throw new Error(`no ${role}${name === undefined ? '' : ` named ${name}`}`)
  return hit
}

/** The deepest element whose text is exactly `text`. */
const queryText = (root: ParentNode, text: string): Element | undefined => {
  const wanted = normalize(text)
  let shallow: Element | undefined
  for (const element of root.querySelectorAll('*')) {
    if (normalize(element.textContent) !== wanted) continue
    if (element.children.length === 0) return element
    shallow ??= element
  }
  return shallow
}

const getText = (root: ParentNode, text: string): Element => {
  const hit = queryText(root, text)
  if (hit === undefined) throw new Error(`no text ${text}`)
  return hit
}

const within = (root: ParentNode) => ({
  getRole: (role: string, name?: string): HTMLElement => getRole(root, role, name),
  queryRole: (role: string, name?: string): HTMLElement | undefined => queryRole(root, role, name),
  getText: (text: string): Element => getText(root, text),
  getAll: (role: string): HTMLElement[] => queryAllRoles(root, role),
})

const click = (element: Element): void => {
  // A browser never sends a click to a disabled control, and the delegated host
  // reads every dispatched click, so the test keeps that rule here.
  const control = element.closest('button, input, select, textarea')
  if (control !== null && (control as HTMLButtonElement).disabled) return
  element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
}
const pointerDown = (element: Element): void => {
  element.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }))
}
const pointerEnter = (element: Element): void => {
  element.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }))
}
const pointerLeave = (element: Element): void => {
  element.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }))
}
const keyDown = (element: Element, init: KeyboardEventInit): void => {
  element.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }))
}
const typeInto = (input: HTMLInputElement, value: string): void => {
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

it('ignores reset completion after the reference unmounts', async () => {
  const f = await referenceFixture()
  f.config.set({ ...f.config.getSnapshot(), document: {
    schemaVersion: 1, profiles: { 'web:macos': { 'settings.open': null } },
  } })
  await settle()
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof f.edit>>>()
  f.edit.mockReturnValueOnce(pending.promise)
  click(getRole(f.container, 'button', en['reset-all']))
  await settle()
  click(within(getRole(f.container, 'dialog', en['reset-title'])).getRole('button', en.reset))
  await settle()
  expect(f.edit).toHaveBeenCalledOnce()
  await f.mount.dispose()
  pending.resolve({ status: 'saved', snapshot: f.config.getSnapshot() })
  await pending.promise
  await settle()
  expect(queryRole(document.body, 'alert')).toBeUndefined()
})

it('keeps a reference open while a clear operation is pending', async () => {
  const f = await referenceFixture()
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof f.edit>>>()
  f.edit.mockReturnValueOnce(pending.promise)
  click(getRole(f.container, 'button', 'Edit shortcut for Open settings'))
  await settle()
  click(getRole(f.container, 'button', en.clear))
  click(getRole(f.container, 'button', en.close))
  click(getRole(f.container, 'dialog').previousElementSibling!)
  expect(getRole(f.container, 'group', 'Open settings')).toBeTruthy()
  expect(f.store.getSnapshot().open).toBe(true)
  pending.resolve({ status: 'saved', snapshot: f.config.getSnapshot() })
  await pending.promise
  await settle()
  expect(getRole(f.container, 'alert').textContent).toBe(en.saved)
})

it.each(['macos', 'windows'] as const)('shows the reference, filters labels and keys, and clears its query on close (%s)', async (platform) => {
  hostApply()
  const store = createShortcutsStore().create()
  const catalog = createSnapshotStore<readonly ShortcutCatalogEntry[]>([
    { id: 'shortcuts.open' as ShortcutCommandId, label: 'Open shortcuts', aliases: ['shortcuts'], binding: { code: 'Slash', modifiers: [platform === 'macos' ? 'meta' : 'control'] }, modified: false, conflicts: [], issue: null,
      keys: platform === 'macos' ? ['⌘', '/'] : ['Ctrl', '+', '/'], aria: platform === 'macos' ? 'Meta+/' : 'Control+/' },
    { id: 'settings.open' as ShortcutCommandId, label: 'Open settings', aliases: ['preferences'], binding: null, modified: false, conflicts: [], issue: null, keys: [], aria: undefined },
    { id: 'sidebar.left.toggle' as ShortcutCommandId, label: 'Toggle left sidebar', aliases: ['sidebar', 'toggle left sidebar'],
      binding: { code: 'KeyB', modifiers: [platform === 'macos' ? 'meta' : 'control'] }, modified: false, conflicts: [], issue: null,
      keys: platform === 'macos' ? ['⌘', 'B'] : ['Ctrl', '+', 'B'], aria: platform === 'macos' ? 'Meta+B' : 'Control+B' },
  ])
  const config = createSnapshotStore({ ...initialShortcutConfig(), status: 'ready' as const })
  const describe = (binding: Parameters<typeof normalizeBinding>[0]) => {
    const normalized = binding === null ? null : normalizeBinding(binding, platform)
    return { ...describeBinding(binding), keys: presentBinding(normalized, platform).keys }
  }
  const registry = new ShortcutRegistry('web', platform)
  for (const command of fixedCommands(makeTranslate(en))) registry.registerFixed(command)
  registry.registerFixed({ id: 'composer.alternate' as ShortcutCommandId, label: () => 'Alternate delivery',
    keys: describe({ code: 'Enter', modifiers: ['primary'] }).keys,
    bindings: [{ code: 'Enter', modifiers: ['primary'] }], group: 'input' })
  const props = { store, actions: store.actions, sources: { catalog, config, fixedCatalog: registry.fixedCatalog },
    runtime: 'web', platform, edit: async () => ({ status: 'saved' as const, snapshot: config.getSnapshot() }),
    recording: async () => {}, describeBinding: describe, t: makeTranslate(en) }
  const mount = await mountComponent(ShortcutReference as never, props as never)
  mounts.push(mount)
  const row = await mountComponent(ShortcutsRow as never, props as never)
  mounts.push(row)
  const container = mount.container
  expect(queryRole(container, 'dialog')).toBeUndefined()
  const opener = getRole(row.container, 'button', en.view)
  opener.focus()
  click(opener)
  await settle()
  expect(opener.getAttribute('aria-keyshortcuts')).toBe(platform === 'macos' ? 'Meta+/' : 'Control+/')
  const search = getRole(container, 'searchbox') as HTMLInputElement
  expect(document.activeElement).toBe(search)
  expect(getText(container, 'No shortcut')).toBeTruthy()
  typeInto(search, 'preferences')
  await settle()
  expect(queryAllRoles(container, 'listitem')).toHaveLength(1)
  typeInto(search, platform === 'macos' ? 'cmd+/' : 'control+/')
  await settle()
  expect(queryAllRoles(container, 'listitem')).toHaveLength(1)
  for (const query of ['sidebar', ' sDBr ', 'toggle left', platform === 'macos' ? '⌘B' : 'CtrlB', platform === 'macos' ? 'Cmd+B' : 'Control+B']) {
    typeInto(search, query)
    await settle()
    expect(queryAllRoles(container, 'listitem').map(item => item.textContent)).toEqual(['Toggle left sidebar' + (platform === 'macos' ? '⌘B' : 'Ctrl+B')])
  }
  typeInto(search, 's')
  await settle()
  expect(queryAllRoles(container, 'button').filter(button => (button.getAttribute('aria-label') ?? '').startsWith('Edit shortcut for'))
    .map(button => button.getAttribute('aria-label')))
    .toEqual(['Edit shortcut for Open shortcuts', 'Edit shortcut for Toggle left sidebar', 'Edit shortcut for Open settings'])
  typeInto(search, platform === 'macos' ? '⌘ Enter' : 'Ctrl + Enter')
  await settle()
  expect(queryAllRoles(container, 'listitem')).toHaveLength(1)
  expect(getText(container, 'Alternate delivery')).toBeTruthy()
  for (const query of ['abc', 'sendEnter', 'not a command']) {
    typeInto(search, query)
    await settle()
    expect(queryAllRoles(container, 'listitem')).toHaveLength(0)
    expect(getRole(container, 'status').textContent).toBe('No matching shortcuts')
  }
  store.actions.open()
  await settle()
  expect(queryAllRoles(container, 'dialog')).toHaveLength(1)
  keyDown(search, { key: 'Escape' })
  await settle()
  expect(store.getSnapshot().query).toBe('')
  expect(document.activeElement).toBe(opener)
  const hint = getRole(row.container, 'button', en.view)
  pointerEnter(hint)
  await settle()
  expect(getRole(row.container, 'tooltip').getAttribute('aria-label')).toBe(`${en['global-hint']} ${platform === 'macos' ? '⌘ /' : 'Ctrl + /'}`)
  catalog.set(catalog.getSnapshot().map(row => row.id === 'shortcuts.open'
    ? { ...row, binding: null, keys: [], aria: undefined } : row))
  await settle()
  expect(queryRole(row.container, 'tooltip')).toBeUndefined()
  const rekeyed = getRole(row.container, 'button', en.view)
  pointerLeave(rekeyed); pointerEnter(rekeyed)
  await settle()
  expect(queryRole(row.container, 'tooltip')).toBeUndefined()
  catalog.set([])
  await settle()
  expect(getRole(row.container, 'button', en.view).hasAttribute('aria-keyshortcuts')).toBe(false)
  expect(makeTranslate(zh)('title')).toBe('快捷键')
})

it('saves individual edits and disables changes when configuration cannot be read', async () => {
  vi.useFakeTimers()
  try {
    const store = createShortcutsStore().create()
    const catalog = createSnapshotStore<readonly ShortcutCatalogEntry[]>([
      { id: 'shortcuts.open' as ShortcutCommandId, label: 'Open shortcuts', aliases: [], binding: null, modified: true,
        conflicts: ['other.action' as ShortcutCommandId], issue: null, keys: [], aria: undefined },
      { id: 'settings.open' as ShortcutCommandId, label: 'Open settings', aliases: [], binding: null, modified: true,
        conflicts: [], issue: 'reserved', keys: [], aria: undefined },
    ])
    const config = createSnapshotStore<ShortcutConfigSnapshot>(initialShortcutConfig())
    const edit = vi.fn(async (): Promise<ShortcutSaveResult> => ({ status: 'saved', snapshot: config.getSnapshot() }))
    const props = { store, actions: store.actions, sources: { catalog, config, fixedCatalog: createSnapshotStore([]) },
      runtime: 'web', platform: 'macos', edit, recording: async () => {},
      describeBinding, t: makeTranslate(en) }
    store.actions.open()
    const mount = await mountComponent(ShortcutReference as never, props as never)
    mounts.push(mount)
    const container = mount.container
    expect(getRole(container, 'button', en['reset-all']).hasAttribute('disabled')).toBe(true)
    expect(queryText(container, 'Unavailable')).toBeUndefined()
    expect(getRole(container, 'button', 'Edit shortcut for Open shortcuts').hasAttribute('disabled')).toBe(true)
    config.set({ ...config.getSnapshot(), status: 'ready' })
    await settle()
    click(getRole(container, 'button', 'Edit shortcut for Open shortcuts'))
    await settle()
    expect(queryAllRoles(container, 'dialog')).toHaveLength(1)
    expect(getRole(container, 'group', 'Open shortcuts')).toBeTruthy()
    expect(queryRole(container, 'button', en.clear)).toBeUndefined()
    click(getRole(container, 'button', en.reset))
    await settle()
    expect(getText(container, en.saved)).toBeTruthy()
    expect(queryAllRoles(container, 'dialog')).toHaveLength(1)
    // The saved toast holds the alert slot until its hold time ends.
    for (let step = 0; step < 8; step++) {
      vi.advanceTimersByTime(1000)
      await settle()
    }
    expect(queryRole(container, 'alert')).toBeUndefined()
    config.set({ ...config.getSnapshot(), status: 'unreadable', error: null })
    await settle()
    expect(getRole(container, 'alert').textContent).toContain('this site’s localStorage entry dsh.keybindings.v1')
    expect(getRole(container, 'alert').textContent).toContain('Check access permissions, then reload the page.')
    expect(getRole(container, 'alert').textContent).toContain(en['using-defaults'])
    config.set({ ...config.getSnapshot(), error: 'future', usingDefaults: false })
    await settle()
    expect(getRole(container, 'alert').textContent).toContain('Upgrade Harness and try again.')
    expect(getRole(container, 'alert').textContent).toContain(en['using-accepted'])
    expect(getRole(container, 'dialog').contains(getRole(container, 'alert'))).toBe(false)
    expect(getRole(container, 'button', en['reset-all']).hasAttribute('disabled')).toBe(true)
    expect(getRole(container, 'button', 'Edit shortcut for Open shortcuts').hasAttribute('disabled')).toBe(true)
  } finally { vi.useRealTimers() }
})

interface ReferenceFixtureOptions {
  runtime?: 'web' | 'desktop'
  dictionary?: typeof en
}

/** Mount the reference over one command that has a binding, plus empty fixed rows. */
async function referenceFixture({ runtime = 'web', dictionary = en }: ReferenceFixtureOptions = {}) {
  const store = createShortcutsStore().create()
  const catalog = createSnapshotStore<readonly ShortcutCatalogEntry[]>([
    { id: 'settings.open' as ShortcutCommandId, label: 'Open settings', aliases: [],
      binding: { code: 'Comma', modifiers: ['shift', 'meta'] }, modified: false,
      conflicts: [], issue: null, keys: ['⇧', '⌘', ','], aria: 'Shift+Meta+,' },
  ])
  const config = createSnapshotStore<ShortcutConfigSnapshot>({ ...initialShortcutConfig(), status: 'ready' })
  const fixedCatalog = createSnapshotStore<readonly ShortcutFixedCatalogEntry[]>([])
  const edit = vi.fn(async (): Promise<ShortcutSaveResult> => ({ status: 'saved', snapshot: config.getSnapshot() }))
  store.actions.open()
  const props = { store, actions: store.actions, sources: { catalog, config, fixedCatalog },
    runtime, platform: 'macos', edit, recording: async () => {}, describeBinding, t: makeTranslate(dictionary) }
  const mount = await mountComponent(ShortcutReference as never, props as never)
  mounts.push(mount)
  await settle()
  return { store, catalog, fixedCatalog, config, edit, mount, container: mount.container }
}

it('keeps core actions in product order across registration, remount and label changes', async () => {
  const f = await referenceFixture({ runtime: 'desktop' })
  const template = f.catalog.getSnapshot()[0]!
  const core = [
    ['shortcuts.open', 'Keyboard shortcuts'], ['session.new', 'New session'],
    ['sidebar.left.toggle', 'Toggle left sidebar'], ['session.search', 'Search sessions'],
    ['workspace.add', 'Add workspace'], ['session.rename', 'Rename session'],
    ['session.fork', 'Fork session'], ['session.archive', 'Archive session'],
    ['settings.open', 'Open settings'], ['workspace.openLocal', 'Open workspace locally'],
    ['sidebar.right.toggle', 'Toggle right sidebar'], ['workspace.files', 'Workspace files'],
    ['browser.new', 'Browser'], ['terminal.new', 'New terminal'], ['pane.split', 'Split pane'],
    ['pane.fullscreen.toggle', 'Toggle fullscreen'], ['page.refresh', 'Refresh page'], ['page.close', 'Close page'],
  ] as const
  const commands = core.map(([id, label]) => ({ ...template, id: id as ShortcutCommandId, label }))
  const extensions = ([['extension.alpha', 'Zulu extension'], ['extension.zulu', 'Alpha extension']] as const).map(([id, label]) => ({
    ...template, id: id as ShortcutCommandId, label,
  }))
  const stop: ShortcutFixedCatalogEntry = { id: 'response.stop' as ShortcutCommandId, label: 'Stop reply',
    keys: ['Esc', 'Esc'], bindings: [{ code: 'Escape', modifiers: [] }], group: 'input' }
  const fixed: ShortcutFixedCatalogEntry[] = [
    { ...stop, id: 'fixed.send' as ShortcutCommandId, label: 'Send', keys: ['Enter'], bindings: [{ code: 'Enter', modifiers: [] }], group: 'input' },
    { ...stop, id: 'fixed.newline' as ShortcutCommandId, label: 'Newline', keys: ['Shift', 'Enter'], bindings: [{ code: 'Enter', modifiers: ['shift'] }], group: 'input' },
    { ...stop, id: 'fixed.select' as ShortcutCommandId, label: 'Select', keys: ['Enter'], bindings: [{ code: 'Enter', modifiers: [] }], group: 'menus' },
    { ...stop, id: 'fixed.dismiss' as ShortcutCommandId, label: 'Dismiss', group: 'menus' },
    { ...stop, id: 'approval.accept' as ShortcutCommandId, label: 'Approve', keys: ['Enter'], bindings: [{ code: 'Enter', modifiers: [] }], group: 'approval' },
    { ...stop, id: 'fontSize.increase' as ShortcutCommandId, label: 'Increase font size', keys: ['⌘', '='], bindings: [{ code: 'Equal', modifiers: ['meta'] }], group: 'application' },
    { ...stop, id: 'fontSize.decrease' as ShortcutCommandId, label: 'Decrease font size', keys: ['⌘', '-'], bindings: [{ code: 'Minus', modifiers: ['meta'] }], group: 'application' },
    stop,
  ]
  const labels = (group: string) => within(getRole(f.container, 'region', group)).getAll('listitem')
    .map(row => row.querySelector(':scope > span')?.textContent)
  const expected = [...core.flatMap(([id, label]) => id === 'settings.open'
    ? [label, 'Increase font size', 'Decrease font size'] : [label]), 'Zulu extension', 'Alpha extension']
  for (const reversed of [true, false]) {
    f.catalog.set(reversed ? [...extensions, ...commands].reverse() : [...extensions, ...commands])
    f.fixedCatalog.set(reversed ? [...fixed].reverse() : fixed)
    await settle()
    expect(labels(en.application)).toEqual(expected)
    expect(labels(en.input)).toEqual(['Newline', 'Send', 'Stop reply'])
    expect(labels(en.menus)).toEqual(['Dismiss', 'Select'])
    expect(labels(en.approval)).toEqual(['Approve'])
  }
  const stopRow = getText(f.container, 'Stop reply').closest('li')!
  expect(within(stopRow).queryRole('button')).toBeUndefined()
  click(stopRow)
  await settle()
  expect(queryRole(f.container, 'button', 'Edit shortcut for Stop reply')).toBeUndefined()
  expect(queryRole(f.container, 'group', 'Stop reply')).toBeUndefined()
  f.catalog.set(extensions)
  f.fixedCatalog.set(fixed.filter(row => row.id !== stop.id))
  await settle()
  expect(labels(en.application)).toEqual(['Increase font size', 'Decrease font size', 'Zulu extension', 'Alpha extension'])
  f.catalog.set([...extensions, ...[...commands].reverse()])
  f.fixedCatalog.set(fixed)
  await settle()
  expect(labels(en.application)).toEqual(expected)
  f.catalog.set([...commands, ...extensions].map(row => ({ ...row, label: `操作：${row.label}` })))
  f.fixedCatalog.set(fixed.map(row => ({ ...row, label: `操作：${row.label}` })))
  f.store.actions.search('操作')
  await settle()
  expect(labels(en.application)).toEqual(expected.map(label => `操作：${label}`))
  expect(labels(en.input)).toEqual(['操作：Newline', '操作：Send', '操作：Stop reply'])
})

it('keeps product order for tied searches while prioritizing stronger matches', async () => {
  const f = await referenceFixture()
  const template = f.catalog.getSnapshot()[0]!
  const first = { ...template, id: 'shortcuts.open' as ShortcutCommandId, label: 'Zulu', aliases: ['action', 's-e-a-r-c-h'] }
  const second = { ...template, id: 'session.new' as ShortcutCommandId, label: 'Alpha', aliases: ['action', 's-e-a-r-c-h'] }
  const extension = { ...template, id: 'extension.alpha' as ShortcutCommandId, label: 'Extension', aliases: ['action', 'search'] }
  const labels = () => queryAllRoles(f.container, 'button')
    .map(button => button.getAttribute('aria-label') ?? '')
    .filter(name => name.startsWith('Edit shortcut for '))
    .map(name => name.replace('Edit shortcut for ', ''))
  f.catalog.set([extension, second, first])
  f.store.actions.search('action')
  await settle()
  expect(labels()).toEqual(['Zulu', 'Alpha', 'Extension'])
  f.store.actions.search('search')
  await settle()
  expect(labels()).toEqual(['Extension', 'Zulu', 'Alpha'])
  f.store.actions.search('')
  await settle()
  expect(labels()).toEqual(['Zulu', 'Alpha', 'Extension'])
})

it.each((['web', 'desktop'] as const).flatMap(runtime => (['invalid', 'future'] as const)
  .flatMap(error => [{ runtime, error, dictionary: en }, { runtime, error, dictionary: zh }])))
('identifies the $runtime document and preserves $error data in the selected locale', async ({ runtime, error, dictionary }) => {
  const f = await referenceFixture({ runtime, dictionary })
  f.config.set({ ...f.config.getSnapshot(), status: 'unreadable', error, usingDefaults: false,
    document: { schemaVersion: 1, profiles: { [`${runtime}:macos`]: { 'settings.open': null } } } })
  await settle()
  const text = getRole(f.container, 'alert').textContent
  expect(text).toContain(runtime === 'web' ? 'dsh.keybindings.v1' : 'userData/keybindings.json')
  expect(text).toContain(expectedRecovery(error, dictionary))
  expect(text).toContain(dictionary['using-accepted'])
  const reset = getRole(f.container, 'button', dictionary['reset-all'])
  expect(reset.hasAttribute('disabled')).toBe(true)
  click(reset)
  await settle()
  expect(queryRole(f.container, 'dialog', dictionary['reset-title'])).toBeUndefined()
  expect(f.edit).not.toHaveBeenCalled()
})

it('shows mounted fixed actions as searchable read-only rows and follows their label and lifetime', async () => {
  const f = await referenceFixture()
  const send = { id: 'fixed.send' as ShortcutCommandId, label: 'Send from catalog', keys: ['Enter'], bindings: [{ code: 'Enter', modifiers: [] }], group: 'input' as const }
  const stop = { id: 'response.stop' as ShortcutCommandId, label: 'Stop reply', keys: ['Esc', 'Esc'], bindings: [{ code: 'Escape', modifiers: [] }], group: 'application' as const }
  const approve = { id: 'approval.accept' as ShortcutCommandId, label: 'Approve', keys: ['Enter'], bindings: [{ code: 'Enter', modifiers: [] }], group: 'approval' as const }
  expect(queryText(f.container, send.label)).toBeUndefined()
  f.fixedCatalog.set([send, stop, approve])
  await settle()
  expect(within(getText(f.container, send.label).closest('li')!).queryRole('button')).toBeUndefined()
  expect(getRole(f.container, 'region', 'Approval area').textContent).toContain('Approve')
  expect(within(getText(f.container, stop.label).closest('li')!).queryRole('button')).toBeUndefined()
  expect(queryRole(f.container, 'button', 'Edit shortcut for Stop reply')).toBeUndefined()
  f.store.actions.search('response.stop')
  await settle()
  expect(queryAllRoles(f.container, 'listitem')).toHaveLength(1)
  f.fixedCatalog.set([{ ...stop, label: '停止回复' }])
  await settle()
  expect(queryText(f.container, 'Stop reply')).toBeUndefined()
  expect(getText(f.container, '停止回复')).toBeTruthy()
  f.fixedCatalog.set([])
  await settle()
  expect(queryAllRoles(f.container, 'listitem')).toHaveLength(0)
})

it('keeps command labels free of tooltips while retaining binding edits', async () => {
  const f = await referenceFixture()
  const label = getText(f.container, 'Open settings')
  expect(label.textContent).toBe('Open settings')
  expect(queryText(f.container, 'Unavailable')).toBeUndefined()
  pointerEnter(label)
  await settle()
  expect(queryRole(f.container, 'tooltip')).toBeUndefined()
  pointerLeave(label)
  label.dispatchEvent(new Event('focus'))
  await settle()
  expect(queryRole(f.container, 'tooltip')).toBeUndefined()
  expect(label.hasAttribute('tabindex')).toBe(false)
  expect(getRole(f.container, 'button', 'Edit shortcut for Open settings').hasAttribute('disabled')).toBe(false)
})

it.each(['conflict', 'reserved'] as const)('omits status labels for a %s binding', async (failure) => {
  const f = await referenceFixture()
  f.catalog.set(f.catalog.getSnapshot().map(row => ({ ...row,
    conflicts: failure === 'conflict' ? ['pane.split' as ShortcutCommandId] : [],
    issue: failure === 'reserved' ? 'reserved' : null,
  })))
  await settle()
  expect(queryText(f.container, 'Unavailable')).toBeUndefined()
  expect(getRole(f.container, 'button', 'Edit shortcut for Open settings').hasAttribute('disabled')).toBe(false)
})

it('removes from the inline editor and replaces failure feedback with a fresh system success toast', async () => {
  vi.useFakeTimers()
  try {
    const f = await referenceFixture()
    f.edit.mockResolvedValueOnce({ status: 'write-failed', snapshot: f.config.getSnapshot() })
    click(getRole(f.container, 'button', 'Edit shortcut for Open settings'))
    await settle()
    const remove = getRole(f.container, 'button', en.clear)
    remove.click()
    await settle()
    expect(getRole(f.container, 'alert').textContent).toBe(en['write-failed'])
    expect(getRole(f.container, 'dialog').contains(getRole(f.container, 'alert'))).toBe(false)
    vi.advanceTimersByTime(2000)
    await settle()
    remove.click()
    await settle()
    expect(f.edit).toHaveBeenLastCalledWith({ type: 'set', id: 'settings.open', binding: null }, f.config.getSnapshot().revision)
    expect(getRole(f.container, 'alert').textContent).toBe(en.saved)
    vi.advanceTimersByTime(2000)
    await settle()
    expect(getRole(f.container, 'alert').textContent).toBe(en.saved)
    vi.advanceTimersByTime(2000)
    await settle()
    expect(queryRole(f.container, 'alert')).toBeUndefined()
  } finally { vi.useRealTimers() }
})

it('opens the recorder from the application row and retains the editor when restoring defaults fails', async () => {
  const f = await referenceFixture()
  f.edit.mockResolvedValueOnce({ status: 'write-failed', snapshot: f.config.getSnapshot() })
  click(getRole(f.container, 'button', 'Edit shortcut for Open settings'))
  await settle()
  getRole(f.container, 'button', en.reset).click()
  await settle()
  expect(f.edit).toHaveBeenLastCalledWith({ type: 'reset', id: 'settings.open' }, f.config.getSnapshot().revision)
  expect(getRole(f.container, 'alert').textContent).toBe(en['write-failed'])
  expect(getRole(f.container, 'group', 'Open settings')).toBeTruthy()
})

it('coalesces repeated recording errors without extending the toast and immediately shows changed feedback', async () => {
  vi.useFakeTimers()
  try {
    const f = await referenceFixture()
    click(getRole(f.container, 'button', 'Edit shortcut for Open settings'))
    await settle()
    const recorder = getRole(f.container, 'button', en.record)
    recorder.focus()
    const press = (key: string, code: string, modifiers: KeyboardEventInit = {}): void => {
      keyDown(recorder, { key, code, ...modifiers })
      recorder.dispatchEvent(new KeyboardEvent('keyup', { key, code, bubbles: true, ...modifiers }))
    }
    press('z', 'KeyZ')
    await settle()
    const firstError = getRole(f.container, 'alert')
    expect(firstError.textContent).toBe(en['modifier-required'])
    for (const key of 'hongwen') {
      vi.advanceTimersByTime(500)
      press(key, `Key${key.toUpperCase()}`)
      await settle()
      expect(getRole(f.container, 'alert')).toBe(firstError)
      expect(recorder.getAttribute('aria-invalid')).toBe('true')
    }
    vi.advanceTimersByTime(500)
    await settle()
    expect(queryRole(f.container, 'alert')).toBeUndefined()
    expect(f.edit).not.toHaveBeenCalled()
    press('i', 'KeyI')
    await settle()
    const nextError = getRole(f.container, 'alert')
    expect(nextError.textContent).toBe(en['modifier-required'])
    expect(nextError).not.toBe(firstError)
    press('r', 'KeyR', { metaKey: true })
    await settle()
    expect(getRole(f.container, 'alert').textContent).toBe(en['unsupported-browser'])
    press('.', 'Period', { metaKey: true, shiftKey: true })
    await settle()
    expect(getRole(f.container, 'alert').textContent).toBe(en.saved)
    expect(f.edit).toHaveBeenCalledOnce()
    expect(queryRole(f.container, 'group')).toBeUndefined()
    expect(document.activeElement).toBe(getRole(f.container, 'dialog'))
  } finally { vi.useRealTimers() }
})

it('keeps failed edits open and returns cancelled edits to the dialog', async () => {
  const f = await referenceFixture()
  click(getRole(f.container, 'button', 'Edit shortcut for Open settings'))
  await settle()
  const recorder = getRole(f.container, 'button', en.record)
  recorder.focus()
  keyDown(recorder, { key: 'r', code: 'KeyR', metaKey: true })
  recorder.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyR', bubbles: true }))
  await settle()
  expect(getRole(f.container, 'alert').textContent).toBe(en['unsupported-browser'])
  expect(recorder.getAttribute('aria-invalid')).toBe('true')
  click(getRole(f.container, 'button', en.close))
  await settle()
  expect(queryRole(f.container, 'group')).toBeUndefined()
  expect(getRole(f.container, 'dialog')).toBeTruthy()
  expect(document.activeElement).toBe(getRole(f.container, 'dialog'))
})

it('blocks reference dismissal during a removal and ignores its completion after unmount', async () => {
  const f = await referenceFixture()
  const reply = Promise.withResolvers<Awaited<ReturnType<typeof f.edit>>>()
  f.edit.mockReturnValueOnce(reply.promise)
  click(getRole(f.container, 'button', 'Edit shortcut for Open settings'))
  await settle()
  click(getRole(f.container, 'button', en.clear))
  keyDown(getRole(f.container, 'dialog'), { key: 'Escape' })
  await settle()
  expect(f.store.getSnapshot().open).toBe(true)
  await f.mount.dispose()
  reply.resolve({ status: 'saved', snapshot: f.config.getSnapshot() })
  await reply.promise
  await settle()
  expect(queryRole(document.body, 'alert')).toBeUndefined()
})

it('counts current-profile overrides even when hidden by search or an unloaded command, and cancels without saving', async () => {
  const f = await referenceFixture()
  const restore = getRole(f.container, 'button', en['reset-all'])
  expect(restore.hasAttribute('disabled')).toBe(true)
  f.config.set({ ...f.config.getSnapshot(), document: { schemaVersion: 2, profiles: {
    'desktop:macos': { 'settings.open': null },
  } } })
  await settle()
  expect(restore.hasAttribute('disabled')).toBe(true)
  f.config.set({ ...f.config.getSnapshot(), document: { schemaVersion: 2, profiles: {
    'web:macos': { 'settings.open': null, 'unloaded.command': { code: 'KeyI', modifiers: ['meta', 'alt'] } },
    'web:windows': { 'settings.open': null },
  } } })
  f.store.actions.search('no matching command')
  await settle()
  expect(getText(f.container, '2 customized')).toBeTruthy()
  expect(queryAllRoles(f.container, 'listitem')).toHaveLength(0)
  restore.focus()
  click(restore)
  await settle()
  const confirmation = getRole(f.container, 'dialog', en['reset-title'])
  expect(confirmation.textContent).toContain(en['reset-description'])
  const cancel = within(confirmation).getRole('button', en.cancel)
  await vi.waitFor(() => { expect(document.activeElement).toBe(cancel) })
  f.store.actions.open()
  await settle()
  expect(document.activeElement).toBe(cancel)
  click(cancel)
  await settle()
  expect(queryRole(f.container, 'dialog', en['reset-title'])).toBeUndefined()
  expect(document.activeElement).toBe(restore)
  expect(f.edit).not.toHaveBeenCalled()
  click(restore)
  await settle()
  keyDown(document.activeElement!, { key: 'Escape' })
  await settle()
  expect(queryAllRoles(f.container, 'dialog')).toHaveLength(1)
  expect(f.store.getSnapshot().open).toBe(true)
})

it('restores focus to Reset All when clicking it does not move focus out of the recorder', async () => {
  const f = await referenceFixture()
  f.config.set({ ...f.config.getSnapshot(), document: { schemaVersion: 1, profiles: {
    'web:macos': { 'settings.open': null },
  } } })
  await settle()
  click(getRole(f.container, 'button', 'Edit shortcut for Open settings'))
  await settle()
  const recorder = getRole(f.container, 'button', en.record)
  recorder.focus()
  const restore = getRole(f.container, 'button', en['reset-all'])
  // Safari mouse clicks do not focus buttons; the dispatch keeps the recorder focused until the handler runs.
  click(restore)
  await settle()
  expect(recorder.isConnected).toBe(false)
  const confirmation = getRole(f.container, 'dialog', en['reset-title'])
  const cancel = within(confirmation).getRole('button', en.cancel)
  await vi.waitFor(() => { expect(document.activeElement).toBe(cancel) })
  click(cancel)
  await settle()
  expect(document.activeElement).toBe(getRole(f.container, 'button', en['reset-all']))
  expect(f.edit).not.toHaveBeenCalled()
})

it('restores defaults after confirmation and retains accepted configuration when the write fails', async () => {
  const f = await referenceFixture()
  f.config.set({ ...f.config.getSnapshot(), document: { schemaVersion: 1, profiles: {
    'web:macos': { 'settings.open': null },
  } } })
  await settle()
  const original = f.config.getSnapshot()
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof f.edit>>>()
  f.edit.mockReturnValueOnce(pending.promise)
  const restore = getRole(f.container, 'button', en['reset-all'])
  restore.focus()
  click(restore)
  await settle()
  const confirmation = getRole(f.container, 'dialog', en['reset-title'])
  const confirm = within(confirmation).getRole('button', en.reset)
  click(confirm)
  await settle()
  expect(f.edit).toHaveBeenCalledWith({ type: 'reset-all' }, original.revision)
  expect(confirm.hasAttribute('disabled')).toBe(true)
  expect(within(confirmation).getRole('button', en.cancel).hasAttribute('disabled')).toBe(true)
  keyDown(confirmation, { key: 'Escape' })
  await settle()
  expect(getRole(f.container, 'dialog', en['reset-title'])).toBeTruthy()
  pending.resolve({ status: 'write-failed', snapshot: original })
  await pending.promise
  await settle()
  expect(getRole(f.container, 'alert').textContent).toBe(en['reset-failed'])
  expect(f.config.getSnapshot()).toBe(original)
  expect(getText(f.container, '1 customized')).toBeTruthy()
  f.edit.mockImplementationOnce(async () => {
    const snapshot = { ...original, document: { schemaVersion: 1 as const, profiles: {} } }
    f.config.set(snapshot)
    return { status: 'saved', snapshot }
  })
  confirm.click()
  await settle()
  expect(queryRole(f.container, 'dialog', en['reset-title'])).toBeUndefined()
  expect(getRole(f.container, 'alert').textContent).toBe(en['reset-saved'])
  expect(queryText(f.container, '0 customized')).toBeUndefined()
  expect(restore.hasAttribute('disabled')).toBe(true)
  expect(document.activeElement).toBe(getRole(f.container, 'searchbox'))
})

it('requires a new confirmation when another window changes the configuration', async () => {
  const f = await referenceFixture()
  f.config.set({ ...f.config.getSnapshot(), document: { schemaVersion: 1, profiles: {
    'web:macos': { 'settings.open': null },
  } } })
  await settle()
  const original = f.config.getSnapshot()
  click(getRole(f.container, 'button', en['reset-all']))
  await settle()
  const updated = { ...original, revision: initialShortcutConfig().revision }
  f.config.set(updated)
  await settle()
  f.edit.mockResolvedValueOnce({ status: 'stale', snapshot: updated })
  within(getRole(f.container, 'dialog', en['reset-title'])).getRole('button', en.reset).click()
  await settle()
  expect(f.edit).toHaveBeenCalledWith({ type: 'reset-all' }, original.revision)
  expect(f.edit).toHaveBeenCalledOnce()
  expect(queryRole(f.container, 'dialog', en['reset-title'])).toBeUndefined()
  expect(getRole(f.container, 'alert').textContent).toBe(en.stale)
  click(getRole(f.container, 'button', en['reset-all']))
  await settle()
  within(getRole(f.container, 'dialog', en['reset-title'])).getRole('button', en.reset).click()
  await settle()
  expect(f.edit).toHaveBeenLastCalledWith({ type: 'reset-all' }, updated.revision)
})

it('keeps an active recorder focused when another window resets the profile', async () => {
  const f = await referenceFixture()
  f.config.set({ ...f.config.getSnapshot(), document: { schemaVersion: 1, profiles: {
    'web:macos': { 'settings.open': null },
  } } })
  await settle()
  click(getRole(f.container, 'button', 'Edit shortcut for Open settings'))
  await settle()
  const recorder = getRole(f.container, 'button', en.record)
  recorder.focus()
  f.config.set({ ...initialShortcutConfig(), status: 'ready' })
  await settle()
  expect(document.activeElement).toBe(recorder)
  expect(getRole(f.container, 'group', 'Open settings')).toBeTruthy()
})

it('clears a search and returns focus to the search field', async () => {
  const f = await referenceFixture()
  const search = getRole(f.container, 'searchbox') as HTMLInputElement
  typeInto(search, 'absent')
  await settle()
  expect(queryAllRoles(f.container, 'listitem')).toHaveLength(0)
  click(getRole(f.container, 'button', en['clear-search']))
  await settle()
  expect(queryAllRoles(f.container, 'listitem')).toHaveLength(1)
  expect(document.activeElement).toBe(search)
  expect(queryRole(f.container, 'button', en['clear-search'])).toBeUndefined()
})

it('closes the editor and drops a pending recording when blank space is clicked', async () => {
  const f = await referenceFixture()
  click(getRole(f.container, 'button', 'Edit shortcut for Open settings'))
  await settle()
  const recorder = getRole(f.container, 'button', en.record)
  expect(document.activeElement).toBe(recorder)
  keyDown(recorder, { key: 'Shift', code: 'ShiftLeft', shiftKey: true })
  pointerDown(getRole(f.container, 'heading', en.title))
  await settle()
  expect(document.activeElement).toBe(getRole(f.container, 'dialog'))
  document.activeElement!.dispatchEvent(new KeyboardEvent('keyup', { key: 'Shift', code: 'ShiftLeft', bubbles: true }))
  await settle()
  expect(f.edit).not.toHaveBeenCalled()
  expect(queryRole(f.container, 'group', 'Open settings')).toBeUndefined()
  click(getRole(f.container, 'button', 'Edit shortcut for Open settings'))
  await settle()
  const reopened = getRole(f.container, 'button', en.record)
  keyDown(reopened, { key: '.', code: 'Period', metaKey: true, shiftKey: true })
  reopened.dispatchEvent(new KeyboardEvent('keyup', { key: '.', code: 'Period', bubbles: true }))
  await settle()
  expect(f.edit).toHaveBeenCalledOnce()
})

it('preserves a failed draft when its status text is clicked, then retries after reviewing an external change', async () => {
  const f = await referenceFixture()
  pointerDown(getRole(f.container, 'heading', en.title))
  expect(f.store.getSnapshot().open).toBe(true)
  click(getRole(f.container, 'button', 'Edit shortcut for Open settings'))
  await settle()
  f.edit.mockResolvedValueOnce({ status: 'write-failed', snapshot: f.config.getSnapshot() })
  const recorder = getRole(f.container, 'button', en.record)
  pointerDown(recorder)
  keyDown(recorder, { key: '.', code: 'Period', metaKey: true, shiftKey: true })
  recorder.dispatchEvent(new KeyboardEvent('keyup', { key: '.', code: 'Period', bubbles: true }))
  await settle()
  const editor = getRole(f.container, 'group', 'Open settings')
  pointerDown(within(editor).getText(en['write-failed']))
  await settle()
  expect(within(editor).getRole('button', en['retry-save'])).toBeTruthy()
  f.config.set({ ...f.config.getSnapshot(), revision: initialShortcutConfig().revision })
  await settle()
  pointerDown(within(editor).getText(en.stale))
  await settle()
  click(within(editor).getRole('button', en.review))
  await settle()
  within(editor).getRole('button', en['retry-save']).click()
  await settle()
  expect(f.edit).toHaveBeenLastCalledWith({ type: 'set', id: 'settings.open', binding: { code: 'Period', modifiers: ['shift', 'meta'] } }, f.config.getSnapshot().revision)
  expect(queryRole(f.container, 'group', 'Open settings')).toBeUndefined()
})
