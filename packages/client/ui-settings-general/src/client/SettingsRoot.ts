/**
 * Settings shell root: the sidebar-foot trigger row plus the centered modal
 * panel with the section nav rail.
 */
import { Mount, UiSchema } from '@effect/ui'
import { Effect, Queue, Schema, Stream } from 'effect'
import { Html } from '@effect/ui/html'
import { atomRead, createSnapshotStore, SnapshotAtoms, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import {
  componentProps, ConnectionIndicator, ModalLayer, Tooltip,
  IconAgentPresetOutlineMedium, IconArchiveOutlineMedium, IconCloseOutlineRegular, IconDataOutlineMedium,
  IconPersonalizationOutlineMedium, IconRemoteConnectionOutlineMedium, IconSettingsOutlineMedium,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ConnectionIndicatorState } from '@deepseek-ai/dsh-client-ui-primitives'
import type {
  SettingsOnboardingStep, SettingsRootComponentProps, SettingsSectionRow,
} from './shell-contract.ts'
import type { DesktopUpdateView } from '../types.ts'
import type { Atom } from 'effect/reactivity'
import css from './SettingsRoot.module.css'
import { DesktopUpdateIndicator } from './DesktopUpdateIndicator.ts'

const RECOVERY_CONFIRMATION_MS = 2_000
const CONNECTING_MIN_VISIBLE_MS = 800

function navIcon<Msg>(h: Html.H<Msg>, id: string) {
  if (id === 'models') return IconDataOutlineMedium(h, { props: { size: 16 } })
  if (id === 'agent-presets') return IconAgentPresetOutlineMedium(h, { props: { size: 16 } })
  if (id === 'plugins') return IconPersonalizationOutlineMedium(h, { props: { size: 16 } })
  if (id === 'archived-sessions') return IconArchiveOutlineMedium(h, { props: { size: 16 } })
  if (id === 'remote-connection') return IconRemoteConnectionOutlineMedium(h, { props: { size: 16 } })
  // Rows without a glyph of their own all fall back to this gear, so the key
  // names the row each one stands for and two of them can share a view.
  return IconSettingsOutlineMedium(h, { key: id, props: { size: 16 } })
}

const Shell = atomRead('SettingsRoot.store', (value: { open: boolean; activeId: string | undefined }) => value)
const Sections = atomRead('SettingsRoot.sections', (value: readonly SettingsSectionRow[]) => value)
const OnboardingSteps = atomRead('SettingsRoot.onboardingSteps', (value: readonly SettingsOnboardingStep[]) => value)
const Sessions = atomRead('SettingsRoot.sessions', (value: { phase: string; byId: Record<string, { blank?: boolean; retainedBy?: { mainView?: number } }> }) => value)
const DesktopUpdate = atomRead('SettingsRoot.desktopUpdate', (value: DesktopUpdateView) => value)
const Connection = atomRead('SettingsRoot.connection', (value: string | undefined) => value)
/**
 * Shell-owned requests a step makes from a callback rather than from a message.
 * A step's action runs outside this component's message loop, so it writes
 * here and `StepCompletion` turns the write back into a message.
 */
type RootRequests = {
  /** Step the launcher asked to reopen outside first-run onboarding. */
  readonly requested: string | null
  /** Step whose `complete()` callback ran, waiting for this shell to record it. */
  readonly completed: string | null
}

const Requests = atomRead('SettingsRoot.requests', (value: RootRequests) => value)

const Shortcuts = atomRead('SettingsRoot.shortcuts', (value: readonly { id: string; keys: readonly string[]; aria: string | undefined }[]) => value)

const RootMessage = UiSchema.TaggedEnum({
  ClosePanel: {},
  Select: { id: Schema.String },
  Open: {},
  RequestOnboarding: { id: Schema.String },
  CompleteOnboarding: { id: Schema.String },
  ResetCompleted: {},
  Recovery: {},
  RecoveryClear: {},
  HoldConnecting: {},
  HoldEnd: {},
})

const RootModel = Schema.Struct({
  requestedOnboarding: Schema.NullOr(Schema.String),
  completed: Schema.Array(Schema.String),
  showRecovery: Schema.Boolean,
  holdConnecting: Schema.Boolean,
  requests: componentProps<SnapshotStore<RootRequests>>(),
  requestsAtom: componentProps<Atom.Atom<RootRequests>>(),
})

/** Connection recovery and minimum-visible connecting timing. */
const ConnectionTiming = Mount.makeStream('SettingsRoot.connectionTiming', {
  args: { state: Schema.Union([Schema.String, Schema.Undefined]) },
}, (_node, initial, changes) => Stream.callback<typeof RootMessage.Type>(queue => Effect.gen(function*() {
  let previous: string | undefined = initial.state
  let shownAt: number | undefined
  let timer: number | undefined
  yield* Effect.addFinalizer(() => Effect.sync(() => { if (timer !== undefined) clearTimeout(timer) }))
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    const state = next.state
    if (state === 'connecting') {
      shownAt = Date.now()
      previous = state
      return
    }
    if (state !== 'connected') Queue.offerUnsafe(queue, RootMessage.RecoveryClear())
    else if (previous === 'disconnected' || previous === 'connecting') Queue.offerUnsafe(queue, RootMessage.Recovery())
    if (shownAt !== undefined) {
      const remaining = CONNECTING_MIN_VISIBLE_MS - (Date.now() - shownAt)
      shownAt = undefined
      if (remaining > 0) {
        Queue.offerUnsafe(queue, RootMessage.HoldConnecting())
        timer = setTimeout(() => { timer = undefined; Queue.offerUnsafe(queue, RootMessage.HoldEnd()) }, remaining)
      }
    }
    previous = state
  }))
})))

