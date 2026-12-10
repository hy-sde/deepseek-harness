/** Current-session permission preset picker with the same explicit risk gates as the slash popup. */
import { Command, Mount, UiSchema } from '@effect/ui'
import { Effect, Queue, Schema, Stream } from 'effect'
import { Html } from '@effect/ui/html'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import {
  componentProps, IconChevronDownOutlineRegular, Menu, MenuPopup, PermissionIconAutoReviewMedium,
  PermissionIconAutoReviewRegular, PermissionIconFullAccessMedium, PermissionIconFullAccessRegular,
  PermissionIconReadOnlyMedium, PermissionIconReadOnlyRegular, PermissionIconWorkspaceWriteMedium,
  PermissionIconWorkspaceWriteRegular, RiskConfirmation,
} from '@deepseek-ai/dsh-client-ui-primitives'

import type { ComposedProps, HostObservable } from '@deepseek-ai/dsh-client-ui-slots'
import type { PermissionSelection, PresetOption } from '@deepseek-ai/dsh-permission-presets/client'

import type { PermissionCatalogState } from './catalog.ts'
import { PERMISSION_ACCESS_NS } from './locales.ts'
import { AUTO_REVIEW_PRESET as AUTO_REVIEW, displayPermissionPreset, FULL_ACCESS_PRESET as FULL_ACCESS } from './presentation.ts'
import css from './PermissionSelect.module.css'

/** Business face injected by the permission package's slot registration. */
export interface PermissionSelectInjected {
  sources: {
    /** One process catalog shared with the slash popup. */
    permissionCatalog: HostObservable<PermissionCatalogState>
  }
  /** Submit one current-session preset through the existing command writer. */
  select: (preset: string) => Promise<boolean>
}

/** Complete props derived from the conversation slot, injected sources, and locale. */
export type PermissionSelectProps = ComposedProps<
  'conversation.input.permission', string, never, undefined, PermissionSelectInjected, never, typeof PERMISSION_ACCESS_NS
>

const SelectionRead = atomRead('PermissionSelect.selection', (value: PermissionSelection | undefined) => value)
const CatalogRead = atomRead('PermissionSelect.catalog', (value: PermissionCatalogState) => value)

const SelectMessage = UiSchema.TaggedEnum({
  Toggle: {},
  Close: {},
  Select: { id: Schema.String },
  Acknowledged: { checked: Schema.Boolean },
  CancelConfirmation: {},
  Confirm: { id: Schema.String },
  Settled: { preset: Schema.String },
  Revoked: {},
})

const SubmitCommand = Command.make('PermissionSelect.submit', {
  args: Schema.Struct({
    preset: Schema.String,
    select: Schema.declare<(preset: string) => Promise<boolean>>(
      (value): value is (preset: string) => Promise<boolean> => typeof value === 'function',
    ),
  }),
}, ({ preset, select }) => Effect.promise(() => select(preset).catch(() => false)).pipe(
  Effect.map(() => SelectMessage.Settled({ preset })),
))

/**
 * Report the picker's own lock changing, which reaches no message of its own:
 * a lock that arrives while the menu or a risk confirmation is open withdraws both.
 */
const WatchLock = Mount.makeStream('PermissionSelect.lock', {
  args: Schema.Struct({ locked: Schema.Boolean }),
}, (_node: HTMLElement, initial: { readonly locked: boolean }, changes: Stream.Stream<{ readonly locked: boolean }>) =>
  Stream.callback<typeof SelectMessage.Type>(queue => Effect.gen(function*() {
    let current = initial
    yield* Stream.runForEach(changes, next => Effect.sync(() => {
      if (next.locked === current.locked) return
      current = next
      Queue.offerUnsafe(queue, SelectMessage.Revoked())
    }))
  })))

const PERMISSION_GLYPHS = new Set<string>(['read-only', 'workspace-write', FULL_ACCESS, AUTO_REVIEW])

