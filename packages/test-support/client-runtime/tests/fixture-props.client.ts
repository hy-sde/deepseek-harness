/**
 * Props declarations for fixture components registered into a real slot.
 * `register` checks a component's props against the whole composition the
 * entry receives, so a fixture declares the framework shares too, even when it
 * renders no child slot and reads none of them.
 * @module @deepseek-ai/dsh-client-test-runtime/tests/fixture-props
 */
import type {
  PropsRenderFactories, PropsRenderSlots, PropsRuntime, SlotMap,
} from '@deepseek-ai/dsh-client-ui-slots'

/** The child-render and Factory shares every registration composes onto its component. */
export type FrameworkProps = PropsRenderSlots<never> & PropsRenderFactories

/** Props of a fixture occupying slot `K`: its standard kit, the framework shares, and its data seats. */
export type FixtureProps<K extends keyof SlotMap & string, Extra extends object = object> =
  PropsRuntime<K> & FrameworkProps & Extra
