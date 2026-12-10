// @vitest-environment jsdom
/**
 * PlanChip over the `plan` projection: nothing renders while the capability
 * is absent or the effective target is the default mode; while plan mode is
 * the target, the chip executes /plan off and remains visible through failures
 * until the projection confirms the exit.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent } from '@testing-library/dom'
import { makeTranslate, mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { PlanProjection } from '@deepseek-ai/dsh-plan-mode/client'
import { PlanChip, type PlanChipProps } from '../src/client/PlanModeControl.ts'
import css from '../src/client/PlanModeControl.module.css'
import { zh as commonZh } from '@deepseek-ai/dsh-client-locale/src/locales/zh.ts'
import { zh } from '../src/client/locales.ts'

// The framework-injected t seat, stubbed over the zh dictionaries (the default locale).
const t: PlanChipProps['t'] = makeTranslate(zh, commonZh)

const mounts: { container: HTMLElement; dispose: () => Promise<void> }[] = []

afterEach(async () => {
  for (const mount of mounts.splice(0).reverse()) await mount.dispose()
  document.body.replaceChildren()
})

async function setup(
  plan: PlanProjection | undefined,
  exitPlanMode = vi.fn(() => Promise.resolve<string | null>(null)),
  locked = false,
) {
  const store = createSnapshotStore<PlanProjection | undefined>(plan)
  const props = {
    keyedSources: { projection: (key: string) => key === 'plan' ? store : undefined },
    locked,
    exitPlanMode,
    t,
  } as PlanChipProps
  const view = await mountComponent(PlanChip as never, props)
  mounts.push(view)
  const chip = () => view.container.querySelector('button') as HTMLButtonElement
  const status = () => view.container.querySelector<HTMLSpanElement>('[role="status"]')
  return { store, exitPlanMode, view, chip, status }
}

describe('PlanChip', () => {
  it('renders nothing for an absent capability or a default-mode target', async () => {
    expect((await setup(undefined)).chip()).toBeNull()
    expect((await setup({ active: false, pending: false })).chip()).toBeNull()
    expect((await setup({ active: true, pending: true })).chip()).toBeNull()
  })

  it('renders the Plan status for active and pending-entry targets', async () => {
    expect((await setup({ active: true, pending: false })).chip().textContent).toBe('计划')
    expect((await setup({ active: false, pending: true })).chip().textContent).toBe('计划')
  })

  it('leads with the plan glyph and swaps in the circled close only while hovered', async () => {
    const { chip } = await setup({ active: true, pending: false })
    // Glyph-then-label like the sibling access-mode trigger; the two glyphs
    // share one slot and CSS shows exactly one of them, so no trailing cross.
    const glyphs = chip().querySelectorAll('svg')
    expect(glyphs).toHaveLength(2)
    const slot = glyphs[0]!.parentElement!
    expect(slot).toBe(chip().firstElementChild)
    expect(slot.getAttribute('aria-hidden')).toBe('true')
    expect(glyphs[0]!.classList.contains(css.restGlyph!)).toBe(true)
    expect(glyphs[1]!.classList.contains(css.hoverGlyph!)).toBe(true)
    expect(glyphs[1]!.parentElement).toBe(slot)
    expect(chip().lastChild?.textContent).toBe('计划')
  })

  it('executes /plan off once and follows the projection down', async () => {
    let resolve!: (value: string | null) => void
    const exitPlanMode = vi.fn(() => new Promise<string | null>((done) => { resolve = done }))
    const { store, chip, view } = await setup({ active: true, pending: false }, exitPlanMode)
    fireEvent.click(chip())
    await settle()
    expect(exitPlanMode).toHaveBeenCalledTimes(1)
    // A second press while the exit is in flight runs nothing.
    fireEvent.click(chip())
    await settle()
    expect(exitPlanMode).toHaveBeenCalledTimes(1)
    resolve(null)
    store.set({ active: true, pending: true })
    await settle()
    expect(view.container.querySelector('button')).toBeNull()
  })

  it('disables under the locked owner prop', async () => {
    const { chip } = await setup({ active: true, pending: false }, vi.fn(), true)
    expect(chip().disabled).toBe(true)
  })

  it('surfaces admission and transport failures while staying visible', async () => {
    const exitPlanMode = vi.fn()
      .mockResolvedValueOnce('host said no')
      .mockRejectedValueOnce(new Error('network down'))
      .mockRejectedValueOnce('socket closed')
    const { chip, status } = await setup({ active: true, pending: false }, exitPlanMode)

    fireEvent.click(chip())
    await settle()
    expect(status()?.getAttribute('title')).toBe('host said no')
    expect(status()?.textContent).toBe(zh['chip.exitFailed'])
    expect(chip()).toBeTruthy()

    fireEvent.click(chip())
    await settle()
    expect(status()?.getAttribute('title')).toBe('network down')

    fireEvent.click(chip())
    await settle()
    expect(status()?.getAttribute('title')).toBe('socket closed')
  })

  it('ignores in-flight fulfillment and rejection after unmount', async () => {
    let resolve!: (value: string | null) => void
    const successful = await setup(
      { active: true, pending: false },
      vi.fn(() => new Promise<string | null>((done) => { resolve = done })),
    )
    fireEvent.click(successful.chip())
    await settle()
    await successful.view.dispose()
    expect(() => { resolve(null) }).not.toThrow()

    let reject!: (reason: unknown) => void
    const second = await setup(
      { active: true, pending: false },
      vi.fn(() => new Promise<string | null>((_done, fail) => { reject = fail })),
    )
    fireEvent.click(second.chip())
    await settle()
    await second.view.dispose()
    expect(() => { reject(new Error('late')) }).not.toThrow()
  })
})
