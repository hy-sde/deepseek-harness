// @vitest-environment jsdom
/** Generated Remote methods and settings registrations leave with the plugin fiber. */
import { Context } from '@deepseek-ai/cordis'
import { BrowserHost, Html } from '@effect/ui/html'
import { UiSchema, type View } from '@effect/ui'
import { Effect, Exit, Schema, Scope } from 'effect'
import { AtomRegistry } from 'effect/reactivity'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { StaticRemoteAccess } from '@deepseek-ai/dsh-client-test-runtime'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import {
  SlotOutlet, SlotRegistry,
} from '@deepseek-ai/dsh-client-ui-renderer/client'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { resolveSlotLabel, type PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots'
import TypertRegistry from '@deepseek-ai/dsh-typert-registry'
import { apply as gatewayApply, inject as gatewayInject } from '@deepseek-ai/dsh-api-gateway/client'
import { apply as resourcesApply, inject as resourcesInject } from '@deepseek-ai/dsh-client-resources/client'
import type { PairingRequestId } from '../src/types.ts'
import type { ApprovalState } from '../src/client/pairing-approval.ts'
import type { PairingInjected } from '../src/client/PairingRequests.ts'
import type { LoginLinkState } from '../src/client/login-link-controller.ts'
import type { RemoteConnectionState } from '../src/client/remote-connection-controller.ts'
import type { ConnectionHandle } from '@deepseek-ai/dsh-client-connection/client'
import type { RemoteConnectionContentProps, RemoteConnectionExtensionProps } from '@deepseek-ai/dsh-client-remote-connection/client'
import { en, zh } from '../src/client/locales.ts'
import { apply, inject } from '../src/client/index.ts'

vi.mock('@deepseek-ai/dsh-client-remote-connection/remote', async () => import('./remote-fixture.ts'))

const normalize = (value: string | null): string => (value ?? '').replace(/\s+/g, ' ').trim()
const accessible = (element: Element): boolean => {
  for (let current: Element | null = element; current !== null; current = current.parentElement) {
    if (current.getAttribute('aria-hidden') === 'true') return false
  }
  return true
}
const accessibleName = (element: Element): string => {
  const label = element.getAttribute('aria-label')
  if (label !== null) return normalize(label)
  const labelledBy = element.getAttribute('aria-labelledby')
  if (labelledBy === null) return normalize(element.textContent)
  return normalize(labelledBy.split(/\s+/).map(id => document.getElementById(id)?.textContent ?? '').join(' '))
}
/**
 * Implicit ARIA roles of the elements this spec queries by role, so a native
 * control is found by the role it exposes rather than by an explicit role
 * attribute the platform already gives it.
 */
const implicitRoles: Record<string, (element: Element) => boolean> = {
  button: element => element.tagName === 'BUTTON',
  region: element => element.tagName === 'SECTION'
    && (element.hasAttribute('aria-label') || element.hasAttribute('aria-labelledby')),
  status: element => element.tagName === 'OUTPUT',
}
const hasRole = (element: Element, role: string): boolean => {
  const explicit = element.getAttribute('role')
  return explicit === null ? implicitRoles[role]?.(element) === true : explicit === role
}
const queryRole = (root: ParentNode, role: string, name?: string): HTMLElement | undefined =>
  [...root.querySelectorAll<HTMLElement>('*')].find(element => hasRole(element, role) && accessible(element)
    && (name === undefined || accessibleName(element) === name))
const regions = (root: ParentNode): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('section')]
  .filter(element => (element.hasAttribute('aria-label') || element.hasAttribute('aria-labelledby')) && accessible(element))
const queryRegion = (root: ParentNode, name: string): HTMLElement | undefined =>
  regions(root).find(element => accessibleName(element) === name)
const region = (root: ParentNode, name: string): HTMLElement => {
  const hit = queryRegion(root, name)
  if (hit === undefined) throw new Error(`no region named ${name}`)
  return hit
}
const queryButton = (root: ParentNode, name: string): HTMLButtonElement | undefined =>
  [...root.querySelectorAll<HTMLButtonElement>('button')].find(element => accessibleName(element) === name && accessible(element))
const button = (root: ParentNode, name: string): HTMLButtonElement => {
  const hit = queryButton(root, name)
  if (hit === undefined) throw new Error(`no button named ${name}`)
  return hit
}
const elementByText = (root: ParentNode, text: string): Element | undefined => {
  const wanted = normalize(text)
  let shallow: Element | undefined
  for (const element of root.querySelectorAll('*')) {
    if (normalize(element.textContent) !== wanted) continue
    if (element.children.length === 0) return element
    shallow ??= element
  }
  return shallow
}
const textbox = (root: ParentNode): HTMLInputElement => {
  const hit = root.querySelector<HTMLInputElement>('input')
  if (hit === null) throw new Error('no textbox')
  return hit
}
async function findRole<T extends HTMLElement = HTMLElement>(root: ParentNode, role: string, name?: string): Promise<T> {
  let found: HTMLElement | undefined
  await vi.waitFor(() => {
    found = queryRole(root, role, name)
    expect(found).toBeDefined()
  })
  return found! as T
}
async function findText(root: ParentNode, text: string): Promise<Element> {
  let found: Element | undefined
  await vi.waitFor(() => {
    found = elementByText(root, text)
    expect(found).toBeDefined()
  })
  return found!
}

const ConnectionRead = atomRead('ApplyTest.connection', (state: RemoteConnectionState) => state)
const LinkRead = atomRead('ApplyTest.loginLink', (state: LoginLinkState) => state)
const ApprovalRead = atomRead('ApplyTest.approval', (state: ApprovalState) => state)

const ToggleMessage = UiSchema.TaggedEnum({ Toggle: {} })

const Root = Html.component({
  name: 'RemoteConnectionApplyRoot',
  props: componentProps<PropsRenderSlots<'settings.section' | 'shell.overlay'> & Pick<RemoteConnectionContentProps, 'close'>>(),
  model: componentProps<{ visible: boolean }>(),
  message: ToggleMessage,
}).make({
  init: () => ({ visible: true }),
  update: ($, message) => message._tag === 'Toggle' ? $.set({ visible: !$.model.visible }) : $.model,
  view: (h, model) => h.div.children(
    h.button.attr('type', 'button').on('click', ToggleMessage.Toggle()).children('Toggle settings'),
    model.visible ? h.props.renderSlot(h, 'settings.section', { close: h.props.close }) : null,
    h.props.renderSlot(h, 'shell.overlay', {}),
  ),
})

