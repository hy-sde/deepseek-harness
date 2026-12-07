/** Durable workflow-run Chat node: status-driven run and phase disclosures with member navigation. */
import { Component, Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import {
  componentProps, DisclosureRow, IconChevronRightOutlineRegular, StateDot, type StateDotState,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { SessionListState, SessionTarget } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import type { SessionStatusSnapshot } from '@deepseek-ai/dsh-client-ui-session-status/client'
import type { WorkflowRunKey } from './locales.ts'
import type { WorkflowRunMemberData, WorkflowRunPhaseData, WorkflowRunStatus } from './workflow-definition.ts'
import css from './WorkflowRunPanel.module.css'

/** Navigation action injected from the plugin's own Session Controller access. */
export interface WorkflowRunInjected {
  readonly openSession: (target: SessionTarget) => void
}

/** Complete keyed Chat renderer props. */
export type WorkflowRunPanelProps = ComposedProps<
  'conversation.chat.node', 'workflow-run', never, undefined, WorkflowRunInjected, never, 'workflowRun'
>

const STATUS_KEYS = {
  running: 'status.running', completed: 'status.completed', failed: 'status.failed',
  cancelled: 'status.cancelled', interrupted: 'status.interrupted',
} as const satisfies Record<WorkflowRunStatus, WorkflowRunKey>

function dotState(status: WorkflowRunStatus): StateDotState {
  switch (status) {
    case 'running': return 'ongoing'
    case 'completed': return 'done'
    case 'failed': return 'error'
    case 'cancelled':
    case 'interrupted': return 'warning'
    /* v8 ignore next -- closed status union */
    default: return status satisfies never
  }
}

function abnormal(status: WorkflowRunStatus): boolean {
  return status === 'failed' || status === 'cancelled' || status === 'interrupted'
}

type DisclosureMode = 'clean' | 'running' | 'abnormal'

function phaseMode(phase: WorkflowRunPhaseData): DisclosureMode {
  return phase.members.some(member => abnormal(member.status))
    ? 'abnormal'
    : phase.members.some(member => member.status === 'running') ? 'running' : 'clean'
}

function runMode(status: WorkflowRunStatus, phases: readonly WorkflowRunPhaseData[]): DisclosureMode {
  return abnormal(status) || phases.some(phase => phaseMode(phase) === 'abnormal')
    ? 'abnormal'
    : status === 'running' || phases.some(phase => phaseMode(phase) === 'running') ? 'running' : 'clean'
}

function statusCount(status: WorkflowRunStatus, count: number, t: WorkflowRunPanelProps['t']): string {
  return t(`statusCount.${status}`, { count })
}

function memberCount(count: number, t: WorkflowRunPanelProps['t']): string {
  return t(count === 1 ? 'run.members.one' : 'run.members.other', { count })
}

function phaseStatusSummary(members: readonly WorkflowRunMemberData[], t: WorkflowRunPanelProps['t']): string {
  const counts = new Map<WorkflowRunStatus, number>()
  for (const member of members) counts.set(member.status, (counts.get(member.status) ?? 0) + 1)
  const count = (status: WorkflowRunStatus): number => counts.get(status) ?? 0
  const active = (['running', 'failed', 'cancelled', 'interrupted'] as const).filter(status => count(status) > 0)
  if (active.length === 0) return statusCount('completed', count('completed'), t)
  const visible = active.includes('interrupted') && count('completed') > 0 ? ['completed' as const, ...active] : active
  return visible.map(status => statusCount(status, count(status), t)).join(' · ')
}

type ChildMode = Exclude<SessionTarget, SessionId>['mode']

function navigableMembers(
  sessions: SessionListState,
  phases: readonly WorkflowRunPhaseData[],
  parentId: SessionId,
  statuses: SessionStatusSnapshot,
): ReadonlyMap<SessionId, ChildMode> {
  const result = new Map<SessionId, ChildMode>()
  for (const phase of phases) {
    for (const member of phase.members) {
      const child = sessions.byId[member.childId]
      const identity = sessions.projectionsBySession[member.childId]?.values.subagent
      if (member.status === 'running' && child?.parentId === parentId
        && identity !== undefined && identity !== null
        && (statuses.get(child.id)?.running ?? child.running)) {
        result.set(member.childId, identity.mode)
      }
    }
  }
  return result
}

const SESSIONS_READ = atomRead('WorkflowRun.sessions', (sessions: SessionListState) => sessions)
const STATUS_READ = atomRead('WorkflowRun.status', (statuses: SessionStatusSnapshot) => statuses)

const PendingFocusGuard = Mount.makeStream('WorkflowRunPanel.pendingFocusGuard', {
  args: Schema.Struct({ pending: Schema.Boolean }),
}, (node, initial, changes) => Stream.fromEffect(Effect.gen(function*() {
  let pending = initial.pending
  const element = node as HTMLElement
  const guard = (event: MouseEvent): void => {
    if (!pending) return
    const header = element.querySelector('[data-disclosure-row]')
    if (header !== null && header.contains(event.target as Node)) event.preventDefault()
  }
  element.addEventListener('mousedown', guard, true)
  yield* Effect.addFinalizer(() => Effect.sync(() => { element.removeEventListener('mousedown', guard, true) }))
  yield* Effect.forkScoped(Stream.runForEach(changes, next => Effect.sync(() => { pending = next.pending })))
  yield* Effect.never
}).pipe(Effect.as(Component.noop))))

type Facts = { readonly mode: DisclosureMode; readonly count: number }

/** Effective disclosure state: manual open choice with the pending clean-collapse deferral. */
interface DisclosureState extends Facts {
  readonly open: boolean
  readonly pending: boolean
}

function initialDisclosure(facts: Facts): DisclosureState {
  return { ...facts, open: facts.mode !== 'clean', pending: false }
}

function advanceDisclosure(current: DisclosureState, facts: Facts, focusWithin: boolean): DisclosureState {
  const sameFacts = current.mode === facts.mode && current.count === facts.count
  if (sameFacts) {
    if (!current.pending || focusWithin) return current
    return { ...current, open: false, pending: false }
  }
  if (facts.mode === 'clean') {
    const deferCollapse = current.open && focusWithin
    return { ...facts, open: deferCollapse, pending: deferCollapse }
  }
  if (current.mode === 'clean' || (facts.mode === 'abnormal' && current.mode !== 'abnormal')) {
    return { ...facts, open: true, pending: false }
  }
  return { ...facts, open: current.open, pending: false }
}

function collapsePending(state: DisclosureState): DisclosureState {
  return state.pending ? { ...state, open: false, pending: false } : state
}

const DisclosureFactsSchema = Schema.Struct({ mode: Schema.String, count: Schema.Number })

const Message = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal('SetRun'), open: Schema.Boolean }),
  Schema.Struct({ _tag: Schema.Literal('SetPhase'), key: Schema.String, open: Schema.Boolean }),
  Schema.Struct({ _tag: Schema.Literal('AdvanceRun'), mode: Schema.String, count: Schema.Number, focusWithin: Schema.Boolean }),
  Schema.Struct({
    _tag: Schema.Literal('AdvancePhase'), key: Schema.String,
    mode: Schema.String, count: Schema.Number, focusWithin: Schema.Boolean,
  }),
  Schema.Struct({ _tag: Schema.Literal('SettleRun') }),
  Schema.Struct({ _tag: Schema.Literal('SettlePhase'), key: Schema.String }),
  Schema.Struct({ _tag: Schema.Literal('MemberFocus'), seq: Schema.Number }),
  Schema.Struct({ _tag: Schema.Literal('MemberBlur'), seq: Schema.Number }),
])

