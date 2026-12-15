/** Shared approval presentation; each caller retains its decision policy and answer channel. */
import { Command, Mount, UiSchema } from '@effect/ui'
import { Effect, Queue, Schema, Stream } from 'effect'
import { Html } from '@effect/ui/html'
import { Button, StateDot } from '@deepseek-ai/dsh-client-ui-primitives'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { FactoryComponentPropsOf } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from './contract/slots.ts'
import css from './ApprovalPanel.module.css'
import { ApprovalWarning } from './ApprovalWarning.ts'

const CardMessage = UiSchema.TaggedEnum({
  Answer: { decision: Schema.Literals(['allow', 'reject']), always: Schema.optional(Schema.Boolean) },
  Settled: { ok: Schema.Boolean },
})

const CardKeys = Mount.makeStream('ApprovalCard.keys', {
  args: Schema.Struct({
    answered: Schema.Boolean,
    canAnswer: Schema.declare<() => boolean>((value): value is () => boolean => typeof value === 'function'),
  }),
}, (node: HTMLElement, initial, changes) => Stream.callback<typeof CardMessage.Type>(queue => Effect.gen(function*() {
  let current = initial
  const document = node.ownerDocument
  const keydown = (event: KeyboardEvent): void => {
    if (current.answered || !current.canAnswer() || event.defaultPrevented) return
    const element = event.target
    if (!(element instanceof Element) || !node.contains(document.activeElement)) return
    if (element.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]') !== null) return
    if (event.key !== 'Enter' && event.key !== 'Escape') return
    if (event.key === 'Enter' && element.closest('button, a[href], [role="button"]') !== null) return
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
    event.preventDefault()
    event.stopPropagation()
    // oxlint-disable-next-line typescript/no-deprecated -- IME 229 covers engines without isComposing.
    if (event.repeat || event.isComposing || event.keyCode === 229) return
    Queue.offerUnsafe(queue, CardMessage.Answer({ decision: event.key === 'Enter' ? 'allow' : 'reject' }))
  }
  document.addEventListener('keydown', keydown, true)
  yield* Effect.addFinalizer(() => Effect.sync(() => { document.removeEventListener('keydown', keydown, true) }))
  yield* Stream.runForEach(changes, next => Effect.sync(() => { current = next }))
})))

const AnswerCommand = Command.make('ApprovalCard.answer', {
  args: Schema.Struct({
    send: Schema.declare<() => Promise<void>>((value): value is () => Promise<void> => typeof value === 'function'),
  }),
}, ({ send }) => Effect.promise(() => send().then(() => true).catch(() => false)).pipe(
  Effect.map(ok => CardMessage.Settled({ ok })),
))

/**
 * Render one decision with caller-owned actions and an optional persistent choice.
 * @param h - the owning view helper.
 * @param answered - whether this request's answer is in flight.
 * @returns the shared approval card.
 */
export const ApprovalCard = Html.component({
  name: 'ApprovalCard',
  props: componentProps<FactoryComponentPropsOf<'conversation.approval.card'>>(),
  model: Schema.Boolean,
  message: CardMessage,
}).make({
  init: () => false,
  update: ($, message) => {
    if (message._tag === 'Settled') {
      if (message.ok) return true
      return $.props.canAnswer() ? false : $.model
    }
    if ($.model || !$.props.canAnswer()) return $.model
    let send: () => Promise<void>
    if (message.decision === 'reject') send = $.props.onReject
    else if (message.always === true) send = $.props.onAlways as () => Promise<void>
    else send = $.props.onAllow
    return $.set(true).run(AnswerCommand.make({ send }))
  },
  view: (h, answered) => {
    const props = h.props
    const { t } = props
    const detail = props.callId === undefined
      ? null
      : props.renderSlot(h, 'conversation.approval.detail', { callId: props.callId })
    const answer = (decision: 'allow' | 'reject') => CardMessage.Answer({ decision })
    return h.div.class(css.root).attr('data-approval-key', props.requestKey).attr('aria-busy', answered ? 'true' as const : 'false' as const)
      .onMount(CardKeys({ answered, canAnswer: props.canAnswer }))
      .children(
        h.div.class(css.card, props.subject !== undefined && css.withSubject).children(
          h.div.class(css.strip).children(
            StateDot(h, { props: { state: answered ? 'ongoing' : 'warning' } }),
            t('waiting'),
          ),
          h.div.class(css.body).attr('data-approval-scroll', '').attr('tabindex', '0')
            .attr('role', 'group').attr('aria-label', t('detail.aria')).children(
              props.subject !== undefined && h.div.class(css.subject).children(
                props.subject.icon !== undefined && h.img.attr('src', props.subject.icon).attr('alt', '')
                  .attr('width', '40').attr('height', '40').attr('draggable', 'false'),
                h.strong.children(props.subject.name),
              ),
              h.div.class(css.heading).children(
                h.div.class(css.headline).children(props.title),
                props.warning !== undefined && ApprovalWarning(h, { warning: props.warning }),
              ),
              props.description !== undefined && h.p.class(css.description).children(props.description),
              detail !== null && h.div.class(css.command).children(detail),
            ),
          h.div.class(css.actionRow).children(
            Button(h, { variant: 'outline', className: css.reject }).prop('disabled', answered)
              .on('click', answer('reject')).children(t('reject')),
            Button(h, { variant: props.onAlways === undefined ? 'primary' : 'outline' }).prop('disabled', answered)
              .on('click', answer('allow')).children(props.allowLabel ?? t('allowOnce')),
            props.onAlways !== undefined && Button(h, { variant: 'primary' }).prop('disabled', answered)
              .on('click', CardMessage.Answer({ decision: 'allow', always: true }))
              .children(t('allowAlways')),
          ),
        ),
      )
  },
})
