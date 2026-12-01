/**
 * Slot probe: the M3 proof subtree — one real slot entry rendered as an Effect
 * component inside the `shell.effect` seat.
 *
 * The probe consumes an M2 store through the registry-driven path: its
 * registration declares a `defineEffectStore` handle, the registry resolves the
 * handle to an instance (`resolveStore`), and the mount passes the instance
 * snapshot as the `store` data prop — the same shares the Effect renderer
 * passes at mount time. The rendered text reads that snapshot, so the seat's
 * content is observable proof that the slot manifest resolves to a live Effect
 * component fed by the M2 store engine.
 */

import { Schema } from 'effect'
import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { defineEffectStore } from '@deepseek-ai/dsh-client-store'

const ProbeMessage = UiSchema.TaggedEnum({
  Toggled: {},
})

const ProbeModel = Schema.Struct({ count: Schema.Number })
const ProbeProps = Schema.Struct({ store: Schema.Unknown })

/**
 * Mountable Effect probe. The `store` prop carries the M2 store instance's
 * snapshot (a plain data share); the view renders it verbatim.
 */
export const SlotProbe = Html.component({
  name: '@dsh/ui-renderer/slot-probe',
  model: ProbeModel,
  message: ProbeMessage,
  props: ProbeProps,
}).make({
  init: () => ({ count: 0 }),
  update: {
    Toggled: $ => $.evolve({ count: $.model.count + 1 }),
  },
  view: (h, model) =>
    h.el('div')
      .attr('data-slot-probe', 'shell.effect')
      .children(`effect probe ${model.count} store ${JSON.stringify(h.props.store)}`),
})

/** Probe store declaration: one counter action exercises the baked-action path. */
export const probeStore = defineEffectStore({
  init: (): number => 0,
  actions: {
    bump: (draft) => {
      return draft + 1
    },
  },
})