/** Hide the recovered confirmation after its visible window. */
const RecoveryTimer = Mount.makeStream('SettingsRoot.recoveryTimer', {
  args: { show: Schema.Boolean, hold: Schema.Boolean },
}, (_node, _initial, changes) => Stream.callback<typeof RootMessage.Type>(queue => Effect.gen(function*() {
  let timer: number | undefined
  const stop = (): void => { if (timer !== undefined) clearTimeout(timer); timer = undefined }
  yield* Effect.addFinalizer(() => Effect.sync(stop))
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    stop()
    if (next.show && !next.hold) timer = setTimeout(() => { Queue.offerUnsafe(queue, RootMessage.RecoveryClear()) },
      RECOVERY_CONFIRMATION_MS)
  }))
})))

/**
 * Close settings when an onboarding step appears, and reset completed steps
 * when the product leaves first-run.
 *
 * The two inputs stay apart: a step's visibility covers the whole run, so it
 * ends when the last step completes, while first-run keeps going until a
 * session takes the main view. Resetting on the step's own end would clear the
 * completion that just removed it and restore the step forever.
 */
const OnboardingGate = Mount.makeStream('SettingsRoot.onboardingGate', {
  args: { step: Schema.Boolean, firstRun: Schema.Boolean, open: Schema.Boolean },
}, (_node, initial, changes) => Stream.callback<typeof RootMessage.Type>(queue => Effect.gen(function*() {
  let current = initial
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    if (next.step && !current.step && next.open) Queue.offerUnsafe(queue, RootMessage.ClosePanel())
    if (!next.firstRun && current.firstRun) Queue.offerUnsafe(queue, RootMessage.ResetCompleted())
    current = next
  }))
})))

/**
 * Record a step's `complete()` request, once per request.
 *
 * A step calls `complete` from its own action, outside this component's message
 * loop, so the callback writes {@link RootRequests.completed} and this mount
 * turns that write into `CompleteOnboarding`. Without it the coordinator keeps
 * rendering the step that already finished, and no later step ever appears.
 */
const StepCompletion = Mount.makeStream('SettingsRoot.stepCompletion', {
  args: { id: Schema.NullOr(Schema.String) },
}, (_node, initial, changes) => Stream.callback<typeof RootMessage.Type>(queue => Effect.gen(function*() {
  // A step can finish while this mount is still being committed, so the value it
  // starts with counts as a request too; handling one clears the store, and that
  // null is what lets the same step complete again on a later reopen.
  let seen: string | null = null
  const report = (next: { id: string | null }): void => {
    if (next.id === null) { seen = null; return }
    if (next.id === seen) return
    seen = next.id
    Queue.offerUnsafe(queue, RootMessage.CompleteOnboarding({ id: next.id }))
  }
  report(initial)
  yield* Stream.runForEach(changes, next => Effect.sync(() => report(next)))
})))