const Replacement = Html.component({
  name: 'RemoteConnectionApplyReplacement',
  props: componentProps<RemoteConnectionContentProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { connection: { owner: ConnectionRead, select: (_model, props) => props.sources.remoteConnection } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { phase, ticket, remainingSeconds } = h.reads.connection
    return h.section
      .attr('aria-label', 'Custom connection').attr('data-phase', phase)
      .attr('data-ticket', ticket?.id ?? '').attr('data-seconds', String(remainingSeconds))
      .children(
        h.button.attr('type', 'button').on('click', () => { h.props.create(); return undefined }).children('Create'),
        h.button.attr('type', 'button').on('click', () => { h.props.cancel(); return undefined }).children('Cancel'),
        h.button.attr('type', 'button').on('click', () => { h.props.reload(); return undefined }).children('Reload'),
        h.button.attr('type', 'button').on('click', () => { h.props.close(); return undefined }).children('Close'),
      )
  },
})

const replacementPlugin = {
  inject: ['slots'],
  apply(ctx: Context) {
    ctx.slots.inject('settings.remoteConnection.content', () => ctx.slots.register({
      name: 'settings.remoteConnection.content', priority: -1,
    }, Replacement as never))
  },
}

const Extension = Html.component({
  name: 'RemoteConnectionApplyExtension',
  props: componentProps<RemoteConnectionExtensionProps & { label: string }>(),
  model: Schema.Null,
  message: UiSchema.TaggedEnum({}),
  reads: {
    connection: { owner: ConnectionRead, select: (_model, props) => props.sources.remoteConnection },
    link: { owner: LinkRead, select: (_model, props) => props.sources.loginLink },
  },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { phase, ticket } = h.reads.connection
    return h.section.attr('aria-label', h.props.label)
      .attr('data-phase', phase).attr('data-ticket', ticket?.id ?? '')
      .attr('data-link', h.reads.link.phase)
      .children(
        h.input.attr('aria-label', 'Option value'),
        h.button.attr('type', 'button').on('click', () => { h.props.create(); return undefined }).children('Create invitation'),
        h.button.attr('type', 'button').on('click', () => { h.props.cancel(); return undefined }).children('Cancel invitation'),
        h.button.attr('type', 'button').on('click', () => { h.props.reloadLink(); return undefined }).children('Reload link'),
        h.button.attr('type', 'button').on('click', () => { h.props.close(); return undefined }).children('Close settings'),
      )
  },
})

function extensionPlugin(id: string, order: number) {
  return {
    inject: ['slots'],
    apply(ctx: Context) {
      ctx.slots.inject('settings.remoteConnection.extensions', () => ctx.slots.register({
        name: 'settings.remoteConnection.extensions', id, order, inject: () => ({ label: id }),
      }, Extension as never))
    },
  }
}

const PairingExtension = Html.component({
  name: 'RemoteConnectionApplyPairingExtension',
  props: componentProps<RemoteConnectionExtensionProps>(),
  model: Schema.Null,
  message: UiSchema.TaggedEnum({}),
  reads: { approval: { owner: ApprovalRead, select: (_model, props) => props.sources.approval } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const approval = h.reads.approval
    return h.section.attr('aria-label', 'Pairing extension').children(
      h.output.attr('aria-label', 'Approval status')
        .children(approval.available ? approval.notice ?? 'ready' : 'unavailable'),
      h.button.attr('type', 'button').prop('disabled', !approval.available || approval.busy)
        .on('click', () => { void h.props.decide('request-one' as PairingRequestId, 'allow'); return undefined })
        .children('Approve request'),
      h.button.attr('type', 'button')
        .on('click', () => { h.props.dismiss(); return undefined }).children('Dismiss approval'),
    )
  },
})

const pairingExtensionPlugin = {
  inject: ['slots'],
  apply(ctx: Context) {
    ctx.slots.inject('settings.remoteConnection.extensions', () => ctx.slots.register({
      name: 'settings.remoteConnection.extensions', id: 'pairing-options',
    }, PairingExtension as never))
  },
}

const OutletMount = Html.component({
  name: '@dsh/remote-connection-test/outlet',
  props: componentProps<{ request: Record<string, unknown> }>(),
  model: Schema.Null,
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => null,
  update: () => null,
  view: h => SlotOutlet(h, { props: h.props.request as never }) as View.Content<never>,
})

interface MountedRoot {
  readonly container: HTMLDivElement
  dispose(): Promise<void>
}

function mountRoot(slots: SlotRegistry): MountedRoot {
  const container = document.createElement('div')
  container.setAttribute('data-test-root', '')
  document.body.append(container)
  const scope = Scope.makeUnsafe()
  const registry = AtomRegistry.make()
  const program = Effect.gen(function*() {
    yield* BrowserHost.mountEffect(OutletMount as never, {
      request: { runtime: slots.nativeSlots(), key: 'root', owner: {} },
    }, container, { head: false, key: 'remote-connection-apply' })
      .pipe(Effect.provideService(AtomRegistry.AtomRegistry, registry))
    return undefined
  }) as Effect.Effect<void, never, Scope.Scope>
  Effect.runSync(Effect.provideService(program, Scope.Scope, scope))
  return {
    container,
    async dispose() {
      const close = Scope.closeUnsafe(scope, Exit.void)
      if (close !== undefined) Effect.runSync(close)
      registry.dispose()
      container.remove()
      await settle()
    },
  }
}

async function settle(): Promise<void> {
  for (let turn = 0; turn < 16; turn++) await Promise.resolve()
}

const mounted: MountedRoot[] = []
afterEach(async () => {
  for (const root of mounted.splice(0)) await root.dispose()
  document.body.replaceChildren()
})

async function bench(call: ConnectionHandle['rpc']['call'], beforeMount?: (ctx: Context) => Promise<void>, allowed = true) {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await ctx.plugin(TypertRegistry).await()
  ctx.provide('connection', {
    interactions: 'answer', isLoopback: true,
    openWebSocket: () => { throw new Error('This test uses in-process RPC') },
    generation: { getSnapshot: () => undefined, subscribe: () => () => {} },
    state: { getSnapshot: () => undefined, subscribe: () => () => {} },
    reconnect: () => {}, rpc: { call },
    registerGenerationSource: () => () => {},
    start: () => ({ stop: () => {} }),
  } satisfies ConnectionHandle)
  await ctx.plugin({ inject: [...gatewayInject], apply: gatewayApply }).await()
  await ctx.plugin(SlotRegistry).await()
  await ctx.plugin({ inject: [...resourcesInject], apply: resourcesApply }).await()
  new StaticRemoteAccess(ctx, () => allowed)
  const slots = ctx.get('slots') as SlotRegistry
  const close = vi.fn()
  const disposeRoot = slots.register({
    name: 'root',
    children: { 'settings.section': { kind: 'list', scope: 'root' }, 'shell.overlay': { kind: 'list', scope: 'root' } },
    inject: () => ({ close }),
  }, Root as never)
  onTestFinished(disposeRoot)
  const locale = new LocaleRuntime(ctx)
  locale.setLocale('zh')
  ctx.provide('locale', locale)
  slots.installLocale(locale)
  await beforeMount?.(ctx)
  const fiber = ctx.plugin({ inject: [...inject], apply })
  await fiber.await()
  const root = mountRoot(slots)
  mounted.push(root)
  return { ctx, slots, locale, fiber, close, container: root.container }
}

