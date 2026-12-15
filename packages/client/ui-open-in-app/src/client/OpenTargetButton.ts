/** Shared file and directory opener: one default action, application menu, and one reported outcome per gesture. */
import { Effect, Schema } from 'effect'
import { Command } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ShortcutCatalogEntry } from '@deepseek-ai/dsh-client-shortcuts/client'
import {
  componentProps, IconChevronDownOutlineRegular, IconFolderOpenOutlineRegular, IconRightUpOutlineRegular,
  Menu, MenuPopup, Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'
import type { OpenInAppOutcome } from './outcome.ts'
import type { NS } from './locales.ts'
import css from './OpenTargetButton.module.css'

/** Application metadata supplied by either the directory catalog or a file association query. */
export interface OpenTargetApplication {
  readonly id: string
  readonly name: string
  readonly icon: string | null
}

/** Opening intent; default selection remains owned by the target's adapter. */
export type OpenTargetOperation = { readonly kind: 'default' } | { readonly kind: 'application'; readonly id: string } | { readonly kind: 'reveal' }

/** Seat a contribution sends one settled gesture to for app-wide announcement. */
export interface OpenTargetReporter {
  /** Report the settled outcome; `{ kind: 'skipped' }` announces nothing. */
  readonly report: (outcome: OpenInAppOutcome) => void
}

/** Inputs shared by both target adapters and the file empty-state action. */
export interface OpenTargetButtonProps extends OpenTargetReporter {
  readonly shortcut?: Pick<ShortcutCatalogEntry, 'keys' | 'aria'> | undefined
  readonly kind: 'file' | 'directory'
  readonly applications: readonly OpenTargetApplication[]
  readonly defaultId: string | undefined
  readonly failed: boolean
  readonly busy?: boolean
  readonly loading?: boolean
  readonly prominent?: boolean
  readonly t: TranslateNS<typeof NS>
  /** Resolve every gesture to an outcome, including Host and transport failures; never reject. */
  readonly execute: (operation: OpenTargetOperation) => Promise<OpenInAppOutcome>
  readonly refresh?: () => void
}

type OpenTargetMessage =
  | { readonly _tag: 'ToggleMenu' }
  | { readonly _tag: 'CloseMenu' }
  | { readonly _tag: 'ToggleMenuOpen' }
  | { readonly _tag: 'Select'; readonly id: string }
  | { readonly _tag: 'Primary' }
  | { readonly _tag: 'Settled'; readonly outcome: OpenInAppOutcome | null }

/** One application image with a local fallback to the native-open glyph. */
const ApplicationIcon = Html.component({
  name: 'OpenTargetApplicationIcon',
  props: componentProps<{ source: string | null; size: number }>(),
  model: Schema.Struct({ failed: Schema.optional(Schema.Boolean) }),
  message: Schema.Struct({ _tag: Schema.Literal('Failed') }),
}).make({
  init: () => ({}),
  update: $ => $.evolve({ failed: () => true }),
  view: (h, model) => {
    const { source, size } = h.props
    return source === null || model.failed === true
      ? IconRightUpOutlineRegular(h, { props: { size } })
      : h.img
        .attr('src', source)
        .attr('width', String(size))
        .attr('height', String(size))
        .attr('alt', '')
        .attr('draggable', 'false')
        .class(css.appIcon)
        .on('error', () => ({ _tag: 'Failed' }) as const)
  },
})

/**
 * Render identical split buttons for files and directories. File reveal always
 * stays last; it is the default only when no application is registered.
 * @returns the control alone: its settled outcomes are announced by the seat it reports to.
 */
export const OpenTargetButton = Html.component({
  name: 'OpenTargetButton',
  props: componentProps<OpenTargetButtonProps>(),
  model: Schema.Struct({ menuOpen: Schema.optional(Schema.Boolean), pending: Schema.optional(Schema.Boolean) }),
  message: componentProps<OpenTargetMessage>(),
}).make({
  init: () => ({}),
  update: ($, message) => {
    if (message._tag === 'Settled') {
      if (message.outcome !== null) $.props.report(message.outcome)
      return $.set({ pending: false })
    }
    if (message._tag === 'CloseMenu') return $.set({ menuOpen: false })
    if (message._tag === 'ToggleMenuOpen') {
      if ($.model.menuOpen !== true) $.props.refresh?.()
      return $.evolve({ menuOpen: open => open !== true })
    }
    const props = $.props
    const kind = props.kind
    const applications = props.applications
    const preferred = kind === 'file'
      ? applications.find(app => app.id === props.defaultId) ?? applications[0]
      : applications.find(app => app.id === props.defaultId)
    const revealDefault = kind === 'file' && preferred === undefined && props.loading !== true
    if (message._tag === 'ToggleMenu') return $.set({ menuOpen: true })
    if (message._tag === 'Select') {
      const id = message.id ?? ''
      const operation: OpenTargetOperation = id === 'reveal'
        ? { kind: 'reveal' }
        : { kind: 'application', id: id.slice(4) }
      return $.set({ menuOpen: false }).run(settle(operation))
    }
    if ($.model.pending === true) return $.model
    let operation: OpenTargetOperation
    if (revealDefault) operation = { kind: 'reveal' }
    else if (preferred !== undefined && preferred.id !== props.defaultId) operation = { kind: 'application', id: preferred.id }
    else operation = { kind: 'default' }
    return $.set({ pending: true }).run(settle(operation))

    /** Run one gesture to its settled outcome and report it through the message. */
    function settle(operation: OpenTargetOperation) {
      return Command.make(
        'open-target/execute',
        { args: { operation: componentProps<OpenTargetOperation>() }, mode: 'switch' as const },
        ({ operation: chosen }) => Effect.match(
          Effect.tryPromise(() => props.execute(chosen)),
          {
            onFailure: (): OpenTargetMessage => ({ _tag: 'Settled', outcome: null }),
            onSuccess: (outcome): OpenTargetMessage => ({ _tag: 'Settled', outcome }),
          },
        ),
      ).make({ operation })
    }
  },
  view: (h, model) => {
    const props = h.props
    const { applications, defaultId, kind, t } = props
    const preferred = kind === 'file'
      ? applications.find(app => app.id === defaultId) ?? applications[0]
      : applications.find(app => app.id === defaultId)
    const pending = model.pending === true
    const menuOpen = model.menuOpen === true
    const disabled = pending || props.busy === true || props.loading === true
    const hasMenu = props.loading === true || props.failed || applications.length + (kind === 'file' ? 1 : 0) > 1
    const revealDefault = kind === 'file' && preferred === undefined && props.loading !== true
    const primaryLabel = preferred === undefined ? t('path.reveal') : t('open.title', { app: preferred.name })
    const size = props.prominent === true ? 18 : 13
    const iconSources = new Map<string, string | null>(applications.map(app => [`app:${app.id}`, app.icon]))
    const iconLabel = (app: OpenTargetApplication): string =>
      app.id === preferred?.id ? t('path.appDefault', { app: app.name }) : app.name
    const icon = (() => {
      if (props.loading === true && preferred === undefined) {
        return h.span
          .class(css.skeleton)
          .attr('data-open-target-skeleton', '')
          .attr('aria-hidden', 'true')
          .style({ width: `${String(props.prominent === true ? 18 : 13)}px`, height: `${String(props.prominent === true ? 18 : 13)}px` })
      }
      if (revealDefault) return IconFolderOpenOutlineRegular(h, { props: { size } })
      return ApplicationIcon(h, { key: preferred?.icon ?? 'none', props: { source: preferred?.icon ?? null, size } })
    })()
    // The menu anchor is the chevron, so the primary half keeps its single default action.
    const chevron = (() => {
      if (!hasMenu) return null
      const disabledAttr = disabled ? 'true' : undefined
      const moreAttr = kind === 'file' && props.prominent !== true ? '' : undefined
      const chevronSize = props.prominent === true ? 14 : 10
      return h.button
        .class(css.chevron)
        .attr('type', 'button')
        .attr('disabled', disabledAttr)
        .attr('aria-label', t('path.more'))
        .attr('data-open-path-more', moreAttr)
        .on('click', () => ({ _tag: 'ToggleMenuOpen' }) as const)
        .children(IconChevronDownOutlineRegular(h, { props: { size: chevronSize } }))
    })()
    let prominentLabel: string | undefined
    if (props.prominent) prominentLabel = revealDefault ? t('path.reveal') : t('path.open')
    const main = h.button
      .class(css.main)
      .attr('type', 'button')
      .attr('disabled', disabled ? 'true' : undefined)
      .attr('aria-label', props.prominent === true ? undefined : primaryLabel)
      .attr('aria-keyshortcuts', props.shortcut?.aria)
      .attr('data-open-path-open', kind === 'file' && !props.prominent ? '' : undefined)
      .attr('data-open-path-unpreviewable', props.prominent ? '' : undefined)
      .on('click', () => ({ _tag: 'Primary' }))
      .children(
        icon,
        prominentLabel,
      )
    const revealFooterLabel = revealDefault ? t('path.appDefault', { app: t('path.reveal') }) : t('path.reveal')
    return Menu(h, {
      props: {
        open: menuOpen && !disabled && hasMenu,
        autoFocus: true,
        portal: true,
        dense: true,
        align: 'end',
        items: [
          ...applications.map(app => ({ id: `app:${app.id}`, label: iconLabel(app), icon: true })),
          ...(props.failed ? [{ id: 'unavailable', label: t('path.appsError'), disabled: true }] : []),
        ],
        footer: kind === 'file'
          ? [{
            id: 'reveal',
            icon: true,
            label: revealFooterLabel,
          }]
          : [],
      },
      onEmit: (events) => {
        if (events._tag === 'RequestedClose') return { _tag: 'CloseMenu' }
        if (events._tag === 'Selected') return { _tag: 'Select', id: events.id }
        return undefined
      },
      view: menu => Tooltip(h, {
        props: {
          label: primaryLabel,
          ...(props.shortcut === undefined ? {} : { shortcutKeys: props.shortcut.keys }),
          side: 'bottom',
          delayMs: 500,
          portal: true,
        },
        view: tip => h.span.style({ display: 'contents' }).children(
          h.span
            .class(css.split)
            .attr('data-open-target', kind)
            .attr('data-size', props.prominent === true ? 'large' : 'compact')
            .attr('data-state', disabled ? 'busy' : 'idle')
            .attr('data-open-path', kind === 'file' && props.prominent !== true ? '' : undefined)
            .children(
              tip.trigger(main),
              chevron === null ? null : menu.trigger(chevron),
            ),
          tip.open ? tip.popup(h.span) : null,
          MenuPopup(h, menu, {
            icon: (iconH, item) => item.id === 'reveal'
              ? IconFolderOpenOutlineRegular(iconH, { props: { size: 14 } })
              : ApplicationIcon(iconH, {
                key: `${item.id}:${String(iconSources.get(item.id) ?? 'none')}`,
                props: { source: iconSources.get(item.id) ?? null, size: 14 },
              }),
          }),
        ),
      }),
    })
  },
})
