/** Session panel section and toggle indicator for this Session's background jobs. */
import { Command, Component, Mount, Subscription, UiSchema, type View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import type { JobsSnapshot, JobView, ObservedJob } from '@deepseek-ai/dsh-api-job-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import {
  componentProps, HoverCard, HoverCardGroup, HoverMarquee, IconChevronDownOutlineRegular, IconStopFillRegular,
  MarqueeText, StateDot, TerminalBlock, Tooltip, type StateDotState, type TerminalBlockLabels,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps, PropsRenderFactories, TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'
import type { JobsSectionState, JobsSectionStore } from './jobs-store.ts'
import { NS } from './locales.ts'
import type {} from '@deepseek-ai/dsh-client-ui-session-panel/client'
import css from './JobsSection.module.css'

/** Registration-side business face for the background-jobs section. */
export interface JobsSectionInjected {
  sources: {
    /** Client jobs snapshot (rosters and observations) bound by the renderer. */
    jobs: {
      getSnapshot(): JobsSnapshot
      subscribe(listener: () => void): () => void
    }
  }
  watchRows: (sessionId: SessionId) => () => void
  observe: (sessionId: SessionId | undefined, id: JobView['id']) => () => void
  killJob: (sessionId: SessionId, jobId: string) => Promise<boolean>
}

/** Full props for the Session panel's background-jobs section. */
export type JobsSectionProps = ComposedProps<
  'conversation.session.panel.section', string, never, JobsSectionStore, JobsSectionInjected, never, typeof NS
>

/** Business face of the running dot on the Session panel toggle. */
export type JobsRunningIndicatorInjected = Pick<JobsSectionInjected, 'sources' | 'watchRows'>

/** Full props of the running dot on the Session panel toggle. */
export type JobsRunningIndicatorProps = ComposedProps<
  'conversation.session.panel.indicator', string, never, undefined, JobsRunningIndicatorInjected, never, typeof NS
>

const NO_JOBS: readonly JobView[] = []
const FOLD_LIMIT = 5

function isLive(job: JobView): boolean {
  return job.status === 'running' || job.status === 'stopping'
}

function isObservable(job: JobView): boolean {
  return isLive(job) || job.output.total > 0
}

function jobDetail(job: JobView): string | undefined {
  return job.progress ?? job.detail
}

function assertNever(value: never): never {
  throw new Error(`unhandled job status: ${JSON.stringify(value)}`)
}

function dotState(job: JobView): StateDotState {
  switch (job.status) {
    case 'running': return 'ongoing'
    case 'stopping': return 'warning'
    case 'completed': return job.exitCode === undefined || job.exitCode === 0 ? 'done' : 'warning'
    case 'killed': return 'warning'
    case 'failed': return 'error'
    /* v8 ignore next -- closed wire status union */
    default: return assertNever(job.status)
  }
}

function statusLabel(status: JobView['status'], t: TranslateNS<typeof NS>): string {
  switch (status) {
    case 'running': return t('status.running')
    case 'stopping': return t('status.stopping')
    case 'completed': return t('status.completed')
    case 'killed': return t('status.killed')
    case 'failed': return t('status.failed')
    /* v8 ignore next -- closed wire status union */
    default: return assertNever(status)
  }
}

function formatDuration(elapsedMs: number, t: TranslateNS<typeof NS>): string {
  const total = Math.max(0, Math.floor(elapsedMs / 1_000))
  if (Math.floor(total / 3_600) > 0) return t('duration.hours', { hours: Math.floor(total / 3_600), minutes: Math.floor(total / 60) % 60 })
  if (Math.floor(total / 60) % 60 > 0) return t('duration.minutes', { minutes: Math.floor(total / 60) % 60, seconds: total % 60 })
  return t('duration.seconds', { seconds: total % 60 })
}

function terminalLabels(t: TranslateNS<typeof NS>): TerminalBlockLabels {
  return {
    commandLine: line => t('terminal.commandLine', { n: line }),
    /* v8 ignore next */
    signal: signal => t('terminal.signal', { signal }),
    /* v8 ignore next */
    exitCode: code => t('terminal.exitCode', { code }),
    noExitCode: t('terminal.noExitCode'), running: t('terminal.running'), failed: t('terminal.failed'),
    done: t('terminal.done'), copy: t('terminal.copy'), copied: t('terminal.copied'), noOutput: t('terminal.noOutput'),
    collapseAria: t('terminal.collapseAria'), collapse: t('terminal.collapse'),
    /* v8 ignore next */
    expandAria: hidden => t('terminal.expandAria', { n: hidden }),
    /* v8 ignore next */
    expand: hidden => t('terminal.expand', { n: hidden }),
  }
}

function ordered(jobs: readonly JobView[]): JobView[] {
  return [...jobs].sort((left, right) => {
    const liveLeft = isLive(left)
    if (liveLeft !== isLive(right)) return liveLeft ? -1 : 1
    if (liveLeft) return right.startedAt - left.startedAt
    const finished = (right.finishedAt ?? right.startedAt) - (left.finishedAt ?? left.startedAt)
    return finished !== 0 ? finished : left.startedAt - right.startedAt
  })
}

const JOBS_READ = atomRead('JobsSection.jobs', (snapshot: JobsSnapshot) => snapshot)
const STORE_READ = atomRead('JobsSection.store', (state: JobsSectionState) => state)
const ACCESS_READ = atomRead('JobsSection.access', (allowed: boolean) => allowed)

interface WatchArgs {
  readonly sessionId: string
  readonly watchRows: (sessionId: SessionId) => () => void
}

/** Keep one session's roster stream open while the list is drawn. */
const WatchRoster = Mount.make('JobsSection.watch', {
  args: { sessionId: Schema.String, watchRows: componentProps<WatchArgs['watchRows']>() },
}, (_element: HTMLElement, args: WatchArgs) => Effect.acquireRelease(
  Effect.sync(() => args.watchRows(args.sessionId as SessionId)),
  stop => Effect.sync(stop),
).pipe(Effect.as(Component.noop)))

interface ObserveArgs {
  readonly sessionId: string
  readonly id?: string | undefined
  readonly observe: JobsSectionInjected['observe']
}

/** Open the observation stream only while its row is expanded. */
const ObserveOutput = Mount.make('JobsSection.observe', {
  args: {
    sessionId: Schema.String,
    id: Schema.optional(Schema.String),
    observe: componentProps<ObserveArgs['observe']>(),
  },
}, (_element: HTMLElement, initial: ObserveArgs, changes: Stream.Stream<ObserveArgs>) => Effect.gen(function*() {
  let current = initial
  let stop = current.id === undefined ? undefined : current.observe(current.sessionId as SessionId, current.id as JobView['id'])
  yield* Effect.addFinalizer(() => Effect.sync(() => stop?.()))
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    if (next.id !== current.id) {
      stop?.()
      stop = next.id === undefined ? undefined : next.observe(next.sessionId as SessionId, next.id as JobView['id'])
    }
    current = next
  }))
  return Component.noop
}))