/** Body-portaled settings panel, sharing the Modal layer's escape/outside behavior. */
function settingsPanel<Msg>(
  h: Html.H<Msg>,
  props: SettingsRootComponentProps,
  rows: readonly SettingsSectionRow[],
  activeId: string | undefined,
  onSelect: (id: string) => Msg,
  onClose: Msg,
) {
  const active = rows.find(row => row.id === activeId)?.id ?? rows[0]?.id
  const titleId = h.id('title')
  return h.div.class(css.overlay).attr('role', 'presentation').popover('manual', true).children(
    h.div.class(css.mask).attr('aria-hidden', 'true').on('click', onClose),
    h.div.class(css.panel).attr('tabindex', '-1').attr('data-shortcut-modal', 'settings')
      .attr('role', 'dialog').attr('aria-modal', 'true').attr('aria-labelledby', titleId)
      .onMount(ModalLayer({ open: true }).pipe(Mount.map(() => onClose)))
      .children(
        h.div.class(css.navTitle).attr('id', titleId).attr('tabindex', '-1')
          .attr('data-modal-autofocus', active === undefined ? '' : undefined)
          .children(props.renderSlot(h, 'settings.header', {})),
        h.nav.class(css.nav).children(
          h.div.class(css.navList).children(rows.map(row => h.button.key(row.id)
            .attr('type', 'button').class(css.navCell, row.id === active ? css.active : undefined)
            .attr('aria-current', row.id === active ? 'true' as const : undefined)
            .attr('data-modal-autofocus', row.id === active ? '' : undefined)
            .on('click', onSelect(row.id))
            .children(
              h.span.class(css.navIcon).attr('aria-hidden', 'true').children(
                props.renderSlot(h, 'settings.section.icon', { size: 16, active: row.id === active }, {
                  only: row.id,
                  fallback: navIcon(h, row.id) as never,
                }),
              ),
              h.span.class(css.navLabel).children(row.label),
            ))),
        ),
        h.div.class(css.header).children(
          h.div.class(css.actions).children(props.renderSlot(h, 'settings.action', {})),
          h.button.attr('type', 'button').class(css.close).on('click', onClose).children(
            IconCloseOutlineRegular(h, { props: { size: 14 } }),
            h.span.class(css.hiddenLabel).children(props.renderSlot(h, 'settings.close', {})),
          ),
        ),
        h.div.class(css.options).children(
          active === undefined ? null : props.renderFactorySlot(h, 'settings.section.view', { id: active, close: props.actions.close }),
        ),
      ),
  )
}

/**
 * Render the settings trigger and panel.
 * @param h - the owning view helper.
 * @param model - onboarding bookkeeping and connection timing.
 * @returns the settings shell element tree.
 */