const WatchRunFacts = Mount.makeStream('WorkflowRunPanel.runFacts', { args: DisclosureFactsSchema }, (node, initial, changes) =>
  Stream.callback<typeof Message.Type>(queue => Effect.gen(function*() {
    let previous = initial as Facts
    yield* Stream.runForEach(changes, next => Effect.sync(() => {
      const facts = next as Facts
      if (facts.mode === previous.mode && facts.count === previous.count) { previous = facts; return }
      previous = facts
      const element = node as HTMLElement
      Queue.offerUnsafe(queue, ({ _tag: 'AdvanceRun',
        mode: facts.mode, count: facts.count,
        focusWithin: element.contains(element.ownerDocument.activeElement),
      }))
    }))
  })))

const WatchPhaseFacts = Mount.makeStream('WorkflowRunPanel.phaseFacts', {
  args: Schema.Struct({ key: Schema.String, mode: Schema.String, count: Schema.Number }),
}, (node, initial, changes) => Stream.callback<typeof Message.Type>(queue => Effect.gen(function*() {
  let previous = { mode: initial.mode, count: initial.count }
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    if (next.mode === previous.mode && next.count === previous.count) { previous = next; return }
    previous = { mode: next.mode, count: next.count }
    const element = node as HTMLElement
    Queue.offerUnsafe(queue, ({ _tag: 'AdvancePhase',
      key: next.key, mode: next.mode, count: next.count,
      focusWithin: element.contains(element.ownerDocument.activeElement),
    }))
  }))
})))

