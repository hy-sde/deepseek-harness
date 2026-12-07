/** The card frame below a completed answer (title, folded brief, the kind's body or a dismiss-only fallback) and the hidden card block. */
import { Command, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { Button, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps, HostObservable, InjectFace, PropsLocale, Translate } from '@deepseek-ai/dsh-client-ui-slots'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type {
  ActionCardDecision, ActionCardFence, ActionCardFields, ActionCardId, ActionCardProposal, ActionCardResult, ActionCardView,
} from '@deepseek-ai/dsh-action-cards/types'
import type {} from '@deepseek-ai/dsh-client-ui-chat/client'
import type {
  ActionCardFallbackProps, ActionCardSummaryProps, ActionCardViewComponent, FoldedTextProps, RegisteredBody,
} from './registry.ts'
import css from './Card.module.css'

/** Session-bound actions and registered bodies, without a service in the component. */
export interface TailInjected {
  /**
   * Send one user action for a card of the displayed Session.
   * @param cardId - the card's id.
   * @param verb - `dismiss` or one of the kind's verbs.
   * @param payload - kind-defined fields.
   * @returns the Host result, or undefined when the reply was lost.
   */
  act: (cardId: ActionCardId, verb: string, payload?: ActionCardFields) => Promise<ActionCardResult | undefined>
  /**
   * Bind a body's own locale namespace.
   * @param locale - namespace the body declared.
   * @returns its translator.
   */
  bind: (locale: string) => Translate
  sources: { bodies: HostObservable<ReadonlyMap<string, RegisteredBody>> }
  sessionId: SessionId
}

type TailProps = ComposedProps<
  'conversation.chat.turnTail', string, never, undefined, TailInjected, never, 'actionCards'
>

/** Graphemes drawn about twice as wide as a Latin letter: CJK scripts, CJK punctuation and fullwidth forms. */
const WIDE_GRAPHEME = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}　-〿＀-｠￠-￦]/u
/** Preview budget in Latin-letter widths, about two card lines at desktop width. */
const FOLD_WIDTH = 260

/** Fold omitted text without measuring layout; the full text is never altered. */
function previewOf(text: string): string | undefined {
  const compact = text.replace(/\s+/g, ' ').trim()
  const characters = Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(compact), part => part.segment)
  let width = 0
  for (const [index, character] of characters.entries()) {
    width += WIDE_GRAPHEME.test(character) ? 2 : 1
    if (width > FOLD_WIDTH) return characters.slice(0, index).join('').trimEnd() + '…'
  }
  return undefined
}

/**
 * Render the paragraph and, when text was omitted, its toggle.
 */
export const FoldedText = Html.component({
  name: 'FoldedText',
  props: componentProps<FoldedTextProps>(),
  model: Schema.Boolean,
  message: Schema.Union([Schema.Struct({ _tag: Schema.Literal('Toggle') })]),
}).make({
  init: () => false,
  update: $ => !$.model,
  view: (h, expanded) => {
    const preview = previewOf(h.props.text)
    const id = h.id('folded-text')
    return h.div.class(css.fold).children(
      h.p.attr('id', id).class(css.text).children(expanded || preview === undefined ? h.props.text : preview),
      preview !== undefined
        ? Button(h, { variant: 'ghost', size: 'sm', className: css.toggle })
          .attr('aria-expanded', expanded ? 'true' : 'false').attr('aria-controls', id)
          .on('click', { _tag: 'Toggle' })
          .children(expanded ? h.props.collapseLabel : h.props.expandLabel)
        : null,
    )
  },
})

/** Frame title and folded brief, placed by the kind body's own layout. */
export const ActionCardSummary: ActionCardViewComponent<ActionCardSummaryProps> = (h, { props }) => [
  h.strong.class(css.title).children(props.title),
  FoldedText(h, { key: 'summary', props: { text: props.brief, expandLabel: props.expandLabel, collapseLabel: props.collapseLabel } }),
]

const FallbackMessage = UiSchema.TaggedEnum({
  Dismiss: {},
  Settled: { error: Schema.optional(Schema.Literals(['transport', 'unavailable'])) },
})

const RunDismiss = Command.make('ActionCardFallback.dismiss', {
  args: { act: componentProps<ActionCardFallbackProps['act']>() },
}, ({ act }) => Effect.match(Effect.tryPromise(() => act('dismiss')), {
  onFailure: () => FallbackMessage.Settled({ error: 'transport' }),
  onSuccess: (result): typeof FallbackMessage.Type => {
    const error = result == null ? 'transport' : result.status === 'refused' || result.status === 'unconfirmed' ? 'unavailable' : undefined
    return error === undefined ? FallbackMessage.Settled({}) : FallbackMessage.Settled({ error })
  },
}))