export const SettingsRoot = Html.component({
  name: 'SettingsRoot',
  props: componentProps<SettingsRootComponentProps>(),
  model: RootModel,
  message: RootMessage,
  reads: {
    shell: { owner: Shell, select: (_model, props) => props.store },
    sections: { owner: Sections, select: (_model, props) => props.sources.sections },
    onboardingSteps: { owner: OnboardingSteps, select: (_model, props) => props.sources.onboardingSteps },
    sessions: { owner: Sessions, select: (_model, props) => props.sources.sessions },
    desktopUpdate: { owner: DesktopUpdate, select: (_model, props) => props.sources.desktopUpdate },
    connection: { owner: Connection, select: (_model, props) => props.sources.connectionState },
    shortcuts: { owner: Shortcuts, select: (_model, props) => props.sources.shortcuts },
    requests: { owner: Requests, select: model => model.requestsAtom },
  },
}).make({
  init: () => {
    const requests = createSnapshotStore<RootRequests>({ requested: null, completed: null })
    const atoms = new SnapshotAtoms()
    return {
      requestedOnboarding: null, completed: [], showRecovery: false, holdConnecting: false,
      requests, requestsAtom: atoms.of(requests),
    }
  },
  update: ($, message) => {
    const props = $.props
    if (message._tag === 'ClosePanel') { props.actions.close(); return $.model }
    if (message._tag === 'Select') { props.actions.select(message.id); return $.model }
    if (message._tag === 'Open') { props.actions.open(); return $.model }
    if (message._tag === 'RequestOnboarding') {
      $.model.requests.set({ requested: message.id, completed: null })
      props.actions.close()
      return $.model
    }
    if (message._tag === 'CompleteOnboarding') {
      $.model.requests.set({ requested: null, completed: null })
      return $.evolve({
        completed: $.model.completed.includes(message.id) ? $.model.completed : [...$.model.completed, message.id],
      })
    }
    if (message._tag === 'ResetCompleted') return $.evolve({ completed: [] })
    if (message._tag === 'Recovery') return $.evolve({ showRecovery: true })
    if (message._tag === 'RecoveryClear') return $.evolve({ showRecovery: false, holdConnecting: false })
    if (message._tag === 'HoldConnecting') return $.evolve({ holdConnecting: true })
    if (message._tag === 'HoldEnd') return $.evolve({ holdConnecting: false })
    return $.model
  },
  view: (h, model) => {
    const props = h.props
    const { t } = props
    const shell = h.reads.shell
    const rows = h.reads.sections
    const desktopUpdate = h.reads.desktopUpdate
    const connectionState = h.reads.connection
    const shortcut = h.reads.shortcuts.find(row => row.id === 'settings.open')
    const requested = h.reads.requests.requested
    const sessions = h.reads.sessions
    const main = Object.values(sessions.byId).find(session => (session.retainedBy?.mainView ?? 0) > 0)
    const onboardingActive = sessions.phase === 'ready' && (main === undefined || main.blank === true)
    const step = (() => {
      if (requested !== null) return h.reads.onboardingSteps.find(entry => entry.id === requested)
      if (onboardingActive) return h.reads.onboardingSteps.find(entry => !model.completed.includes(entry.id))
      return undefined
    })()
    let connectionIndicator: ConnectionIndicatorState | undefined
    if (connectionState === 'connecting' || model.holdConnecting) connectionIndicator = 'connecting'
    else if (connectionState === 'disconnected') connectionIndicator = 'disconnected'
    else if (model.showRecovery) connectionIndicator = 'recovered'
    const openSettings = (sectionId?: string): void => {
      if (sectionId === undefined) props.actions.open()
      else props.actions.openSection(sectionId)
    }
    const triggerFallback = Tooltip(h, {
      props: {
        disabled: shell.open,
        label: t('trigger'),
        ...(shortcut === undefined || shortcut.keys.length === 0 ? {} : { shortcutKeys: shortcut.keys }),
      },
      view: tip => h.span.style({ display: 'contents' }).children(
        tip.trigger(
          h.button.attr('type', 'button').class(css.trigger, !props.wide ? css.rail : undefined)
            .attr('aria-label', t('trigger')).attr('aria-keyshortcuts', shortcut?.aria)
            .attr('aria-haspopup', 'dialog').attr('aria-expanded', shell.open ? 'true' as const : 'false' as const)
            .on('click', RootMessage.Open())
            .children(props.renderSlot(h, 'settings.trigger', { wide: props.wide })),
        ),
        tip.open ? tip.popup(h.span) : null,
      ),
    })
    return h.div.style({ display: 'contents' })
      .onMount(ConnectionTiming({ state: connectionState }))
      .children(
        h.span.key('recovery-timer').style({ display: 'contents' })
          .onMount(RecoveryTimer({ show: model.showRecovery, hold: model.holdConnecting })),
        h.span.key('onboarding-gate').style({ display: 'contents' })
          .onMount(OnboardingGate({ step: step !== undefined, firstRun: onboardingActive, open: shell.open })),
        h.span.key('onboarding-completion').style({ display: 'contents' })
          .onMount(StepCompletion({ id: h.reads.requests.completed })),
        h.div.class(css.noticeRow).attr('hidden', props.wide ? undefined : '').children(
          h.div.class(css.notice).children(props.renderSlot(h, 'settings.notice', { openSettings })),
        ),
        h.div.class(css.triggerRow, !props.wide ? css.railRow : undefined).children(
          props.renderSlot(h, 'settings.launcher', {
            wide: props.wide,
            settingsOpen: shell.open,
            openSettings,
            ...(shortcut === undefined || shortcut.keys.length === 0
              ? {}
              : { settingsShortcut: { keys: shortcut.keys, aria: shortcut.aria } }),
            openOnboarding: (id: string) => { model.requests.set({ requested: id, completed: null }); props.actions.close() },
          }, { fallback: triggerFallback as never }),
          ConnectionIndicator(h, {
            props: {
              state: props.wide && desktopUpdate.presentation?.phase !== 'installing' ? connectionIndicator : undefined,
              disconnectedLabel: t('connection.error'),
              connectingLabel: t('connection.connecting'),
              recoveredLabel: t('connection.connected'),
              reconnectActionLabel: t('connection.reconnect'),
              restartActionLabel: t('connection.restart'),
              onReconnect: props.reconnect,
            },
          }),
          DesktopUpdateIndicator(h, {
            props: {
              wide: props.wide,
              hidden: connectionIndicator !== undefined && desktopUpdate.presentation?.phase !== 'installing',
              t: t as (key: string, params?: Record<string, unknown>) => string,
              view: desktopUpdate,
              onOpen: props.openDesktopUpdate,
            },
          }),
        ),
        shell.open && settingsPanel(
          h, props, rows, shell.activeId,
          id => RootMessage.Select({ id }),
          RootMessage.ClosePanel(),
        ),
        step !== undefined && props.renderSlot(h, 'settings.onboarding', {
          stepId: step.id,
          explicit: requested !== null,
          complete: () => {
            model.requests.set({ requested: null, completed: step.id })
          },
          openSection: (id: string) => { props.actions.openSection(id) },
        }, { only: step.id }),
      )
  },
})
