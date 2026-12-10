// @vitest-environment jsdom
/** Context occupancy: pure computation and the native meter's ring/panel behavior. */
import './composer-dom.ts'
import { afterEach, describe, expect, it } from 'vitest'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { en as commonEn, zh as commonZh } from '@deepseek-ai/dsh-client-locale/src/locales/index.ts'
import { ContextMeter, type ContextMeterProps } from '../src/client/input/ContextMeter.ts'
import { contextOccupancy } from '../src/client/context-occupancy.ts'
import css from '../src/client/input/ContextMeter.module.css'
import { en, zh } from '../src/client/locales.ts'
import type { ContextPressureProjection } from '@deepseek-ai/dsh-token-meter/client'
import { mountComponent, settle, type MountHandle } from './native.ts'

const t = makeTranslate(zh, commonZh) as ContextMeterProps['t']
const tEn = makeTranslate(en, commonEn) as ContextMeterProps['t']
const BREAKDOWN = { systemTokens: 120, toolsTokens: 21_500, messageTokens: 477_000 } as ContextMeterProps['breakdown']
const segmentClass = css.segment
if (segmentClass === undefined) throw new Error('segment class missing from ContextMeter.module.css')

const mounts: MountHandle[] = []
afterEach(async () => {
  for (const mount of mounts.splice(0)) await mount.dispose()
  document.body.replaceChildren()
})

/** Pressure fixtures need the summary-exclusion mark the live projection carries. */
const pressureOf = (value: ContextPressureProjection): ContextMeterProps['pressure'] => value as ContextMeterProps['pressure']

async function meter(pressure: ContextPressureProjection | undefined, breakdown?: ContextMeterProps['breakdown'], translate = t) {
  const mount = await mountComponent(ContextMeter as never, { pressure: pressureOf(pressure ?? {}), breakdown, t: translate })
  mounts.push(mount)
  return mount
}

