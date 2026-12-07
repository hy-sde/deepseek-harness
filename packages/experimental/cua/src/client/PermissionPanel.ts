/** Native permission status and revocable application consent on the existing plugin page. */
import { Command, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import {
  Button, IconSettingsOutlineRegular, Modal, Toast, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { assertNever } from '@deepseek-ai/dsh-util-values'
import type { HostObservable, InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { ConfigFormSnapshot } from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type { CuaApplicationGrant, CuaSystemPermissionState } from '../access-types.ts'
import type { PermissionFace, PermissionView } from './controller.ts'
import type { NS } from './locales.ts'
import css from './PermissionPanel.module.css'

/** Renderer-bound permission observation and localized controls. */
export type PermissionProps = InjectFace<PermissionFace> & PropsLocale<typeof NS>

/** Permission guidance only navigates to the existing bundle details. */
export type PermissionSetupProps = PermissionProps
  & Pick<PropsRuntime<'plugins.bundle.activation'>, 'onDismiss' | 'onOpenDetails'>

type PresetSnapshot = ConfigFormSnapshot<{ default: string; selectedDefault?: string }>

type DefaultPresetProps = PermissionProps & InjectFace<{
  sources: { cuaDefaultPreset: HostObservable<PresetSnapshot> }
  setPtcDefault: () => Promise<boolean>
}>

type PersistentPtcProps = PermissionProps & { setPersistentPtc: () => Promise<boolean> }

/** The detail page owns explicit preset and execution-mode settings. */
export type PermissionPanelProps = PermissionProps & DefaultPresetProps & PersistentPtcProps

const PermissionsRead = atomRead('CuaPermissions.state', (state: PermissionView) => state)
const PresetRead = atomRead('CuaPermissions.preset', (state: PresetSnapshot) => state)
const SystemRead = atomRead('CuaPermissions.system', (state: PermissionView) => state.system)
const ToastRead = atomRead('CuaPermissions.toast', (state: PermissionView) => state.toast)

/** Refresh the page observation on mount and whenever the window regains focus. */
const RefreshOnFocus = Mount.make('CuaPermissions.refreshOnFocus', {
  args: { refresh: componentProps<() => void>() },
}, (_node, { refresh }) => Effect.acquireRelease(
  Effect.sync(() => {
    window.addEventListener('focus', refresh)
    refresh()
    return () => { window.removeEventListener('focus', refresh) }
  }),
  release => Effect.sync(release),
).pipe(Effect.andThen(Effect.never)))

/** Refresh the system observation and dismiss guidance once every permission is ready. */
const SetupLifecycle = Mount.makeStream('CuaPermissions.setup', {
  args: {
    ready: Schema.Boolean,
    busy: Schema.Boolean,
    refresh: componentProps<() => void>(),
    onDismiss: componentProps<() => void>(),
  },
}, (_node, initial, changes) => Stream.callback<typeof SetupMessage.Type>(queue => Effect.gen(function*() {
  let closed = false
  const close = (): void => {
    if (closed) return
    closed = true
    Queue.offerUnsafe(queue, SetupMessage.Close())
  }
  initial.refresh()
  if (initial.ready && !initial.busy) close()
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    if (next.ready && !next.busy) close()
  }))
})))

const ConfigMessage = UiSchema.TaggedEnum({
  Submit: {},
  Settled: { ok: Schema.Boolean, message: Schema.NullOr(Schema.String) },
})

const RunSave = Command.make('CuaPermissions.save', {
  args: { save: componentProps<() => Promise<boolean>>() },
}, ({ save }) => Effect.promise(async (): Promise<typeof ConfigMessage.Type> => {
  try {
    return ConfigMessage.Settled({ ok: await save(), message: null })
  } catch (error) {
    return ConfigMessage.Settled({ ok: false, message: error instanceof Error ? error.message : String(error) })
  }
}))

type ConfigurationProps = PropsLocale<typeof NS> & {
  kind: 'default' | 'persistent'
  busy: boolean
  status: 'loading' | 'ready' | 'unavailable'
  loading: boolean
  writable: boolean
  configured: boolean
  save: () => Promise<boolean>
}