describe('remote connection settings registration', () => {
  it('keeps the Remote mounted without registering settings or polling in Desktop', async () => {
    vi.stubGlobal('dshDesktop', { protocolVersion: 1 })
    onTestFinished(() => { vi.unstubAllGlobals() })
    const call = vi.fn<ConnectionHandle['rpc']['call']>()
    const { ctx, slots } = await bench(call)
    expect(slots.entries('settings.section')).toHaveLength(0)
    expect(slots.entries('shell.overlay')).toHaveLength(0)
    expect(call).not.toHaveBeenCalled()
    expect(ctx.get('remote.remoteConnection')).toBeDefined()
  })

  it('keeps one navigation entry and replaces QR, link login, and pairing approvals together', async () => {
    const status = { url: 'https://host.example/', availability: 'available', loginUrlAllowed: true, ticket: 'none', pollIntervalMs: 1000 }
    const call = vi.fn<ConnectionHandle['rpc']['call']>().mockImplementation(async (_channel, endpoint) => ({
      ok: true, value: endpoint === 'remoteConnection/pairingRequests' ? { requests: [], pollIntervalMs: 1000 }
        : endpoint === 'remoteConnection/loginUrl' ? 'https://host.example/?token=private' : status,
    }))
    const { ctx, slots, fiber, container } = await bench(call)
    await findRole(container, 'button', '生成二维码')
    await findRole(container, 'region', '配对申请')
    expect(queryRegion(container, zh.qrTitle)).toBeTruthy()
    expect(queryRegion(container, zh.addressTitle)).toBeTruthy()
    expect(slots.entries('settings.section')).toHaveLength(1)
    const replacement = ctx.plugin(replacementPlugin)
    await replacement.await()
    await settle()
    expect(queryRegion(container, '配对申请')).toBeUndefined()
    expect(queryRegion(container, zh.addressTitle)).toBeUndefined()
    expect(queryButton(container, '生成二维码')).toBeUndefined()
    expect(queryRegion(container, 'Custom connection')).toBeTruthy()
    expect(slots.entries('settings.section')).toHaveLength(1)
    await replacement.dispose()
    await settle()
    await findRole(container, 'region', '配对申请')
    expect(queryButton(container, '生成二维码')).toBeTruthy()
    expect(queryRegion(container, zh.addressTitle)).toBeTruthy()
    await fiber.dispose()
    expect(slots.entries('settings.remoteConnection.content')).toEqual([])
    expect(slots.entries('shell.overlay')).toEqual([])
  })

  it('registers localized content and removes the section and generated namespace when unloaded', async () => {
    const status = vi.fn<ConnectionHandle['rpc']['call']>().mockImplementation(async (_channel, endpoint) => ({ ok: true, value: endpoint === 'remoteConnection/loginUrl'
      ? 'https://host.example/?token=private' : { url: 'https://host.example/', availability: 'available', loginUrlAllowed: true, ticket: 'none', pollIntervalMs: 1000 } }))
    const { ctx, slots, locale, fiber } = await bench(status)
    await vi.waitFor(() => { expect(status).toHaveBeenCalledWith('/api', 'remoteConnection/status', { args: { id: null } }, expect.any(AbortSignal)) })
    const entry = slots.entries('settings.section')[0]!
    expect(entry.options.id).toBe('remote-connection')
    const face = slots.spec('settings.remoteConnection.content')?.inject
    expect(typeof face?.create).toBe('function')
    expect(typeof face?.cancel).toBe('function')
    expect(typeof face?.reload).toBe('function')
    expect(typeof face?.copyLink).toBe('function')
    expect(typeof face?.reloadLink).toBe('function')
    expect(typeof face?.decide).toBe('function')
    expect(face?.sources).toBeDefined()
    expect(slots.spec('settings.remoteConnection.extensions')?.inject).toBe(face)
    for (const [language, title] of Object.entries({
      zh: '远程连接', en: 'Remote connection', ja: 'リモート接続', es: 'Conexión remota',
      fr: 'Connexion à distance', de: 'Fernverbindung', ru: 'Удалённое подключение', pt: 'Conexão remota',
    })) {
      if (language !== 'zh' && language !== 'en') {
        onTestFinished(locale.addLanguage({ id: language, label: language, fallback: 'en' }))
      }
      locale.setLocale(language)
      expect(resolveSlotLabel(entry.options.label)).toBe(title)
    }
    expect(ctx.get('remote.remoteConnection')).toBeDefined()
    expect(slots.entries('shell.overlay')).toHaveLength(2)
    await fiber.dispose()
    expect(slots.entries('settings.section')).toEqual([])
    expect(slots.entries('settings.remoteConnection.content')).toEqual([])
    expect(slots.spec('settings.remoteConnection.content')).toBeUndefined()
    expect(slots.spec('settings.remoteConnection.extensions')).toBeUndefined()
    expect(ctx.get('remote.remoteConnection')).toBeUndefined()
    expect(slots.entries('shell.overlay')).toEqual([])
  })

  it('keeps the clipboard unchanged when a registered copy action runs before the deployment is read', async () => {
    const write = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined)
    const clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: write } })
    onTestFinished(() => {
      if (clipboardDescriptor === undefined) Reflect.deleteProperty(navigator, 'clipboard')
      else Object.defineProperty(navigator, 'clipboard', clipboardDescriptor)
    })
    const response = Promise.withResolvers<undefined>()
    const call = vi.fn<ConnectionHandle['rpc']['call']>().mockImplementation(async (_channel, endpoint) => {
      if (endpoint === 'remoteConnection/status') await response.promise
      return { ok: true, value: endpoint === 'remoteConnection/loginUrl' ? 'https://host.example/?token=private'
        : { url: 'https://host.example/', availability: 'available', loginUrlAllowed: true, ticket: 'none', pollIntervalMs: 1000 } }
    })
    let ctx: Context | undefined
    // Pairing requests read once the mounted panel asks for them; only the
    // deployment read belongs to this test's gesture sequence.
    const statusReads = (): string[] => call.mock.calls.map(([, endpoint]) => endpoint)
      .filter(endpoint => endpoint === 'remoteConnection/status')
    try {
      const runtime = await bench(call)
      ctx = runtime.ctx
      await vi.waitFor(() => { expect(statusReads()).toHaveLength(1) })
      const face = runtime.slots.spec('settings.remoteConnection.content')!.inject
      expect(face.sources.remoteConnection.getSnapshot().deployment).toBeNull()
      const before = face.sources.loginLink.getSnapshot()
      face.copyLink()
      await settle()
      expect(write).not.toHaveBeenCalled()
      expect(face.sources.loginLink.getSnapshot()).toBe(before)
      expect(statusReads()).toHaveLength(1)
      expect(call.mock.calls.filter(([, endpoint]) => endpoint === 'remoteConnection/loginUrl')).toEqual([])
    } finally {
      response.resolve(undefined)
      await ctx?.fiber.dispose()
    }
  })

  it.each(['status', 'loginUrl'] as const)('aborts an outstanding %s RPC and drains plugin teardown without its network response', async (pendingEndpoint) => {
    const requestSignals: AbortSignal[] = []
    const call = vi.fn<ConnectionHandle['rpc']['call']>().mockImplementation((_channel, endpoint, _data, signal) => {
      if (pendingEndpoint === 'loginUrl' && endpoint === 'remoteConnection/status') {
        return Promise.resolve({ ok: true, value: { url: 'https://host.example/', availability: 'available', loginUrlAllowed: true, ticket: 'none', pollIntervalMs: 1000 } })
      }
      if (signal !== undefined) requestSignals.push(signal)
      return new Promise<never>((_resolve, reject) => {
        signal?.addEventListener('abort', () => { reject(new Error('transport aborted')) }, { once: true })
      })
    })
    const { ctx, slots, fiber } = await bench(call)
    const pluginCalls = (): string[] => call.mock.calls.map(([, endpoint]) => endpoint)
      .filter(endpoint => endpoint !== 'remoteConnection/pairingRequests')
    await vi.waitFor(() => { expect(pluginCalls()).toHaveLength(pendingEndpoint === 'status' ? 1 : 2) })
    expect(pluginCalls()).toEqual(pendingEndpoint === 'status'
      ? ['remoteConnection/status']
      : ['remoteConnection/status', 'remoteConnection/loginUrl'])
    expect(requestSignals.every(signal => !signal.aborted)).toBe(true)
    await fiber.dispose()
    expect(requestSignals.every(signal => signal.aborted)).toBe(true)
    expect(ctx.get('remote.remoteConnection')).toBeUndefined()
    expect(slots.entries('settings.section')).toEqual([])
    expect(slots.entries('settings.remoteConnection.content')).toEqual([])
  })

  it('appends ordered options without replacing the cards and keeps other entries and login state when one unloads', async () => {
    const call = vi.fn<ConnectionHandle['rpc']['call']>().mockImplementation(async (_channel, endpoint) => {
      if (endpoint === 'remoteConnection/pairingRequests') return { ok: true, value: { requests: [], pollIntervalMs: 60_000 } }
      if (endpoint === 'remoteConnection/loginUrl') return { ok: true, value: 'https://host.example/?token=private' }
      if (endpoint === 'remoteConnection/create') {
        return { ok: true, value: { id: 'extension-invitation', url: 'https://host.example/?login=qr#private', lifetimeMs: 120_000 } }
      }
      if (endpoint === 'remoteConnection/cancel') return { ok: true, value: 'cancelled' }
      return { ok: true, value: { url: 'https://host.example/', availability: 'available', loginUrlAllowed: true, ticket: 'none', pollIntervalMs: 60_000 } }
    })
    const { ctx, slots, close, container } = await bench(call)
    button(container, zh.generate).click()
    const qr = await findRole(container, 'img', zh.qr)
    const later = ctx.plugin(extensionPlugin('Later options', 20))
    await later.await()
    await settle()
    const laterRegion = region(container, 'Later options')
    const laterInput = textbox(laterRegion)
    laterInput.value = 'Keep this draft'
    laterInput.dispatchEvent(new Event('input', { bubbles: true }))
    const earlier = ctx.plugin(extensionPlugin('Earlier options', 10))
    await earlier.await()
    await settle()
    const earlierRegion = region(container, 'Earlier options')
    expect(regions(container)).toEqual(
      [zh.title, zh.addressTitle, zh.qrTitle, zh['pairing.title'], 'Earlier options', 'Later options']
        .map(name => region(container, name)),
    )
    expect(queryRole(container, 'img', zh.qr)).toBe(qr)
    expect(earlierRegion.dataset).toMatchObject({ phase: 'pending', ticket: 'extension-invitation', link: 'ready' })
    expect(laterRegion.dataset).toMatchObject({ phase: 'pending', ticket: 'extension-invitation', link: 'ready' })
    button(earlierRegion, 'Reload link').click()
    await vi.waitFor(() => { expect(call.mock.calls.filter(([, endpoint]) => endpoint === 'remoteConnection/loginUrl')).toHaveLength(2) })
    button(earlierRegion, 'Close settings').click()
    expect(close).toHaveBeenCalledOnce()

    await earlier.dispose()
    await settle()
    expect(queryRegion(container, 'Earlier options')).toBeUndefined()
    expect(region(container, 'Later options')).toBe(laterRegion)
    expect(textbox(laterRegion).value).toBe('Keep this draft')
    expect(queryRole(container, 'img', zh.qr)).toBe(qr)
    button(laterRegion, 'Cancel invitation').click()
    await vi.waitFor(() => { expect(laterRegion.dataset.phase).toBe('cancelled') })
    expect(queryRole(container, 'img', zh.qr)).toBeUndefined()
    button(laterRegion, 'Create invitation').click()
    await findRole(container, 'img', zh.qr)
    await later.dispose()
    await settle()
    expect(queryRegion(container, 'Later options')).toBeUndefined()
    expect(queryRole(container, 'img', zh.qr)).toBeTruthy()
    expect(slots.entries('settings.section')).toHaveLength(1)
    expect(call.mock.calls.filter(([, endpoint]) => endpoint === 'remoteConnection/create')).toHaveLength(2)
  })

  it('shares an existing invitation with replacement content and restores its remaining lifetime on unload', async () => {
    const clock = vi.spyOn(performance, 'now').mockReturnValue(1000)
    onTestFinished(() => { clock.mockRestore() })
    const status = { url: 'https://host.example/', availability: 'available', loginUrlAllowed: true, ticket: 'pending', pollIntervalMs: 60_000 }
    const call = vi.fn<ConnectionHandle['rpc']['call']>().mockImplementation(async (_channel, endpoint) => {
      if (endpoint === 'remoteConnection/pairingRequests') return { ok: true, value: { requests: [], pollIntervalMs: 60_000 } }
      if (endpoint === 'remoteConnection/loginUrl') return { ok: true, value: 'https://host.example/?token=private' }
      if (endpoint === 'remoteConnection/create') {
        return { ok: true, value: { id: 'invitation-a', url: 'https://host.example/?login=qr#private', lifetimeMs: 120_000 } }
      }
      return { ok: true, value: status }
    })
    const { ctx, slots, close, container } = await bench(call)
    button(container, '生成二维码').click()
    await findRole(container, 'img', '一次性登录二维码')
    const extension = ctx.plugin(extensionPlugin('Connection options', 0))
    await extension.await()
    await settle()
    const options = region(container, 'Connection options')
    const optionsInput = textbox(options)
    optionsInput.value = 'Keep this draft'
    optionsInput.dispatchEvent(new Event('input', { bubbles: true }))

    const replacement = ctx.plugin(replacementPlugin)
    await replacement.await()
    await settle()
    const custom = region(container, 'Custom connection')
    expect(queryRegion(container, '远程连接')).toBeUndefined()
    expect(slots.entries('settings.section')).toHaveLength(1)
    expect(custom.dataset).toMatchObject({ phase: 'pending', ticket: 'invitation-a', seconds: '120' })
    expect(region(container, 'Connection options')).toBe(options)
    expect(options.dataset).toMatchObject({ phase: 'pending', ticket: 'invitation-a' })
    clock.mockReturnValue(6000)
    button(container, 'Reload').click()
    await vi.waitFor(() => { expect(custom.dataset.seconds).toBe('115') })
    expect(call).toHaveBeenLastCalledWith('/api', 'remoteConnection/status', { args: { id: 'invitation-a' } }, expect.any(AbortSignal))
    button(container, 'Close').click()
    expect(close).toHaveBeenCalledOnce()

    await replacement.dispose()
    await settle()
    expect(queryRegion(container, 'Custom connection')).toBeUndefined()
    expect(queryRole(container, 'img', '一次性登录二维码')).toBeTruthy()
    expect(queryRole(container, 'timer')?.textContent).toBe('115 秒后过期')
    expect(textbox(options).value).toBe('Keep this draft')
    expect(slots.entries('settings.section')).toHaveLength(1)
    expect(call.mock.calls.filter(([, endpoint]) => endpoint === 'remoteConnection/create')).toHaveLength(1)
  })

  it('activates early replacement registrations with the owner and delegates creation and cancellation', async () => {
    const call = vi.fn<ConnectionHandle['rpc']['call']>().mockImplementation(async (_channel, endpoint) => {
      if (endpoint === 'remoteConnection/pairingRequests') return { ok: true, value: { requests: [], pollIntervalMs: 60_000 } }
      if (endpoint === 'remoteConnection/loginUrl') return { ok: true, value: 'https://host.example/?token=private' }
      if (endpoint === 'remoteConnection/create') {
        return { ok: true, value: { id: 'invitation-b', url: 'https://host.example/?login=qr#private', lifetimeMs: 120_000 } }
      }
      if (endpoint === 'remoteConnection/cancel') return { ok: true, value: 'cancelled' }
      return { ok: true, value: { url: 'https://host.example/', availability: 'available', loginUrlAllowed: true, ticket: 'none', pollIntervalMs: 60_000 } }
    })
    const { ctx, slots, fiber, container } = await bench(call, async (ctx) => {
      await ctx.plugin(replacementPlugin).await()
      await ctx.plugin(extensionPlugin('Connection options', 0)).await()
      expect(ctx.slots.entries('settings.remoteConnection.content')).toEqual([])
      expect(ctx.slots.entries('settings.remoteConnection.extensions')).toEqual([])
    })
    const custom = await findRole(container, 'region', 'Custom connection')
    await vi.waitFor(() => { expect(custom.dataset.phase).toBe('ready') })
    button(container, 'Create').click()
    await vi.waitFor(() => { expect(custom.dataset).toMatchObject({ phase: 'pending', ticket: 'invitation-b' }) })
    expect(region(container, 'Connection options').dataset).toMatchObject({ phase: 'pending', ticket: 'invitation-b' })
    button(container, 'Cancel').click()
    await vi.waitFor(() => { expect(custom.dataset.phase).toBe('cancelled') })
    expect(custom.dataset.ticket).toBe('')
    expect(call).toHaveBeenLastCalledWith('/api', 'remoteConnection/cancel', { args: { id: 'invitation-b' } }, expect.any(AbortSignal))
    expect(slots.entries('settings.section')).toHaveLength(1)
    await fiber.dispose()
    await settle()
    expect(queryRegion(container, 'Custom connection')).toBeUndefined()
    expect(slots.entries('settings.remoteConnection.content')).toEqual([])
    expect(slots.entries('settings.remoteConnection.extensions')).toEqual([])
    expect(slots.spec('settings.remoteConnection.extensions')).toBeUndefined()
    await ctx.plugin({ inject: [...inject], apply }).await()
    await settle()
    const restored = region(container, 'Custom connection')
    await vi.waitFor(() => { expect(restored.dataset.phase).toBe('ready') })
    expect(restored.dataset.ticket).toBe('')
    expect(region(container, 'Connection options').dataset.ticket).toBe('')
    expect(slots.entries('settings.section')).toHaveLength(1)
    button(container, 'Create').click()
    await vi.waitFor(() => { expect(restored.dataset).toMatchObject({ phase: 'pending', ticket: 'invitation-b' }) })
    expect(region(container, 'Connection options').dataset).toMatchObject({ phase: 'pending', ticket: 'invitation-b' })
  })

  it('keeps copy feedback in the shell after the settings panel closes and localizes failures', async () => {
    const write = vi.fn().mockResolvedValue(undefined)
    const clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: write } })
    onTestFinished(() => {
      if (clipboardDescriptor === undefined) Reflect.deleteProperty(navigator, 'clipboard')
      else Object.defineProperty(navigator, 'clipboard', clipboardDescriptor)
    })
    const url = 'https://host.example/?token=private-login-token'
    const call = vi.fn<ConnectionHandle['rpc']['call']>().mockImplementation(async (_channel, endpoint) => ({
      ok: true, value: endpoint === 'remoteConnection/pairingRequests' ? { requests: [], pollIntervalMs: 60_000 }
        : endpoint === 'remoteConnection/loginUrl' ? url
          : { url: 'https://host.example/', availability: 'available', loginUrlAllowed: true, ticket: 'none', pollIntervalMs: 1000 },
    }))
    const { ctx, container } = await bench(call)
    const copy = await findRole<HTMLButtonElement>(container, 'button', zh.copyLink)
    await findText(container, url)
    copy.click()
    await findText(container, zh.linkCopied)
    expect(write).toHaveBeenCalledWith(url)
    expect(queryRole(container, 'alert')?.textContent).toBe(zh.linkCopied)
    expect(elementByText(container, zh.linkWarning)).toBeTruthy()
    button(container, 'Toggle settings').click()
    await settle()
    expect(queryRegion(container, zh.title)).toBeUndefined()
    expect(queryRole(container, 'alert')?.textContent).toBe(zh.linkCopied)
    button(container, 'Toggle settings').click()
    await settle()
    expect(elementByText(container, zh.linkWarning)).toBeUndefined()
    write.mockRejectedValueOnce(new Error('clipboard permission'))
    button(container, zh.copyLink).click()
    await findText(container, zh.copyFailed)
    expect(elementByText(container, zh.linkWarning)).toBeUndefined()
    expect(elementByText(container, url)).toBeTruthy()
    button(container, zh.copyLink).click()
    await findText(container, zh.linkWarning)
    expect(queryRole(container, 'alert')?.textContent).toBe(zh.linkCopied)
    call.mockImplementation(async (_channel, endpoint) => ({
      ok: true, value: endpoint === 'remoteConnection/pairingRequests' ? { requests: [], pollIntervalMs: 60_000 }
        : endpoint === 'remoteConnection/loginUrl' ? `${url}-new`
          : { url: 'https://host.example/', availability: 'available', loginUrlAllowed: true, ticket: 'none', pollIntervalMs: 1000 },
    }))
    ctx.emit('connection/reset')
    await findText(container, `${url}-new`)
    expect(elementByText(container, zh.linkWarning)).toBeUndefined()
    expect(queryRole(container, 'alert')).toBeUndefined()
    vi.useFakeTimers()
    try {
      button(container, zh.copyLink).click()
      expect(write).toHaveBeenLastCalledWith(`${url}-new`)
      await settle()
      expect(queryRole(container, 'alert')?.textContent).toBe(zh.linkCopied)
      vi.advanceTimersByTime(4000)
      await settle()
      expect(queryRole(container, 'alert')).toBeUndefined()
      expect(elementByText(container, zh.linkWarning)).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps a late clipboard outcome in the shell without warning a reopened settings panel', async () => {
    const writing = Promise.withResolvers<undefined>()
    const write = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined).mockReturnValueOnce(writing.promise)
    const clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: write } })
    onTestFinished(() => {
      writing.resolve(undefined)
      if (clipboardDescriptor === undefined) Reflect.deleteProperty(navigator, 'clipboard')
      else Object.defineProperty(navigator, 'clipboard', clipboardDescriptor)
    })
    const url = 'https://host.example/?token=private-login-token'
    const call = vi.fn<ConnectionHandle['rpc']['call']>().mockImplementation(async (_channel, endpoint) => ({
      ok: true, value: endpoint === 'remoteConnection/pairingRequests' ? { requests: [], pollIntervalMs: 60_000 }
        : endpoint === 'remoteConnection/loginUrl' ? url
          : { url: 'https://host.example/', availability: 'available', loginUrlAllowed: true, ticket: 'none', pollIntervalMs: 1000 },
    }))
    const { container } = await bench(call)
    await findText(container, url)
    button(container, zh.copyLink).click()
    expect(write).toHaveBeenCalledExactlyOnceWith(url)
    button(container, 'Toggle settings').click()
    await vi.waitFor(() => { expect(queryRegion(container, zh.title)).toBeUndefined() })
    await settle()
    button(container, 'Toggle settings').click()
    await settle()
    expect(button(container, zh.copyLink).disabled).toBe(true)
    writing.resolve(undefined)
    await writing.promise
    await findText(container, zh.linkCopied)
    expect(elementByText(container, zh.linkWarning)).toBeUndefined()
    expect(elementByText(container, url)).toBeTruthy()
    await vi.waitFor(() => { expect(button(container, zh.copyLink).disabled).toBe(false) })
    button(container, zh.copyLink).click()
    await findText(container, zh.linkWarning)
    expect(write).toHaveBeenCalledTimes(2)
    expect(call.mock.calls.filter(([, endpoint]) => endpoint === 'remoteConnection/loginUrl')).toHaveLength(1)
  })

  it('shows and copies a loopback login link, then drops it when the Host stops permitting it', async () => {
    const write = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined)
    const clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: write } })
    onTestFinished(() => {
      if (clipboardDescriptor === undefined) Reflect.deleteProperty(navigator, 'clipboard')
      else Object.defineProperty(navigator, 'clipboard', clipboardDescriptor)
    })
    let loginUrlAllowed = false
    const url = 'http://127.0.0.1:5432/'
    const link = `${url}?token=private`
    const call = vi.fn<ConnectionHandle['rpc']['call']>().mockImplementation(async (_channel, endpoint) => ({
      ok: true, value: endpoint === 'remoteConnection/pairingRequests' ? { requests: [], pollIntervalMs: 60_000 }
        : endpoint === 'remoteConnection/loginUrl' ? link
          : { url, availability: loginUrlAllowed ? 'unreachable-host' : 'untrusted-host', loginUrlAllowed, ticket: 'none', pollIntervalMs: 1000 },
    }))
    const { ctx, slots, container } = await bench(call)
    const statusReads = (): string[] => call.mock.calls.map(([, endpoint]) => endpoint)
      .filter(endpoint => endpoint === 'remoteConnection/status')
    await vi.waitFor(() => { expect(statusReads()).toHaveLength(1) })
    ctx.emit('connection/reset')
    await vi.waitFor(() => { expect(statusReads()).toHaveLength(2) })
    expect(call.mock.calls.filter(([, endpoint]) => endpoint === 'remoteConnection/loginUrl')).toEqual([])
    const face = slots.spec('settings.remoteConnection.content')!.inject
    await vi.waitFor(() => { expect(face.sources.remoteConnection.getSnapshot().deployment?.availability).toBe('untrusted-host') })
    face.copyLink()
    await vi.waitFor(() => { expect(write).toHaveBeenCalledExactlyOnceWith(url) })
    await vi.waitFor(() => { expect(face.sources.loginLink.getSnapshot().notice).toBe('linkCopied') })
    expect(face.sources.loginLink.getSnapshot().copied).toBe(false)
    loginUrlAllowed = true
    ctx.emit('connection/reset')
    await vi.waitFor(() => { expect(call.mock.calls.filter(([, endpoint]) => endpoint === 'remoteConnection/loginUrl')).toHaveLength(1) })
    await vi.waitFor(() => { expect(face.sources.loginLink.getSnapshot().url).toBe(link) })
    const address = region(container, zh.addressTitle)
    expect(elementByText(address, link)).toBeTruthy()
    expect(queryRegion(container, zh.qrTitle)).toBeUndefined()
    button(address, zh.copyLink).click()
    await findText(container, zh.linkWarning)
    expect(write).toHaveBeenLastCalledWith(link)
    loginUrlAllowed = false
    ctx.emit('connection/reset')
    await vi.waitFor(() => { expect(face.sources.remoteConnection.getSnapshot().deployment?.availability).toBe('untrusted-host') })
    expect(call.mock.calls.filter(([, endpoint]) => endpoint === 'remoteConnection/status')).toHaveLength(4)
    ctx.emit('connection/reset')
    await vi.waitFor(() => { expect(face.sources.remoteConnection.getSnapshot().deployment?.loginUrlAllowed).toBe(false) })
    expect(call.mock.calls.filter(([, endpoint]) => endpoint === 'remoteConnection/status')).toHaveLength(5)
    expect(call.mock.calls.filter(([, endpoint]) => endpoint === 'remoteConnection/loginUrl')).toHaveLength(1)
    expect(face.sources.loginLink.getSnapshot().url).toBeNull()
    expect(elementByText(container, link)).toBeUndefined()
    expect(elementByText(container, zh.linkWarning)).toBeUndefined()
    face.reloadLink()
    expect(call.mock.calls.filter(([, endpoint]) => endpoint === 'remoteConnection/loginUrl')).toHaveLength(1)
    face.copyLink()
    await vi.waitFor(() => { expect(write).toHaveBeenCalledTimes(3) })
    await vi.waitFor(() => { expect(face.sources.loginLink.getSnapshot().notice).toBe('linkCopied') })
    expect(write).toHaveBeenLastCalledWith(url)
    expect(face.sources.loginLink.getSnapshot().copied).toBe(false)
  })

  it('requests a new link when the advertised address changes between eligible addresses', async () => {
    const previous = 'https://host.example/'
    const local = 'http://127.0.0.1/'
    let address = previous
    const nextRead = Promise.withResolvers<string>()
    const call = vi.fn<ConnectionHandle['rpc']['call']>().mockImplementation(async (_channel, endpoint) => {
      if (endpoint === 'remoteConnection/loginUrl') {
        return { ok: true, value: address === local ? await nextRead.promise : `${previous}?token=previous` }
      }
      return { ok: true, value: { url: address, availability: address === local ? 'unreachable-host' : 'available',
        loginUrlAllowed: true, ticket: 'none', pollIntervalMs: 1000 } }
    })
    const { slots } = await bench(call)
    onTestFinished(() => { nextRead.resolve(`${local}?token=local`) })
    const face = slots.spec('settings.remoteConnection.content')!.inject
    await vi.waitFor(() => { expect(face.sources.loginLink.getSnapshot().url).toBe(`${previous}?token=previous`) })
    address = local
    face.reload()
    await vi.waitFor(() => { expect(face.sources.remoteConnection.getSnapshot().deployment?.url).toBe(local) })
    expect(face.sources.loginLink.getSnapshot().url).toBeNull()
    nextRead.resolve(`${local}?token=local`)
    await vi.waitFor(() => { expect(face.sources.loginLink.getSnapshot().url).toBe(`${local}?token=local`) })
  })

  it.each(['en', 'zh'] as const)('copies the clean address after a credential read fails and reports clipboard outcomes in %s', async (language) => {
    const copy = language === 'en' ? en : zh
    const write = vi.fn<(text: string) => Promise<void>>().mockRejectedValueOnce(new Error('clipboard permission')).mockResolvedValue(undefined)
    const clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: write } })
    onTestFinished(() => {
      if (clipboardDescriptor === undefined) Reflect.deleteProperty(navigator, 'clipboard')
      else Object.defineProperty(navigator, 'clipboard', clipboardDescriptor)
    })
    const url = 'https://host.example/'
    const call = vi.fn<ConnectionHandle['rpc']['call']>().mockImplementation(async (_channel, endpoint) => {
      if (endpoint === 'remoteConnection/loginUrl') throw new Error('credential transport unavailable')
      return { ok: true, value: endpoint === 'remoteConnection/pairingRequests' ? { requests: [], pollIntervalMs: 60_000 }
        : { url, availability: 'available', loginUrlAllowed: true, ticket: 'none', pollIntervalMs: 1000 } }
    })
    const { slots, locale, container } = await bench(call)
    locale.setLocale(language)
    const face = slots.spec('settings.remoteConnection.content')!.inject
    await vi.waitFor(() => { expect(face.sources.loginLink.getSnapshot().phase).toBe('error') })
    const address = region(container, copy.addressTitle)
    const action = button(address, copy.copyLink)
    expect(elementByText(address, url)).toBeTruthy()
    expect(queryRole(address, 'alert')).toBeUndefined()
    expect(queryButton(address, copy.retry)).toBeUndefined()
    expect(action.disabled).toBe(false)
    action.click()
    await findText(container, copy.copyFailed)
    expect(write).toHaveBeenLastCalledWith(url)
    expect(elementByText(container, copy.linkWarning)).toBeUndefined()
    action.click()
    await findText(container, copy.linkCopied)
    expect(write).toHaveBeenCalledTimes(2)
    expect(write).toHaveBeenLastCalledWith(url)
    expect(button(address, copy.copyLink)).toBe(action)
    expect(elementByText(container, copy.linkWarning)).toBeUndefined()
    expect(button(container, copy.generate).disabled).toBe(false)
    expect(call.mock.calls.filter(([, endpoint]) => endpoint === 'remoteConnection/loginUrl')).toHaveLength(1)
  })

  it('keeps plugin disposal pending until a clipboard write settles', async () => {
    let finish!: () => void
    const pendingWrite = new Promise<void>((resolve) => { finish = resolve })
    const write = vi.fn(() => pendingWrite)
    const descriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: write } })
    onTestFinished(() => {
      if (descriptor === undefined) Reflect.deleteProperty(navigator, 'clipboard')
      else Object.defineProperty(navigator, 'clipboard', descriptor)
    })
    const call = vi.fn<ConnectionHandle['rpc']['call']>().mockImplementation(async (_channel, endpoint) => ({
      ok: true, value: endpoint === 'remoteConnection/pairingRequests' ? { requests: [], pollIntervalMs: 60_000 }
        : endpoint === 'remoteConnection/loginUrl' ? 'https://host.example/?token=private'
          : { url: 'https://host.example/', availability: 'available', loginUrlAllowed: true, ticket: 'none', pollIntervalMs: 1000 },
    }))
    const { slots, fiber, container } = await bench(call)
    const copy = await findRole<HTMLButtonElement>(container, 'button', zh.copyLink)
    await vi.waitFor(() => { expect(copy.disabled).toBe(false) })
    try {
      copy.click()
      expect(write).toHaveBeenCalledOnce()
      let disposed = false
      const disposal = fiber.dispose().then(() => { disposed = true })
      await vi.waitFor(() => { expect(slots.entries('settings.section')).toEqual([]) })
      expect(disposed).toBe(false)
      finish()
      await disposal
      await settle()
      expect(disposed).toBe(true)
      expect(queryRole(container, 'alert')).toBeUndefined()
    } finally {
      finish()
    }
  })
})

