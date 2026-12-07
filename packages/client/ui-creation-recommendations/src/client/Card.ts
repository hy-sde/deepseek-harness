/** Body of a `create_personalized_page` card: location choice, creation progress, undo and restore. */
import { Command, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { z } from 'zod'
import {
  Button, componentProps, IconChevronDownOutlineRegular, IconWarningTriangleOutlineRegular, Menu, MenuPopup, Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { ActionCardBodyProps } from '@deepseek-ai/dsh-client-ui-action-cards/client'
import type { CreationSlot, PageData, PageDetails } from '@deepseek-ai/dsh-creation-recommendations/types'
import type { RecommendationKey } from './locales.ts'
import css from './Card.module.css'

/** Body props: the frame's card props plus this browser's cost-notice preference. */
export type PageCardProps = ActionCardBodyProps<'creationRecommendations'> & { readonly infoDismissed: SnapshotStore<boolean> }

type LocationChoice = CreationSlot | 'custom'
type CardVerb = 'create' | 'dismiss' | 'undo' | 'cancel' | 'restore'

const slotSchema = z.enum(['sidebar-right', 'page', 'sidebar-left'])
const detailsSchema = z.object({ slot: slotSchema, initialContent: z.string().optional() }) satisfies z.ZodType<PageDetails>
const dataSchema = z.object({
  slot: slotSchema, customLocation: z.string().optional(), bundleName: z.string().optional(),
  application: z.enum(['applied', 'restart-required', 'overridden', 'failed', 'cancelled']).optional(),
}) satisfies z.ZodType<PageData>

/** Phases with their own status copy. */
const PHASE_KEYS: readonly RecommendationKey[] = [
  'dismissed', 'creating', 'installing', 'cancelled', 'installed', 'kept', 'removed', 'failed', 'interrupted', 'unconfirmed',
]
/** Refusal reasons with their own copy; any other reason reads as unavailable. */
const REASON_KEYS: readonly RecommendationKey[] = [
  'unknown', 'access-denied', 'not-live-root', 'closing', 'unavailable', 'invalid-location', 'read-only', 'source-missing',
]

/** Application outcomes have their own copy; the phase copy of failed and cancelled describes creation instead. */
const APPLICATION_KEYS: Readonly<Record<Exclude<NonNullable<PageData['application']>, 'applied'>, RecommendationKey>> = {
  'restart-required': 'restart-required', overridden: 'overridden', failed: 'applicationFailed', cancelled: 'applicationCancelled',
}

function keyOf(keys: readonly RecommendationKey[], value: string): RecommendationKey | undefined {
  return keys.find(key => key === value)
}

const Message = UiSchema.TaggedEnum({
  ToggleLocation: {},
  CloseLocation: {},
  SelectLocation: { value: Schema.String },
  Custom: { value: Schema.String },
  ToggleInfo: { open: Schema.Boolean },
  Run: { verb: Schema.Literals(['create', 'dismiss', 'undo', 'cancel', 'restore']), slot: Schema.String, customLocation: Schema.optional(Schema.String) },
  Settled: { error: Schema.optional(Schema.String) },
  Dismissed: { value: Schema.Boolean },
})

const LOCATIONS = ['sidebar-right', 'page', 'sidebar-left', 'custom'] as const

const RunAction = Command.make('PageCard.run', {
  args: {
    verb: Schema.Literals(['create', 'dismiss', 'undo', 'cancel', 'restore']),
    slot: Schema.String,
    customLocation: Schema.optional(Schema.String),
    act: componentProps<ActionCardBodyProps<'creationRecommendations'>['act']>(),
  },
}, ({ verb, slot, customLocation, act }) => Effect.match(Effect.tryPromise(() =>
  // Only starting a child carries the chosen placement; the lifecycle verbs act on the recorded one.
  act(verb, verb === 'create' || verb === 'dismiss'
    ? { slot: slot as CreationSlot, ...customLocation === undefined ? {} : { customLocation } }
    : undefined)), {
  onFailure: (): typeof Message.Type => Message.Settled({ error: 'transport' }),
  onSuccess: (result): typeof Message.Type => {
    if (result == null) return Message.Settled({ error: 'transport' })
    if (result.status === 'refused' || result.status === 'unconfirmed') {
      return Message.Settled({ error: keyOf(REASON_KEYS, result.reason) ?? 'unavailable' })
    }
    return Message.Settled({})
  },
}))

/**
 * Display creation, persistent installation, reversible removal and restoration below the frame's summary.
 */
export const PageCardBody = Html.component({
  name: 'PageCardBody',
  props: componentProps<PageCardProps>(),
  model: Schema.Struct({
    selected: Schema.optional(Schema.String),
    custom: Schema.optional(Schema.String),
    info: Schema.optional(Schema.Boolean),
    pending: Schema.optional(Schema.String),
    error: Schema.optional(Schema.String),
    dismissed: Schema.Boolean,
    locationOpen: Schema.Boolean,
  }),
  message: Message,
}).make({
  init: $ => ({ dismissed: $.props.infoDismissed.getSnapshot(), locationOpen: false }),
  update: ($, message) => {
    if (message._tag === 'ToggleLocation') return $.set({ ...$.model, locationOpen: !$.model.locationOpen })
    if (message._tag === 'CloseLocation') return $.set({ ...$.model, locationOpen: false })
    if (message._tag === 'SelectLocation') return $.set({ ...$.model, selected: message.value, locationOpen: false })
    if (message._tag === 'Custom') return $.set({ ...$.model, custom: message.value })
    if (message._tag === 'ToggleInfo') {
      if (message.open) $.props.infoDismissed.set(true)
      return $.set({ ...$.model, info: !message.open })
    }
    if (message._tag === 'Dismissed') return $.set({ ...$.model, dismissed: message.value })
    if (message._tag === 'Run') {
      if ($.model.pending !== undefined) return $.model
      if (message.verb === 'create' || message.verb === 'dismiss') {
        $.props.infoDismissed.set(true)
        return $.set({ ...$.model, pending: message.verb, error: undefined, info: false })
          .run(RunAction.make({ verb: message.verb, slot: message.slot, customLocation: message.customLocation, act: $.props.act }))
      }
      return $.set({ ...$.model, pending: message.verb, error: undefined })
        .run(RunAction.make({ verb: message.verb, slot: message.slot, customLocation: message.customLocation, act: $.props.act }))
    }
    return $.set({ ...$.model, pending: undefined, error: message.error })
  },
  view: (h, model) => {
    const { proposal, decision, t } = h.props
    const details = detailsSchema.safeParse(proposal.details)
    const parsed = decision === undefined ? undefined : dataSchema.safeParse(decision.data)
    const data = parsed?.success === true ? parsed.data : undefined
    if (!details.success) {
      return h.span.style({ display: 'contents' }).children(h.props.Fallback(h, { props: h.props.fallback }))
    }
    const phase = decision === undefined ? undefined : keyOf(PHASE_KEYS, decision.phase)
    const slot = model.selected !== undefined && model.selected !== 'custom' ? model.selected as CreationSlot : data?.slot ?? details.data.slot
    const location: LocationChoice = (model.selected as LocationChoice | undefined) ?? (data?.customLocation === undefined ? slot : 'custom')
    const customLocation = model.custom ?? data?.customLocation ?? ''
    const offer = decision === undefined || phase === 'cancelled' || phase === 'failed' || phase === 'interrupted' || phase === 'unconfirmed'
    const infoOpen = model.info ?? (offer && !model.dismissed)
    const installed = phase === 'installed' || phase === 'kept'
    const busy = model.pending !== undefined
    const infoId = h.id('creation-info')
    const customId = h.id('creation-custom')
    const run = (verb: CardVerb) => Message.Run({ verb, slot, ...location === 'custom' ? { customLocation: customLocation.trim() } : {} })
    const phaseKey = phase
    const errorKey = model.error as RecommendationKey | undefined
    return h.div.class(css.root).children(
      h.header.class(css.header).children(
        h.span.class(css.heading).children(
          t('heading'),
          Tooltip(h, {
            props: { label: t('creationInfo'), side: 'top', portal: true, disabled: infoOpen },
            view: tip => h.span.style({ display: 'contents' }).children(
              tip.trigger(Button(h, { variant: 'ghost', size: 'sm', className: css.infoButton })
                .attr('aria-label', t('creationInfo')).attr('aria-expanded', infoOpen ? 'true' : 'false')
                .attr('aria-controls', infoId)
                .on('click', Message.ToggleInfo({ open: infoOpen }))
                .children(IconWarningTriangleOutlineRegular(h, { props: { size: 14 } }))),
              tip.open ? tip.popup(h.span) : null,
            ),
          }),
        ),
        phaseKey !== undefined ? h.span.attr('role', 'status').class(css.phase).attr('data-phase', phaseKey).children(t(phaseKey)) : null,
      ),
      infoOpen ? h.div.attr('id', infoId).attr('role', 'note').class(css.info).children(
        h.p.children(t('creationMethod')),
        h.p.children(h.strong.children(t('creationCost'))),
        h.p.children(t('creationBackground')),
        data?.bundleName !== undefined ? h.p.children(t('sourceRetained')) : null,
      ) : null,
      h.div.class(css.body).children(
        h.props.Summary(h, { props: h.props.summary }),
        details.data.initialContent !== undefined ? h.div.class(css.content).children(
          h.span.class(css.contentLabel).children(t('initialContent')),
          h.props.Folded(h, { props: { text: details.data.initialContent, expandLabel: t('expandContent'), collapseLabel: t('collapseContent') } }),
        ) : null,
        data?.application !== undefined && data.application !== 'applied' && phase !== 'failed'
          ? h.p.attr('role', 'status').class(css.status).children(t(APPLICATION_KEYS[data.application]))
          : null,
        errorKey !== undefined ? h.p.attr('role', 'alert').class(css.status).children(t(errorKey)) : null,
        offer
          ? h.div.class(css.controls).children(
            h.div.class(css.locationRow).children(
              h.span.class(css.locationLabel).children(t('location')),
              Menu(h, {
                props: {
                  open: model.locationOpen && !busy, selectedId: location, align: 'end', portal: true, autoFocus: true, compact: true,
                  listClassName: css.locationMenu, items: LOCATIONS.map(id => ({ id, label: t(id) })),
                },
                onEmit: {
                  RequestedClose: () => Message.CloseLocation(),
                  Selected: ({ id }) => Message.SelectLocation({ value: id }),
                  SearchChanged: () => undefined,
                },
                view: menu => h.span.style({ display: 'contents' }).children(
                  menu.trigger(Button(h, { variant: 'outline', size: 'sm', className: css.locationButton })
                    .prop('disabled', busy).attr('aria-label', `${t('location')}: ${t(location)}`)
                    .attr('aria-haspopup', 'menu').attr('aria-expanded', model.locationOpen && !busy ? 'true' : 'false')
                    .on('click', Message.ToggleLocation())
                    .children(t(location), IconChevronDownOutlineRegular(h, { props: { size: 14 } }))),
                  MenuPopup(h, menu, {
                    label: (rowH, item) => rowH.span.class(css.locationOption).children(
                      rowH.span.children(item.label),
                      rowH.span.children(t(`${item.id as LocationChoice}Hint`)),
                    ),
                  }),
                ),
              }),
            ),
            location === 'custom' ? h.div.class(css.customLocation).children(
              h.label.attr('for', customId).class(css.locationLabel).children(t('customLabel')),
              h.textarea.attr('id', customId).attr('rows', '2').attr('maxlength', '1000').prop('disabled', busy)
                .attr('placeholder', t('customPlaceholder')).value(customLocation)
                .on('input', payload => Message.Custom({ value: payload.value })),
            ) : null,
            h.footer.class(css.footer).children(h.div.class(css.actions).children(
              Button(h, { variant: 'ghost', size: 'sm' }).prop('disabled', busy)
                .on('click', run('dismiss')).children(t('dismiss')),
              Button(h, { variant: 'primary', size: 'sm' })
                .prop('disabled', busy || location === 'custom' && customLocation.trim() === '')
                .on('click', run('create'))
                .children(t(model.pending === 'create' ? 'starting' : decision === undefined ? 'create' : 'retry')),
            )),
          )
          : h.div.class(css.placement).children(
            h.p.class(css.description).children(`${t('location')} · ${data?.customLocation ?? t(data?.slot ?? details.data.slot)}`),
            phase === 'creating' ? Button(h, { variant: 'ghost', size: 'sm' }).prop('disabled', busy)
              .on('click', run('cancel')).children(t(model.pending === 'cancel' ? 'cancelling' : 'cancel')) : null,
            installed ? Button(h, { variant: 'ghost', size: 'sm' }).prop('disabled', busy)
              .on('click', run('undo')).children(t('undo')) : null,
            phase === 'removed' ? Button(h, { variant: 'primary', size: 'sm' }).prop('disabled', busy)
              .on('click', run('restore')).children(t(model.pending === 'restore' ? 'restoring' : 'restore')) : null,
          ),
      ),
    )
  },
})