/** One writable configuration switch with its own in-flight and failure state. */
const ConfigurationSetting = Html.component({
  name: 'CuaConfigurationSetting',
  props: componentProps<ConfigurationProps>(),
  model: Schema.Struct({ saving: Schema.Boolean, error: Schema.NullOr(Schema.String) }),
  message: ConfigMessage,
}).make({
  init: () => ({ saving: false, error: null }),
  update: ($, message) => {
    if (message._tag === 'Submit') {
      if ($.model.saving) return $.model
      return $.set({ saving: true, error: null }).run(RunSave.make({ save: $.props.save }))
    }
    if (message.ok) return { saving: false, error: null }
    const notSaved = $.props.kind === 'default' ? 'defaultNotSaved' : 'persistentNotSaved'
    const failed = $.props.kind === 'default' ? 'defaultFailed' : 'persistentFailed'
    return message.message === null
      ? { saving: false, error: $.props.t(notSaved) }
      : { saving: false, error: $.props.t(failed, { message: message.message }) }
  },
  view: (h, model) => {
    const { kind, status, loading, writable, configured, busy, t } = h.props
    const saving = model.saving
    const right = loading
      ? h.span.class(css.buttonPlaceholder ?? false).attr('aria-hidden', 'true')
      : Button(h, { size: 'sm', variant: configured ? 'outline' : 'primary', className: css.permissionAction })
        .attr('data-configured', configured ? 'true' : undefined)
        .attr('disabled', busy || saving || configured || !writable || status !== 'ready' ? 'true' : undefined)
        .on('click', ConfigMessage.Submit())
        .children(t(configured ? `${kind}Set` : `${kind}Confirm`))
    return h.div.class(css.defaultSetting ?? false).attr('role', 'group').attr('aria-label', t(`${kind}Title`)).children(
      h.div.class(css.permission ?? false).children(
        h.div.children(h.strong.children(t(`${kind}Title`)), h.p.children(t(`${kind}Body`))),
        right,
      ),
      !configured && status === 'unavailable' && h.p.class(css.error ?? false).attr('role', 'alert').children(t(`${kind}Unavailable`)),
      !configured && status === 'ready' && !writable && h.p.class(css.error ?? false).attr('role', 'alert').children(t(`${kind}ReadOnly`)),
      model.error !== null && h.p.class(css.error ?? false).attr('role', 'alert').children(model.error),
    )
  },
})

function Applications<Msg>(h: Html.H<Msg>, props: {
  title: string
  apps: readonly CuaApplicationGrant[]
  icons: Record<string, string> | null
  disabled: boolean
  label: string
  onAction: PermissionProps['revoke']
}) {
  const { title, apps, icons, disabled, label, onAction } = props
  return h.section.class(css.group ?? false).children(
    h.h4.children(title),
    h.ul.class(css.apps ?? false).children(apps.map(app => h.li.key(app.id).children(
      h.div.class(css.application ?? false).attr('title', app.executablePath).children(
        app.executablePath !== undefined && icons?.[app.executablePath] !== undefined
          ? h.img.attr('src', icons[app.executablePath]).attr('alt', '').attr('width', '32').attr('height', '32').attr('draggable', 'false')
          : h.span.class(css.iconPlaceholder ?? false).attr('aria-hidden', 'true'),
        h.strong.children(app.name),
      ),
      Button(h, { size: 'sm', variant: 'outline' })
        .attr('disabled', disabled ? 'true' : undefined)
        .on('click', () => { onAction(app.id) }).children(label),
    ))),
  )
}

function PermissionDescription<Msg>(h: Html.H<Msg>, props: {
  application: Extract<CuaSystemPermissionState, { platform: 'darwin' }>['launchApplication']
  permission: 'accessibility' | 'screenRecording'
  loading?: boolean
  t: PermissionProps['t']
}) {
  const { application, permission, loading = false, t } = props
  if (application === undefined && !loading) {
    return h.p.children(t(permission === 'accessibility' ? 'accessibilityUse' : 'screenRecordingUse'))
  }
  const [before, after] = t(permission === 'accessibility' ? 'accessibilityPermission' : 'screenRecordingPermission').split('{application}')
  return h.p.children(
    before,
    h.span.class(css.applicationBadge ?? false).children(application === undefined
      ? h.span.class(css.appPlaceholder ?? false)
      : [
        application.icon !== undefined && h.img.attr('src', application.icon).attr('alt', '')
          .attr('width', '20').attr('height', '20').attr('draggable', 'false'),
        h.span.children(application.name),
      ]),
    after,
  )
}