/** Title, brief and Not now for a card whose body rejects its `details` or registered none. */
export const ActionCardFallback = Html.component({
  name: 'ActionCardFallback',
  props: componentProps<ActionCardFallbackProps>(),
  model: Schema.Struct({ pending: Schema.Boolean, error: Schema.optional(Schema.Literals(['transport', 'unavailable'])) }),
  message: FallbackMessage,
}).make({
  init: () => ({ pending: false }),
  update: ($, message) => {
    if (message._tag === 'Dismiss') {
      if ($.model.pending) return $.model
      return $.set({ pending: true, error: undefined }).run(RunDismiss.make({ act: $.props.act }))
    }
    return { pending: false, error: message.error }
  },
  view: (h, model) => {
    const labels = h.props.labels
    return h.div.class(css.body).children(
      ActionCardSummary(h, { props: h.props.summary }),
      h.props.decision?.phase === 'dismissed' ? h.p.attr('role', 'status').class(css.status).children(labels.dismissed) : null,
      model.error !== undefined
        ? h.p.attr('role', 'alert').class(css.status).children(model.error === 'transport' ? labels.transport : labels.unavailable)
        : null,
      h.props.decision === undefined
        ? h.footer.class(css.footer).children(
          Button(h, { variant: 'ghost', size: 'sm' }).prop('disabled', model.pending)
            .on('click', FallbackMessage.Dismiss()).children(labels.dismiss),
        )
        : null,
    )
  },
})

/** The projection admits at most one card per turn; should several exist, the lowest card id is shown. */
function proposalOf(view: ActionCardView | undefined, turn: number): ActionCardProposal | undefined {
  let found: ActionCardProposal | undefined
  for (const proposal of Object.values(view?.proposals ?? {})) {
    if (proposal.turn === turn && (found === undefined || proposal.cardId < found.cardId)) found = proposal
  }
  return found
}

function decisionOf(view: ActionCardView | undefined, cardId: string): ActionCardDecision | undefined {
  return view !== undefined && Object.hasOwn(view.decisions, cardId) ? view.decisions[cardId] : undefined
}

/** Language of the answer blocks that offer cards; the Host reads each card from its block. */
export const ACTION_CARD_FENCE: ActionCardFence = 'action-card'

/**
 * Hide an `action-card` block wherever the Chat flow renders Markdown: its card appears below the turn's final answer.
 */
export const HiddenCardBlock = Html.component({
  name: 'HiddenCardBlock',
  props: componentProps<ComposedProps<'conversation.chat.markdown.fence', string, never, undefined, object>>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => h.span.attr('hidden', ''),
})

const BodiesRead = atomRead('ActionCard.bodies', (bodies: ReadonlyMap<string, RegisteredBody>) => bodies)
const ViewRead = atomRead('ActionCardTail.view', (view: ActionCardView | undefined) => view)

/** Session-scope component props after the keyed projection is read. */
export type ActionCardProps = InjectFace<TailInjected> & PropsLocale<'actionCards'> & {
  readonly proposal: ActionCardProposal
  readonly decision: ActionCardDecision | undefined
}

/**
 * Render the frame around one card.
 */
export const ActionCard = Html.component({
  name: 'ActionCard',
  props: componentProps<ActionCardProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { bodies: { owner: BodiesRead, select: (_model, props) => props.sources.bodies } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { proposal, decision, t } = h.props
    const body = h.reads.bodies.get(proposal.action)
    const act = (verb: string, payload?: ActionCardFields) => h.props.act(proposal.cardId, verb, payload)
    const summary: ActionCardSummaryProps = {
      title: proposal.title,
      brief: proposal.brief,
      expandLabel: t('expandBrief'),
      collapseLabel: t('collapseBrief'),
    }
    const fallback: ActionCardFallbackProps = {
      summary,
      decision,
      act,
      labels: { dismiss: t('dismiss'), dismissed: t('dismissed'), transport: t('transport'), unavailable: t('unavailable') },
    }
    const frame = {
      proposal,
      decision,
      sessionId: h.props.sessionId,
      summary,
      Summary: ActionCardSummary,
      fallback,
      Fallback: ActionCardFallback,
      Folded: FoldedText,
      act,
    }
    return h.section.class(css.card).attr('aria-label', proposal.title)
      .attr('data-action-card', proposal.cardId).attr('data-action', proposal.action)
      .children(
        body === undefined
          ? ActionCardFallback(h, { props: fallback })
          : body.render(h, frame, h.props.bind(body.locale)),
      )
  },
})

/**
 * Place the card admitted in a turn after that turn's final answer, once the turn has ended with one.
 */
export const ActionCardTail = Html.component({
  name: 'ActionCardTail',
  props: componentProps<TailProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { view: { owner: ViewRead, select: (_model, props) => props.keyedSources.projection('actionCards') } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { turn } = h.props
    const proposal = proposalOf(h.reads.view, turn.turn)
    if (proposal === undefined || turn.end === undefined || turn.data.get('turn-tail')?.closing == null) {
      return h.span.attr('hidden', '')
    }
    return ActionCard(h, {
      props: { ...h.props, proposal, decision: decisionOf(h.reads.view, proposal.cardId) },
    })
  },
})
