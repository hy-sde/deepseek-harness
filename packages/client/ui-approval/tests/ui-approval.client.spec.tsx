// @vitest-environment jsdom
/**
 * Approval presentation on the native renderer: the pending request's own
 * settlement lifecycle, the scoped Remote Event consumer, the composer
 * adapter's card input, and the shared decision card's copy, answers,
 * keyboard policy, and risk details.
 *
 * Card and panel mounts go through `mountComponent`; every assertion reads the
 * rendered DOM. Risk details belong to the shared hover card, so this spec
 * covers only that they open, read, and close without answering.
 */
import type { Html } from '@effect/ui/html'
import { Context } from '@deepseek-ai/cordis'
import { createScope, scopeOf } from '@deepseek-ai/dsh-api-session-controller/client'
import type { ToolCallId } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import { mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import { ApprovalCard } from '../src/client/ApprovalCard.ts'
import { ApprovalPanel } from '../src/client/ApprovalPanel.ts'
import type { ApprovalCardInput } from '../src/client/contract/slots.ts'
import { PendingApproval } from '../src/client/contract/slots.ts'
import { apply, inject } from '../src/client/index.ts'
import { apply as nodeApply } from '../src/index.ts'

type ApprovalListener = (
  this: Context,
  request: {
    toolName: string
    callId?: ToolCallId
    reason?: string
    displayReason?: PendingApproval['displayReason']
    signal?: AbortSignal
  },
  next: () => Promise<'unavailable'>,
) => Promise<unknown>

interface PluginBench {
  readonly ctx: Context
  readonly listener: ApprovalListener
  readonly pending: { getSnapshot(): readonly PendingApproval[] }
  readonly registerPendingInteraction: ReturnType<typeof vi.fn>
  readonly disposeSlot: ReturnType<typeof vi.fn>
  readonly disposeLocale: ReturnType<typeof vi.fn>
  readonly register: ReturnType<typeof vi.fn>
  readonly injectSlot: ReturnType<typeof vi.fn>
  readonly shortcuts: ReturnType<typeof vi.fn<(entry: { label: () => string }) => () => void>>
  releasePending(): Promise<void>
  registration(): {
    options: {
      select(props: { pendingInteraction: PendingApproval | undefined }): PendingApproval | null
      inject(): { resolveReason(reason: NonNullable<PendingApproval['displayReason']>): string }
    }
    component: unknown
  }
}

async function setupPlugin(): Promise<PluginBench> {
  const ctx = new Context()
  let listener: ApprovalListener | undefined
  let registration: {
    options: {
      select(props: { pendingInteraction: PendingApproval | undefined }): PendingApproval | null
      inject(): { resolveReason(reason: NonNullable<PendingApproval['displayReason']>): string }
    }
    component: unknown
  } | undefined
  const disposeSlot = vi.fn()
  const disposeLocale = vi.fn()
  const pending = new Map<PendingApproval, () => Promise<void>>()
  const registerPendingInteraction = vi.fn((_precedence: (value: PendingApproval) => number) => (
    value: PendingApproval,
    delegate: () => Promise<void>,
  ) => {
    _precedence(value)
    pending.set(value, delegate)
    return () => { pending.delete(value) }
  })
  const register = vi.fn((
    options: NonNullable<typeof registration>['options'],
    component: unknown,
  ) => {
    registration = { options, component }
    return disposeSlot
  })
  const injectSlot = vi.fn((_name: string, mount: () => () => void) => {
    const dispose = ctx.effect(() => mount())
    return () => { void dispose() }
  })
  ctx.provide('remote', {
    $on: (_event: string, callback: ApprovalListener) => {
      listener = callback
      return () => {}
    },
  } as never)
  ctx.provide('sessions', { scopeOf } as never)
  ctx.provide('uiSession', { registerPendingInteraction } as never)
  ctx.provide('slots', { inject: injectSlot, register, registerFactory: vi.fn() } as never)
  const shortcuts = vi.fn((entry: { label: () => string }) => { entry.label(); return () => {} })
  ctx.provide('shortcuts', { registerFixed: shortcuts } as never)
  ctx.provide('locale', {
    bind: () => (key: string) => key,
    register: vi.fn(() => disposeLocale),
    resolveText: (reason: NonNullable<PendingApproval['displayReason']>) => reason.en,
  } as never)

  const fiber = ctx.plugin({ apply })
  await fiber.await()
  if (listener === undefined) throw new Error('approval listener was not registered')
  return {
    ctx,
    listener,
    pending: { getSnapshot: () => [...pending.keys()] },
    registerPendingInteraction,
    disposeSlot,
    disposeLocale,
    register,
    injectSlot,
    shortcuts,
    async releasePending() {
      const delegates = [...pending.values()]
      pending.clear()
      await Promise.allSettled(delegates.map(delegate => delegate()))
    },
    registration: () => {
      if (registration === undefined) throw new Error('approval slot was not registered')
      return registration
    },
  }
}

const id = (value: string): SessionId => value as SessionId

/** Approval copy as the seat supplies it; the escalation line names the tool. */
const messages: Record<string, string> = {
  waiting: 'Waiting',
  'detail.aria': 'Approval details',
  reject: 'Reject',
  allowOnce: 'Allow once',
  allowAlways: 'Always allow',
}

const t = (key: string, values?: Record<string, unknown>): string => key === 'escalation'
  ? `Tool ${String(values?.toolName)} asks`
  : messages[key] ?? key

let mounted: ComponentMount[] = []

async function mountedComponent(component: unknown, props: object): Promise<ComponentMount> {
  const mount = await mountComponent(component as never, props as never)
  mounted.push(mount)
  return mount
}

beforeEach(() => {
  // jsdom ships neither; the hover card's anchor resolver escapes its id.
  vi.stubGlobal('CSS', { escape: (value: string) => value.replace(/[^a-zA-Z0-9_-]/g, character => `\\${character}`) })
})

afterEach(async () => {
  const closing = mounted
  mounted = []
  await Promise.all(closing.map(mount => mount.dispose()))
  document.body.replaceChildren()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function root(container: HTMLElement): HTMLElement {
  const found = container.querySelector<HTMLElement>('[data-approval-key]')
  if (found === null) throw new Error('approval card is not rendered')
  return found
}

function byText(scope: ParentNode, label: string): HTMLElement | null {
  return [...scope.querySelectorAll<HTMLElement>('*')]
    .find(node => node.children.length === 0 && node.textContent?.trim() === label) ?? null
}

function actionButton(scope: ParentNode, label: string): HTMLButtonElement {
  const found = [...scope.querySelectorAll('button')].find(button => button.textContent?.trim() === label)
  if (found === undefined) throw new Error(`no action labelled ${label}`)
  return found
}

/** Dispatch one key the way a browser reports it, with legacy fields on request. */
function keydown(target: EventTarget, init: KeyboardEventInit, legacy: { keyCode?: number } = {}): boolean {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
  for (const [name, value] of Object.entries(legacy)) Object.defineProperty(event, name, { value })
  return target.dispatchEvent(event)
}

describe('PendingApproval', () => {
  it('resolves once, removes its abort listener, and ignores later abort cleanup', async () => {
    const controller = new AbortController()
    const remove = vi.spyOn(controller.signal, 'removeEventListener')
    const pending = new PendingApproval(id('s1'), {
      toolName: 'bash',
      callId: 'call-1' as ToolCallId,
      reason: 'needs access',
      signal: controller.signal,
    })

    await pending.answer('allowed-once')

    await expect(pending.result).resolves.toBe('allowed-once')
    expect(pending.sessionId).toBe(id('s1'))
    expect(pending.toolName).toBe('bash')
    expect(pending.callId).toBe('call-1')
    expect(pending.reason).toBe('needs access')
    expect(remove).toHaveBeenCalledWith('abort', expect.any(Function))
    expect(() => { pending.abort(new Error('late')) }).not.toThrow()
    expect(() => { pending.delegate() }).not.toThrow()
    await expect(pending.answer('rejected')).rejects.toThrow(/already settled/)
  })

  it('rejects with an already-aborted signal reason', async () => {
    const controller = new AbortController()
    const reason = new Error('host cancelled')
    controller.abort(reason)

    const pending = new PendingApproval(id('s1'), {
      toolName: 'read',
      signal: controller.signal,
    })

    await expect(pending.result).rejects.toBe(reason)
  })

  it('uses a stable fallback when an abort signal supplies no reason', async () => {
    const signal = {
      aborted: true,
      reason: undefined,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    } as unknown as AbortSignal

    const pending = new PendingApproval(id('s1'), { toolName: 'read', signal })

    await expect(pending.result).rejects.toThrow('approval request was aborted')
  })

  it('rejects an unanswered request explicitly without an AbortSignal', async () => {
    const pending = new PendingApproval(id('s1'), { toolName: 'write' })
    const reason = new Error('scope released')

    pending.abort(reason)

    await expect(pending.result).rejects.toBe(reason)
  })

  it('wraps a non-Error answer settlement failure with its cause', async () => {
    const failure = 'resolve failed'
    const completion = Promise.withResolvers<'allowed-once' | 'rejected'>()
    const withResolvers = vi.spyOn(Promise, 'withResolvers').mockImplementationOnce(() => ({
      promise: completion.promise,
      resolve: () => { throw failure },
      reject: completion.reject,
    }))
    const pending = new PendingApproval(id('s1'), { toolName: 'write' })
    withResolvers.mockRestore()

    const settlement = await pending.answer('allowed-once').catch((error: unknown) => error)

    expect(settlement).toBeInstanceOf(Error)
    expect(settlement).toMatchObject({
      message: 'pending approval settlement failed',
      cause: failure,
    })
    completion.resolve('allowed-once')
    await expect(pending.result).resolves.toBe('allowed-once')
  })
})

describe('approval Remote Event consumer', () => {
  it('delegates an event that has no Agent scope', async () => {
    const bench = await setupPlugin()
    const next = vi.fn(() => Promise.resolve<'unavailable'>('unavailable'))

    await expect(bench.listener.call(bench.ctx, { toolName: 'bash' }, next))
      .resolves.toBe('unavailable')
    expect(next).toHaveBeenCalledOnce()
    expect(bench.pending.getSnapshot()).toEqual([])
    expect(bench.register).toHaveBeenCalledOnce()
    expect(bench.shortcuts.mock.calls.map(([entry]) => entry.label())).toEqual(['allow', 'reject'])
  })

  it('publishes one scoped takeover, returns the answer, and keeps stable registrations', async () => {
    const bench = await setupPlugin()
    const scope = createScope(bench.ctx, id('s1'))
    await scope.fiber.await()
    const controller = new AbortController()
    const next = vi.fn(() => Promise.resolve<'unavailable'>('unavailable'))
    const result = bench.listener.call(scope.ctx, {
      toolName: 'bash',
      callId: 'call-1' as ToolCallId,
      reason: 'needs access',
      displayReason: { en: 'Display reason', zh: '展示原因' },
      signal: controller.signal,
    }, next)
    const pending = bench.pending.getSnapshot()[0]!
    const { options, component } = bench.registration()

    expect(component).toBe(ApprovalPanel)
    expect(pending.displayReason).toEqual({ en: 'Display reason', zh: '展示原因' })
    expect(options.inject().resolveReason(pending.displayReason!)).toBe('Display reason')
    expect(options.select({ pendingInteraction: undefined })).toBeNull()
    expect(options.select({ pendingInteraction: pending })).toBe(pending)
    expect(pending).toMatchObject({
      kind: 'approval',
      sessionId: id('s1'),
      toolName: 'bash',
      callId: 'call-1',
      reason: 'needs access',
    })

    await pending.answer('allowed-once')

    await expect(result).resolves.toBe('allowed-once')
    expect(next).not.toHaveBeenCalled()
    expect(bench.pending.getSnapshot()).toEqual([])
    expect(bench.register).toHaveBeenCalledOnce()
    expect(bench.disposeSlot).not.toHaveBeenCalled()
    await scope.fiber.dispose()
  })

  it('propagates request cancellation after removing the pending object', async () => {
    const bench = await setupPlugin()
    const scope = createScope(bench.ctx, id('s1'))
    await scope.fiber.await()
    const controller = new AbortController()
    const reason = new Error('cancelled by host')
    const result = bench.listener.call(scope.ctx, {
      toolName: 'bash',
      signal: controller.signal,
    }, () => Promise.resolve('unavailable'))
    expect(bench.pending.getSnapshot()).toHaveLength(1)

    controller.abort(reason)

    await expect(result).rejects.toBe(reason)
    expect(bench.pending.getSnapshot()).toEqual([])
    expect(bench.disposeSlot).not.toHaveBeenCalled()
    await scope.fiber.dispose()
  })

  it('delegates an active request when its interaction domain unloads', async () => {
    const bench = await setupPlugin()
    const scope = createScope(bench.ctx, id('s1'))
    await scope.fiber.await()
    const next = vi.fn(() => Promise.resolve<'unavailable'>('unavailable'))
    const result = bench.listener.call(scope.ctx, { toolName: 'bash' }, next)
    expect(bench.pending.getSnapshot()).toHaveLength(1)

    await bench.releasePending()

    await expect(result).resolves.toBe('unavailable')
    expect(next).toHaveBeenCalledOnce()
    expect(bench.pending.getSnapshot()).toEqual([])
    await scope.fiber.dispose()
  })

  it('publishes a scoped request without optional request metadata', async () => {
    const bench = await setupPlugin()
    const scope = createScope(bench.ctx, id('s1'))
    await scope.fiber.await()
    const result = bench.listener.call(scope.ctx, { toolName: 'read' }, () => Promise.resolve('unavailable'))
    const pending = bench.pending.getSnapshot()[0]!

    await pending.answer('rejected')

    await expect(result).resolves.toBe('rejected')
    expect(pending).toMatchObject({ toolName: 'read' })
    expect(pending.callId).toBeUndefined()
    expect(pending.reason).toBeUndefined()
    await scope.fiber.dispose()
  })

  it('removes stable registrations with the plugin lifetime', async () => {
    const bench = await setupPlugin()
    await bench.ctx.fiber.dispose()
    expect(bench.disposeSlot).toHaveBeenCalledOnce()
    expect(bench.disposeLocale).toHaveBeenCalledOnce()
  })
})

interface CardCall {
  name: string
  input: ApprovalCardInput
  options: { key?: string } | undefined
}

/** Read the latest factory render the panel requested. */
function cardCall(render: ReturnType<typeof vi.fn>): CardCall {
  const latest = render.mock.calls.at(-1)! as unknown[]
  return {
    name: latest[1] as string,
    input: latest[2] as ApprovalCardInput,
    options: latest[3] as { key?: string } | undefined,
  }
}

/** A factory render that proves the panel asked for the shared card. */
function cardRender(): ReturnType<typeof vi.fn> {
  return vi.fn((...args: unknown[]) => {
    const h = args[0] as Html.H<never>
    return h.span.attr('data-card', 'rendered')
  })
}

async function mountPanel(pending: PendingApproval, resolveReason = (reason: NonNullable<PendingApproval['displayReason']>) => reason.en) {
  const render = cardRender()
  const mount = await mountedComponent(ApprovalPanel, {
    matched: pending,
    resolveReason,
    renderFactorySlot: render,
    t,
  })
  return { mount, render, call: () => cardCall(render) }
}

describe('ApprovalPanel', () => {
  it('asks its factory slot for the shared card with the fallback title and request identity', async () => {
    const pending = new PendingApproval(id('s1'), { toolName: 'bash' })
    const { mount, render, call } = await mountPanel(pending)

    expect(render).toHaveBeenCalledOnce()
    expect(mount.container.querySelector('[data-card="rendered"]')).not.toBeNull()
    expect(call().name).toBe('conversation.approval.card')
    expect(call().options).toEqual({ key: pending.key })
    expect(call().input).toMatchObject({ requestKey: pending.key, title: 'Tool bash asks' })
    expect(call().input.callId).toBeUndefined()
    expect(call().input.description).toBeUndefined()
    expect(call().input.onAlways).toBeUndefined()
  })

  it('follows the UI language for presentation copy and keeps the audit reason intact', async () => {
    const pending = new PendingApproval(id('s1'), {
      toolName: 'bash',
      callId: 'call-1' as ToolCallId,
      reason: 'audit reason',
      displayReason: { en: 'English explanation', zh: '中文说明' },
    })
    const { mount, render, call } = await mountPanel(pending)

    expect(call().input).toMatchObject({ title: 'English explanation', callId: 'call-1' })
    expect(byText(mount.container, 'audit reason')).toBeNull()

    const translated = cardRender()
    mount.setProps({
      matched: pending,
      resolveReason: (reason: NonNullable<PendingApproval['displayReason']>) => reason['zh']!,
      renderFactorySlot: translated,
      t,
    })
    await settle()

    expect(render).toHaveBeenCalledOnce()
    expect(cardCall(translated).input.title).toBe('中文说明')
    expect(pending.reason).toBe('audit reason')
  })

  it('grants the request through the card input and reports it no longer answerable', async () => {
    const pending = new PendingApproval(id('s1'), { toolName: 'bash' })
    const { call } = await mountPanel(pending)
    const input = call().input

    expect(input.canAnswer()).toBe(true)
    await input.onAllow()

    await expect(pending.result).resolves.toBe('allowed-once')
    expect(input.canAnswer()).toBe(false)
  })

  it('refuses the request through the card input', async () => {
    const pending = new PendingApproval(id('s1'), { toolName: 'read' })
    const { call } = await mountPanel(pending)

    await call().input.onReject()

    await expect(pending.result).resolves.toBe('rejected')
  })
})

describe('package entries', () => {
  it('declares its service edges and keeps the Host half inert', () => {
    expect(inject).toEqual(['sessions', 'remote', 'uiSession', 'slots', 'locale'])
    expect(() => { nodeApply() }).not.toThrow()
  })
})

interface CardFixtureProps extends ApprovalCardInput {
  renderSlot?: (h: Html.H<never>, key: string, owner: object) => unknown
  t?: typeof t
  onAlways?: () => Promise<void>
}

function cardInput(pending: PendingApproval, overrides: Partial<CardFixtureProps> = {}): CardFixtureProps {
  return {
    requestKey: pending.key,
    title: `Tool ${pending.toolName} asks`,
    canAnswer: () => pending.answerable,
    onAllow: () => pending.answer('allowed-once'),
    onReject: () => pending.answer('rejected'),
    renderSlot: () => null,
    t,
    ...overrides,
  }
}

async function mountCard(pending: PendingApproval, overrides: Partial<CardFixtureProps> = {}): Promise<ComponentMount> {
  return mountedComponent(ApprovalCard, cardInput(pending, overrides))
}

describe('ApprovalCard', () => {
  it('presents the request, its subject, and only the actions its caller owns', async () => {
    const pending = new PendingApproval(id('s1'), { toolName: 'bash' })
    const mount = await mountCard(pending, {
      requestKey: 'app-approval',
      title: 'Control this app?',
      description: 'Only for this task.',
      subject: { name: 'Calculator', icon: 'data:image/png;base64,aWNvbg==' },
      allowLabel: 'Allow for this task',
      onAlways: async () => {},
    })
    const card = root(mount.container)

    expect(card.getAttribute('data-approval-key')).toBe('app-approval')
    expect(card.getAttribute('aria-busy')).toBe('false')
    expect(byText(card, 'Control this app?')).not.toBeNull()
    expect(byText(card, 'Only for this task.')).not.toBeNull()
    expect(byText(card, 'Calculator')).not.toBeNull()
    expect(card.querySelector('img')?.getAttribute('src')).toBe('data:image/png;base64,aWNvbg==')
    expect(card.querySelector('[role="group"][aria-label="Approval details"]')).not.toBeNull()
    expect(card.querySelector('[data-state="warning"]')).not.toBeNull()
    expect(actionButton(card, 'Reject')).toBeTruthy()
    expect(actionButton(card, 'Allow for this task')).toBeTruthy()
    expect(actionButton(card, 'Always allow')).toBeTruthy()
    expect(card.querySelector('input, textarea, [role="textbox"]')).toBeNull()
  })

  it('renders the correlated detail through the child slot', async () => {
    const pending = new PendingApproval(id('s1'), { toolName: 'bash' })
    const renderSlot = vi.fn((h: Html.H<never>) => h.code.children('pnpm test'))
    const mount = await mountCard(pending, {
      callId: 'call-1' as ToolCallId,
      renderSlot,
    })

    expect(renderSlot).toHaveBeenCalledWith(expect.anything(), 'conversation.approval.detail', { callId: 'call-1' })
    expect(byText(root(mount.container), 'pnpm test')).not.toBeNull()
  })

  it.each(['allow', 'reject', 'always'] as const)('answers %s once and locks the card while it settles', async (choice) => {
    const pending = new PendingApproval(id('s1'), { toolName: 'bash' })
    const decisions = {
      allow: vi.fn(async () => {}),
      reject: vi.fn(async () => {}),
      always: vi.fn(async () => {}),
    }
    const mount = await mountCard(pending, {
      onAllow: decisions.allow,
      onReject: decisions.reject,
      onAlways: decisions.always,
    })
    const card = root(mount.container)
    const accept = actionButton(card, { allow: 'Allow once', reject: 'Reject', always: 'Always allow' }[choice])

    accept.click()
    accept.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await settle()

    const called = Object.entries(decisions).filter(([, callback]) => callback.mock.calls.length > 0)
    expect(called.map(([name]) => name)).toEqual([choice])
    expect(decisions[choice]).toHaveBeenCalledOnce()
    expect(card.getAttribute('aria-busy')).toBe('true')
    expect(actionButton(card, 'Reject').disabled).toBe(true)
    expect(actionButton(card, 'Allow once').disabled).toBe(true)
  })

  it.each([['Enter', 'allow'], ['Escape', 'reject']] as const)(
    'answers the focused container with %s', async (key, decision) => {
      const pending = new PendingApproval(id('s1'), { toolName: 'bash' })
      const onAllow = vi.fn(async () => {})
      const onReject = vi.fn(async () => {})
      const mount = await mountCard(pending, { onAllow, onReject })
      const group = root(mount.container).querySelector<HTMLElement>('[role="group"]')!

      group.focus()
      expect(keydown(group, { key, code: key })).toBe(false)
      await settle()

      expect(decision === 'allow' ? onAllow : onReject).toHaveBeenCalledOnce()
      expect(decision === 'allow' ? onReject : onAllow).not.toHaveBeenCalled()
      expect(root(mount.container).getAttribute('aria-busy')).toBe('true')
    },
  )

  it('leaves button Enter to native activation and ignores unowned, modified, repeated and IME keys', async () => {
    const pending = new PendingApproval(id('s1'), { toolName: 'bash', callId: 'call-1' as ToolCallId })
    const onAllow = vi.fn(async () => {})
    const onReject = vi.fn(async () => {})
    const mount = await mountCard(pending, {
      callId: 'call-1' as ToolCallId,
      renderSlot: (h: Html.H<never>) => h.input.attr('aria-label', 'Approval input'),
      onAllow,
      onReject,
    })
    const card = root(mount.container)
    const group = card.querySelector<HTMLElement>('[role="group"]')!
    const reject = actionButton(card, 'Reject')

    group.focus()
    // Unclaimed keys keep their native meaning; claimed ones suppress the browser default.
    expect(keydown(group, { key: 'Tab', code: 'Tab' })).toBe(true)
    expect(keydown(group, { key: 'Enter', code: 'Enter', ctrlKey: true })).toBe(true)
    expect(keydown(group, { key: 'Escape', code: 'Escape', repeat: true })).toBe(false)
    expect(keydown(group, { key: 'Enter', code: 'Enter', isComposing: true })).toBe(false)
    expect(keydown(group, { key: 'Enter', code: 'Enter' }, { keyCode: 229 })).toBe(false)
    await settle()
    expect(onAllow).not.toHaveBeenCalled()
    expect(onReject).not.toHaveBeenCalled()

    const input = card.querySelector<HTMLInputElement>('input')!
    input.focus()
    expect(keydown(input, { key: 'Enter', code: 'Enter' })).toBe(true)
    await settle()
    expect(onAllow).not.toHaveBeenCalled()

    reject.focus()
    expect(keydown(reject, { key: 'Enter', code: 'Enter' })).toBe(true)
    await settle()
    expect(onReject).not.toHaveBeenCalled()
  })

  it('re-enables the actions when answering fails', async () => {
    const pending = new PendingApproval(id('s1'), { toolName: 'bash' })
    const mount = await mountCard(pending, {
      onAllow: () => Promise.reject(new Error('transport closed')),
    })
    const card = root(mount.container)

    actionButton(card, 'Allow once').click()
    await settle()

    expect(actionButton(card, 'Allow once').disabled).toBe(false)
    expect(card.getAttribute('aria-busy')).toBe('false')
  })

  it('shows risk details without answering and closes them on Escape', async () => {
    vi.useFakeTimers()
    const pending = new PendingApproval(id('s1'), { toolName: 'bash' })
    const onAllow = vi.fn(async () => {})
    const onReject = vi.fn(async () => {})
    const mount = await mountCard(pending, {
      title: 'Control this app?',
      warning: {
        label: 'Risks',
        title: 'Computer use risks',
        detail: 'Background control.\n\nAccount restrictions.\n\nStop in DSH.',
      },
      onAllow,
      onReject,
    })
    const trigger = actionButton(root(mount.container), 'Risks')
    expect(trigger.getAttribute('aria-haspopup')).toBe('dialog')

    trigger.dispatchEvent(new Event('pointerenter'))
    vi.advanceTimersByTime(500)
    await settle()

    const popupId = trigger.getAttribute('data-hover-card-anchor')!
    const popup = document.getElementById(popupId)
    expect(popup).not.toBeNull()
    expect(popup?.querySelector('h3')?.textContent).toBe('Computer use risks')
    expect([...popup!.querySelectorAll('p')].map(paragraph => paragraph.textContent))
      .toEqual(['Background control.', 'Account restrictions.', 'Stop in DSH.'])

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await settle()

    expect(document.getElementById(popupId)).toBeNull()
    expect(onAllow).not.toHaveBeenCalled()
    expect(onReject).not.toHaveBeenCalled()
  })
})
