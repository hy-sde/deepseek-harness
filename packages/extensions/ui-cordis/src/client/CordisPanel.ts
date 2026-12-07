/** Frame-wide dynamic Plugin inventory, approvals, versions, and lifecycle actions. */
import { Command, Mount, UiSchema } from '@effect/ui'
import type { View } from '@effect/ui'
import { Effect, Queue, Schema, Stream } from 'effect'
import { Html } from '@effect/ui/html'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import {
  componentProps, IconCheckOutlineRegular, IconCloseOutlineRegular, IconCordisPluginOutlineRegular,
  IconPlayOutlineRegular, IconStopFillRegular, IconTrashOutlineRegular, listenForOutsidePointer,
  StateDot, Tooltip, type StateDotState,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { CordisPanelProps } from './panel-contract.ts'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type { CordisRunActivity, CordisRunFailure, DynamicCordisLivePackage, DynamicCordisRenderFailure } from '@deepseek-ai/dsh-cordis-client-runner/client'
import type { SessionId } from '@deepseek-ai/dsh-api-remotes/client'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import type { CordisActionResult, CordisInventoryRow } from './dynamic-port.ts'
import type { CordisInventorySnapshot } from './inventory.ts'
import type { CordisKey } from './locales.ts'
import type { CordisDynamicPackageId, CordisDynamicPluginId } from './events.ts'
import { cordisVisibleStatus, packageOf, type CordisVisibleStatus } from './status.ts'
import css from './CordisPanel.module.css'

export type { CordisPanelProps } from './panel-contract.ts'

type PanelStatus = CordisVisibleStatus | 'awaiting-approval' | 'failed'

const STATUS_LABELS = {
  idle: 'status.idle',
  'awaiting-approval': 'status.awaitingApproval',
  'client-pending': 'status.clientPending',
  running: 'status.running',
  failed: 'status.failed',
} as const satisfies Record<PanelStatus, CordisKey>

const RENDER_FAILURE_LABELS = {
  abdicated: 'render.failedAbdicated',
  held: 'render.failedHeld',
} as const satisfies Record<'abdicated' | 'held', CordisKey>

interface RowView {
  readonly pluginId: CordisDynamicPluginId
  readonly agentId: SessionId
  readonly listed?: CordisInventoryRow
  readonly activity?: CordisRunActivity
}

interface PanelModel {
  readonly open: boolean
  readonly selected: Readonly<Record<string, CordisDynamicPackageId>>
  readonly pending: ReadonlySet<CordisDynamicPluginId>
  readonly actionErrors: ReadonlyMap<CordisDynamicPluginId, string>
  readonly anchor: { readonly left: number; readonly bottom: number } | undefined
}

const Message = UiSchema.TaggedEnum({
  Toggle: {},
  Dismiss: {},
  Placed: { left: Schema.Number, bottom: Schema.Number },
  DiscoveredApproval: {},
  SelectPackage: { pluginId: Schema.String, packageId: Schema.String },
  Action: {
    pluginId: Schema.String,
    close: Schema.Boolean,
    run: componentProps<() => Promise<string | null>>(),
  },
  ActionSettled: {
    pluginId: componentProps<CordisDynamicPluginId>(),
    error: Schema.NullOr(Schema.String),
    close: Schema.Boolean,
  },
})

const ActionCommand = Command.make('CordisPanel.Action', {
  args: {
    pluginId: componentProps<CordisDynamicPluginId>(),
    close: Schema.Boolean,
    run: componentProps<() => Promise<string | null>>(),
  },
}, ({ pluginId, close, run }) => Effect.match(Effect.tryPromise(run), {
  onFailure: error => ({
    _tag: 'ActionSettled' as const,
    pluginId,
    error: error instanceof Error ? error.message : String(error),
    close,
  }),
  onSuccess: error => ({ _tag: 'ActionSettled' as const, pluginId, error, close }),
}))

interface PanelEffectsArgs {
  readonly open: boolean
  readonly requests: readonly string[]
  readonly refresh: () => void
}

/** Anchor measurement, outside dismissal, refresh, and approval discovery for the fixed panel. */
const PanelEffects = Mount.makeStream('CordisPanel.Effects', {
  args: {
    open: Schema.Boolean,
    requests: Schema.Array(Schema.String),
    refresh: componentProps<() => void>(),
  },
}, (node: HTMLElement, initial, changes) => Stream.callback<typeof Message.Type>(queue => Effect.scoped(Effect.gen(function*() {
  let state: PanelEffectsArgs = initial
  let seen = new Set<string>()
  const view = node.ownerDocument.defaultView ?? window
  const place = (): void => {
    if (!state.open) return
    const rect = node.getBoundingClientRect()
    Queue.offerUnsafe(queue, Message.Placed({ left: rect.left, bottom: view.innerHeight - rect.top + 8 }))
  }
  const dismiss = (): void => {
    if (state.open) Queue.offerUnsafe(queue, Message.Dismiss())
  }
  const scan = (requests: readonly string[]): void => {
    const now = new Set(requests)
    const discovered = requests.some(requestId => !seen.has(requestId))
    seen = now
    if (discovered) Queue.offerUnsafe(queue, Message.DiscoveredApproval())
  }
  state.refresh()
  place()
  scan(initial.requests)
  view.addEventListener('resize', place)
  yield* Effect.addFinalizer(() => Effect.sync(() => { view.removeEventListener('resize', place) }))
  yield* Effect.acquireRelease(
    Effect.sync(() => listenForOutsidePointer(node, dismiss)),
    dispose => Effect.sync(dispose),
  )
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    const wasOpen = state.open
    state = next
    if (next.open && !wasOpen) next.refresh()
    place()
    scan(next.requests)
  }))
}))))