function PermissionAction<Msg>(h: Html.H<Msg>, props: {
  permission: 'accessibility' | 'screenRecording'
  granted: boolean | null
  busy: boolean
  request: PermissionProps['request']
  openSettings: PermissionProps['openSettings']
  t: PermissionProps['t']
}) {
  const { permission, granted, busy, request, openSettings, t } = props
  if (granted === false) {
    return Button(h, { size: 'sm', variant: 'primary', className: css.permissionAction })
      .attr('disabled', busy ? 'true' : undefined)
      .on('click', () => { request(permission) })
      .children(t('request'))
  }
  return Button(h, { size: 'sm', variant: 'outline', className: css.permissionAction })
    .attr('disabled', busy ? 'true' : undefined)
    .attr('title', t('settings'))
    .on('click', () => { openSettings(permission) })
    .children(t(granted === true ? 'granted' : 'unknown'), IconSettingsOutlineRegular(h, { key: permission, props: { size: 14, className: '' } }))
}

function UnknownStatus<Msg>(h: Html.H<Msg>, loading: boolean, t: PermissionProps['t']) {
  return (['accessibility', 'screenRecording'] as const).map((permission) => {
    const use = t(permission === 'accessibility' ? 'accessibilityUse' : 'screenRecordingUse')
    return h.div.class(css.permission ?? false).key(permission).attr('role', 'group').attr('aria-label', use).children(
      loading
        ? h.div.class(css.skeletonCopy ?? false).attr('aria-hidden', 'true').children(
          h.strong.children(t(permission)),
          PermissionDescription(h, { application: undefined, permission, loading: true, t }),
        )
        : h.div.children(h.strong.children(use)),
      loading
        ? h.span.class(css.buttonPlaceholder ?? false).attr('aria-hidden', 'true')
        : h.span.children(t('unknown')),
    )
  })
}

function WindowsStatus<Msg>(h: Html.H<Msg>, system: Extract<CuaSystemPermissionState, { platform: 'windows' }>, uncertain: boolean, t: PermissionProps['t']) {
  const unlocked = system.sessionLocked === false
  const unknown = uncertain || system.sessionLocked === null
  return [
    h.div.class(css.permission ?? false).attr('role', 'group').attr('aria-label', t('windowsDesktop')).children(
      h.div.children(h.strong.children(t('windowsDesktop')), h.p.children(t('windowsDesktopUse'))),
      h.span.children(t(unknown ? 'unknown' : unlocked ? 'available' : 'locked')),
    ),
    h.div.class(css.permission ?? false).attr('role', 'group').attr('aria-label', t('windowsCapture')).children(
      h.div.children(h.strong.children(t('windowsCapture')), h.p.children(t('screenRecordingUse'))),
      h.span.children(t(unknown ? 'unknown' : unlocked && system.captureAvailable ? 'available' : 'unavailable')),
    ),
  ]
}

function systemReady(system: CuaSystemPermissionState): boolean {
  switch (system.platform) {
    case 'darwin': return system.accessibility && system.screenRecording
    case 'windows': return system.sessionLocked === false && system.captureAvailable
    /* v8 ignore next -- Native permission responses validate the closed platform union. */
    default: return assertNever(system)
  }
}

/**
 * @param h - the owning view helper.
 * @param props - Host observation and explicit user actions.
 * @param preset - accepted preset section.
 * @returns Permission controls without automatic system prompts.
 */
