// @vitest-environment jsdom
/** Read-only historical `/team` outcomes: localized summary, disclosure, and preserved output. */
import { afterEach, describe, expect, it } from 'vitest'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { CommandId } from '@deepseek-ai/dsh-commands/types'
import { makeTranslate, mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import { componentProps, IconUsersOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import { TeamCommandRow, type TeamCommandRowProps } from '../src/client/TeamCommandRow.ts'
import { zh, en, ja, es, fr, de, ru, pt } from '../src/client/locales.ts'

afterEach(() => { document.body.replaceChildren() })

type Node = TeamCommandRowProps['node']
function command(args: string | null, outcome: Node['outcome']): Node {
  return { kind: 'command', seq: 1, time: 1, commandId: brandString<CommandId>('team-command'), name: 'team', args, outcome }
}

function hasText(container: ParentNode, text: string): boolean {
  return [...container.querySelectorAll('*')].some(node => node.textContent === text)
}

function disclosure(container: ParentNode): HTMLElement | null {
  return container.querySelector<HTMLElement>('[data-disclosure-row]')
}

const IconFrame = Html.component({
  name: 'TeamCommandIconFrame',
  props: componentProps<Record<string, never>>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => IconUsersOutlineRegular(h, { props: { size: 14 } }),
})

describe.each([
  { id: 'zh', dictionary: zh }, { id: 'en', dictionary: en }, { id: 'ja', dictionary: ja }, { id: 'es', dictionary: es },
  { id: 'fr', dictionary: fr }, { id: 'de', dictionary: de }, { id: 'ru', dictionary: ru }, { id: 'pt', dictionary: pt },
])('Team command fallback in $id', ({ dictionary }) => {
  const t = makeTranslate(dictionary)

  it.each(['status', 'ON', '', null])('shows a localized pending status for unrecognized input %j', async (args) => {
    const mount = await mountComponent(TeamCommandRow as never, { node: command(args, null), t } as never)
    expect(hasText(mount.container, dictionary['command.title'])).toBe(true)
    expect(hasText(mount.container, dictionary['command.running'])).toBe(true)
    expect(mount.container.querySelector('[data-team-command]')?.getAttribute('aria-busy')).toBe('true')
    expect(mount.container.querySelector('[data-team-command]')?.getAttribute('data-state')).toBe('running')
    expect(mount.container.querySelector('[role="button"]')).toBeNull()
    await mount.dispose()
  })

  it.each(['status', 'ON', '', null])('preserves successful output for unrecognized input %j', async (args) => {
    const text = 'Agent Teams enabled.'
    const node = command(args, { kind: 'success', text })
    const original = JSON.stringify(node)
    const mount = await mountComponent(TeamCommandRow as never, { node, t } as never)
    expect(hasText(mount.container, dictionary['command.title'])).toBe(true)
    expect(hasText(mount.container, text)).toBe(true)
    expect(mount.container.querySelector('[role="button"]')).toBeNull()
    expect(mount.container.querySelector('[data-team-command]')?.getAttribute('data-state')).toBe('ok')
    expect(JSON.stringify(node)).toBe(original)
    await mount.dispose()
  })

  it.each([undefined, ''])('uses a localized completed fallback for empty output %j', async (text) => {
    const outcome: Node['outcome'] = { kind: 'success', ...text === undefined ? {} : { text } }
    const mount = await mountComponent(TeamCommandRow as never, { node: command(null, outcome), t } as never)
    expect(hasText(mount.container, dictionary['command.title'])).toBe(true)
    expect(hasText(mount.container, dictionary['command.done'])).toBe(true)
    await mount.dispose()
  })

  it.each(['on', 'off', 'status', null])('keeps the raw failure expandable for input %j', async (args) => {
    const raw = '  Save failed\r\nThe original diagnostic remains available.\n'
    const node = command(args, { kind: 'error', text: raw })
    const original = JSON.stringify(node)
    const mount = await mountComponent(TeamCommandRow as never, { node, t } as never)
    expect(hasText(mount.container, dictionary['command.title'])).toBe(true)
    expect(hasText(mount.container, t('command.failedReason', { reason: 'Save failed' }))).toBe(true)
    expect(mount.container.querySelector('[data-team-command]')?.getAttribute('data-state')).toBe('error')
    const toggle = disclosure(mount.container)!
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    toggle.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await settle()
    expect(mount.container.querySelector('pre')?.textContent).toBe(raw)
    disclosure(mount.container)!.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))
    await settle()
    expect(mount.container.querySelector('pre')).toBeNull()
    expect(JSON.stringify(node)).toBe(original)
    await mount.dispose()
  })

  it.each([undefined, '', '\n   '])('uses a localized failure fallback for empty reason %j', async (text) => {
    const outcome: Node['outcome'] = { kind: 'error', ...text === undefined ? {} : { text } }
    const mount = await mountComponent(TeamCommandRow as never, { node: command('on', outcome), t } as never)
    expect(hasText(mount.container, dictionary['command.failed'])).toBe(true)
    await mount.dispose()
  })
})

it('uses the shared agent glyph for a failed command', async () => {
  const mount = await mountComponent(TeamCommandRow as never, { node: command('on', { kind: 'error' }), t: makeTranslate(en) } as never)
  const icon = await mountComponent(IconFrame as never, {})
  expect(mount.container.querySelector('svg')?.outerHTML).toBe(icon.container.querySelector('svg')?.outerHTML)
  await mount.dispose()
  await icon.dispose()
})

it('keeps a long single-line failure expandable', async () => {
  const raw = 'The original failure detail '.repeat(20)
  const mount = await mountComponent(TeamCommandRow as never, { node: command('off', { kind: 'error', text: raw }), t: makeTranslate(en) } as never)
  disclosure(mount.container)!.click()
  await settle()
  expect(mount.container.querySelector('pre')?.textContent).toBe(raw)
  await mount.dispose()
})

it.each(['success', 'error'] as const)('relocalizes the title without rewriting expanded %s output', async (kind) => {
  const node = command('status', { kind, text: 'Recorded output\nAdditional recorded detail.' })
  const original = JSON.stringify(node)
  const mount = await mountComponent(TeamCommandRow as never, { node, t: makeTranslate(en) } as never)
  expect(hasText(mount.container, en['command.title'])).toBe(true)
  disclosure(mount.container)!.click()
  await settle()
  expect(mount.container.querySelector('pre')?.textContent).toBe(node.outcome?.text)
  mount.setProps({ node, t: makeTranslate(zh) } as never)
  await settle()
  expect(hasText(mount.container, zh['command.title'])).toBe(true)
  expect(mount.container.querySelector('pre')?.textContent).toBe(node.outcome?.text)
  expect(JSON.stringify(node)).toBe(original)
  await mount.dispose()
})