const SessionsRead = atomRead('ui-cordis/panel-sessions', (sessions: SessionListState) => sessions)
const InventoryRead = atomRead('ui-cordis/panel-inventory', (inventory: CordisInventorySnapshot) => inventory)
const ActiveRunsRead = atomRead('ui-cordis/panel-active', (runs: ReadonlyMap<CordisDynamicPluginId, CordisRunActivity>) => runs)
const RunErrorsRead = atomRead('ui-cordis/panel-errors', (errors: ReadonlyMap<CordisDynamicPluginId, CordisRunFailure>) => errors)
const RenderFailuresRead = atomRead('ui-cordis/panel-render', (failures: ReadonlyMap<CordisDynamicPluginId, DynamicCordisRenderFailure>) => failures)
const LoadedRead = atomRead('ui-cordis/panel-loaded', (loaded: readonly DynamicCordisLivePackage[]) => loaded)

function selectedPackageIdOf(
  { pluginId, listed, activity }: RowView,
  selected: Readonly<Record<string, CordisDynamicPackageId>>,
): CordisDynamicPackageId | undefined {
  const selectedPackageId = selected[pluginId]
  if (selectedPackageId !== undefined
    && listed?.packages.some(pkg => pkg.packageId === selectedPackageId)) return selectedPackageId
  return listed?.nextPackageId
    ?? listed?.currentPackageId
    ?? listed?.packages.at(-1)?.packageId
    ?? activity?.packageId
}

function visiblePanelStatus(
  view: RowView,
  selectedPackageId: CordisDynamicPackageId | undefined,
  loaded: readonly DynamicCordisLivePackage[],
): PanelStatus {
  const { listed, activity } = view
  const latest = listed?.latestRun
  if (activity?.phase === 'awaiting-approval' || latest?.status === 'awaiting-approval') {
    return 'awaiting-approval'
  }
  if (latest?.status === 'failed' && latest.packageId === selectedPackageId) return 'failed'
  if (listed?.activeRun === undefined) return 'idle'
  return cordisVisibleStatus(listed, listed.activeRun.packageId, loaded)
}

function panelDotState(status: PanelStatus, busy: boolean): StateDotState {
  if (busy) return 'ongoing'
  switch (status) {
    case 'idle': return 'idle'
    case 'client-pending': return 'ongoing'
    case 'running': return 'done'
    case 'awaiting-approval': return 'warning'
    case 'failed': return 'error'
  }
}

function blockingFirst(rows: readonly RowView[]): readonly RowView[] {
  return [
    ...rows.filter(row => row.activity?.phase === 'awaiting-approval'),
    ...rows.filter(row => row.activity?.phase !== 'awaiting-approval'),
  ]
}