const KillMessage = UiSchema.TaggedEnum({
  Arm: {},
  Stop: {},
  Settled: { ok: Schema.Boolean },
  Disarm: {},
  OverStop: { over: Schema.Boolean },
})

const RunKill = Command.make('JobsSection.kill', {
  args: {
    sessionId: Schema.String,
    id: Schema.String,
    killJob: componentProps<JobsSectionInjected['killJob']>(),
  },
}, ({ sessionId, id, killJob }) => Effect.match(Effect.tryPromise(() => killJob(sessionId as SessionId, id)), {
  onFailure: (): typeof KillMessage.Type => KillMessage.Settled({ ok: false }),
  onSuccess: ok => KillMessage.Settled({ ok }),
}))

/** One job row plus, when observable and expanded, its live output panel. */
const JobItem = Html.component({
  name: 'JobsSection.JobItem',
  props: componentProps<{
    readonly job: JobView
    readonly view: ObservedJob | undefined
    readonly expanded: boolean
    readonly now: number
    readonly sessionId: SessionId
    readonly mayKill: boolean
    readonly observe: JobsSectionInjected['observe']
    readonly killJob: JobsSectionInjected['killJob']
    /** Whether this row owns the one kill affordance the section advances at a time. */
    readonly armedBy: boolean
    /** Take the section's kill affordance, which releases the row that held it. */
    readonly onKill: () => void
    readonly onToggle: () => void
    readonly renderFactorySlot: PropsRenderFactories['renderFactorySlot']
    readonly t: TranslateNS<typeof NS>
  }>(),
  model: Schema.Struct({ killState: Schema.Literals(['idle', 'armed', 'pending', 'failed']), onStop: Schema.Boolean }),
  message: KillMessage,
}).make({
  init: () => ({ killState: 'idle', onStop: false }),
  update: ($, message) => {
    if (message._tag === 'Arm') return $.set({ ...$.model, killState: 'armed' })
    if (message._tag === 'Stop') {
      if ($.model.killState !== 'armed') return $.model
      return $.set({ ...$.model, killState: 'pending' })
        .run(RunKill.make({ sessionId: $.props.sessionId, id: String($.props.job.id), killJob: $.props.killJob }))
    }
    if (message._tag === 'Settled') return $.set({ ...$.model, killState: message.ok ? 'pending' : 'failed' })
    if (message._tag === 'Disarm') return $.set({ ...$.model, killState: 'idle' })
    return $.set({ ...$.model, onStop: message.over })
  },
  subscriptions: ({ model }) => {
    if (model.killState === 'armed') {
      return [Subscription.make('kill-arm', Stream.fromEffect(Effect.sleep('3 seconds').pipe(Effect.as(KillMessage.Disarm()))))]
    }
    if (model.killState === 'failed') {
      return [Subscription.make('kill-failed', Stream.fromEffect(Effect.sleep('4 seconds').pipe(Effect.as(KillMessage.Disarm()))))]
    }
    return []
  },
  view: (h, model) => {
    const { job, view, expanded, now, t, renderFactorySlot, observe, sessionId } = h.props
    const live = isLive(job)
    const status = statusLabel(job.status, t)
    const detail = jobDetail(job)
    const observable = isObservable(job)
    const elapsed = live ? now - job.startedAt : (job.finishedAt ?? job.startedAt) - job.startedAt
    const duration = formatDuration(elapsed, t)
    const summaryId = h.id('job-summary')
    const state = detail ?? status
    const kill = job.status === 'running' && h.props.mayKill && h.props.armedBy ? model.killState : 'idle'
    let killTitle: string
    if (kill === 'armed') killTitle = t('kill.confirm')
    else if (kill === 'failed') killTitle = t('kill.failed')
    else killTitle = t('kill.stop')
    const killName = kill === 'armed' || kill === 'failed' ? killTitle : t('kill.stopAria', { label: job.label })
    const body = (label: View.Content<typeof KillMessage.Type>) => [
      h.span.class(css.glyph).children(StateDot(h, { props: { state: dotState(job) } })),
      label,
      h.span.attr('id', summaryId).class(css.visuallyHidden).children(`${job.kind} · ${state}`),
      h.span.class(css.duration).children(duration),
    ]
    const rowExpandedAttr = expanded ? 'true' : 'false'
    const rowChevronClass = expanded ? css.chevronOpen : undefined
    const rowAriaLabel = t(expanded ? 'row.collapseAria' : 'row.expandAria', { label: job.label })
    const row = (label: View.Content<typeof KillMessage.Type>) => observable
      ? h.button.attr('type', 'button').class(css.row)
        .attr('aria-expanded', rowExpandedAttr)
        .attr('aria-label', rowAriaLabel)
        .attr('aria-describedby', summaryId)
        .on('click', () => { h.props.onToggle(); return undefined })
        .children(...body(label))
      : h.span.class(css.row).children(...body(label))
    const stop = job.status === 'running' && h.props.mayKill
      ? Tooltip(h, {
        props: { label: killTitle, side: 'bottom', align: 'end', delayMs: 500, portal: true },
        view: tip => h.span.style({ display: 'contents' }).children(
          tip.trigger(h.button.attr('type', 'button')
            .class(css.stop, kill === 'armed' && css.stopArmed, kill === 'failed' && css.stopFailed)
            .attr('data-kill-state', kill)
            .prop('disabled', kill === 'pending')
            .attr('aria-label', killName)
            .on('pointerenter', KillMessage.OverStop({ over: true }))
            .on('pointerleave', KillMessage.OverStop({ over: false }))
            .on('click', () => {
              h.props.onKill()
              return kill === 'armed' ? KillMessage.Stop() : KillMessage.Arm()
            })
            .children(
              IconStopFillRegular(h, { props: { size: 12 } }),
              kill === 'armed' ? h.span.class(css.stopLabel).children(t('kill.confirmAction')) : null,
            )),
          tip.open ? tip.popup(h.span) : null,
        ),
      })
      : null
    const card = HoverCard(h, {
      props: { grouped: true, disabled: model.onStop && stop !== null },
      view: hover => h.span.style({ display: 'contents' }).children(
        HoverMarquee(h, {
          props: {},
          view: marquee => hover.trigger(marquee.row(h.div.class(css.rowLine, observable && css.rowInteractive).attr('data-job-row', '')
            .onMount(ObserveOutput({ sessionId, id: expanded && observable ? String(job.id) : undefined, observe }))
            .children(
              row(marquee.text(MarqueeText(h, { className: css.label }, job.label).attr('data-job-label', ''))),
              stop,
              h.span.class(css.chevron).attr('aria-hidden', 'true').children(
                observable ? IconChevronDownOutlineRegular(h, { props: { size: 14, className: rowChevronClass } }) : null,
              ),
            ))),
        }),
        hover.open
          ? hover.popup(h.div).children(renderFactorySlot(h, 'conversation.session.panel.details', {
            lines: [job.kind],
            status: { state: dotState(job), label: state },
            facts: [{ kind: 'duration', label: duration }],
          }))
          : null,
      ),
    })
    const panel = (() => {
      if (!(expanded && observable)) return null
      const gapNotice = view?.gapBefore ? h.div.class(css.notice).children(t('output.gap')) : null
      const errorNotice = view?.error !== undefined
        ? h.div.class(css.notice, css.noticeError).children(t('output.error', { error: view.error }))
        : null
      const terminal = view === undefined ? null : TerminalBlock(h, {
        props: {
          command: job.label, output: view.text, running: live, copyText: job.label,
          runStateDot: false, maxLines: Number.POSITIVE_INFINITY, labels: terminalLabels(t),
        },
      })
      return h.div.class(css.panel).children(gapNotice, errorNotice, terminal)
    })()
    return h.li.class(css.item).children(card, panel)
  },
})

