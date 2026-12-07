/** User-text presentation delegates evaluation to its data-layer document and renders JSON business nodes. */
import { Component, Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { View } from '@effect/ui'
import { Effect, Schema, Stream } from 'effect'
import type { FactoryComponentPropsOf } from '@deepseek-ai/dsh-client-ui-slots'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { componentProps, HoverCardGroup, ReferenceChip, UserTextRun } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsRenderFactories, PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { UserTextEvaluator, UserTextId, UserTextNode } from '../contract/user-text.ts'
import css from './UserText.module.css'
import { ownerContent } from '../owner-content.ts'

type UserTextOwner = Parameters<FactoryComponentPropsOf<'conversation.user.text'>['renderSlot']>[2]
type UserTextFactoryProps = FactoryComponentPropsOf<'conversation.user.text'>

const RevisionRead = atomRead('UserText.revision', (revision: number) => revision)

/** One keyed node occurrence; the slot renders at most one child per seat. */
const UserTextNodeSeat = Html.component({
  name: 'UserTextNodeSeat',
  props: componentProps<{
    readonly renderSlot: UserTextFactoryProps['renderSlot']
    readonly owner: UserTextOwner
    readonly entryKey: UserTextId
    readonly fallback: View.Content<never>
  }>(),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: $ => $.model,
  view: h => h.props.renderSlot(h, 'conversation.user.text.node', h.props.owner, {
    entryKey: h.props.entryKey,
    fallback: h.props.fallback,
  }),
})

interface ReportFailureArgs {
  readonly failed: boolean
  readonly error: unknown
  readonly report: (error: unknown) => void
}

const ReportFailure = Mount.make('UserText.ReportFailure', {
  args: { input: componentProps<ReportFailureArgs>() },
}, (_node, initial, changes) => Effect.gen(function*() {
  let failed = initial.input.failed
  let error = initial.input.error
  if (failed) initial.input.report(error)
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    if (!next.input.failed) { failed = false; return }
    if (failed && next.input.error === error) return
    failed = true
    error = next.input.error
    next.input.report(error)
  }))
  return Component.noop
}))

/**
 * Render original text through pure matching rules and business-owned node Slots.
 * A failed parse retains the entire original text and reports the rule error.
 */
export const UserText = Html.component({
  name: 'UserText',
  props: componentProps<UserTextFactoryProps>(),
  model: componentProps<{ readonly evaluate: UserTextEvaluator }>(),
  message: Schema.Never,
  reads: { revision: { owner: RevisionRead, select: (_model, props) => props.sources.userTextRevision } },
}).make({
  // The evaluator owns one caller-scoped document cache for this mount.
  init: $ => ({ evaluate: $.props.createUserTextEvaluator() }),
  update: $ => $.model,
  view: (h, model) => {
    const props = h.props
    // Subscription presence: the read changes drive each re-evaluation.
    void h.reads.revision
    let nodes: readonly UserTextNode[] | undefined
    let error: unknown
    try {
      nodes = model.evaluate({ text: props.text, facts: props.facts })
    } catch (cause: unknown) {
      error = cause
    }
    const failed = nodes === undefined
    const content = nodes === undefined
      ? UserTextRun(h, { text: props.text })
      : nodes.map((node) => {
        const raw = props.text.slice(node.start, node.end)
        // The node ID determines its payload; TypeScript does not distribute this owner over the node union.
        const owner = { node, raw, interactive: props.interactive ?? false } as UserTextOwner
        return UserTextNodeSeat(h, {
          key: `${node.id}:${node.start}`,
          props: {
            renderSlot: props.renderSlot,
            owner,
            entryKey: node.id,
            fallback: ownerContent(UserTextRun(h, { text: node.id === 'text' ? node.data.display ?? raw : raw })),
          },
        })
      })
    return HoverCardGroup(h, {
      props: {},
      view: group => group.root(
        h.span.class(props.ellipsis === true ? css.ellipsis : css.root)
          .onMount(ReportFailure({ input: { failed, error, report: props.reportTransformFailure } }))
          .children(content),
      ),
    })
  },
})

type PlainUserTextProps = PropsRuntime<'conversation.user.text.node', 'text'> & PropsRenderFactories & PropsRenderSlots<never>

/** Display an unmatched substring without business interpretation. */
export const PlainUserText = Html.component({
  name: 'PlainUserText',
  props: componentProps<PlainUserTextProps>(),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: $ => $.model,
  view: h => UserTextRun(h, { text: h.props.node.data.display ?? h.props.node.data.text }),
})

type SessionReferenceProps = PropsRuntime<'conversation.user.text.node', 'session'> & PropsRenderFactories & PropsRenderSlots<never>

/** Display a confirmed Session label without inventing navigation behavior. */
export const SessionReference = Html.component({
  name: 'SessionReference',
  props: componentProps<SessionReferenceProps>(),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: $ => $.model,
  view: h => ReferenceChip(h, { appearance: 'session', label: h.props.node.data.label, title: h.props.raw }),
})
