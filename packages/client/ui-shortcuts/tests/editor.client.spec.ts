// @vitest-environment jsdom
/** Inline shortcut recording, review, and save feedback, mounted as a native component. */
import { afterEach, expect, it, vi } from 'vitest'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import type { View } from '@effect/ui'
import { makeTranslate, mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { ShortcutRegistry } from '../../shortcuts/src/client/registry.ts'
import { bindingIssue, initialShortcutConfig, normalizeBinding, overlappingBindings, presentBinding, ShortcutPersistence } from '@deepseek-ai/dsh-client-shortcuts/protocol'
import type { ShortcutCommandId, ShortcutSaveResult } from '@deepseek-ai/dsh-client-shortcuts/protocol'
import { ShortcutEditor, type ShortcutEditorProps } from '../src/client/Editor.ts'
import type {} from '../src/client/index.ts'
import { en } from '../src/client/locales.ts'
import { fixedCommands } from '../src/client/fixed.ts'

/** What the editor reports to the reference that owns it. */
interface EditorReport {
  close(): void
  saved(): void
  error(message: string): void
}

const EditorHost = Html.component({
  name: 'ShortcutEditorSpecHost',
  props: componentProps<{ editor: ShortcutEditorProps; report: EditorReport }>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => ShortcutEditor(h, {
    props: h.props.editor,
    onEmit: {
      Close: () => { h.props.report.close() },
      Saved: () => { h.props.report.saved() },
      Error: ({ message }) => { h.props.report.error(message) },
      Busy: () => {},
    },
  }) as View.Content<never>,
})

const mounted: { dispose(): Promise<void> }[] = []
afterEach(async () => {
  for (const mount of mounted.splice(0)) await mount.dispose()
})

/** First element under `root` whose accessible name is `name`. */
const byName = (root: ParentNode, selector: string, name: string): HTMLElement | undefined =>
  [...root.querySelectorAll<HTMLElement>(selector)].find(element =>
    (element.getAttribute('aria-label') ?? element.textContent ?? '').trim() === name)

/** The button `name` of a mounted editor. */
const control = (root: ParentNode, name: string): HTMLButtonElement => {
  const hit = byName(root, 'button', name)
  if (hit === undefined) throw new Error(`no button named ${name}`)
  return hit as HTMLButtonElement
}

/** Dispatch one keyboard event the way a browser sends it, and report whether it was cancelled. */
const keyEvent = (target: EventTarget, type: 'keydown' | 'keyup', init: KeyboardEventInit): KeyboardEvent => {
  const event = new KeyboardEvent(type, { bubbles: true, cancelable: true, ...init })
  target.dispatchEvent(event)
  return event
}

it('ignores repeated Escape and drops a pending Desktop key after focus leaves', async () => {
  const f = await mount()
  const recorder = control(f.mount.container, en.record)
  recorder.blur()
  keyEvent(document, 'keydown', { code: 'Escape', key: 'Escape', repeat: true })
  expect(f.report.close).not.toHaveBeenCalled()
  recorder.focus()
  keyEvent(recorder, 'keydown', { code: 'KeyJ', key: 'j' })
  recorder.blur()
  keyEvent(document, 'keyup', { code: 'KeyJ' })
  expect(f.storage.write).not.toHaveBeenCalled()
})

it('clears a pending Desktop key when a modifier changes', async () => {
  const f = await mount()
  const recorder = control(f.mount.container, en.record)
  recorder.focus()
  keyEvent(recorder, 'keydown', { code: 'KeyA', key: 'a' })
  keyEvent(recorder, 'keydown', { code: 'ControlLeft', key: 'Control', ctrlKey: true })
  keyEvent(recorder, 'keyup', { code: 'KeyA' })
  expect(f.storage.write).not.toHaveBeenCalled()
})

it.each(['web', 'desktop'] as const)('describes Linux recording constraints in %s', async (runtime) => {
  const f = await mount({ runtime, platform: 'linux' })
  expect(f.mount.container.textContent).toContain(en[runtime === 'web' ? 'web-help' : 'record-help'])
})

it('ignores a Web dead-key composition before capturing another combination', async () => {
  const f = await mount({ runtime: 'web' })
  const recorder = control(f.mount.container, en.record)
  recorder.focus()
  keyEvent(recorder, 'keydown', { code: 'KeyE', key: 'Dead', altKey: true })
  keyEvent(recorder, 'keydown', { code: 'KeyE', key: 'é' })
  keyEvent(recorder, 'keyup', { code: 'KeyE' })
  expect(f.storage.write).not.toHaveBeenCalled()
})

it('identifies a conflicting command that has left the displayed catalog', async () => {
  const missing = 'unloaded.command' as ShortcutCommandId
  const f = await mount({ describe: binding => ({ binding: binding === null ? null : normalizeBinding(binding, 'macos'),
    keys: [], issue: null, conflicts: [missing] }) })
  press(f, 'KeyJ')
  await settle()
  expect(f.report.error).toHaveBeenCalledWith(expect.stringContaining(missing))
  expect(f.storage.write).not.toHaveBeenCalled()
})

it('explains an unreadable preference result returned while saving', async () => {
  const f = await mount({ result: async () => ({ status: 'unreadable', snapshot: {
    ...initialShortcutConfig(), status: 'unreadable', error: 'invalid',
  } }) })
  press(f, 'KeyJ')
  await vi.waitFor(() => { expect(f.report.error).toHaveBeenCalledWith(expect.stringContaining('keybindings.json')) })
})

it.each([
  { platform: 'windows', code: 'KeyC', key: 'c', ctrlKey: true, keys: ['Ctrl', '+', 'C'] },
  { platform: 'windows', code: 'KeyN', key: 'N', shiftKey: true, keys: ['Shift', '+', 'N'] },
  { platform: 'windows', code: 'Tab', key: 'Tab', ctrlKey: true, keys: ['Ctrl', '+', 'Tab'] },
  { platform: 'macos', code: 'KeyC', key: 'c', metaKey: true, keys: ['⌘', 'C'] },
  { platform: 'macos', code: 'KeyQ', key: 'q', metaKey: true, keys: ['⌘', 'Q'] },
  { platform: 'macos', code: 'ArrowLeft', key: 'ArrowLeft', altKey: true, keys: ['⌥', '←'] },
  { platform: 'macos', code: 'Tab', key: 'Tab', metaKey: true, keys: ['⌘', 'Tab'] },
  { platform: 'macos', code: 'Tab', key: 'Tab', shiftKey: true, keys: ['⇧', 'Tab'] },
] as const)('records $platform $code combinations without invoking their editing action', async ({ platform, keys, ...input }) => {
  const f = await mount({ platform })
  const recorder = control(f.mount.container, 'Press a shortcut')
  recorder.focus()
  expect(keyEvent(recorder, 'keydown', input).defaultPrevented).toBe(true)
  keyEvent(recorder, 'keyup', input)
  await vi.waitFor(() => { expect(f.report.saved).toHaveBeenCalledOnce() })
  expect(f.registry.catalog.getSnapshot()[0]?.keys).toEqual(keys)
})

it('records macOS Web Option+Command+N reported as Dead and saves on Command release', async () => {
  const f = await mount({ runtime: 'web' })
  const recorder = control(f.mount.container, en.record)
  recorder.focus()
  expect(keyEvent(recorder, 'keydown', { code: 'KeyN', key: 'Dead', metaKey: true, altKey: true }).defaultPrevented).toBe(true)
  expect(f.storage.write).not.toHaveBeenCalled()
  keyEvent(recorder, 'keyup', { code: 'MetaLeft', key: 'Meta' })
  await vi.waitFor(() => { expect(f.report.saved).toHaveBeenCalledOnce() })
  expect(f.registry.catalog.getSnapshot()[0]?.keys).toEqual(['⌥', '⌘', 'N'])
})

it.each(([
  { runtime: 'web', platform: 'macos' }, { runtime: 'web', platform: 'windows' },
  { runtime: 'desktop', platform: 'macos' }, { runtime: 'desktop', platform: 'windows' },
] as const).flatMap(environment => ['KeyX', 'Tab'].map(code => ({ ...environment, code }))))('records four-modifier $code in $runtime on $platform', async ({ code, ...environment }) => {
  const f = await mount(environment)
  press(f, code, { ctrlKey: true, altKey: true, shiftKey: true })
  await vi.waitFor(() => { expect(f.report.saved).toHaveBeenCalledOnce() })
  expect(f.registry.catalog.getSnapshot()[0]?.binding).toEqual({ code, modifiers: ['control', 'alt', 'shift', 'meta'] })
})

it('retains macOS Web composition and accent guards while recording Option+Command+N', async () => {
  const f = await mount({ runtime: 'web' })
  const recorder = control(f.mount.container, en.record)
  const input = { code: 'KeyN', key: 'Dead', metaKey: true, altKey: true }
  recorder.focus()
  recorder.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
  press(f, 'KeyN', input)
  recorder.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
  press(f, 'KeyN', input)
  for (const extra of [{ isComposing: true }, { metaKey: false }, { code: 'KeyE' }]) {
    window.dispatchEvent(new Event('blur'))
    press(f, 'KeyN', { ...input, ...extra })
  }
  window.dispatchEvent(new Event('blur'))
  const altGraph = new KeyboardEvent('keydown', { ...input, bubbles: true, cancelable: true })
  vi.spyOn(altGraph, 'getModifierState').mockReturnValue(true)
  recorder.dispatchEvent(altGraph)
  keyEvent(recorder, 'keyup', { code: 'KeyN' })
  await settle()
  expect(f.storage.write).not.toHaveBeenCalled()
  expect(f.report.saved).not.toHaveBeenCalled()
})

it('records on release, keeps the draft on write failure, and updates all key labels after retry', async () => {
  const f = await mount()
  expect(f.recording).toHaveBeenCalledWith(true)
  const recorder = control(f.mount.container, 'Press a shortcut')
  recorder.focus()
  keyEvent(recorder, 'keydown', { code: 'KeyJ', key: 'j', metaKey: true })
  expect(f.storage.write).not.toHaveBeenCalled()
  f.storage.write.mockRejectedValueOnce(new Error('disk full'))
  keyEvent(recorder, 'keyup', { code: 'KeyJ' })
  await vi.waitFor(() => { expect(recorder.getAttribute('aria-invalid')).toBe('true') })
  expect(f.registry.catalog.getSnapshot()[0]?.keys).toEqual(['⌘', 'B'])
  control(f.mount.container, en['retry-save']).click()
  await vi.waitFor(() => { expect(f.report.saved).toHaveBeenCalledOnce() })
  expect(f.registry.catalog.getSnapshot()[0]?.keys).toEqual(['⌘', 'J'])
  await f.mount.dispose()
  expect(f.recording).toHaveBeenLastCalledWith(false)
})

const id = 'test.toggle' as ShortcutCommandId

/** Mount the editor over a real registry, persistence, and recording callback. */
async function mount(options: {
  recording?: (active: boolean) => Promise<void>
  result?: () => Promise<ShortcutSaveResult>
  runtime?: 'web' | 'desktop'
  platform?: 'macos' | 'windows' | 'linux'
  describe?: ShortcutEditorProps['describeBinding']
} = {}) {
  const platform = options.platform ?? 'macos'
  const runtime = options.runtime ?? 'desktop'
  const registry = new ShortcutRegistry(runtime, platform)
  const fallbackModifiers = runtime === 'desktop' ? ['primary'] : ['primary', 'alt']
  const defaultBinding = platform === 'linux' && runtime === 'web'
    ? { code: 'Slash', modifiers: ['primary'] }
    : { code: 'KeyB', modifiers: fallbackModifiers }
  registry.register({ id, label: () => 'Toggle sidebar', aliases: [], defaults: {
    [`${runtime}:${platform}`]: defaultBinding,
  },
  regions: ['page'], modals: [], resolve: () => ({ status: 'handled', run() {} }) })
  const describeBinding: ShortcutEditorProps['describeBinding'] = (binding) => {
    const normalized = binding === null ? null : normalizeBinding(binding, platform)
    return { binding: normalized,
      keys: presentBinding(normalized, platform).keys,
      issue: normalized === null ? null : bindingIssue(normalized, runtime, platform),
      conflicts: normalized === null ? [] : [...registry.catalog.getSnapshot().filter(row => row.binding !== null
        && overlappingBindings(row.binding, normalized)).map(row => row.id),
      ...registry.fixedCatalog.getSnapshot().filter(row => row.bindings.some(binding => overlappingBindings(binding, normalized)))
        .map(row => row.id)] }
  }
  for (const command of fixedCommands(makeTranslate(en))) registry.registerFixed(command)
  registry.registerFixed({ id: 'composer.inputs' as ShortcutCommandId, label: () => 'Composer input', keys: ['Enter'], group: 'input',
    bindings: [{ code: 'Enter', modifiers: ['shift'] }, { code: 'Enter', modifiers: ['control'] },
      { code: 'Enter', modifiers: ['meta'] }, { code: 'Slash', modifiers: [] }, { code: 'Digit2', modifiers: ['shift'] }] })
  let raw: string | null = null
  const storage = { read: vi.fn(async () => raw), write: vi.fn(async (next: string) => { raw = next }) }
  const persistence = new ShortcutPersistence(storage, runtime, platform, false, (value) => { registry.configure(value) })
  persistence.setDefinitions(registry.definitions()); await persistence.readCurrent()
  const report = { close: vi.fn(), saved: vi.fn(), error: vi.fn() }
  const recording = vi.fn(options.recording ?? (async () => {}))
  const editor: ShortcutEditorProps = {
    target: registry.catalog.getSnapshot()[0]!,
    catalog: registry.catalog.getSnapshot(),
    fixed: registry.fixedCatalog.getSnapshot(),
    config: registry.config.getSnapshot(),
    runtime,
    platform,
    edit: (operation, revision) => options.result?.() ?? persistence.edit(operation, revision),
    describeBinding: options.describe ?? describeBinding,
    recording,
    t: makeTranslate(en),
  }
  const mount = await mountComponent(EditorHost as never, { editor, report } as never)
  mounted.push(mount)
  await vi.waitFor(() => { expect(control(mount.container, 'Press a shortcut').disabled).toBe(false) })
  return { registry, persistence, storage, report, recording, mount }
}

/** Focus the recorder and send one modified key press through it. */
function press(f: { mount: { container: HTMLElement } }, code: string, extra: KeyboardEventInit = {}): void {
  const recorder = control(f.mount.container, 'Press a shortcut')
  recorder.focus()
  keyEvent(recorder, 'keydown', { code, key: code.replace('Key', ''), metaKey: true, ...extra })
  keyEvent(recorder, 'keyup', { code, ...extra })
}