const SectionMessage = UiSchema.TaggedEnum({ Ticked: { now: Schema.Number }, Noop: {} })

/** Session panel section for this Session's background jobs. */
export const JobsSection = Html.component({
  name: 'JobsSection',
  props: componentProps<JobsSectionProps>(),
  model: Schema.Struct({ now: Schema.Number }),
  message: SectionMessage,
  reads: {
    jobs: { owner: JOBS_READ, select: (_model, props) => props.sources.jobs },
    state: { owner: STORE_READ, select: (_model, props) => props.store },
    mayKill: { owner: ACCESS_READ, select: (_model, props) => props.keyedSources.access('job/kill') },
  },
}).make({
  init: () => ({ now: Date.now() }),
  update: ($, message) => message._tag === 'Ticked' ? $.set({ now: message.now }) : $.model,
  subscriptions: () => [
    Subscription.make('jobs-tick', Stream.concat(
      Stream.succeed(SectionMessage.Ticked({ now: Date.now() })),
      // Sample the clock per tick: a value captured when the stream was built
      // would freeze every running duration at its mount-time reading.
      Stream.tick('1 second').pipe(Stream.map(() => SectionMessage.Ticked({ now: Date.now() }))),
    )),
  ],
  view: (h, model) => {
    const { sessionId, t, renderFactorySlot, actions, observe, killJob } = h.props
    const jobs = h.reads.jobs.rows[sessionId] ?? NO_JOBS
    const observed = h.reads.jobs.observed
    const { cleared, settledOpen, unfolded, expandedKey, killKey } = h.reads.state
    const rows = ordered(jobs)
    const liveRows = rows.filter(isLive)
    const settledRows = rows.filter(job => !isLive(job) && cleared[String(job.id)] !== true)
    const settledExpanded = settledOpen ?? liveRows.length === 0
    const liveFoldable = liveRows.length > FOLD_LIMIT + 1
    const shownLive = liveFoldable && !unfolded.live ? liveRows.slice(0, FOLD_LIMIT) : liveRows
    const settledFoldable = settledRows.length > FOLD_LIMIT + 1
    const openSettled = settledExpanded ? settledRows : NO_JOBS
    const shownSettled = settledFoldable && !unfolded.settled ? openSettled.slice(0, FOLD_LIMIT) : openSettled
    const roster = WatchRoster({ sessionId, watchRows: h.props.watchRows })
    if (liveRows.length + settledRows.length === 0) return h.span.attr('hidden', '').onMount(roster)
    const item = (job: JobView) => JobItem(h, {
      key: String(job.id),
      props: {
        job, view: observed[String(job.id)], expanded: expandedKey === String(job.id), now: model.now,
        sessionId, mayKill: h.reads.mayKill, observe, killJob, renderFactorySlot, t,
        armedBy: killKey === String(job.id),
        onKill: () => { actions.killArmed(String(job.id)) },
        onToggle: () => { actions.expandedKey(expandedKey === String(job.id) ? null : String(job.id)) },
      },
    })
    const fold = (group: 'live' | 'settled', hidden: number) => {
      const label = unfolded[group] ? t('fold.less') : t(`${group}.more`, { count: hidden })
      return h.li.key(`fold-${group}`).class(css.item).children(
        renderFactorySlot(h, 'conversation.session.panel.fold', {
          expanded: unfolded[group], label, name: t(`${group}.foldName`, { label }),
          onToggle: () => { actions.unfoldedSet(group, !unfolded[group]) },
        }),
      )
    }
    const clearSettled = () => {
      actions.cleared(settledRows.map(job => String(job.id)))
      if (expandedKey !== null && settledRows.some(job => String(job.id) === expandedKey)) actions.expandedKey(null)
    }
    const settledHeader = (() => {
      if (settledRows.length === 0) return null
      const expandedAttr = settledExpanded ? 'true' : 'false'
      const chevronClass = settledExpanded ? `${css.sectionChevron} ${css.sectionChevronOpen}` : css.sectionChevron
      return h.li.class(css.sectionHeader).children(
        h.button.attr('type', 'button').class(css.sectionToggle).attr('aria-expanded', expandedAttr)
          .on('click', () => { actions.settledOpened(!settledExpanded); return undefined })
          .children(
            t('section.settledCount', { count: settledRows.length }),
            IconChevronDownOutlineRegular(h, { props: { size: 14, className: chevronClass } }),
          ),
        h.button.attr('type', 'button').class(css.sectionClear).on('click', () => { clearSettled(); return undefined }).children(t('section.clear')),
      )
    })()
    const list = HoverCardGroup(h, {
      view: group => group.root(h.ul.class(css.list).attr('data-jobs-section', '')
        .children(
          shownLive.map(item),
          liveFoldable ? fold('live', liveRows.length - FOLD_LIMIT) : null,
          settledHeader,
          shownSettled.map(item),
          settledExpanded && settledFoldable ? fold('settled', settledRows.length - FOLD_LIMIT) : null,
        )),
    })
    return h.span.style({ display: 'contents' }).onMount(roster).children(list)
  },
})

/** Running dot on the panel toggle; the toggle stays mounted while the section does not. */
export const JobsRunningIndicator = Html.component({
  name: 'JobsRunningIndicator',
  props: componentProps<JobsRunningIndicatorProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { jobs: { owner: JOBS_READ, select: (_model, props) => props.sources.jobs } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const running = (h.reads.jobs.rows[h.props.sessionId] ?? NO_JOBS).filter(isLive).length
    // The toggle stays mounted while the panel does not, so it keeps the roster
    // stream open whether or not it has a dot to draw.
    const roster = WatchRoster({ sessionId: h.props.sessionId, watchRows: h.props.watchRows })
    if (h.props.panelShown || running === 0) return h.span.attr('hidden', '').onMount(roster)
    return h.span.class(css.runningIndicator).attr('data-jobs-running', '')
      .onMount(roster)
      .children(h.span.class(css.visuallyHidden).children(h.props.t('indicator.running', { count: running })))
  },
})