function approvalFace(slots: SlotRegistry): PairingInjected {
  const face = slots.spec('settings.remoteConnection.content')?.inject
  if (face === undefined) throw new Error('Missing connection settings injection')
  return face
}

it('submits approval through the shared namespace and keeps its notice outside Settings', async () => {
  const call = vi.fn<ConnectionHandle['rpc']['call']>().mockImplementation(async (_channel, endpoint) => ({
    ok: true, value: endpoint === 'remoteConnection/decidePairing' ? 'approved'
      : endpoint === 'remoteConnection/loginUrl' ? 'https://host.example/?token=private'
        : { url: 'https://host.example/', availability: 'available', loginUrlAllowed: true, ticket: 'none', pollIntervalMs: 1000 },
  }))
  const { slots, fiber } = await bench(call)
  const face = approvalFace(slots)
  await face.decide('request-one' as PairingRequestId, 'allow')
  expect(call).toHaveBeenCalledWith('/api', 'remoteConnection/decidePairing', { args: { id: 'request-one', decision: 'allow' } }, expect.any(AbortSignal))
  expect(face.sources.approval.getSnapshot().notice).toBe('approved')
  expect(slots.entries('shell.overlay')).toHaveLength(2)
  face.dismiss()
  expect(face.sources.approval.getSnapshot().notice).toBeNull()
  await fiber.dispose()
  expect(face.sources.approval.getSnapshot().available).toBe(false)
})

