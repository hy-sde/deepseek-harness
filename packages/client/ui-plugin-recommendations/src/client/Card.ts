/** Body of an `enable_official_plugin` card: the plugin's catalog text, its details link, the user's choice and its outcome. */
import { Command, UiSchema } from '@effect/ui'
import { Effect, Schema } from 'effect'
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { z } from 'zod'
import { atomRead, SnapshotAtoms, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import { Button, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { LocalizedText } from '@deepseek-ai/dsh-package-manifest'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { ActionCardId, ActionCardResult } from '@deepseek-ai/dsh-action-cards/types'
import type { ActionCardBodyProps } from '@deepseek-ai/dsh-client-ui-action-cards/client'
import type { PluginDetails, RecommendationDetails } from '@deepseek-ai/dsh-plugin-recommendations/types'
import type { RecommendationKey } from './locales.ts'
import css from './Card.module.css'

/** Catalog text the Host returned for an available plugin. */
export type CatalogDetails = Extract<RecommendationDetails, { readonly status: 'available' }>

/** Plugin-lifetime services the body uses besides the frame's props. */
export interface PluginCardServices {
  /** Catalog text by plugin name, kept for this plugin's lifetime so later cards of the same plugin render it at once. */
  readonly catalog: SnapshotStore<Readonly<Record<string, CatalogDetails>>>
  /**
   * Read the current catalog text of a card's plugin.
   * @param sessionId - the displayed Session.
   * @param cardId - the card's id.
   * @returns the Host's answer, or undefined when the reply was lost.
   */
  readonly describe: (sessionId: SessionId, cardId: ActionCardId) => Promise<RecommendationDetails | undefined>
  /** Open the plugin's details page without enabling it. */
  readonly openDetails: (packageName: string) => void
  /** Pick the interface language's text. */
  readonly resolveText: (text: LocalizedText) => string
}

/** Body props: the frame's card props plus the plugin-lifetime services. */
export type PluginCardProps = ActionCardBodyProps<'pluginRecommendations'> & PluginCardServices

const detailsSchema = z.object({ name: z.string() }) satisfies z.ZodType<PluginDetails>
/** Recorded decision data the body reads; see `PluginData` for its meaning. */
const dataSchema = z.object({ application: z.literal('restart-required').optional(), errorCode: z.string().optional() })
type CardData = z.infer<typeof dataSchema>

/** Phases that still offer Enable and Not now; any other recorded phase is settled. */
const OPEN_PHASES: readonly string[] = ['failed', 'unconfirmed']
/** Refusal reasons with their own copy; any other reason reads as unavailable. */
const REASON_KEYS: readonly RecommendationKey[] = ['unknown', 'unavailable', 'access-denied', 'not-live-root', 'closing']

function reasonKey(reason: string): RecommendationKey {
  return REASON_KEYS.find(key => key === reason) ?? 'unavailable'
}

/** Status copy of a recorded phase; `restart-required` refines enabled. */
function statusKey(phase: string, data: CardData): RecommendationKey | undefined {
  switch (phase) {
    case 'dismissed': case 'already-enabled': case 'failed': case 'unconfirmed': return phase
    case 'enabled': return data.application === 'restart-required' ? 'restart-required' : 'enabled'
    default: return undefined
  }
}

const Catalog = atomRead('PluginCard.catalog', (value: Readonly<Record<string, CatalogDetails>>) => value)
const CatalogAtoms = new SnapshotAtoms()

const PluginMessage = UiSchema.TaggedEnum({
  Described: { name: Schema.String, details: Schema.NullOr(componentProps<RecommendationDetails>()) },
  RetryLookup: {},
  Run: { verb: Schema.Literals(['enable', 'dismiss']) },
  Acted: { verb: Schema.Literals(['enable', 'dismiss']), result: Schema.NullOr(componentProps<ActionCardResult>()) },
})

const DescribeCommand = Command.make('PluginCard.describe', {
  args: Schema.Struct({
    name: Schema.String,
    sessionId: Schema.String,
    cardId: Schema.String,
    describe: Schema.declare<PluginCardServices['describe']>((value): value is PluginCardServices['describe'] => typeof value === 'function'),
  }),
}, ({ name, sessionId, cardId, describe }) => Effect.promise(() => describe(
  sessionId as SessionId,
  cardId as ActionCardId,
).catch(() => undefined)).pipe(
  Effect.map(details => PluginMessage.Described({ name, details: details ?? null })),
))

const ActCommand = Command.make('PluginCard.act', {
  args: Schema.Struct({
    verb: Schema.Literals(['enable', 'dismiss']),
    act: Schema.declare<PluginCardProps['act']>((value): value is PluginCardProps['act'] => typeof value === 'function'),
  }),
}, ({ verb, act }) => Effect.promise(() => act(verb).catch(() => undefined)).pipe(
  Effect.map(result => PluginMessage.Acted({ verb, result: result ?? null })),
))

const PluginModel = Schema.Struct({
  attempt: Schema.Number,
  lookup: Schema.NullOr(componentProps<RecommendationDetails>()),
  loading: Schema.Boolean,
  pending: Schema.NullOr(Schema.Literals(['enable', 'dismiss'])),
  error: Schema.NullOr(Schema.String),
})

const PluginCard = Html.component({
  name: 'PluginCard',
  props: componentProps<PluginCardProps>(),
  model: PluginModel,
  message: PluginMessage,
  reads: { catalog: { owner: Catalog, select: (_model, props) => CatalogAtoms.of(props.catalog) } },
}).make({
  init: ($) => {
    const details = detailsSchema.safeParse($.props.proposal.details)
    const name = details.success ? details.data.name : undefined
    const base = { attempt: 0, lookup: null, loading: name !== undefined, pending: null, error: null }
    return name === undefined
      ? $.set(base)
      : $.set(base).run(DescribeCommand.make({
        name,
        sessionId: $.props.sessionId,
        cardId: $.props.proposal.cardId,
        describe: $.props.describe,
      }))
  },
  update: ($, message) => {
    const details = detailsSchema.safeParse($.props.proposal.details)
    const name = details.success ? details.data.name : undefined
    if (message._tag === 'Described') {
      if (message.details?.status === 'available' && name !== undefined) {
        $.props.catalog.set({ ...$.props.catalog.getSnapshot(), [name]: message.details })
      }
      return $.evolve({ lookup: message.details, loading: false })
    }
    if (message._tag === 'RetryLookup') {
      if (name === undefined) return $.model
      return $.evolve({ lookup: null, loading: true, attempt: $.model.attempt + 1 }).run(DescribeCommand.make({
        name,
        sessionId: $.props.sessionId,
        cardId: $.props.proposal.cardId,
        describe: $.props.describe,
      }))
    }
    if (message._tag === 'Run') {
      return $.evolve({ pending: message.verb, error: null })
        .run(ActCommand.make({ verb: message.verb, act: $.props.act }))
    }
    const { result, verb } = message
    if (result === null) return $.evolve({ pending: null, error: 'transport' })
    if (result.status === 'refused' || result.status === 'unconfirmed') {
      return $.evolve({ pending: null, error: reasonKey(result.reason) })
    }
    void verb
    return $.evolve({ pending: null, error: null })
  },
  view: (h, model) => {
    const props = h.props
    const details = detailsSchema.safeParse(props.proposal.details)
    const name = details.success ? details.data.name : undefined
    if (name === undefined) return h.span.style({ display: 'contents' }).children(props.Fallback(h, { props: props.fallback }))
    const cached = h.reads.catalog[name]
    const lookup = model.lookup
    const current = model.loading ? undefined : lookup === null || lookup.status === 'refused' ? lookup : cached ?? lookup
    const loading = model.loading
    const available = current?.status === 'available' ? current : undefined
    const parsed = dataSchema.safeParse(props.decision?.data ?? {})
    const data: CardData = parsed.success ? parsed.data : {}
    const phase = props.decision?.phase
    const settled = phase !== undefined && !OPEN_PHASES.includes(phase)
    const status = phase === undefined ? available?.enabled ? 'already-enabled' : undefined : statusKey(phase, data)
    const offered = !settled && available?.enabled !== true
    const enable = offered && (available !== undefined || loading)
    const lookupProblem = settled || current === undefined || current?.status === 'available' ? undefined
      : current === null ? 'lookup-failed' : current.reason
    const failure = phase === 'failed' && data.errorCode !== undefined
      ? data.errorCode === 'incompatible-version' ? 'version-error' : 'management-error'
      : undefined
    const title = available === undefined ? props.proposal.title : props.resolveText(available.title)
    const descriptionId = h.id('description')
    return h.div.children(
      h.header.class(css.header).children(
        h.span.children(props.t('heading')),
        h.span.class(css.badge).children(props.t('official')),
      ),
      h.div.class(css.body).attr('aria-busy', loading ? 'true' : undefined).children(
        h.button.attr('type', 'button').class(css.details)
          .attr('aria-label', props.t('detailsFor', { title }))
          .attr('aria-describedby', available === undefined ? undefined : descriptionId)
          .on('click', () => { props.openDetails(name) }).children(
            h.strong.class(css.title).children(title),
            (loading || available !== undefined) && h.span.attr('id', descriptionId).class(css.description).children(
              available === undefined
                ? h.span.class(css.placeholder)
                : props.resolveText(available.description),
            ),
          ),
        status !== undefined && h.p.attr('role', 'status').class(css.status).children(props.t(status)),
        failure !== undefined && h.p.attr('role', 'alert').class(css.status).children(props.t(failure)),
        lookupProblem !== undefined && h.p.attr('role', 'alert').class(css.status).children(props.t(lookupProblem)),
        offered && model.error !== null && h.p.attr('role', 'alert').class(css.status)
          .children(props.t(model.error as RecommendationKey)),
        offered && h.footer.class(css.footer).children(
          h.span.class(css.scope).children(props.t('scope')),
          h.div.class(css.actions).children(
            lookupProblem !== undefined && Button(h, { variant: 'ghost', size: 'sm' })
              .prop('disabled', model.pending !== null)
              .on('click', PluginMessage.RetryLookup()).children(props.t('retryLookup')),
            Button(h, { variant: 'ghost', size: 'sm' })
              .prop('disabled', model.pending !== null || loading)
              .on('click', PluginMessage.Run({ verb: 'dismiss' })).children(
                props.t(model.pending === 'dismiss' ? 'working' : 'dismiss'),
              ),
            enable && Button(h, { variant: 'primary', size: 'sm' })
              .prop('disabled', model.pending !== null || loading)
              .on('click', PluginMessage.Run({ verb: 'enable' })).children(
                props.t(model.pending === 'enable' ? 'working' : phase === undefined ? 'enable' : 'retry'),
              ),
          ),
        ),
      ),
    )
  },
})

/**
 * Display one plugin card: its current catalog title and description, the user's choice and its outcome.
 * @param h - the frame's native view helper.
 * @param options - card, state, actions and plugin-lifetime services.
 * @returns the card body, or the frame's fallback when the details name no plugin.
 */
export function PluginCardBody<Msg>(h: Html.H<Msg>, { props }: { props: PluginCardProps }): View.Input<Msg> {
  return PluginCard(h, { props }) as never
}
