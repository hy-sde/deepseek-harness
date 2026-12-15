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
  if (phase.members.some(member => abnormal(member.status))) return 'abnormal'
  if (phase.members.some(member => member.status === 'running')) return 'running'
  return 'clean'
}

function runMode(status: WorkflowRunStatus, phases: readonly WorkflowRunPhaseData[]): DisclosureMode {
  if (abnormal(status) || phases.some(phase => phaseMode(phase) === 'abnormal')) return 'abnormal'
  if (status === 'running' || phases.some(phase => phaseMode(phase) === 'running')) return 'running'
  return 'clean'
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

/**
 * Keep a press on the disclosure header from taking focus while its clean collapse waits for focus to leave.
 * @param element - the element whose own header the guard belongs to.
 * @param pending - whether a close is waiting on focus.
 * @param event - the press to refuse.
 */
function guardPendingHeader(element: HTMLElement, pending: () => boolean, event: MouseEvent): void {
  if (!pending()) return
  const header = element.querySelector('[data-disclosure-row]')
  if (header !== null && header.contains(event.target as Node)) event.preventDefault()
}

const PendingFocusGuard = Mount.makeStream('WorkflowRunPanel.pendingFocusGuard', {
  args: Schema.Struct({ pending: Schema.Boolean }),
}, (node, initial, changes) => Stream.fromEffect(Effect.gen(function*() {
  let pending = initial.pending
  const element = node as HTMLElement
  const guard = (event: MouseEvent): void => { guardPendingHeader(element, () => pending, event) }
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

const ObservedPhase = Schema.Struct({
  key: Schema.String, mode: Schema.String, count: Schema.Number, focusWithin: Schema.Boolean,
})

const Message = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal('ToggleRun'), mode: Schema.String, count: Schema.Number }),
  Schema.Struct({ _tag: Schema.Literal('TogglePhase'), key: Schema.String, mode: Schema.String, count: Schema.Number }),
  Schema.Struct({
    _tag: Schema.Literal('Observe'),
    mode: Schema.String, count: Schema.Number, focusWithin: Schema.Boolean,
    phases: Schema.Array(ObservedPhase),
  }),
  Schema.Struct({ _tag: Schema.Literal('Settle'), run: Schema.Boolean, phases: Schema.Array(Schema.String) }),
  Schema.Struct({ _tag: Schema.Literal('MemberFocus'), seq: Schema.Number }),
  Schema.Struct({ _tag: Schema.Literal('MemberBlur'), seq: Schema.Number }),
])

/**
 * Guard the disclosure header against the pending close, report every
 * disclosure fact at once, and settle each deferred close when focus leaves the
 * content it was waiting on. One mount does all three because an element takes
 * one mount, and the reporter belongs on the section: a collapsed run or phase
 * renders no content, and its watcher must still see the status that reopens it.
 * The focus listener is this mount's own because the renderer delivers an event
 * to the innermost handler only, so a phase's node would shadow the run's.
 */
const ObservePanel = Mount.makeStream('WorkflowRunPanel.observe', {
  args: Schema.Struct({
    mode: Schema.String, count: Schema.Number, pending: Schema.Boolean,
    phases: Schema.Array(Schema.Struct({ key: Schema.String, mode: Schema.String, count: Schema.Number })),
  }),
}, (node, initial, changes) => Stream.callback<typeof Message.Type>(queue => Effect.gen(function*() {
  const element = node as HTMLElement
  let pending = initial.pending
  const guard = (event: MouseEvent): void => { guardPendingHeader(element, () => pending, event) }
  const settle = (event: FocusEvent): void => {
    const next = event.relatedTarget
    const inside = (content: Element | null): boolean => content !== null && next !== null
      && typeof next === 'object' && 'nodeType' in next && content.contains(next as Node)
    Queue.offerUnsafe(queue, {
      _tag: 'Settle',
      run: !inside(element.querySelector('[data-run-content]')),
      phases: [...element.querySelectorAll('[data-phase-content]')]
        .filter(content => !inside(content))
        .map(content => content.getAttribute('data-phase-content') ?? ''),
    })
  }
  element.addEventListener('mousedown', guard, true)
  element.addEventListener('focusout', settle, true)
  yield* Effect.addFinalizer(() => Effect.sync(() => {
    element.removeEventListener('mousedown', guard, true)
    element.removeEventListener('focusout', settle, true)
  }))
  const focused = (selector: string): boolean => {
    const content = element.querySelector(selector)
    return content !== null && content.contains(element.ownerDocument.activeElement)
  }
  let previous: string | undefined
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    pending = next.pending
    const observed = {
      _tag: 'Observe' as const,
      mode: next.mode, count: next.count,
      focusWithin: focused('[data-run-content]'),
      phases: next.phases.map(phase => ({
        key: phase.key, mode: phase.mode, count: phase.count,
        focusWithin: focused(`[data-phase-content="${phase.key}"]`),
      })),
    }
    // `pending` rides in the args for the guard above; it changes nothing the panel draws, and a repeated observation sends nothing.
    const identity = JSON.stringify(observed)
    if (identity === previous) return
    previous = identity
    Queue.offerUnsafe(queue, observed)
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
    if (message._tag === 'ToggleRun') {
      const facts: Facts = { mode: message.mode as DisclosureMode, count: message.count }
      const current = runState(model, facts)
      const run = { ...current, open: !current.open, pending: false }
      if (run.open) return $.set({ ...model, run })
      const phases = new Map(model.phases)
      for (const [key, state] of phases) {
        const settled = collapsePending(state)
        if (settled !== state) phases.set(key, settled)
      }
      return $.set({ ...model, run, phases })
    }
    if (message._tag === 'TogglePhase') {
      const facts: Facts = { mode: message.mode as DisclosureMode, count: message.count }
      const phases = new Map(model.phases)
      const current = phaseState(model, message.key, facts)
      phases.set(message.key, { ...current, open: !current.open, pending: false })
      return $.set({ ...model, phases })
    }
    if (message._tag === 'Observe') {
      const facts: Facts = { mode: message.mode as DisclosureMode, count: message.count }
      const phases = new Map<string, DisclosureState>()
      let phaseStartedCycle = false
      for (const observed of message.phases) {
        const nextFacts: Facts = { mode: observed.mode as DisclosureMode, count: observed.count }
        const previous = model.phases.get(observed.key)
        phases.set(observed.key, previous === undefined
          ? initialDisclosure(nextFacts)
          : advanceDisclosure(previous, nextFacts, observed.focusWithin))
        if (previous?.mode === 'clean' && (nextFacts.mode !== 'clean' || nextFacts.count !== previous.count)) {
          phaseStartedCycle = true
        }
      }
      const advancedRun = advanceDisclosure(runState(model, facts), facts, message.focusWithin)
      const run = phaseStartedCycle && facts.mode !== 'clean' && !advancedRun.open
        ? { ...advancedRun, open: true, pending: false }
        : advancedRun
      let changed = run !== model.run || phases.size !== model.phases.size
      for (const [key, state] of phases) if (model.phases.get(key) !== state) changed = true
      return changed ? $.set({ ...model, run, phases }) : $.model
    }
    if (message._tag === 'Settle') {
      const run = message.run && model.run !== null ? collapsePending(model.run) : model.run
      const phases = new Map(model.phases)
      for (const key of message.phases) {
        const state = phases.get(key)
        if (state !== undefined) phases.set(key, collapsePending(state))
      }
      let changed = run !== model.run
      for (const [key, state] of phases) if (model.phases.get(key) !== state) changed = true
      return changed ? $.set({ ...model, run, phases }) : $.model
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
            title: (() => {
              if (phaseData.phase === null) return t('phase.unassigned')
              if (phaseData.phase === '') return t('phase.empty')
              return phaseData.phase
            })(),
            open: state.open, expandable: true,
            onToggle: () => ({
              _tag: 'TogglePhase' as const, key: phaseData.key,
              mode: facts.mode, count: facts.count,
            }),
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
          }, h.div.class(css.members).attr('data-phase-content', phaseData.key)
            .children(phaseData.members.map(member))),
        )
    }
    return h.section.class(css.root).attr('data-workflow-run', '').attr('data-run-status', data.status)
      .onMount(ObservePanel({
        mode: runFacts.mode, count: runFacts.count, pending: run.pending,
        phases: phaseFacts.map(phase => ({ key: phase.key, mode: phase.facts.mode, count: phase.facts.count })),
      }))
      .children(
        DisclosureRow(h, {
          title: t('run.title', { name: data.name }),
          open: runOpen, expandable: true,
          onToggle: () => ({
            _tag: 'ToggleRun' as const,
            mode: runFacts.mode, count: runFacts.count,
          }),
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
        }, h.div.class(css.phaseList).attr('data-run-content', '')
          .children(
            data.phases.length === 0
              ? h.span.class(css.empty).children(t('run.empty'))
              : data.phases.map(phase),
          )),
      )
  },
})