/** One decorated icon-only row action carrying its tooltip label. */
function RowAction(h: Html.H<typeof Message.Type>, props: {
  readonly label: string
  readonly disabled: boolean
  readonly attrs: Readonly<Record<string, string>>
  readonly onActivate: () => typeof Message.Type
  readonly content: (target: Html.H<typeof Message.Type>) => View.Content<typeof Message.Type>
}) {
  const button = h.button
    .attr('type', 'button')
    .class(css.actionButton)
    .attr('aria-label', props.label)
    .prop('disabled', props.disabled)
    .on('click', () => props.onActivate())
    .children(props.content(h))
  for (const [name, value] of Object.entries(props.attrs)) button.attr(name, value)
  return Tooltip(h, {
    props: { label: props.label, side: 'bottom', delayMs: 500 },
    view: tip => h.span.style({ display: 'contents' }).children(
      tip.trigger(button),
      tip.open ? tip.popup(h.span) : null,
    ),
  })
}

/** Two check marks: approval that also covers later Packages of this Plugin. */
function DoubleCheckIcon(h: Html.H<typeof Message.Type>) {
  return h.span.class(css.doubleCheck).attr('aria-hidden', 'true').children(
    IconCheckOutlineRegular(h, { props: { size: 12 } }),
    IconCheckOutlineRegular(h, { props: { size: 12 } }),
  )
}

/**
 * Render the dynamic Plugin inventory with its unified footer action.
 * The panel keeps only presentation state; inventory, runs, and lifecycle verbs
 * stay in the injected face, so a remount shows the current page truth.
 */
