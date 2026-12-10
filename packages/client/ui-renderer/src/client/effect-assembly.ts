/**
 * Native frame assembly: the seat renderers the layout frame owner supplies.
 * Each callback renders one child slot's entries through the native
 * {@link SlotOutlet}, so the frame's columns are plain views over the slot
 * registry and the keyed 'main' slot selects the active entry through the
 * outlet's keyed filter.
 * @module @deepseek-ai/dsh-client-ui-renderer/src/client/effect-assembly
 */
import type { Html } from '@effect/ui/html'
import { identityEqual, identityValue } from '@deepseek-ai/dsh-client-store'
import type { SlotOutletFace } from './effect-outlet.ts'
import { SlotOutlet } from './scoped-slots.ts'

/** Type-erased render callback shape AppFrameEffect consumes as props. */
export type FrameRenderer = (h: unknown, options?: { readonly entryKey?: string }, owner?: object) => unknown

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
 * mounts the slot's entries through {@link SlotOutlet}; `renderMain` passes
 * the caller's `entryKey` so only the active panel entry renders.
 * @param face - native slot face over the registry.
 * @returns the render callbacks as plain data props.
 */
export function buildFrameRenderProps(face: SlotOutletFace): FrameRenderProps {
  const renderSlot = (slotKey: string): FrameRenderer =>
    (h, options, owner) =>
      SlotOutlet(h as Html.H<never>, {
        key: `frame:${slotKey}`,
        props: identityEqual({
          runtime: face.runtime,
          key: slotKey,
          owner: owner ?? {},
          ...(options === undefined ? {} : { options: identityValue(options) }),
        }),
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
