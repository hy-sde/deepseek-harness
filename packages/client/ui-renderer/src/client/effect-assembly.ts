/**
 * Effect frame assembly: the seat renderers the AppFrameEffect owner supplies.
 * Each callback renders one child slot's entries through {@link EffectSlotOutlet}
 * — the same per-entry mounting the M3 outlet carries — so the frame's columns
 * are plain Effect views over the slot registry, with the keyed 'main' slot
 * selecting the active entry through the outlet's keyed filter.
 * @module @deepseek-ai/dsh-client-ui-renderer/src/client/effect-assembly
 */
import type { EffectOutletFace } from './effect-outlet.ts'
import { EffectSlotOutlet } from './effect-outlet.ts'

/** Type-erased render callback shape AppFrameEffect consumes as props. */
export type FrameRenderer = (h: unknown, options?: { readonly entryKey?: string }) => unknown

/** The six seat renderers the frame component receives as data props. */
export interface FrameRenderProps {
  readonly renderSidebar: FrameRenderer
  readonly renderMain: FrameRenderer
  readonly renderRightbar: FrameRenderer
  readonly renderBottom: FrameRenderer
  readonly renderOverlay: FrameRenderer
  readonly renderLeading: FrameRenderer
}

/**
 * Build the frame's seat renderers over one registry face. Every callback
 * mounts the slot's entries through the outlet component: `renderMain` passes
 * the caller's `entryKey` so only the active panel entry renders.
 * @param face - Effect outlet face over the slot registry.
 * @returns the render callbacks as plain data props.
 */
export function buildFrameRenderProps(face: EffectOutletFace): FrameRenderProps {
  const renderSlot = (slotKey: string): FrameRenderer =>
    (h, options) =>
      (EffectSlotOutlet as unknown as (h: never, props: Record<string, unknown>) => unknown)(h as never, {
        key: `frame:${slotKey}`,
        props: { key: slotKey, face, ...(options?.entryKey === undefined ? {} : { entryKey: options.entryKey }) },
      })
  return {
    renderSidebar: renderSlot('sidebar'),
    renderMain: renderSlot('main'),
    renderRightbar: renderSlot('rightbar'),
    renderBottom: renderSlot('shell.bottom'),
    renderOverlay: renderSlot('shell.overlay'),
    renderLeading: renderSlot('shell.leading'),
  }
}
