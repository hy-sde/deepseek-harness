// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import type { StartedToolCall, ToolResultNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import type { ToolCallOwnerProps } from '@deepseek-ai/dsh-client-ui-tool/client'
import { makeTranslate, mountComponent, settle, type ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import { zh as commonZh } from '@deepseek-ai/dsh-client-locale/src/locales/zh.ts'
import { PartialArguments } from '@deepseek-ai/dsh-util-values'
import { Component } from '@effect/ui'
import { SkillRow } from '../src/client/SkillRow.ts'
import { zh } from '../src/client/locales.ts'

type SkillRowProps = Component.Props<typeof SkillRow>

const t: SkillRowProps['t'] = makeTranslate(zh, commonZh)

const mounts: ComponentMount[] = []
afterEach(async () => {
  for (const mount of mounts.splice(0).reverse()) await mount.dispose()
})

function settled(over: Partial<ToolResultNode> = {}): ToolResultNode {
  const call = over.call === undefined ? { name: 'skill', argsRaw: '{"name":"dsh-manage-issues"}' } : over.call
  return {
    kind: 'tool-result',
    seq: 3,
    time: 3_000,
    callId: 'call-skill',
    name: call?.name ?? '', args: call === null ? PartialArguments.EMPTY : PartialArguments.fromText(call.argsRaw),
    call,
    callTime: 2_000,
    content: [{ type: 'text', text: 'Follow the issue workflow.\nKeep project fields in sync.' }],
    isError: false,
    subCalls: [],
    ...over,
  }
}

function running(argsRaw = '{"name":"dsh-manage-issues"}'): StartedToolCall {
  return {
    phase: 'start' as const, args: PartialArguments.fromText(argsRaw), callId: 'call-skill', name: 'skill', argsRaw, turn: 1, step: 1, time: 2_000, subCalls: [],
  }
}

function props(block: SkillRowProps['block'], inspect?: () => void): SkillRowProps {
  const owner: ToolCallOwnerProps = {
    callId: block.callId,
    toolName: 'skill',
    ...('kind' in block ? { phase: 'result' as const, block }
      : block.phase === 'preparing' ? { phase: 'preparing' as const, block } : { phase: 'start' as const, block }),
    loadImage: vi.fn<ToolCallOwnerProps['loadImage']>(),
    openFile: vi.fn(),
    inspect,
  }
  return { ...owner, t } as SkillRowProps
}

async function mount(block: SkillRowProps['block'], inspect?: () => void): Promise<ComponentMount> {
  const view = await mountComponent(SkillRow as never, props(block, inspect) as never)
  mounts.push(view)
  return view
}

/** The row's own disclosure trigger. */
function row(view: ComponentMount): HTMLElement {
  return view.container.querySelector<HTMLElement>('[data-tool="skill"] [role="button"]')!
}

/** A button whose visible label is exactly `label`. */
function button(view: ComponentMount, label: string): HTMLButtonElement | undefined {
  return [...view.container.querySelectorAll<HTMLButtonElement>('button')]
    .find(element => element.textContent === label)
}

function key(view: ComponentMount, name: string, init: KeyboardEventInit = {}): void {
  row(view).dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init }))
}

