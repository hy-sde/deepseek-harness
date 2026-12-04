/**
 * Browser UI renderer. It installs the slot renderer after its Cordis
 * dependencies activate and exposes the mount operation used by the web boot
 * kernel after the complete client roster settles.
 */
import type { Context } from '@deepseek-ai/cordis'
import { createSlotRenderer } from './scoped-slots.tsx'
import { SlotRegistry } from './registry.ts'
import { UiRenderer } from './renderer.ts'
import { SlotProbe, probeStore } from './effect-probe.ts'
import { EffectRenderer, type EffectRendererService } from './effect-renderer.ts'

export { SlotRegistry } from './registry.ts'
export type { RootOwnerProps } from './registry.ts'
export type { EffectMount, EffectRendererService } from './effect-renderer.ts'
export { EffectSlotOutlet } from './effect-outlet.ts'
export type { EffectOutletFace } from './effect-outlet.ts'
export {
  buildEffectAssembly,
  type AssembledSlotKey,
  type AssemblyHelper,
  type AssemblySelf,
  type EffectAssembly,
  type EffectSlotRenderer,
} from './effect-assembly.ts'
export { DocumentStyles } from './styles/document-styles.ts'
export { EffectChainSlotOutlet, EffectFactorySlotOutlet, boundEffectFactoryRenderSeat } from './scoped-slots.effect.ts'
export type { EffectFactoryOutletFace, EffectFactoryRenderSeat } from './scoped-slots.effect.ts'

export type {
  ChainRenderOpts, HostObservable, RenderOpts, SnapshotSelectorHook, SlotRenderer,
  ScopedStandardSourceBinding, SlotRendererHost, SlotScopeAdapter,
  StandardSourceBinding, StoreInstanceLike,
} from '@deepseek-ai/dsh-client-ui-slots'

/** Mount operation exposed to the framework-free boot kernel. */
export interface UiRendererService {
  /**
   * Mount the assembled application into the supplied element.
   * @param container - Application mount point.
   * @returns Disposer that unmounts the React root.
   */
  mount: (container: HTMLElement) => () => void
}

declare module '@deepseek-ai/cordis' {
  interface Events {
    /**
     * An ordinary Slot declaration or entry registration set changed. Factory
     * definitions publish through `subscribeFactory()` instead.
     * @mode emit
     * @param key - mutated SlotMap key.
     */
    'slots/changed'(key: string): void
  }
  interface Context {
    /** Renderer-owned UI composition registry. */
    slots: SlotRegistry
    /** Mount face provided after the UI renderer activates. */
    uiRenderer: UiRendererService
    /** Effect-UI mount face provided after the UI renderer activates. */
    effectRenderer: EffectRendererService
  }
}

/** Services required before application assembly. */
export const inject: string[] = ['modules']

/**
 * Install the slot renderer and provide the application mount face.
 * @param ctx - Plugin context.
 */
export function apply(ctx: Context): void {
  const slots = new SlotRegistry(ctx)
  slots.install(createSlotRenderer())
  const renderer = new UiRenderer(ctx)
  const effectRenderer = new EffectRenderer(slots.effectHostFace())
  // The M3 proof subtree: one real slot entry ('shell.effect', declared by
  // ui-layout's root registration) resolved and mounted as an Effect component
  // through the registry-driven M2 store path. `slots.inject` waits for the
  // declaration, disposes with it, and reruns after redeclaration; the entry's
  // store handle resolves through `resolveStore` and reaches the component as
  // the `store` data share. The ui-renderer SlotMap holds only 'root'; the
  // seat key is ui-layout's declaration, so the erased cross-program register
  // face applies (the spec lane's pattern). Object shape preserves the method
  // receiver.
  const erasedRegister = ctx.slots as unknown as {
    register: (options: { name: string; store?: unknown }, component: unknown) => () => void
  }
  ctx.slots.inject('shell.effect' as 'root', () =>
    erasedRegister.register({ name: 'shell.effect', store: probeStore }, SlotProbe))
  ctx.effect(function*() {
    yield ctx.effect(() => () => { renderer.dispose() }, 'ui-renderer: application lifetime')
    yield ctx.effect(() => () => { effectRenderer.dispose() }, 'ui-renderer: effect path lifetime')
    yield ctx.reflect.provide('uiRenderer', renderer)
    yield ctx.reflect.provide('effectRenderer', effectRenderer)
  }, 'ui-renderer: service lifetime')
}
