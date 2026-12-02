/**
 * Effect UI port of the turn tail Node view, mirroring the React
 * {@link ./TurnTailNodeView.tsx | TurnTailNodeView}: feature tail slot, the
 * shared IconActions row, and the per-turn usage pill.
 *
 * Differences from React (documented for M6): the React view resolves
 * `usePerformanceUsage` / `useAccess` / `useChat` injections; the Effect twin
 * receives the same resolved facts as plain props (`detailed`,
 * `forkAllowed`, `endsWithResponse`, `hasLaterChatNode`) — the owner computes
 * them with the identical `lastContent` walk re-exported from the React
 * module. Slot rendering (`conversation.chat.turnTail`,
 * `conversation.chat.assistant-actions`) stays with the owner: the twin
 * renders the tail slot's `Element` through a plain prop and routes the
 * assistant-actions slot through the actions row's `extraActions` seat and
 * the usage pill through its `usageAction` seat, matching the React
 * placement while keeping the slot-first rule (no cross-plugin imports).
 *
 * @module
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import type { View } from '@effect/ui'
import type { ChatNodeViewProps } from '../contract/slots.ts'
import { assistantText } from './turn-assistant.ts'
import type { ChatNode } from '../contract/chat-nodes.ts'
import type { ChatSnapshot } from '../contract/snapshot.ts'
import { MessageIconActionsEffect } from './MessageIconActions.component.ts'
import { TurnUsagePanelEffect } from './TurnUsagePanel.component.ts'
import css from './TurnTailNodeView.module.css'

export function lastContent(snapshot: ChatSnapshot, turn: number, skipWarning: boolean): ChatNode | undefined {
  const keys = snapshot.locations.getTurn(turn)
  for (let index = keys.length - 1; index >= 0; index--) {
    const key = keys.at(index)
    if (key === undefined) continue
    // The map stores bare view nodes; ChatNode members add the kind/data intersection.
    const node = snapshot.nodes.get(key) as ChatNode | undefined
    if (node === undefined || node.kind === 'turn-tail' || node.kind === 'turn-process'
      || (skipWarning && node.kind === 'turn-max-tokens')) continue
    return node
  }
  return undefined
}

/** Props the Effect mount binds for the turn tail row. */
export interface TurnTailNodeViewEffectProps {
  readonly node: ChatNodeViewProps<'turn-tail'>['node']
  readonly openFile: ((path: string) => void) | undefined
  readonly forkAt: ((seq: number) => void) | undefined
  readonly forkAllowed: boolean
  readonly detailed: boolean
  readonly endsWithResponse: boolean
  readonly hasLaterChatNode: boolean
  /** Rendered `conversation.chat.turnTail` slot element, or undefined. */
  readonly tail: View.Input<never, never> | undefined
  /** Rendered `conversation.chat.assistant-actions` slot element, seated as the actions row's extraActions. */
  readonly assistantActions: View.Input<never, never> | undefined
  /** Today's local calendar day number for the clock label. */
  readonly day?: number | undefined
  /** Write the copy text; owner face for the React `useClipboardCopy` hook. */
  readonly writeCopy?: ((text: string) => void) | undefined
  /** Locale reader. */
  readonly t: (key: string, values?: Record<string, unknown>) => string
}

export const TurnTailNodeViewEffect = Html.component({
  name: 'TurnTailNodeView',
  model: Schema.Struct({}),
  message: Schema.Never,
  props: Schema.Struct({
    node: Schema.Unknown,
    openFile: Schema.Unknown,
    forkAt: Schema.Unknown,
    forkAllowed: Schema.optional(Schema.Boolean),
    detailed: Schema.optional(Schema.Boolean),
    endsWithResponse: Schema.optional(Schema.Boolean),
    hasLaterChatNode: Schema.optional(Schema.Boolean),
    tail: Schema.optional(Schema.Unknown),
    assistantActions: Schema.optional(Schema.Unknown),
    day: Schema.optional(Schema.Number),
    writeCopy: Schema.Unknown,
    t: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const props = h.props as unknown as TurnTailNodeViewEffectProps
    const node = props.node as ChatNodeViewProps<'turn-tail'>['node']
    const data = node.data
    const turn = node.location.kind === 'turn' || node.location.kind === 'step'
      ? node.location.turn
      : undefined
    if (turn === undefined) return h.el('span').attr('class', '')
    const closing = data.closing
    if (closing === null) {
      return props.tail === undefined ? h.el('span').attr('class', '') : h.div.class(css.root).children(props.tail)
    }
    const forkAllowed = props.forkAllowed === true
    const branchUnavailable = props.hasLaterChatNode === true
    const usageAction = props.detailed === true && data.tokenUsage !== undefined
      ? TurnUsagePanelEffect(h, { key: `turn-usage-${data.seq}`, props: { usage: data.tokenUsage, t: props.t } })
      : undefined
    return h.div
      .class(css.root)
      .attr('data-turn-tail', String(data.turn))
      .attr('data-actions-reveal', props.endsWithResponse === true ? 'always' : 'hover')
      .children(
        props.tail,
        MessageIconActionsEffect(h, {
          key: `actions-${data.seq}`,
          props: {
            text: assistantText(closing.blocks),
            time: closing.time,
            clock: 'end',
            // The branch action owns boundary resolution: it sends the real
            // turn/end seq it already has, and the Host cuts exactly there.
            onBranch: forkAllowed ? () => { props.forkAt?.(data.seq) } : undefined,
            branchUnavailable: data.branchUnavailable === true || branchUnavailable,
            className: css.actions,
            extraActions: props.assistantActions,
            usageAction,
            day: props.day,
            writeCopy: props.writeCopy,
            t: props.t,
          },
        }),
      )
  },
})