describe('SkillRow', () => {
  it('shows preparation without arguments, instructions, or disclosure', async () => {
    const view = await mount({
      phase: 'preparing', args: PartialArguments.EMPTY, callId: 'call-skill', name: 'skill', turn: 1, step: 1, time: 1, subCalls: [],
    })
    expect(view.container.textContent).toContain('准备加载技能')
    expect(view.container.querySelector('svg')).not.toBeNull()
    expect(view.container.querySelector('[role="button"]')).toBeNull()
    expect(view.container.querySelector('pre')).toBeNull()
  })

  it('renders a compact Bash-shaped summary and discloses the exact instructions', async () => {
    const inspect = vi.fn()
    const view = await mount(settled(), inspect)
    const trigger = row(view)
    expect(trigger.textContent).toContain('加载技能dsh-manage-issues')
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(view.container.querySelector('[data-tool="skill"]')?.getAttribute('data-state')).toBe('ok')
    expect(view.container.querySelector('[data-tool="skill"] svg')?.getAttribute('width')).toBe('14')
    expect(view.container.querySelector('[aria-label="说明"]')).toBeNull()

    trigger.click()
    await settle()
    expect(row(view).getAttribute('aria-expanded')).toBe('true')
    const card = view.container.querySelector('[aria-label="说明"]')
    expect(card?.textContent).toBe('说明Follow the issue workflow.\nKeep project fields in sync.')
    expect(view.container.textContent).not.toContain('{"name":"dsh-manage-issues"}')
    button(view, '查看')!.click()
    await settle()
    expect(inspect).toHaveBeenCalledTimes(1)

    row(view).click()
    await settle()
    expect(row(view).getAttribute('aria-expanded')).toBe('false')
  })

  it('supports Enter and Space while ignoring unrelated keys', async () => {
    const view = await mount(settled())
    key(view, 'Escape')
    await settle()
    expect(row(view).getAttribute('aria-expanded')).toBe('false')
    key(view, 'Enter')
    await settle()
    expect(row(view).getAttribute('aria-expanded')).toBe('true')
    key(view, ' ')
    await settle()
    expect(row(view).getAttribute('aria-expanded')).toBe('false')
  })

  it('keeps a running call compact and announces its state', async () => {
    const view = await mount(running())
    const inner = view.container.querySelector('[data-tool="skill"] > div')!
    expect(inner.getAttribute('role')).toBeNull()
    expect(view.container.textContent).toContain('正在加载 skill')
    expect(view.container.textContent).toContain('dsh-manage-issues')
    expect(view.container.querySelector('svg[data-icon="dsw-icon-skill-outline-regular"]')).not.toBeNull()
  })

  it('uses the first failure line in the summary and exposes the full error', async () => {
    const view = await mount(settled({
      content: [{ type: 'text', text: 'SkillError: missing resource\nCheck SKILL.md.' }],
      isError: true,
      error: { name: 'SkillError', code: 'missing' },
    }))
    expect(row(view).textContent).toContain('skill 加载失败加载技能SkillError: missing resource')
    expect(view.container.querySelector('[data-tool="skill"]')?.getAttribute('data-state')).toBe('error')
    expect(view.container.querySelector('[data-tool="skill"] [role="button"] svg')).not.toBeNull()
    expect(view.container.querySelector('[data-tool="skill"] [data-state]')).toBeNull()
    expect(row(view).textContent).not.toContain('Check SKILL.md.')
    row(view).click()
    await settle()
    const output = view.container.querySelector('pre')!
    expect(output.textContent).toBe('SkillError: missing resource\nCheck SKILL.md.')
    expect(output.hasAttribute('data-error')).toBe(true)
  })

  it('renders stopped, structured, and structured-error durable outcomes', async () => {
    const stoppedView = await mount(settled({
      error: { name: 'InterruptedError', code: 'interrupted' },
    }))
    const stoppedSummary = [...stoppedView.container.querySelectorAll('*')]
      .find(element => element.children.length === 0 && element.textContent === 'skill 加载已中止')
    expect(stoppedSummary?.closest('[class*="stoppedSummary"]')).not.toBeNull()
    expect(stoppedView.container.querySelector('[data-tool="skill"] [role="button"] svg')).not.toBeNull()
    expect(stoppedView.container.querySelector('[data-tool="skill"] [data-state]')).toBeNull()
    await stoppedView.dispose()
    mounts.splice(mounts.indexOf(stoppedView), 1)

    const structuredView = await mount(settled({
      content: [{ type: 'reasoning', text: 'structured instruction note' }],
    }))
    row(structuredView).click()
    await settle()
    expect(structuredView.container.textContent).toContain('"type": "reasoning"')
    await structuredView.dispose()
    mounts.splice(mounts.indexOf(structuredView), 1)

    const errorView = await mount(settled({
      content: [],
      isError: true,
      error: { name: 'SkillError', code: 'missing' },
    }))
    expect(row(errorView).textContent).toContain('skill 加载失败加载技能SkillError: missing')
    row(errorView).click()
    await settle()
    expect([...errorView.container.querySelectorAll('*')]
      .filter(element => element.children.length === 0 && element.textContent === 'SkillError: missing')).toHaveLength(2)
  })

  it('falls back to durable args or call id when the skill name is unavailable', async () => {
    const invalid = await mount(running('{"name":\n'))
    expect(invalid.container.textContent).toContain('{"name":')
    await invalid.dispose()
    mounts.splice(mounts.indexOf(invalid), 1)

    const scalar = await mount(running('"raw-name"'))
    expect(scalar.container.textContent).toContain('"raw-name"')
    await scalar.dispose()
    mounts.splice(mounts.indexOf(scalar), 1)

    const emptyName = await mount(running('{"name":""}'))
    expect(emptyName.container.textContent).toContain('{"name":""}')
    await emptyName.dispose()
    mounts.splice(mounts.indexOf(emptyName), 1)

    const blank = await mount(settled({ call: null, content: [] }))
    expect(blank.container.textContent).toContain('call-skill')
    expect(blank.container.querySelector('[role="button"]')).toBeNull()
    expect(blank.container.textContent).not.toContain('正在加载 skill')
  })
})
