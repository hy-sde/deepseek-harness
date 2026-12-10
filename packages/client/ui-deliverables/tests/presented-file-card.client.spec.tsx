// @vitest-environment jsdom
/** Explicit file actions preserve their destination, availability, and independent failure state. */
import { afterEach, expect, it, vi } from 'vitest'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { contextMenuHook, makeTranslate, mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import { PresentedFileCard, type PresentedFileCardProps } from '../src/client/PresentedFileCard.ts'
import { en, zh } from '../src/client/locales.ts'

afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks() })

const sessionId = brandString<SessionId>('session-1')

/** The card plus the native action its slot contributes, whose press the spec observes. */
interface CardFixtureProps extends Omit<PresentedFileCardProps, 'actions'> {
  readonly onAction: () => void
}

const CardFixture = Html.component({
  name: 'PresentedFileCardFixture',
  props: componentProps<CardFixtureProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h => PresentedFileCard(h, {
    ...h.props,
    actions: h.button.attr('type', 'button').on('click', () => { h.props.onAction(); return undefined }).children('Native file action'),
  }),
})

const props = () => {
  const onMenu = vi.fn()
  const onAction = vi.fn()
  return {
    onMenu,
    onAction,
    cwd: undefined,
    file: { path: 'out/report.pdf', description: 'Final report', seq: 4, index: 1 },
    host: { name: 'remote-desktop', available: true, fileManager: 'finder' as const },
    phase: undefined,
    onPreview: vi.fn(),
    menuTarget: { kind: 'file' as const, value: { sessionId, path: 'out/report.pdf' } },
    contextMenuPart: contextMenuHook((_target, point) => { onMenu(point) }),
    t: makeTranslate(en),
  }
}

/** The leaf element carrying exactly this copy, as the reader sees it. */
function text(container: ParentNode, value: string): Element | undefined {
  return [...container.querySelectorAll('*')].find(node => node.children.length === 0 && node.textContent === value)
}

async function mount(overrides: Partial<CardFixtureProps> = {}) {
  return mountComponent(CardFixture as never, { ...props(), ...overrides } as never)
}

it('localizes reveal failures and restores the description when progress clears', async () => {
  const p = props()
  const view = await mount({ ...p, phase: 'revealError', t: makeTranslate(zh) })
  expect(text(view.container, zh['presented.revealError'])).toBeDefined()
  view.setProps({ ...p, t: makeTranslate(zh) } as never)
  await settle()
  expect(text(view.container, p.file.description)).toBeDefined()
  expect(view.container.querySelector('[role="status"]')).toBeNull()
  await view.dispose()
})


it('shows the basename while retaining the full location for hover and actions', async () => {
  const p = props()
  const path = '/work/reports/result.pdf'
  const view = await mount({ ...p, cwd: '/work', file: { ...p.file, path } })
  expect(view.container.querySelector(`[title="${path}"]`)).not.toBeNull()
  expect(text(view.container, 'result.pdf')).toBeDefined()
  view.setProps({ ...p, cwd: '/work' } as never)
  await settle()
  expect(view.container.querySelector('[title="/work/out/report.pdf"]')).not.toBeNull()
  expect(text(view.container, 'report.pdf')).toBeDefined()
  await view.dispose()
})

it.each([
  ['Quarterly summary (.pdf)', 'Quarterly summary'],
  ['季度总结（PDF）', '季度总结'],
] as const)('omits a trailing parenthesized file suffix from %s', async (description, expected) => {
  const p = props()
  const view = await mount({ ...p, file: { ...p.file, description } })
  expect(text(view.container, expected)).toBeDefined()
  expect(text(view.container, description)).toBeUndefined()
  await view.dispose()
})


it.each([en, zh])('distinguishes directory-only progress and errors in each locale', async (dictionary) => {
  const p = { ...props(), t: makeTranslate(dictionary) }
  const view = await mount({ ...p, phase: 'revealing' })
  expect(text(view.container, dictionary['presented.revealing'])).toBeDefined()
  view.setProps({ ...p, phase: 'revealing', host: { ...p.host, fileManager: 'directory' } } as never)
  await settle()
  expect(text(view.container, dictionary['presented.directoryOpening'])).toBeDefined()
  view.setProps({ ...p, phase: 'revealError', host: { ...p.host, fileManager: 'directory' } } as never)
  await settle()
  expect(text(view.container, dictionary['presented.directoryError'])).toBeDefined()
  await view.dispose()
})


it('renders the supplied action independently from the card preview', async () => {
  const p = props()
  const view = await mount(p)
  const action = [...view.container.querySelectorAll('button')].find(entry => entry.textContent === 'Native file action')!
  action.click()
  expect(p.onAction).toHaveBeenCalledOnce()
  expect(p.onPreview).not.toHaveBeenCalled()
  const preview = view.container.querySelector<HTMLButtonElement>('button[aria-label="Preview out/report.pdf in sidebar"]')!
  preview.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 26, clientY: 37 }))
  expect(p.onMenu).toHaveBeenCalledWith({ x: 26, y: 37 })
  preview.click()
  expect(p.onPreview).toHaveBeenCalledOnce()
  await view.dispose()
})
