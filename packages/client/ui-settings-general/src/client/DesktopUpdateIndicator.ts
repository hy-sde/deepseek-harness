/** Optional Electron status presentation; the native shell owns actions and Web owns visible copy. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import {
  componentProps, IconDownloadOutlineRegular, IconLoadingOutlineRegular, Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import css from './DesktopUpdateIndicator.module.css'
import type { DesktopUpdateFailureKind, DesktopUpdatePresentation, DesktopUpdateView } from '../types.ts'

type SettingsTranslate = (key: string, params?: Record<string, unknown>) => string

const BUSY_PHASES: ReadonlySet<DesktopUpdatePresentation['phase']> = new Set([
  'checking', 'downloading', 'verifying', 'installing',
])

function updateCopy(state: DesktopUpdatePresentation, t: SettingsTranslate): { label: string; detail: string } {
  if (state.configurationError !== undefined) {
    return { label: t('desktop.channel.unavailable'), detail: t(`desktop.update.configuration.${state.configurationError}`) }
  }
  const labels: Readonly<Record<DesktopUpdatePresentation['phase'], string>> = {
    idle: '',
    checking: t('desktop.update.checking'),
    available: t('desktop.update.available'),
    downloading: t('desktop.update.progress', { percent: state.percent ?? 0 }),
    verifying: t('desktop.update.verifying'),
    installing: t('desktop.update.installing'),
    ready: t('desktop.update.ready'),
    error: t('desktop.update.retry'),
  }
  const label = labels[state.phase]
  if (state.phase === 'checking' || state.phase === 'verifying' || state.phase === 'installing') {
    return { label, detail: state.version ?? label }
  }
  if (state.phase === 'error') {
    const failures: Readonly<Record<DesktopUpdateFailureKind, string>> = {
      configuration: t('desktop.update.configurationFailed'),
      check: t('desktop.update.checkFailed'),
      'check-network': t('desktop.update.checkNetworkFailed'),
      download: t('desktop.update.downloadFailed'),
      'download-space': t('desktop.update.downloadSpaceFailed'),
      'download-permission': t('desktop.update.downloadPermissionFailed'),
      'download-busy': t('desktop.update.downloadBusyFailed'),
      'download-network': t('desktop.update.downloadNetworkFailed'),
      install: t('desktop.update.installFailed'),
      'install-network': t('desktop.update.installNetworkFailed'),
      'stop-failed': t('desktop.update.stopFailed'),
      'tasks-changed': t('desktop.update.tasksChanged'),
      'tasks-unavailable': t('desktop.update.tasksUnavailable'),
      'fullscreen-timeout': t('desktop.update.fullscreenTimeout'),
    }
    return { label, detail: failures[state.failure ?? 'install'] }
  }
  if (state.phase === 'downloading' && state.version !== undefined) {
    return { label, detail: t('desktop.update.downloadDetail', { percent: state.percent ?? 0, version: state.version }) }
  }
  return {
    label,
    detail: state.version === undefined ? label : t('desktop.update.versionDetail', { label, version: state.version }),
  }
}

/**
 * Render update status with connection-indicator geometry.
 * @param h - the owning view helper.
 * @returns Desktop-only status in the sidebar footer, or nothing in browsers.
 */
export const DesktopUpdateIndicator = Html.component({
  name: 'DesktopUpdateIndicator',
  props: componentProps<{
    wide: boolean
    hidden: boolean
    t: SettingsTranslate
    view: DesktopUpdateView
    onOpen: () => void
  }>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { wide, hidden, t, view, onOpen } = h.props
    const { presentation: state, failed, opening } = view
    if (!wide || hidden || (!failed && (state === undefined || (state.phase === 'idle' && state.configurationError === undefined)))) {
      return h.span.attr('hidden', '')
    }
    const retryLabel = t('desktop.update.retry')
    const copy = state === undefined ? { label: retryLabel, detail: retryLabel } : updateCopy(state, t)
    const label = failed ? retryLabel : copy.label
    const error = failed || state?.phase === 'error' || state?.configurationError !== undefined
    const busy = opening || (state !== undefined && state.configurationError === undefined && BUSY_PHASES.has(state.phase))
    const disabled = opening || (busy && state?.phase !== 'downloading')
    return Tooltip(h, {
      props: { label: failed ? retryLabel : copy.detail, side: 'top' },
      view: tip => h.span.style({ display: 'contents' }).children(
        tip.trigger(
          h.button.attr('type', 'button').class(css.indicator).attr('aria-label', label)
            .attr('aria-disabled', disabled ? 'true' as const : 'false' as const)
            .on('click', () => { if (!disabled) onOpen() }).children(
              h.span.class(css.icon).attr('aria-hidden', 'true').children(
                (() => {
                  if (error) return h.span.class(css.errorDot)
                  if (busy) return IconLoadingOutlineRegular(h, { props: { className: css.spinner, size: 14 } })
                  return IconDownloadOutlineRegular(h, { props: { size: 14 } })
                })(),
              ),
              h.span.class(!error && state?.phase === 'downloading' ? css.progress : undefined).children(label),
            ),
        ),
        tip.open ? tip.popup(h.span) : null,
      ),
    })
  },
})

/** Badge owner share: the update carrier and connection state sources. */
export interface DesktopUpdateBadgeInjected {
  sources: {
    desktopUpdate: { getSnapshot(): DesktopUpdateView; subscribe(listener: () => void): () => void }
    connectionState: { getSnapshot(): string | undefined; subscribe(listener: () => void): () => void }
  }
}

const BadgeUpdate = atomRead('DesktopUpdateBadge.update', (value: DesktopUpdateView) => value)
const BadgeConnection = atomRead('DesktopUpdateBadge.connection', (value: string | undefined) => value)

/**
 * Render a non-interactive brand-blue notification on the sidebar expand button.
 * @param h - the owning view helper.
 * @returns the badge, or nothing when no update needs attention.
 */
export const DesktopUpdateBadge = Html.component({
  name: 'DesktopUpdateBadge',
  props: componentProps<ComposedProps<
    'sidebar.toggle.badge', string, never, undefined, DesktopUpdateBadgeInjected, never, 'settings'
  >>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: {
    update: { owner: BadgeUpdate, select: (_model, props) => props.sources.desktopUpdate },
    connection: { owner: BadgeConnection, select: (_model, props) => props.sources.connectionState },
  },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { presentation: state, failed } = h.reads.update
    const connection = h.reads.connection
    if (((connection === 'disconnected' || connection === 'connecting') && state?.phase !== 'installing')
      || (!failed && (state === undefined || (state.phase === 'idle' && state.configurationError === undefined)))) {
      return h.span.attr('hidden', '')
    }
    const retryLabel = h.props.t('desktop.update.retry')
    const copy = state === undefined ? { label: retryLabel, detail: retryLabel } : updateCopy(state, (key,
      params) => h.props.t(key as never, params))
    const label = failed ? retryLabel : copy.label
    return Tooltip(h, {
      props: { label: failed ? label : copy.detail, side: 'right' },
      view: tip => h.span.style({ display: 'contents' }).children(
        tip.trigger(h.span.attr('role', 'img').attr('aria-label', label).class(css.badge)),
        tip.open ? tip.popup(h.span) : null,
      ),
    })
  },
})