it('shares owner approval with appended options across panel replacement', async () => {
  const decision = Promise.withResolvers<{ ok: true; value: 'approved' }>()
  onTestFinished(() => { decision.resolve({ ok: true, value: 'approved' }) })
  let approved = false
  const call = vi.fn<ConnectionHandle['rpc']['call']>().mockImplementation(async (_channel, endpoint) => {
    if (endpoint === 'remoteConnection/decidePairing') {
      const result = await decision.promise
      approved = true
      return result
    }
    if (endpoint === 'remoteConnection/pairingRequests') return { ok: true, value: {
      requests: approved ? [] : [{ id: 'request-one', code: 'ABCD2345', authority: 'https://host.example', sourceIp: '192.0.2.17', expiresInMs: 60000 }],
      pollIntervalMs: 1000,
    } }
    return { ok: true, value: endpoint === 'remoteConnection/loginUrl' ? 'https://host.example/?token=private'
      : { url: 'https://host.example/', availability: 'available', loginUrlAllowed: true, ticket: 'none', pollIntervalMs: 1000 } }
  })
  const { ctx, slots, fiber, container } = await bench(call)
  const extension = ctx.plugin(pairingExtensionPlugin)
  await extension.await()
  await settle()
  const approval = await findRole(container, 'button', zh['pairing.approve'])
  const options = region(container, 'Pairing extension')
  expect(queryRole(options, 'status', 'Approval status')?.textContent).toBe('ready')
  button(options, 'Approve request').click()
  await settle()
  expect(approval.hasAttribute('disabled')).toBe(true)
  expect(button(options, 'Approve request').hasAttribute('disabled')).toBe(true)
  decision.resolve({ ok: true, value: 'approved' })
  await findText(container, zh['pairing.approved'])
  expect(queryRole(options, 'status', 'Approval status')?.textContent).toBe('approved')
  expect(elementByText(container, 'ABCD 2345')).toBeUndefined()
  expect(call).toHaveBeenCalledWith('/api', 'remoteConnection/decidePairing', { args: { id: 'request-one', decision: 'allow' } }, expect.any(AbortSignal))
  const replacement = ctx.plugin(replacementPlugin)
  await replacement.await()
  await settle()
  expect(queryRegion(container, '配对申请')).toBeUndefined()
  expect(queryRole(options, 'status', 'Approval status')?.textContent).toBe('approved')
  button(options, 'Dismiss approval').click()
  await settle()
  expect(elementByText(container, zh['pairing.approved'])).toBeUndefined()
  expect(approvalFace(slots).sources.approval.getSnapshot().notice).toBeNull()
  await extension.dispose()
  await settle()
  expect(queryRegion(container, 'Pairing extension')).toBeUndefined()
  expect(queryRegion(container, 'Custom connection')).toBeTruthy()
  await fiber.dispose()
})

