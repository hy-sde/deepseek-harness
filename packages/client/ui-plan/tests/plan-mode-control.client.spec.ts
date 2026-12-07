// @vitest-environment jsdom
/**
 * PlanChip over the `plan` projection: nothing renders while the capability
 * is absent or the effective target is the default mode; while plan mode is
 * the target, the chip executes /plan off and remains visible through failures
 * until the projection confirms the exit.
 */
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, waitFor } from '@testing-library/dom'
import { mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import type { PlanProjection } from '@deepseek-ai/dsh-plan-mode/client'
import { PlanChip, type PlanChipProps } from '../src/client/PlanModeControl.ts'
import css from '../src/client/PlanModeControl.module.css'
import { zh as commonZh } from '@deepseek-ai/dsh-client-locale/src/locales/zh.ts'
import { zh } from '../src/client/locales.ts'



// The framework-injected t seat, stubbed over the zh dictionaries (the default locale).
const t: PlanChipProps['t'] = makeTranslate(zh, commonZh)

function setup(
  plan: PlanProjection | undefined,
  exitPlanMode = vi.fn(() => Promise.resolve<string | null>(null)),
  locked = false,
) {
  const store = createSnapshotStore<{ value: PlanProjection | undefined }>({ value: plan })
  const props = {
    keyedSources: { projection: (key: string) => key === 'plan' ? store : undefined },
    locked,
    exitPlanMode,
    t,
    renderSlot: () => undefined,
    renderFactorySlot: () => undefined,
  } as PlanChipProps
  return { store, exitPlanMode, render: async () => await mountComponent(PlanChip,
    props) as Awaited<ReturnType<typeof mountComponent>> & { unmount(): void } }
}

let container: HTMLElement
const chip = () => container.querySelector('button') as HTMLButtonElement

describe('PlanChip', () => {
  it('renders nothing for an absent capability or a default-mode target', async () => {
    const absent = setup(undefined)
    container = (await absent.render()).container
    expect(container.querySelector('button')).toBeNull()
    const inactive = setup({ active: false, pending: false })
    container = (await inactive.render()).container
    expect(container.querySelector('button')).toBeNull()
    const leaving = setup({ active: true, pending: true })
    container = (await leaving.render()).container
    expect(container.querySelector('button')).toBeNull()
  })

  it('renders the Plan status for active and pending-entry targets', async () => {
    container = (await setup({ active: true, pending: false }).render()).container
    expect(chip().textContent).toBe('计划')
    container = (await setup({ active: false, pending: true }).render()).container
    expect(chip().textContent).toBe('计划')
  })

  it('leads with the plan glyph and swaps in the circled close only while hovered', async () => {
    container = (await setup({ active: true, pending: false }).render()).container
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
    const { store } = setup({ active: true, pending: false }, exitPlanMode)
    container = (await setup({ active: true, pending: false }, exitPlanMode).render()).container
    fireEvent.click(chip())
    expect(exitPlanMode).toHaveBeenCalledTimes(1)
    fireEvent.click(chip())
    expect(exitPlanMode).toHaveBeenCalledTimes(1)
    resolve(null)
    store.set({ value: { active: true, pending: true } })
    await waitFor(async () => {
      await settle()
      expect(container.querySelector('button')).toBeNull()
    })
  })

  it('disables under the locked owner prop', async () => {
    container = (await setup({ active: true, pending: false }, vi.fn(), true).render()).container
    expect((chip()).disabled).toBe(true)
  })

  it('surfaces admission and transport failures while staying visible', async () => {
    const exitPlanMode = vi.fn()
      .mockResolvedValueOnce('host said no')
      .mockRejectedValueOnce(new Error('network down'))
      .mockRejectedValueOnce('socket closed')
    container = (await setup({ active: true, pending: false }, exitPlanMode).render()).container
    fireEvent.click(chip())
    await waitFor(() => { expect(container.querySelector('button')?.getAttribute('title')).toBe('host said no') })
    expect(chip()).toBeTruthy()

    fireEvent.click(chip())
    await waitFor(() => { expect(container.querySelector('button')?.getAttribute('title')).toBe('network down') })

    fireEvent.click(chip())
    await waitFor(() => { expect(container.querySelector('button')?.getAttribute('title')).toBe('socket closed') })
  })

  it('ignores in-flight fulfillment and rejection after unmount', async () => {
    let resolve!: (value: string | null) => void
    const successful = setup(
      { active: true, pending: false },
      vi.fn(() => new Promise<string | null>((done) => { resolve = done })),
    )
    const firstView = await successful.render()
    container = firstView.container
    fireEvent.click(chip())
    firstView.unmount()
    expect(() => { resolve(null) }).not.toThrow()

    let reject!: (reason: unknown) => void
    const exitPlanMode = vi.fn(() => new Promise<string | null>((_done, fail) => { reject = fail }))
    const second = setup({ active: true, pending: false }, exitPlanMode)
    const secondView = await second.render()
    container = secondView.container
    fireEvent.click(chip())
    secondView.unmount()
    expect(() => { reject(new Error('late')) }).not.toThrow()
  })
})
