/** Registration hop for native components whose typed props the registry derives. */
import type { SlotComponent } from '@deepseek-ai/dsh-client-ui-slots'

/**
 * Present one native component definition to the slot registry.
 *
 * Components declare their own precise props; the registry's composed-props
 * constraint is derived from the same shares in `ui-slots`. The inspector
 * cannot relate the two independently instantiated intersections, so this hop
 * keeps the component's own typing at its call site and the registry's at the
 * registration site.
 * @param component - native HTML component definition.
 * @returns the same definition in the registry's registration shape.
 */
export function seat<C extends object>(component: C): SlotComponent<never> {
  return component as never
}