describe('ContextMeter', () => {
  it('computes occupancy only when both a numerator and capacity are known', () => {
    expect(contextOccupancy({ pressureTokens: 32_000, projectedTokens: 6_000, contextWindow: 128_000 }))
      .toEqual({ percent: 5, usedTokens: 6_000, contextWindow: 128_000 })
    expect(contextOccupancy({ pressureTokens: 32_000, contextWindow: 128_000 }))
      .toEqual({ percent: 25, usedTokens: 32_000, contextWindow: 128_000 })
    expect(contextOccupancy({ pressureTokens: 32_000 })).toBeNull()
    expect(contextOccupancy({ contextWindow: 128_000 })).toBeNull()
    expect(contextOccupancy(undefined)).toBeNull()
    expect(contextOccupancy({ pressureTokens: 300_000, contextWindow: 128_000 })?.percent).toBe(100)
  })

  it('renders nothing until both pressure and capacity are known', async () => {
    for (const pressure of [undefined, { pressureTokens: 32_000 }, { contextWindow: 128_000 }]) {
      const mount = await meter(pressure)
      expect(mount.container.querySelector('button')).toBeNull()
    }
  })

  it('shows the occupancy ring and opens the breakdown panel on click', async () => {
    const mount = await meter({ pressureTokens: 32_000, contextWindow: 128_000 }, BREAKDOWN)
    const trigger = mount.container.querySelector('button')!
    expect(trigger.getAttribute('aria-label')).toBe('上下文已用 25%')
    expect(mount.container.querySelector('[role="dialog"]')).toBeNull()
    trigger.click()
    await settle()
    const panel = mount.container.querySelector('[role="dialog"]')!
    expect(panel.textContent).toContain('~32K / 128K')
    expect(panel.textContent).toContain('25%')
    expect(panel.textContent).toContain('上下文已用')
    expect(panel.textContent).toContain('系统提示词~120')
    expect(panel.textContent).toContain('工具定义~21.5K')
    expect(panel.textContent).toContain('对话消息~477K')
    expect(panel.getElementsByClassName(segmentClass)).toHaveLength(3)
    mount.container.querySelector('button')!.click()
    await settle()
    expect(mount.container.querySelector('[role="dialog"]')).toBeNull()
  })

  it('lets each locale own the headline word order around the reading', async () => {
    const zhMount = await meter({ pressureTokens: 32_000, contextWindow: 128_000 }, BREAKDOWN)
    zhMount.container.querySelector('button')!.click()
    await settle()
    expect(zhMount.container.querySelector('[role="dialog"]')!.textContent).toMatch(/^上下文已用25%/)
    const enMount = await meter({ pressureTokens: 32_000, contextWindow: 128_000 }, BREAKDOWN, tEn)
    enMount.container.querySelector('button')!.click()
    await settle()
    expect(enMount.container.querySelector('[role="dialog"]')!.textContent).toMatch(/^25%of context used/)
  })

  it('draws no bar segment at zero occupancy', async () => {
    const mount = await meter({ pressureTokens: 0, contextWindow: 128_000 }, BREAKDOWN)
    mount.container.querySelector('button')!.click()
    await settle()
    const panel = mount.container.querySelector('[role="dialog"]')!
    expect(panel.getElementsByClassName(segmentClass)).toHaveLength(0)
    expect(panel.textContent).toContain('~0 / 128K')
  })

  it('reads the ring from the projected figure so a compaction shows at once', async () => {
    const mount = await meter({ pressureTokens: 32_000, projectedTokens: 3_000, contextWindow: 128_000 }, BREAKDOWN)
    const trigger = mount.container.querySelector('button')!
    expect(trigger.getAttribute('aria-label')).toBe('上下文已用 2%')
    trigger.click()
    await settle()
    expect(mount.container.querySelector('[role="dialog"]')!.textContent).toContain('~3K / 128K')
  })

  it('omits composition rows while the breakdown projection is absent', async () => {
    const mount = await meter({ pressureTokens: 32_000, contextWindow: 128_000 })
    mount.container.querySelector('button')!.click()
    await settle()
    const panel = mount.container.querySelector('[role="dialog"]')!
    expect(panel.textContent).toContain('~32K / 128K')
    expect(panel.textContent).not.toContain('系统提示词')
    expect(panel.getElementsByClassName(segmentClass)).toHaveLength(1)
  })

  it('closes when capacity disappears and stays closed when it returns', async () => {
    const mount = await meter({ pressureTokens: 32_000, contextWindow: 128_000 }, BREAKDOWN)
    mount.container.querySelector('button')!.click()
    await settle()
    expect(mount.container.querySelector('[role="dialog"]')).not.toBeNull()
    mount.setProps({ pressure: pressureOf({ pressureTokens: 32_000 }), breakdown: BREAKDOWN, t })
    await settle()
    await settle()
    expect(mount.container.querySelector('button')).toBeNull()
    mount.setProps({ pressure: pressureOf({ pressureTokens: 32_000, contextWindow: 128_000 }), breakdown: BREAKDOWN, t })
    await settle()
    await settle()
    expect(mount.container.querySelector('button')!.getAttribute('aria-expanded')).toBe('false')
    expect(mount.container.querySelector('[role="dialog"]')).toBeNull()
  })

  it('closes on outside pointerdown and Escape — but not inside clicks', async () => {
    const mount = await meter({ pressureTokens: 32_000, contextWindow: 128_000 }, BREAKDOWN)
    const trigger = mount.container.querySelector('button')!
    trigger.click()
    await settle()
    const panel = mount.container.querySelector('[role="dialog"]')!
    panel.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    await settle()
    expect(mount.container.querySelector('[role="dialog"]')).not.toBeNull()
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    await settle()
    expect(mount.container.querySelector('[role="dialog"]')).toBeNull()
    trigger.click()
    await settle()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await settle()
    expect(mount.container.querySelector('[role="dialog"]')).toBeNull()
  })
})
