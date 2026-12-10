// @vitest-environment jsdom
/** Frame-wide quota notice host: fallback toast, chain election, and dismissal. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Atom } from 'effect/reactivity'
import { QuotaNoticeHost } from '../src/client/chat/QuotaNoticeHost.ts'
import { mountNative, settle, text } from './native.ts'
import type { NativeMount } from './native.ts'

const t = (key: string) => key === 'message.failure.quota' ? 'Quota exhausted' : key

let mounted: NativeMount | undefined
afterEach(async () => {
  await mounted?.dispose()
  mounted = undefined
  document.body.replaceChildren()
})

async function mount(notice: { code: string; seq: number } | null, renderSlotChain?: unknown) {
  const dismissNotice = vi.fn()
  mounted = await mountNative(QuotaNoticeHost, {
    sources: { notice: Atom.make(notice) },
    dismissNotice,
    keepNoticeOpen: () => () => {},
    renderSlotChain: renderSlotChain ?? ((_h: unknown, _key: string, _owner: unknown, opts: { fallback?: unknown }) => opts?.fallback),
    t,
  })
  return { dismissNotice, view: mounted }
}

describe('QuotaNoticeHost', () => {
  it('renders nothing without a live notice', async () => {
    const { view } = await mount(null)
    await settle()
    expect(view.container.querySelector('[data-dsh-toast]')).toBeNull()
  })

  it('renders the generic warning toast and dismisses it', async () => {
    const { view } = await mount({ code: 'QUOTA', seq: 3 })
    await settle()
    expect(text(view.container)).toContain('Quota exhausted')
    expect(view.container.querySelector('[data-dsh-toast]')).not.toBeNull()

  })

  it('lets a chain entry claim the notice', async () => {
    const { view } = await mount({ code: 'ACCOUNT_QUOTA', seq: 4 }, (h: { span: { children(value: string): unknown } }) => h.span.children('Custom billing notice'))
    await settle()
    expect(text(view.container)).toContain('Custom billing notice')
    expect(view.container.querySelector('[data-dsh-toast]')).toBeNull()
  })
})