it('preserves QR navigation while refusing pairing controls and reads without owner access', async () => {
  const call = vi.fn<ConnectionHandle['rpc']['call']>().mockImplementation(async (_channel, endpoint) => ({
    ok: true, value: endpoint === 'remoteConnection/loginUrl' ? 'https://host.example/?token=private'
      : { url: 'https://host.example/', availability: 'available', loginUrlAllowed: true, ticket: 'none', pollIntervalMs: 1000 },
  }))
  const { ctx, slots, fiber, container } = await bench(call, undefined, false)
  await ctx.plugin(pairingExtensionPlugin).await()
  await settle()
  await findRole(container, 'button', '生成二维码')
  expect(slots.entries('settings.section')).toHaveLength(1)
  expect(slots.entries('shell.overlay').map(entry => entry.options.id)).toEqual(['remote-connection-copy'])
  expect(queryRegion(container, '配对申请')).toBeUndefined()
  const options = region(container, 'Pairing extension')
  expect(queryRole(options, 'status', 'Approval status')?.textContent).toBe('unavailable')
  expect(button(options, 'Approve request').hasAttribute('disabled')).toBe(true)
  await approvalFace(slots).decide('request-one' as PairingRequestId, 'allow')
  await vi.waitFor(() => { expect(call).toHaveBeenCalledTimes(2) })
  expect(call.mock.calls.map(([, endpoint]) => endpoint)).toEqual(['remoteConnection/status', 'remoteConnection/loginUrl'])
  await fiber.dispose()
})

