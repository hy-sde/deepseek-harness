/**
 * Native Component stand-ins for the slot-core specs. `SlotCore` stores whatever
 * component it is handed, but every `register` call still composes that slot's
 * props onto it, and a component's props are covariant: a stand-in that declares
 * the composed shares at its own type fits its registration sites, and a
 * stand-in declaring none fits all of them.
 */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

/**
 * Opaque props schema: carries `P` to the compiler without validating members,
 * the same trade the product's `componentProps` makes for same-process props.
 * @returns the declared schema.
 */
const opaqueProps = <P extends object>() =>
  Schema.declare<P>((value): value is P => typeof value === 'object' && value !== null)

/**
 * Build a native component that declares `P` and renders an empty element.
 * @param name - component name, shown in renderer diagnostics.
 * @returns the component definition, ready for a `register` call.
 */
export function stubComponent<P extends object>(name: string) {
  return Html.component({
    name,
    props: opaqueProps<P>(),
    model: Schema.Null,
    message: Schema.Struct({}),
  }).make({ init: () => null, update: () => null, view: h => h.el('div') })
}

/**
 * Stand-in for every registration site: declaring no props makes it assignable
 * to each composed share, including sites that declare children, a store, or an
 * inject face.
 */
export const StandIn = stubComponent<never>('ui-slots.test/stand-in')
