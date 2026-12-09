// @vitest-environment jsdom
/** The goal strip: phase copy, edit form, single-flight actions, and failure reporting. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { GoalSnapshot } from '@deepseek-ai/dsh-goal/client'
import { makeTranslate, mountComponent, RemoteError, settle } from '@deepseek-ai/dsh-client-test-runtime'
import { zh as commonZh } from '@deepseek-ai/dsh-client-locale/src/locales/zh.ts'
import { GoalBar } from '../src/client/GoalBar.ts'
import type { GoalActionResult, GoalBarActions } from '../src/client/slots.ts'
import { zh } from '../src/client/locales.ts'

// The framework-injected t seat, stubbed over the zh dictionaries (the default locale).
const t = makeTranslate(zh, commonZh)

afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

function makeGoal(over: Partial<GoalSnapshot> = {}): GoalSnapshot {
  return {
    id: 'g1' as GoalSnapshot['id'],
    revision: 1,
    objective: 'Ship the redesign',
    phase: 'active',
    maxGoalRounds: 4,
    ...over,
  }
}

function makeActions() {
  return {
    onEdit: vi.fn<GoalBarActions['onEdit']>(() => Promise.resolve({ ok: true, value: undefined })),
    onPause: vi.fn<GoalBarActions['onPause']>(() => Promise.resolve({ ok: true, value: undefined })),
    onResume: vi.fn<GoalBarActions['onResume']>(() => Promise.resolve({ ok: true, value: undefined })),
    onClear: vi.fn<GoalBarActions['onClear']>(() => Promise.resolve({ ok: true, value: undefined })),
  } satisfies GoalBarActions
}

function button(container: ParentNode, name: string): HTMLButtonElement | undefined {
  return [...container.querySelectorAll<HTMLButtonElement>('button')].find(candidate => candidate.getAttribute('aria-label') === name)
}

function labels(container: ParentNode): (string | null)[] {
  return [...container.querySelectorAll('button')].map(candidate => candidate.getAttribute('aria-label'))
}

async function mountGoal(goal: GoalSnapshot | null | undefined, actions: GoalBarActions, activation?: 'armed' | 'disarmed') {
  return mountComponent(GoalBar as never, { goal, activation, ...actions, t } as never)
}

describe('GoalBar', () => {
  it('renders nothing while loading, absent, or when the goal is complete', async () => {
    const actions = makeActions()
    for (const goal of [undefined, null, makeGoal({ phase: 'complete' })]) {
      const mount = await mountGoal(goal, actions)
      expect(mount.container.querySelector('[data-goal-bar]')).toBeNull()
      expect(mount.container.textContent).toBe('')
      await mount.dispose()
    }
  })

  it('active goal: goal glyph, "进行中的目标", truncated objective, edit and clear actions', async () => {
    const actions = makeActions()
    const mount = await mountGoal(makeGoal(), actions)
    expect(mount.container.textContent).toContain('进行中的目标')
    expect(mount.container.textContent).toContain('Ship the redesign')
    button(mount.container, '清除目标')!.click()
    await settle()
    expect(actions.onClear).toHaveBeenCalledTimes(1)
    await mount.dispose()
  })

  it('single-flights rapid clear clicks and hides the committed goal before its projection catches up', async () => {
    const actions = makeActions()
    const clearResult = Promise.withResolvers<GoalActionResult>()
    actions.onClear.mockImplementation(() => clearResult.promise)
    const mount = await mountGoal(makeGoal(), actions)
    const clear = button(mount.container, '清除目标')!
    clear.click()
    clear.click()
    await settle()
    expect(actions.onClear).toHaveBeenCalledTimes(1)
    expect(clear.disabled).toBe(true)
    clearResult.resolve({ ok: true, value: undefined })
    await vi.waitFor(() => { expect(mount.container.querySelector('[data-goal-bar]')).toBeNull() })
    mount.setProps({ goal: makeGoal({ id: 'g2' as GoalSnapshot['id'], objective: 'Next goal' }), ...actions, t } as never)
    await settle()
    expect(mount.container.textContent).toContain('Next goal')
    await mount.dispose()
  })

  it('edit swaps the strip for a prefilled form; Enter saves, empty stays disabled', async () => {
    const actions = makeActions()
    const mount = await mountGoal(makeGoal(), actions)
    button(mount.container, '编辑目标')!.click()
    await settle()
    const box = mount.container.querySelector<HTMLTextAreaElement>('textarea[aria-label="目标内容"]')!
    expect(box.value).toBe('Ship the redesign')
    box.value = '   '
    box.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
    expect(button(mount.container, '保存目标')!.hasAttribute('disabled')).toBe(true)
    box.value = 'Ship v2'
    box.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    await vi.waitFor(() => { expect(actions.onEdit).toHaveBeenCalledWith('Ship v2') })
    await vi.waitFor(() => { expect(mount.container.textContent).toContain('进行中的目标') })
    await mount.dispose()
  })

  it('edits a multi-line objective: Shift+Enter and IME confirmation do not save', async () => {
    const actions = makeActions()
    const mount = await mountGoal(makeGoal({ objective: 'Line one\nLine two' }), actions)
    button(mount.container, '编辑目标')!.click()
    await settle()
    const box = mount.container.querySelector<HTMLTextAreaElement>('textarea[aria-label="目标内容"]')!
    expect(box.value).toBe('Line one\nLine two')
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true }))
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true }))
    const composing = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    Object.defineProperty(composing, 'keyCode', { value: 229 })
    box.dispatchEvent(composing)
    await settle()
    expect(actions.onEdit).not.toHaveBeenCalled()
    box.value = 'Line one\nLine three'
    box.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    box.dispatchEvent(enter)
    await settle()
    expect(enter.defaultPrevented).toBe(true)
    expect(actions.onEdit).toHaveBeenCalledWith('Line one\nLine three')
    await mount.dispose()
  })

  it('Esc cancels the edit without calling onEdit', async () => {
    const actions = makeActions()
    const mount = await mountGoal(makeGoal(), actions)
    button(mount.container, '编辑目标')!.click()
    await settle()
    mount.container.querySelector<HTMLTextAreaElement>('textarea[aria-label="目标内容"]')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await settle()
    expect(actions.onEdit).not.toHaveBeenCalled()
    expect(mount.container.textContent).toContain('进行中的目标')
    await mount.dispose()
  })

  it('the cancel button exits the form and drops the draft (re-edit starts from the objective)', async () => {
    const actions = makeActions()
    const mount = await mountGoal(makeGoal(), actions)
    button(mount.container, '编辑目标')!.click()
    await settle()
    const box = mount.container.querySelector<HTMLTextAreaElement>('textarea[aria-label="目标内容"]')!
    box.value = 'abandoned draft'
    box.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
    button(mount.container, '取消编辑')!.click()
    await settle()
    expect(actions.onEdit).not.toHaveBeenCalled()
    expect(mount.container.textContent).toContain('进行中的目标')
    button(mount.container, '编辑目标')!.click()
    await settle()
    expect(mount.container.querySelector<HTMLTextAreaElement>('textarea[aria-label="目标内容"]')!.value).toBe('Ship the redesign')
    await mount.dispose()
  })

  it('Enter with a blank draft neither saves nor closes the form', async () => {
    const actions = makeActions()
    const mount = await mountGoal(makeGoal(), actions)
    button(mount.container, '编辑目标')!.click()
    await settle()
    const box = mount.container.querySelector<HTMLTextAreaElement>('textarea[aria-label="目标内容"]')!
    box.value = '   '
    box.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    await settle()
    expect(actions.onEdit).not.toHaveBeenCalled()
    expect(mount.container.querySelector('textarea[aria-label="目标内容"]')).toBeTruthy()
    await mount.dispose()
  })

  it('active goal: the pause action follows edit and clear, and pauses', async () => {
    const actions = makeActions()
    const mount = await mountGoal(makeGoal(), actions, 'armed')
    expect(labels(mount.container)).toEqual(['编辑目标', '清除目标', '暂停目标'])
    button(mount.container, '暂停目标')!.click()
    await settle()
    expect(actions.onPause).toHaveBeenCalledTimes(1)
    await mount.dispose()
  })

  it('active goal with unknown activation: keeps a disabled pause after edit and clear', async () => {
    const actions = makeActions()
    const mount = await mountGoal(makeGoal(), actions)
    expect(labels(mount.container)).toEqual(['编辑目标', '清除目标', '暂停目标'])
    expect(button(mount.container, '暂停目标')!.hasAttribute('disabled')).toBe(true)
    await mount.dispose()
  })

  it('active disarmed goal: "待继续的目标" with a resume action instead of pause', async () => {
    const actions = makeActions()
    const mount = await mountGoal(makeGoal(), actions, 'disarmed')
    expect(mount.container.textContent).toContain('待继续的目标')
    expect(mount.container.textContent).not.toContain('已暂停的目标')
    button(mount.container, '恢复目标')!.click()
    await settle()
    expect(actions.onResume).toHaveBeenCalledTimes(1)
    expect(button(mount.container, '暂停目标')).toBeUndefined()
    await mount.dispose()
  })

  it('paused goal: "已暂停的目标" with a resume action after edit and clear', async () => {
    const actions = makeActions()
    const mount = await mountGoal(makeGoal({ phase: 'paused' }), actions)
    expect(mount.container.textContent).toContain('已暂停的目标')
    expect(labels(mount.container)).toEqual(['编辑目标', '清除目标', '恢复目标'])
    button(mount.container, '恢复目标')!.click()
    await settle()
    expect(actions.onResume).toHaveBeenCalledTimes(1)
    await mount.dispose()
  })

  it('portals an action tooltip out of the strip, where the input card cannot cover it', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener() {}, removeEventListener() {} })))
    vi.stubGlobal('CSS', { escape: (value: string) => value.replace(/[^a-zA-Z0-9_-]/g, character => `\\${character}`) })
    try {
      const mount = await mountGoal(makeGoal(), makeActions(), 'armed')
      button(mount.container, '暂停目标')!.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse', bubbles: true }))
      await vi.advanceTimersByTimeAsync(500)
      const tooltip = document.querySelector('[role="tooltip"]')!
      expect(tooltip.textContent).toBe('暂停目标')
      expect(tooltip.parentElement).toBe(document.body)
      await mount.dispose()
    } finally {
      vi.useRealTimers()
    }
  })

  it('a new goal identity drops the edit form (no stale draft over the new goal)', async () => {
    const actions = makeActions()
    const mount = await mountGoal(makeGoal(), actions)
    button(mount.container, '编辑目标')!.click()
    await settle()
    const box = mount.container.querySelector<HTMLTextAreaElement>('textarea[aria-label="目标内容"]')!
    box.value = 'stale draft'
    box.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
    mount.setProps({ goal: makeGoal({ id: 'g2' as GoalSnapshot['id'], objective: 'New goal' }), ...actions, t } as never)
    await settle()
    expect(mount.container.querySelector('textarea')).toBeNull()
    expect(mount.container.textContent).toContain('进行中的目标')
    expect(mount.container.textContent).toContain('New goal')
    mount.setProps({ goal: null, ...actions, t } as never)
    await settle()
    expect(mount.container.textContent).not.toContain('进行中的目标')
    await mount.dispose()
  })

  it('blocked goal: "受阻的目标" with the block reason as the strip tooltip', async () => {
    const actions = makeActions()
    const goal = makeGoal({ phase: 'blocked', blockedReason: { code: 'stalled', message: 'No progress in 3 rounds' } })
    const mount = await mountGoal(goal, actions)
    const label = [...mount.container.querySelectorAll('span')].find(node => node.textContent === '受阻的目标')!
    expect(label.closest('[title]')?.getAttribute('title')).toBe('No progress in 3 rounds')
    await mount.dispose()
  })

  it('blocked goal: offers resume and no pause', async () => {
    const actions = makeActions()
    const mount = await mountGoal(makeGoal({ phase: 'blocked' }), actions)
    expect(button(mount.container, '暂停目标')).toBeUndefined()
    button(mount.container, '恢复目标')!.click()
    await settle()
    expect(actions.onResume).toHaveBeenCalledTimes(1)
    await mount.dispose()
  })

  it('blocked goal without a reason carries no tooltip', async () => {
    const actions = makeActions()
    const mount = await mountGoal(makeGoal({ phase: 'blocked' }), actions)
    const label = [...mount.container.querySelectorAll('span')].find(node => node.textContent === '受阻的目标')!
    expect(label.closest('[title]')).toBeNull()
    await mount.dispose()
  })

  it('keeps the edit draft open and reports a failed save', async () => {
    const actions = makeActions()
    actions.onEdit.mockResolvedValue({
      ok: false, error: new RemoteError('session/agent-busy', 'stale revision', { reason: 'stale revision' }),
    })
    const mount = await mountGoal(makeGoal(), actions)
    button(mount.container, '编辑目标')!.click()
    await settle()
    const box = mount.container.querySelector<HTMLTextAreaElement>('textarea[aria-label="目标内容"]')!
    box.value = 'retry this draft'
    box.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
    button(mount.container, '保存目标')!.click()
    const alert = await vi.waitFor(() => {
      const found = mount.container.querySelector('[role="alert"]')
      if (found === null) throw new Error('no alert yet')
      return found
    })
    expect(alert.textContent).toBe('stale revision (session/agent-busy)')
    expect(mount.container.querySelector<HTMLTextAreaElement>('textarea[aria-label="目标内容"]')!.value).toBe('retry this draft')
    await mount.dispose()
  })

  it('reports resume and clear failures without hiding the goal', async () => {
    const actions = makeActions()
    actions.onResume.mockResolvedValue({ ok: false, error: new RemoteError('gateway/internal', 'resume failed', {}) })
    const mount = await mountGoal(makeGoal({ phase: 'paused' }), actions)
    button(mount.container, '恢复目标')!.click()
    await vi.waitFor(() => { expect(mount.container.querySelector('[role="alert"]')?.textContent).toBe('resume failed (gateway/internal)') })
    actions.onClear.mockResolvedValue({
      ok: false, error: new RemoteError('session/agent-busy', 'clear failed', { reason: 'clear failed' }),
    })
    mount.setProps({ goal: makeGoal(), ...actions, t } as never)
    await settle()
    button(mount.container, '清除目标')!.click()
    await vi.waitFor(() => { expect(mount.container.querySelector('[role="alert"]')?.textContent).toBe('clear failed (session/agent-busy)') })
    expect(mount.container.textContent).toContain('Ship the redesign')
    button(mount.container, '清除目标')!.click()
    await vi.waitFor(() => { expect(actions.onClear).toHaveBeenCalledTimes(2) })
    await mount.dispose()
  })
})