it('aborts a pending pairing read and decision when the shared plugin unloads', async () => {
  const pendingCalls: { endpoint: string; signal: AbortSignal }[] = []
  const call = vi.fn<ConnectionHandle['rpc']['call']>().mockImplementation(async (_channel, endpoint, _args, signal) => {
    if (endpoint === 'remoteConnection/status') return { ok: true, value: {
      url: 'https://host.example/', availability: 'available', loginUrlAllowed: true, ticket: 'none', pollIntervalMs: 1000,
    } }
    if (endpoint === 'remoteConnection/loginUrl') return { ok: true, value: 'https://host.example/?token=private' }
    if (signal === undefined) throw new Error('Missing lifetime signal')
    pendingCalls.push({ endpoint, signal })
    return new Promise<never>((_resolve, reject) => {
      signal.addEventListener('abort', () => { reject(new Error('aborted')) }, { once: true })
    })
  })
  const { ctx, slots, fiber } = await bench(call)
  const pin = new AbortController()
  onTestFinished(() => { pin.abort() })
  ctx.resources.pin('dsh-resource://device-pairing/requests', pin.signal)
  const face = approvalFace(slots)
  const decision = face.decide('request-one' as PairingRequestId, 'deny')
  // The mounted panel and the test's own pin each hold a pairing list open.
  await vi.waitFor(() => {
    expect(pendingCalls.some(({ endpoint }) => endpoint === 'remoteConnection/pairingRequests')).toBe(true)
    expect(pendingCalls.some(({ endpoint }) => endpoint === 'remoteConnection/decidePairing')).toBe(true)
  })
  const signals = pendingCalls.map(({ signal }) => signal)
  await fiber.dispose()
  await decision
  expect(signals.every(signal => signal.aborted)).toBe(true)
  expect(slots.entries('settings.section')).toEqual([])
  expect(slots.entries('shell.overlay')).toEqual([])
  expect(face.sources.approval.getSnapshot()).toMatchObject({ available: false, busy: false, notice: null })
})
