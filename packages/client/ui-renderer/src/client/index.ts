/**
 * Browser UI renderer. It provides the Effect mount face used by the web boot
 * kernel after the complete client roster settles.
 * @module @deepseek-ai/dsh-client-ui-renderer
 */
import type { Context } from '@deepseek-ai/cordis'
import { SlotRegistry } from './registry.ts'
import { EffectRenderer, type EffectRendererService } from './effect-renderer.ts'

export { SlotRegistry } from './registry.ts'
export type { RootOwnerProps } from './registry.ts'
export type { EffectHostFace, EffectMount, EffectRendererService } from './effect-renderer.ts'
export { NativeSlots, SlotOutlet, FactoryOutlet } from './scoped-slots.ts'
export type { SlotOutletFace } from './effect-outlet.ts'
export type { FrameRenderProps } from './effect-assembly.ts'
export { DocumentStyles } from './styles/document-styles.ts'

export type {
  ChainRenderOpts, HostObservable, RenderOpts,
  ScopedStandardSourceBinding, SlotRendererHost, SlotScopeAdapter,
  StandardSourceBinding, StoreInstanceLike,
} from '@deepseek-ai/dsh-client-ui-slots'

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
    /** Effect-UI mount face provided after the UI renderer activates. */
    effectRenderer: EffectRendererService
  }
}

/** Services required before application assembly. */
export const inject: string[] = ['modules']

/**
 * Provide the Effect application mount face through the slot registry.
 * @param ctx - Plugin context.
 */
export function apply(ctx: Context): void {
  const slots = new SlotRegistry(ctx)
  const effectRenderer = new EffectRenderer(slots.effectHostFace())
  ctx.effect(function*() {
    yield ctx.effect(() => () => { effectRenderer.dispose() }, 'ui-renderer: effect path lifetime')
    yield ctx.reflect.provide('effectRenderer', effectRenderer)
  }, 'ui-renderer: service lifetime')
}