export const CordisPanel = Html.component({
  name: 'CordisPanel',
  props: componentProps<CordisPanelProps>(),
  model: componentProps<PanelModel>(),
  message: Message,
  reads: {
    inventory: { owner: InventoryRead, select: (_model: PanelModel, props: CordisPanelProps) => props.sources.inventory },
    activeRuns: { owner: ActiveRunsRead, select: (_model: PanelModel, props: CordisPanelProps) => props.sources.activeRuns },
    runErrors: { owner: RunErrorsRead, select: (_model: PanelModel, props: CordisPanelProps) => props.sources.runErrors },
    renderFailures: { owner: RenderFailuresRead, select: (_model: PanelModel, props: CordisPanelProps) => props.sources.renderFailures },
    loaded: { owner: LoadedRead, select: (_model: PanelModel, props: CordisPanelProps) => props.sources.loaded },
    sessions: { owner: SessionsRead, select: (_model: PanelModel, props: CordisPanelProps) => props.sources.sessions },

  },
}).make({
  init: () => ({
    open: false,
    selected: {},
    pending: new Set<CordisDynamicPluginId>(),
    actionErrors: new Map<CordisDynamicPluginId, string>(),
    anchor: undefined,
  }),
  update: ($, message) => {
    const model = $.model
    switch (message._tag) {
      case 'Toggle': return $.evolve({ open: !model.open })
      case 'Dismiss': return $.evolve({ open: false })
      case 'Placed': return $.evolve({ anchor: { left: message.left, bottom: message.bottom } })
      case 'DiscoveredApproval': return $.evolve({ open: true })
      case 'SelectPackage':
        return $.evolve({
          selected: { ...model.selected, [message.pluginId]: message.packageId as CordisDynamicPackageId },
        })
      case 'Action': {
        const pluginId = message.pluginId as CordisDynamicPluginId
        const actionErrors = new Map(model.actionErrors)
        actionErrors.delete(pluginId)
        return $.evolve({
          pending: new Set(model.pending).add(pluginId),
          actionErrors,
        }).run(ActionCommand.make({
          pluginId,
          close: message.close,
          run: message.run,
        }))
      }
      case 'ActionSettled': {
        const pluginId = message.pluginId
        const pending = new Set(model.pending)
        pending.delete(pluginId)
        const actionErrors = new Map(model.actionErrors)
        if (message.error === null) actionErrors.delete(pluginId)
        else actionErrors.set(pluginId, message.error)
        return $.evolve({
          pending,
          actionErrors,
          ...(message.close ? { open: false } : {}),
        })
      }
      default: return model
    }
  },
  view: (h, model) => {
    const inventory = h.reads.inventory
    const activeRuns = h.reads.activeRuns
    const errors = h.reads.runErrors
    const loaded = h.reads.loaded
    const renderFailures = h.reads.renderFailures
    const current = Object.values(h.reads.sessions.byId)
      .find(session => (session.retainedBy.mainView ?? 0) > 0)?.id
    const { t } = h.props
    const byPlugin = new Map<CordisDynamicPluginId, RowView>()
    for (const listed of inventory.rows) {
      const activity = activeRuns.get(listed.pluginId)
      byPlugin.set(listed.pluginId, {
        pluginId: listed.pluginId,
        agentId: activity?.agentId ?? listed.agentId,
        listed,
        ...activity === undefined ? {} : { activity },
      })
    }
    for (const [pluginId, activity] of activeRuns) {
      if (byPlugin.has(pluginId)) continue
      byPlugin.set(pluginId, { pluginId, agentId: activity.agentId, activity })
    }
    const all = [...byPlugin.values()]
    if (all.length === 0) return h.span.attr('hidden', '')
    const mine = blockingFirst(all.filter(row => current !== undefined && row.agentId === current))
    const theirs = blockingFirst(all.filter(row => current === undefined || row.agentId !== current))
    const approvals = [...activeRuns.values()].filter(activity => activity.phase === 'awaiting-approval').length
    const running = all.filter(view => visiblePanelStatus(
      view,
      selectedPackageIdOf(view, model.selected),
      loaded,
    ) === 'running').length

    const act = (
      pluginId: CordisDynamicPluginId,
      action: () => Promise<CordisActionResult | void>,
      close = false,
    ) => Message.Action({
      pluginId,
      close,
      run: async () => {
        try {
          const result = await action()
          return result !== undefined && !result.ok ? result.message ?? 'operation failed' : null
        } catch (error) {
          return error instanceof Error ? error.message : String(error)
        } finally {
          h.props.onRefresh()
        }
      },
    })

    const renderRow = (view: RowView) => {
      const { pluginId, listed, activity } = view
      const selectedPackageId = selectedPackageIdOf(view, model.selected)
      const selectedPackage = listed !== undefined && selectedPackageId !== undefined
        ? packageOf(listed, selectedPackageId)
        : undefined
      const activePackage = listed?.activeRun === undefined
        ? undefined
        : packageOf(listed, listed.activeRun.packageId)
      const name = selectedPackage?.name
        ?? (activity?.phase === 'awaiting-approval' ? activity.name : pluginId)
      const purpose = selectedPackage?.purpose
        ?? (activity?.phase === 'awaiting-approval' ? activity.purpose : '')
      const latest = listed?.latestRun
      const awaiting = activity?.phase === 'awaiting-approval'
        ? activity.requestId
        : latest?.status === 'awaiting-approval' ? latest.approvalRequestId : undefined
      const status = visiblePanelStatus(view, selectedPackageId, loaded)
      const busy = model.pending.has(pluginId) || activity?.phase === 'orchestrating'
      const failure = errors.get(pluginId)
      const hostFailure = latest?.status === 'failed' ? latest.error : undefined
      const renderFailure = renderFailures.get(pluginId)
      const actionError = model.actionErrors.get(pluginId)
      const nextPackageId = listed?.nextPackageId !== undefined
        && listed.nextPackageId !== listed.currentPackageId ? listed.nextPackageId : undefined
      const currentPackageId = listed?.currentPackageId
      const runMode = listed?.currentPackageId !== undefined
        && selectedPackageId !== listed.currentPackageId ? 'update' as const : 'run' as const
      return h.li
        .key(pluginId)
        .class(css.row)
        .attr('data-cordis-row', pluginId)
        .attr('data-cordis-status', status)
        .attr('data-cordis-awaiting', awaiting === undefined ? undefined : '')
        .children(
          h.div.class(css.rowHead).children(
            h.span.class(css.rowId).children(pluginId),
            h.span.class(css.rowName).children(name),
            h.span.class(css.rowStatus).children(
              StateDot(h, { props: { state: panelDotState(status, busy) } }),
              h.span.children(t(STATUS_LABELS[status])),
            ),
          ),
          listed !== undefined && listed.packages.length > 1 && selectedPackageId !== undefined
            ? h.label.class(css.versionPicker).children(
              h.span.children(t('panel.version')),
              h.select
                .value(selectedPackageId)
                .prop('disabled', busy)
                .on('change', ({ value }) => Message.SelectPackage({ pluginId, packageId: value }))
                .children(listed.packages.map(pkg => h.option
                  .attr('value', pkg.packageId)
                  .selected(pkg.packageId === selectedPackageId)
                  .children(`${pkg.name} · ${pkg.packageId}`))),
            )
            : null,
          h.div.class(css.rowDetail).children(
            h.span.class(css.rowPurpose).children(purpose),
            h.div.class(css.rowActions).children(
              awaiting !== undefined
                ? [
                  RowAction(h, {
                    label: t('action.approveOnce'),
                    disabled: busy,
                    attrs: { 'data-cordis-approve': awaiting },
                    onActivate: () => act(pluginId, async () => { await h.props.onApprove(awaiting, false) }, true),
                    content: () => IconCheckOutlineRegular(h, { props: { size: 14 } }),
                  }),
                  RowAction(h, {
                    label: t('action.approvePlugin'),
                    disabled: busy,
                    attrs: { 'data-cordis-approve-plugin': awaiting },
                    onActivate: () => act(pluginId, async () => { await h.props.onApprove(awaiting, true) }, true),
                    content: DoubleCheckIcon,
                  }),
                  RowAction(h, {
                    label: t('action.decline'),
                    disabled: busy,
                    attrs: { 'data-cordis-decline': awaiting },
                    onActivate: () => act(pluginId, async () => { await h.props.onDecline(awaiting) }, true),
                    content: () => IconCloseOutlineRegular(h, { props: { size: 14 } }),
                  }),
                ]
                : [
                  listed !== undefined && selectedPackageId !== undefined && listed.activeRun === undefined
                    ? RowAction(h, {
                      label: t('action.run'),
                      disabled: busy,
                      attrs: { 'data-cordis-switch': 'run' },
                      onActivate: () => act(pluginId, () => h.props.onRun({
                        agentId: listed.agentId,
                        pluginId,
                        packageId: selectedPackageId,
                        mode: runMode,
                        hasClientHalf: selectedPackage?.hasClientHalf === true,
                      })),
                      content: () => IconPlayOutlineRegular(h, { props: { size: 14 } }),
                    })
                    : null,
                  listed !== undefined && listed.activeRun !== undefined
                    && selectedPackageId !== listed.activeRun.packageId && selectedPackage !== undefined
                    ? RowAction(h, {
                      label: t('action.run'),
                      disabled: busy,
                      attrs: { 'data-cordis-switch': 'run' },
                      onActivate: () => act(pluginId, () => h.props.onRun({
                        agentId: listed.agentId,
                        pluginId,
                        packageId: selectedPackage.packageId,
                        mode: runMode,
                        hasClientHalf: selectedPackage.hasClientHalf,
                      })),
                      content: () => IconPlayOutlineRegular(h, { props: { size: 14 } }),
                    })
                    : null,
                  listed !== undefined && listed.activeRun !== undefined && status === 'client-pending'
                    && activePackage !== undefined && selectedPackageId === listed.activeRun.packageId
                    ? RowAction(h, {
                      label: t('action.run'),
                      disabled: busy,
                      attrs: { 'data-cordis-switch': 'run' },
                      onActivate: () => act(pluginId, () => h.props.onRun({
                        agentId: listed.agentId,
                        pluginId,
                        packageId: activePackage.packageId,
                        mode: 'run',
                        hasClientHalf: true,
                      })),
                      content: () => IconPlayOutlineRegular(h, { props: { size: 14 } }),
                    })
                    : null,
                  listed !== undefined && listed.activeRun !== undefined
                    ? RowAction(h, {
                      label: t('action.stop'),
                      disabled: busy,
                      attrs: { 'data-cordis-switch': 'stop' },
                      onActivate: () => act(pluginId, () => h.props.onStop(listed.agentId, pluginId)),
                      content: () => IconStopFillRegular(h, { props: { size: 14 } }),
                    })
                    : null,
                  listed !== undefined
                    ? RowAction(h, {
                      label: t('action.remove'),
                      disabled: busy,
                      attrs: { 'data-cordis-remove': pluginId },
                      onActivate: () => act(pluginId, () => h.props.onRemove(listed.agentId, pluginId)),
                      content: () => IconTrashOutlineRegular(h, { props: { size: 14 } }),
                    })
                    : null,
                ],
            ),
          ),
          awaiting === undefined && nextPackageId !== undefined && listed !== undefined
            ? h.div.class(css.transition).children(
              h.span.children(currentPackageId === undefined ? '' : t('panel.current', { packageId: currentPackageId })),
              h.span.children(t('panel.next', { packageId: nextPackageId })),
              h.div.class(css.transitionActions).children(
                h.button.attr('type', 'button').prop('disabled', busy)
                  .on('click', () => act(pluginId, () => h.props.onRun({
                    agentId: listed.agentId,
                    pluginId,
                    packageId: nextPackageId,
                    mode: currentPackageId === undefined ? 'run' : 'update',
                    hasClientHalf: packageOf(listed, nextPackageId)?.hasClientHalf === true,
                  })))
                  .children(t('action.retry')),
                currentPackageId !== undefined
                  ? h.button.attr('type', 'button').prop('disabled', busy)
                    .on('click', () => act(pluginId, () => h.props.onRun({
                      agentId: listed.agentId,
                      pluginId,
                      packageId: currentPackageId,
                      mode: 'run',
                      hasClientHalf: packageOf(listed, currentPackageId)?.hasClientHalf === true,
                    })))
                    .children(t('action.rollback'))
                  : null,
              ),
            )
            : null,
          failure !== undefined
            ? h.div.class(css.rowError).attr('role', 'alert')
              .children(`${failure.message} (${failure.reason})`)
            : null,
          failure === undefined && hostFailure !== undefined
            ? h.div.class(css.rowError).attr('role', 'alert')
              .children(`${hostFailure.message} (${hostFailure.phase})`)
            : null,
          actionError !== undefined ? h.div.class(css.rowError).attr('role', 'alert').children(actionError) : null,
          renderFailure !== undefined
            ? h.div.class(css.rowError).attr('role', 'alert')
              .attr('data-cordis-render-failure', renderFailure.slot)
              .attr('data-cordis-render-abdicated', renderFailure.abdicated ? '' : undefined)
              .children(`${t(RENDER_FAILURE_LABELS[renderFailure.abdicated ? 'abdicated' : 'held'], {
                slot: renderFailure.slot,
              })} ${renderFailure.message}`)
            : null,
          activePackage !== undefined && activePackage.packageId !== selectedPackageId
            ? h.span.class(css.activeVersion)
              .children(`${t('status.running')}: ${activePackage.name} · ${activePackage.packageId}`)
            : null,
        )
    }

    const requests = [...activeRuns.values()]
      .flatMap(activity => activity.phase === 'awaiting-approval' ? [activity.requestId as string] : [])
    const anchor = model.anchor
    const open = model.open
    const wide =  h.props.wide
    return h.div
      .class(open ? css.layer : `${css.layer} ${css.rail}`)
      .onMount(PanelEffects({ open, requests, refresh: h.props.onRefresh }))
      .children(
        open && anchor !== undefined
          ? h.section.class(css.panel)
            .style({ left: `${anchor.left}px`, bottom: `${anchor.bottom}px` })
            .attr('data-cordis-panel', '')
            .attr('aria-label', t('panel.title'))
            .children(
              h.header.class(css.header).children(h.span.class(css.title).children(t('panel.title'))),
              h.div.class(css.body).children(
                inventory.error !== undefined
                  ? h.p.class(css.readError).attr('role', 'alert')
                    .children(t('panel.readFailed', { message: inventory.error }))
                  : null,
                !inventory.read && inventory.error === undefined
                  ? h.p.class(css.note).children(t('panel.loading'))
                  : null,
                inventory.read && all.length === 0 ? h.p.class(css.note).children(t('panel.empty')) : null,
                mine.length > 0
                  ? h.section.children(
                    h.h3.class(css.group).children(t('panel.group.current')),
                    h.ul.class(css.rows).children(mine.map(renderRow)),
                  )
                  : null,
                theirs.length > 0
                  ? h.section.children(
                    h.h3.class(css.group).children(t('panel.group.others')),
                    h.ul.class(css.rows).children(theirs.map(renderRow)),
                  )
                  : null,
              ),
            )
          : null,
        h.div.class(css.footerButtons).children(
          h.button.attr('type', 'button').class(css.badge)
            .attr('data-cordis-badge', String(all.length))
            .attr('data-cordis-approval-badge', String(approvals))
            .attr('data-active', approvals > 0 ? '' : undefined)
            .attr('aria-label', t('panel.plugins.aria'))
            .attr('aria-expanded', open ? 'true' : 'false')
            .on('click', () => Message.Toggle())
            .children(
              IconCordisPluginOutlineRegular(h, { props: { size: wide ? 16 : 18 } }),
              wide
                ? [
                  h.span.class(css.badgeLabel).children(t('panel.trigger')),
                  h.span.class(css.badgeCount).children(t('panel.runningCount', { count: running })),
                ]
                : null,
            ),
        ),
      )
  },
})