function PermissionPanelView<Msg>(h: Html.H<Msg>, props: PermissionPanelProps, state: PermissionView, preset: PresetSnapshot) {
  const { t, refresh } = props
  const observed = state.system.value
  const windows = observed?.platform === 'windows' || (observed === null && state.windowsProvider.value === true)
  const apps = state.applications.value
  const transitioning = state.changing
  const busy = transitioning || state.system.busy
  const appsBusy = transitioning || state.applications.busy
  const loading = observed === null && state.system.error === null
  const mac = observed?.platform === 'darwin' ? observed : null
  const application = state.system.error !== null ? undefined : mac?.launchApplication
  const presetStatus = preset.value !== undefined && preset.status === 'loading' ? 'ready' : preset.status
  return h.div.class(css.panels ?? false).attr('data-cua-settings', '')
    .attr('aria-busy', transitioning || state.busy || loading ? 'true' : 'false')
    .onMount(RefreshOnFocus({ refresh })).children(
      h.section.class(css.panel ?? false).attr('aria-label', t('title')).children(
        h.div.class(css.guidance ?? false).attr('data-cua-guidance', '').children(
          h.p.children(t('previewNotice')),
          windows && h.p.children(t('windowsHelperBuild', {
            directory: 'packages/experimental/cua-windows',
            x64: 'pnpm run build:native:x64', arm64: 'pnpm run build:native:arm64',
          })),
          windows && h.p.children(t('windowsHelperPath', {
            patch: 'cordis.patch.yml', entry: 'cua-windows', config: 'config', path: 'helperPath', exe: 'dsh-cua-windows.exe',
          })),
        ),
        h.h3.children(t('title')),
        h.div.class(css.card ?? false).children(
          ConfigurationSetting(h, { key: 'default', props: {
            kind: 'default',
            status: presetStatus,
            loading: preset.value === undefined && preset.status === 'loading',
            writable: preset.writable,
            busy: state.changing,
            save: props.setPtcDefault,
            configured: (preset.value?.selectedDefault ?? preset.value?.default) === 'ptc',
            t,
          } }),
          ConfigurationSetting(h, { key: 'persistent', props: {
            kind: 'persistent',
            loading: state.runtime.value === null && state.runtime.error === null,
            status: state.runtime.error !== null ? 'unavailable' : state.runtime.value !== null ? 'ready' : 'loading',
            writable: state.runtime.value?.writable === true,
            busy: state.changing || state.runtime.busy,
            save: props.setPersistentPtc,
            configured: state.runtime.value?.persistent === true,
            t,
          } }),
          observed === null && state.windowsProvider.error !== null && h.p.attr('role', 'alert').class(css.error ?? false)
            .children(t('providerLookupFailed', { message: state.windowsProvider.error })),
          state.system.error !== null && h.div.class(css.notice ?? false).attr('role', 'alert').children(
            h.span.class(css.error ?? false).children(t('queryFailed', { message: state.system.error })),
            Button(h, { size: 'sm', variant: 'outline' }).attr('disabled', busy ? 'true' : undefined)
              .on('click', () => { refresh() }).children(t('retry')),
          ),
          observed === null
            ? UnknownStatus(h, loading, t)
            : observed.platform === 'windows'
              ? WindowsStatus(h, observed, state.system.error !== null, t)
              : (['accessibility', 'screenRecording'] as const).map(permission => h.div.class(css.permission ?? false)
                .key(permission).attr('role', 'group').attr('aria-label', t(permission)).children(
                  h.div.children(
                    h.strong.children(t(permission)),
                    PermissionDescription(h, { application, permission, t }),
                  ),
                  PermissionAction(h, {
                    permission,
                    granted: mac === null || state.system.error !== null ? null : mac[permission],
                    busy,
                    request: props.request,
                    openSettings: props.openSettings,
                    t,
                  }),
                )),
        ),
        h.p.class(observed === null ? css.pendingHint ?? false : false)
          .attr('aria-hidden', observed === null ? 'true' : undefined).children(observed?.platform === 'windows'
            ? `${t('windowsInstructions')} ${t(observed.elevated ? 'elevated' : 'standardPrivileges')}`
            : t('permissionHint')),
      ),
      h.section.class(css.panel ?? false).attr('aria-label', t('applicationsTitle')).children(
        h.h3.children(t('applicationsTitle')),
        h.div.class(css.card ?? false).children(
          (['applications', 'icons'] as const).map(key => state[key].error !== null && h.div.class(css.notice ?? false)
            .attr('role', 'alert').key(key).children(
              h.span.class(css.error ?? false).children(t(key === 'applications' ? 'applicationsFailed' : 'iconsFailed', {
                message: state[key].error ?? '',
              })),
              Button(h, { size: 'sm', variant: 'outline' })
                .attr('disabled', transitioning || state[key].busy ? 'true' : undefined)
                .on('click', () => { refresh() }).children(t('retry')),
            )),
          apps === null
            ? h.p.class(css.emptyState ?? false).children(h.span.class(css.appsPlaceholder ?? false)
              .attr('aria-hidden', 'true').children(t('noApps')))
            : [
              apps.allowedApps.length === 0 && apps.blockedApps.length === 0
                && h.p.class(css.emptyState ?? false).children(t('noApps')),
              apps.allowedApps.length > 0 && Applications(h, {
                title: t('allowedApps'), apps: apps.allowedApps, icons: state.icons.value,
                onAction: props.revoke, label: t('revoke'), disabled: appsBusy || !apps.persistentAvailable,
              }),
              apps.blockedApps.length > 0 && Applications(h, {
                title: t('blockedApps'), apps: apps.blockedApps, icons: state.icons.value,
                onAction: props.retryApproval, label: t('retryApproval'), disabled: appsBusy,
              }),
            ],
        ),
      ),
    )
}