function runState(model: WorkflowRunPanelModel | null, facts: Facts): DisclosureState {
  return model?.run ?? initialDisclosure(facts)
}

function phaseState(
  model: WorkflowRunPanelModel | null, key: string, facts: Facts,
): DisclosureState {
  return model?.phases.get(key) ?? initialDisclosure(facts)
}

/** Model disclosure choices plus the member focus that keeps a completed row addressable. */
interface WorkflowRunPanelModel {
  readonly run: DisclosureState | null
  readonly phases: Map<string, DisclosureState>
  readonly focused: ReadonlySet<number>
}

/** Render one durable workflow run with status-driven run and phase disclosure. */
export const WorkflowRunPanel = Html.component({
  name: 'WorkflowRunPanel',
  props: componentProps<WorkflowRunPanelProps>(),
  model: componentProps<{
    run: DisclosureState | null
    phases: Map<string, DisclosureState>
    focused: ReadonlySet<number>
  }>(),
  message: Message,
  reads: {
    sessions: { owner: SESSIONS_READ, select: (_model, props) => props.sources.sessions },
    statuses: { owner: STATUS_READ, select: (_model, props) => props.sources.sessionStatus },
  },
}).make({
  init: () => ({ run: null, phases: new Map<string, DisclosureState>(), focused: new Set<number>() }),
  update: ($, message: typeof Message.Type) => {
    const model = $.model
    if (message._tag === 'SetRun') {
      const facts: Facts = model.run === null ? { mode: 'clean', count: 0 } : model.run
      const current = runState(model, facts)
      const run = { ...current, open: message.open, pending: false }
      if (message.open) return $.set({ ...model, run })
      const phases = new Map(model.phases)
      for (const [key, state] of phases) {
        const settled = collapsePending(state)
        if (settled !== state) phases.set(key, settled)
      }
      return $.set({ ...model, run, phases })
    }
    if (message._tag === 'SetPhase') {
      const phases = new Map(model.phases)
      const current = phases.get(message.key)
      if (current === undefined) return $.model
      phases.set(message.key, { ...current, open: message.open, pending: false })
      return $.set({ ...model, phases })
    }
    if (message._tag === 'AdvanceRun') {
      const facts: Facts = { mode: message.mode as DisclosureMode, count: message.count }
      const current = runState(model, facts)
      const run = advanceDisclosure(current, facts, message.focusWithin)
      return run === current ? $.model : $.set({ ...model, run })
    }
    if (message._tag === 'AdvancePhase') {
      const facts: Facts = { mode: message.mode as DisclosureMode, count: message.count }
      const phases = new Map(model.phases)
      const current = phaseState(model, message.key, facts)
      const next = advanceDisclosure(current, facts, message.focusWithin)
      if (next === current) return $.model
      phases.set(message.key, next)
      return $.set({ ...model, phases })
    }
    if (message._tag === 'SettleRun') {
      if (model.run === null) return $.model
      const run = collapsePending(model.run)
      return run === model.run ? $.model : $.set({ ...model, run })
    }
    if (message._tag === 'SettlePhase') {
      const current = model.phases.get(message.key)
      if (current === undefined) return $.model
      const settled = collapsePending(current)
      if (settled === current) return $.model
      const phases = new Map(model.phases)
      phases.set(message.key, settled)
      return $.set({ ...model, phases })
    }
    const focused = new Set(model.focused)
    if (message._tag === 'MemberFocus') focused.add(message.seq)
    else focused.delete(message.seq)
    return $.set({ ...model, focused })
  },
  view: (h, model) => {
    const { node, sessionId, openSession, t } = h.props
    const data = node.data
    const phaseFacts = data.phases.map(phase => ({ key: phase.key, facts: {
      mode: phaseMode(phase), count: phase.members.length,
    } }))
    const runFacts: Facts = {
      mode: runMode(data.status, data.phases),
      count: phaseFacts.reduce((count, phase) => count + phase.facts.count, 0),
    }
    const run = runState(model, runFacts)
    const runOpen = run.open
    const navigable = navigableMembers(h.reads.sessions, data.phases, sessionId, h.reads.statuses)
    const totalMembers = runFacts.count
    const member = (memberData: WorkflowRunMemberData) => {
      const mode = navigable.get(memberData.childId)
      const navigableMember = mode !== undefined
      const focused = model.focused.has(memberData.seq)
      const name = memberData.label === '' ? t('member.empty') : memberData.label
      const content = [
        h.span.class(css.dotSlot).children(StateDot(h, { key: `member:${String(memberData.seq)}`, props: { state: dotState(memberData.status) } })),
        h.span.class(css.memberLabelWrap).attr('data-member-label-wrap', '')
          .children(h.span.class(css.memberLabel).attr('data-member-label', '').children(name)),
        h.span.class(css.memberStatus).attr('data-member-status-text', '').children(t(STATUS_KEYS[memberData.status])),
      ]
      if (!navigableMember && !focused) {
        return h.div.key(String(memberData.seq)).class(css.memberRow).attr('data-member-status', memberData.status).children(...content)
      }
      return h.button.key(String(memberData.seq)).attr('type', 'button')
        .class(navigableMember ? css.memberButton : css.memberRow)
        .attr('data-member-status', memberData.status)
        .attr('aria-disabled', navigableMember ? undefined : 'true')
        .attr('aria-label', navigableMember ? t('member.open', { name }) : name)
        .attr('tabindex', navigableMember ? undefined : '-1')
        .on('focus', () => ({ _tag: 'MemberFocus' as const, seq: memberData.seq }))
        .on('blur', () => ({ _tag: 'MemberBlur' as const, seq: memberData.seq }))
        .on('click', () => {
          if (navigableMember) openSession({ parentSessionId: sessionId, childSessionId: memberData.childId, mode })
          return undefined
        })
        .children(...content)
    }
    const phase = (phaseData: WorkflowRunPhaseData) => {
      const facts: Facts = { mode: phaseMode(phaseData), count: phaseData.members.length }
      const state = phaseState(model, phaseData.key, facts)
      return h.div.key(phaseData.key).class(css.phase)
        .onMount(PendingFocusGuard({ pending: state.pending }))
        .children(
          DisclosureRow(h, {
            title: phaseData.phase === null ? t('phase.unassigned') : phaseData.phase === '' ? t('phase.empty') : phaseData.phase,
            open: state.open, expandable: true,
            onToggle: () => ({ _tag: 'SetPhase' as const, key: phaseData.key, open: !state.open }),
            icon: builderH => IconChevronRightOutlineRegular(builderH, { key: `phase:${phaseData.key}`, props: {} }),
            chevronKey: `phase:${phaseData.key}`,
            expandOnRowClick: true, previewChevron: false, keepContentWhenOpen: true,
            rowClassName: css.phaseHeader, contentClassName: css.headerContent,
            contentLayoutClassName: css.headerContentLayout, leadingClassName: css.phaseLeading,
            titleClassName: css.phaseTitle,
            collapsedContent: [
              h.span.class(css.separator).attr('aria-hidden', 'true'),
              h.span.class(css.phaseCount).attr('data-phase-count', '').children(memberCount(phaseData.members.length, t)),
              h.span.class(css.phaseStatus).attr('data-phase-status-text', '').children(phaseStatusSummary(phaseData.members, t)),
            ],
          }, h.div.class(css.members)
            .onMount(WatchPhaseFacts({ key: phaseData.key, mode: facts.mode, count: facts.count }))
            .on('focusout', payload => payload.within ? undefined : ({ _tag: 'SettlePhase' as const, key: phaseData.key }))
            .children(phaseData.members.map(member))),
        )
    }
    return h.section.class(css.root).attr('data-workflow-run', '').attr('data-run-status', data.status)
      .onMount(PendingFocusGuard({ pending: run.pending }))
      .children(
        DisclosureRow(h, {
          title: t('run.title', { name: data.name }),
          open: runOpen, expandable: true,
          onToggle: () => ({ _tag: 'SetRun' as const, open: !runOpen }),
          icon: builderH => IconChevronRightOutlineRegular(builderH, { key: 'run', props: {} }),
          chevronKey: 'run',
          expandOnRowClick: true, previewChevron: false, keepContentWhenOpen: true,
          rowClassName: css.runHeader, contentClassName: css.headerContent,
          contentLayoutClassName: css.headerContentLayout, leadingClassName: css.runLeading,
          titleClassName: css.runTitle,
          collapsedContent: [
            h.span.class(css.separator).attr('aria-hidden', 'true'),
            h.span.class(css.runSummary).children(memberCount(totalMembers, t)),
            h.span.class(css.statusTail).attr('data-status', data.status).children(
              StateDot(h, { key: 'run-status', props: { state: dotState(data.status) } }),
              h.span.children(t(STATUS_KEYS[data.status])),
            ),
          ],
        }, h.div.class(css.phaseList)
          .onMount(WatchRunFacts({ mode: runFacts.mode, count: runFacts.count }))
          .on('focusout', payload => payload.within ? undefined : ({ _tag: 'SettleRun' as const }))
          .children(
            data.phases.length === 0
              ? h.span.class(css.empty).children(t('run.empty'))
              : data.phases.map(phase),
          )),
      )
  },
})
