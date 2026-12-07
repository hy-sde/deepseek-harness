/** Gesture bindings for direct component fixtures, using the production adapter. */
import type { ContextMenuPartFactory, ContextMenuTarget, MenuPoint } from '@deepseek-ai/dsh-client-ui-context-menu/client'
import { createContextMenuPart } from '@deepseek-ai/dsh-client-ui-context-menu/src/client/trigger.ts'

/**
 * Supply the shared menu gesture to components mounted outside a Slot
 * registration (direct native fixtures): the returned factory decorates an
 * owner's anchor exactly as the registered `contextMenuPart` seat does.
 * @param open - open against a captured target; an unstubbed activation throws.
 * @param active - whether the fixture still owns its service. Default always true.
 * @returns the target-bound gesture decorator factory.
 */
export function contextMenuHook(
  open: (target: ContextMenuTarget, point: MenuPoint) => void = () => { throw new Error('Unexpected context menu') },
  active: () => boolean = () => true,
): ContextMenuPartFactory {
  return createContextMenuPart(open, active)
}