/** Permission status and application grants on the bundle detail page. */
export const PermissionPanel = Html.component({
  name: 'CuaPermissionPanel',
  props: componentProps<PermissionPanelProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
  reads: {
    permissions: { owner: PermissionsRead, select: (_model, props) => props.sources.cuaPermissions },
    preset: { owner: PresetRead, select: (_model, props) => props.sources.cuaDefaultPreset },
  },
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h => PermissionPanelView(h, h.props, h.reads.permissions, h.reads.preset),
})

const SetupMessage = UiSchema.TaggedEnum({ Close: {} })

/** @param h - the owning view helper. @returns Setup guidance when system permissions need attention. */
export const PermissionSetup = Html.component({
  name: 'CuaPermissionSetup',
  props: componentProps<PermissionSetupProps>(),
  model: Schema.Struct({}),
  message: SetupMessage,
  reads: { system: { owner: SystemRead, select: (_model, props) => props.sources.cuaPermissions } },
}).make({
  init: () => ({}),
  update: ($, message) => {
    if (message._tag === 'Close') $.props.onDismiss()
    return $.model
  },
  view: (h) => {
    const { t, refresh, onDismiss, onOpenDetails } = h.props
    const state = h.reads.system
    const ready = state.value !== null && state.error === null && systemReady(state.value)
    return h.span.style({ display: 'contents' })
      .onMount(SetupLifecycle({ ready, busy: state.busy, refresh, onDismiss }))
      .children(Modal(h, {
        props: {
          open: !ready && (state.value !== null || (!state.busy && state.error !== null)),
          title: t(state.value?.platform === 'windows' ? 'windowsSetupTitle' : 'setupTitle'),
          closeLabel: t('close'),
        },
        onEmit: { RequestedClose: () => SetupMessage.Close() },
        slots: {
          body: h.p.children(t(state.error !== null ? 'setupQueryFailed' : state.value?.platform !== 'windows' ? 'setupBody'
            : state.value.sessionLocked === null ? 'windowsSessionUnknown'
              : state.value.sessionLocked ? 'windowsSetupBody' : 'windowsCaptureUnavailable')),
          footer: h.span.style({ display: 'contents' }).children(
            Button(h, { variant: 'ghost' }).on('click', SetupMessage.Close()).children(t('later')),
            Button(h, { variant: 'primary' }).attr('data-modal-autofocus', '')
              .on('click', () => { onOpenDetails() }).children(t('openSetup')),
          ),
        },
      }))
  },
})

const ToastMessage = UiSchema.TaggedEnum({ Dismiss: {} })

/** Shared operation outcome, independent of page lifetime. */
export const PermissionToast = Html.component({
  name: 'CuaPermissionToast',
  props: componentProps<PermissionProps>(),
  model: Schema.Struct({}),
  message: ToastMessage,
  reads: { toast: { owner: ToastRead, select: (_model, props) => props.sources.cuaPermissions } },
}).make({
  init: () => ({}),
  update: ($, message) => {
    if (message._tag === 'Dismiss') $.props.dismissToast()
    return $.model
  },
  view: (h) => {
    const toast = h.reads.toast
    if (toast === null) return h.span.attr('hidden', '')
    return Toast(h, {
      key: `cua-toast-${toast.id}`,
      props: {
        text: toast.kind === 'failed' ? h.props.t('failed', { message: toast.message }) : h.props.t(toast.kind),
        ...(toast.kind === 'revoked' ? { tone: 'success' as const } : {}),
      },
      onEmit: { Done: () => ToastMessage.Dismiss() },
    })
  },
})