/** Glyph for a permission value and surface; host-configured names outside the design set get none. */
function permissionGlyph<Msg>(h: Html.H<Msg>, value: string, surface: 'menu' | 'trigger') {
  if (value === 'read-only') {
    return surface === 'menu'
      ? PermissionIconReadOnlyRegular(h, {})
      : PermissionIconReadOnlyMedium(h, {})
  }
  if (value === 'workspace-write') {
    return surface === 'menu'
      ? PermissionIconWorkspaceWriteRegular(h, {})
      : PermissionIconWorkspaceWriteMedium(h, {})
  }
  if (value === FULL_ACCESS) {
    return surface === 'menu'
      ? PermissionIconFullAccessRegular(h, {})
      : PermissionIconFullAccessMedium(h, {})
  }
  if (value === AUTO_REVIEW) {
    return surface === 'menu'
      ? PermissionIconAutoReviewRegular(h, {})
      : PermissionIconAutoReviewMedium(h, {})
  }
  return undefined
}

/**
 * Render the composer's current-session permission picker.
 * @param h - the owning view helper.
 * @param model - open, pick, and confirmation state.
 * @returns the trigger and, while open, the preset menu.
 */
export const PermissionSelect = Html.component({
  name: 'PermissionSelect',
  props: componentProps<PermissionSelectProps>(),
  model: Schema.Struct({
    pick: Schema.NullOr(Schema.String),
    open: Schema.Boolean,
    confirmation: Schema.NullOr(Schema.String),
    acknowledged: Schema.Boolean,
  }),
  message: SelectMessage,
  reads: {
    selection: {
      owner: SelectionRead,
      select: (_model, props) => props.keyedSources.projection('permissions'),
      onChange: () => SelectMessage.Revoked(),
    },
    catalog: {
      owner: CatalogRead,
      select: (_model, props) => props.sources.permissionCatalog,
      onChange: () => SelectMessage.Revoked(),
    },
  },
}).make({
  init: () => ({ pick: null, open: false, confirmation: null, acknowledged: false }),
  update: ($, message) => {
    const selection = $.reads.selection
    const catalog = $.reads.catalog.value
    const active = !$.props.locked && selection !== undefined && catalog !== null
    if (message._tag === 'Revoked') {
      const offered = catalog !== null
        && ($.model.confirmation === null || catalog.options.some(option => option.value === $.model.confirmation))
      return active && offered ? $.model : $.evolve({ open: false, acknowledged: false, confirmation: null })
    }
    if (message._tag === 'Toggle') return active ? $.evolve({ open: !$.model.open }) : $.evolve({ open: false })
    if (message._tag === 'Close') return $.evolve({ open: false })
    if (message._tag === 'Acknowledged') return $.evolve({ acknowledged: message.checked })
    if (message._tag === 'CancelConfirmation') return $.evolve({ confirmation: null, acknowledged: false })
    if (message._tag === 'Settled') return $.evolve({ pick: null })
    if (selection === undefined || catalog === null) return $.model
    if (message._tag === 'Confirm') {
      const preset = message.id
      return $.evolve({ confirmation: null, acknowledged: false, pick: preset })
        .run(SubmitCommand.make({ preset, select: $.props.select }))
    }
    const id = message.id
    if (id === selection.currentValue) return $.evolve({ open: false })
    if (id === FULL_ACCESS || id === AUTO_REVIEW) {
      return $.evolve({ open: false, confirmation: id, acknowledged: false })
    }
    return $.evolve({ open: false, pick: id }).run(SubmitCommand.make({ preset: id, select: $.props.select }))
  },
  view: (h, model) => {
    const { t } = h.props
    const selection = h.reads.selection
    const catalog = h.reads.catalog.value
    if (selection === undefined || catalog === null) return h.span.attr('hidden', '')
    const currentValue = model.pick !== null && catalog.options.some(option => option.value === model.pick)
      ? model.pick
      : selection.currentValue
    const current = catalog.options.find(option => option.value === currentValue)
    const label = (value: string, name: string): string =>
      value === AUTO_REVIEW ? t('auto.label') : displayPermissionPreset(value, name, key => t(key))
    const description = (option: PresetOption): string | undefined =>
      option.value === AUTO_REVIEW ? t('auto.description') : option.description
    const currentLabel = current === undefined ? label(currentValue, currentValue) : label(current.value, current.name)
    const busy = model.pick !== null || model.confirmation !== null
    const locked = h.props.locked
    const confirmation = model.confirmation
    const items = catalog.options.map(option => ({
      id: option.value,
      label: label(option.value, option.name),
      ...(PERMISSION_GLYPHS.has(option.value) ? { icon: true } : {}),
    }))
    const confirmationTitle = confirmation === AUTO_REVIEW ? t('auto.confirm.title') : t('confirm.title')
    const confirmationDescription = confirmation === AUTO_REVIEW ? t('auto.confirm.description') : t('confirm.description')
    const confirmationAcknowledge = confirmation === AUTO_REVIEW ? t('auto.confirm.acknowledge') : t('confirm.acknowledge')
    const confirmationEnable = confirmation === AUTO_REVIEW ? t('auto.confirm.enable') : t('confirm.enable')
    const triggerGlyph = permissionGlyph(h, currentValue, 'trigger')
    return h.div.children(
      h.span.key('lock').style({ display: 'contents' }).onMount(WatchLock({ locked })),
      Menu(h, {
        props: {
          open: model.open && !locked,
          items,
          selectedId: currentValue,
          side: 'top',
          portal: true,
        },
        onEmit: (events) => {
          if (events._tag === 'Selected') return SelectMessage.Select({ id: events.id })
          if (events._tag === 'RequestedClose') return SelectMessage.Close()
          return undefined
        },
        view: menu => h.span.style({ display: 'contents' }).children(
          menu.trigger(
            h.button.attr('type', 'button').class(css.trigger)
              .attr('aria-label', t('mode', { name: currentLabel }))
              .attr('title', current === undefined ? undefined : description(current))
              .prop('disabled', locked || busy).on('click', SelectMessage.Toggle())
              .children(
                triggerGlyph === undefined
                  ? null
                  : h.span.class(css.triggerIcon).attr('aria-hidden', 'true').children(triggerGlyph),
                h.span.class(css.triggerLabel).children(currentLabel),
                h.span.class(css.chevron, model.open && !locked && css.chevronOpen).attr('aria-hidden', 'true')
                  .children(IconChevronDownOutlineRegular(h, {})),
              ),
          ),
          MenuPopup(h, menu, {
            label: (labelH, item) => item.id === AUTO_REVIEW
              ? labelH.span.class(css.optionLabel).attr('aria-label', `${item.label} ${t('auto.badge')}`).children(
                labelH.span.class(css.optionLabelText).children(item.label),
                labelH.span.class(css.badge).children(t('auto.badge')),
              )
              : labelH.span.children(item.label),
            icon: (iconH, item) => permissionGlyph(iconH, item.id, 'menu') ?? iconH.span.attr('hidden', ''),
          }),
        ),
      }),
      confirmation !== null && RiskConfirmation(h, {
        open: true,
        title: confirmationTitle,
        description: confirmationDescription,
        acknowledgeLabel: confirmationAcknowledge,
        cancelLabel: t('confirm.cancel'),
        closeLabel: t('close'),
        confirmLabel: confirmationEnable,
        acknowledged: model.acknowledged,
        disabled: locked,
      }, {
        Acknowledged: checked => SelectMessage.Acknowledged({ checked }),
        Cancel: () => SelectMessage.CancelConfirmation(),
        Confirm: () => SelectMessage.Confirm({ id: confirmation }),
      }),
    )
  },
})
