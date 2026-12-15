/** Stable process container; display policy changes visibility, never member parents. */
import { Component, Mount, UiAtom } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { Atom } from 'effect/reactivity'
import { atomRead, createSnapshotStore, SnapshotAtoms, type SnapshotStore, propsFamily } from '@deepseek-ai/dsh-client-store'
import {
  IconAgentPresetOutlineRegular, IconApiOutlineRegular, IconBrowseOutlineRegular, IconChevronDownOutlineRegular,
  IconChevronUpOutlineRegular, IconCodeOutlineRegular, IconContextInjectionOutlineRegular, IconEditOutlineRegular,
  IconGlobeOutlineRegular, IconPlanOutlineRegular, IconQuestionOutlineRegular, IconSearchOutlineRegular,
  IconSparkleRegular, IconThinkOutlineRegular, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { Html as HtmlModule } from '@effect/ui/html'
import type { GroupKey, GroupSnapshot, ConversationGroupData } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { ChatKey } from '../locale.ts'
import type { ChatPresentationPolicy } from '../presentation-policy.ts'
import type { ProcessActivity } from '../contract/process-groups.ts'
import type { ChatNode } from '../contract/chat-nodes.ts'
import type { ChatTurnProcessPresentation } from '../contract/snapshot.ts'
import { turnProcessOpen } from '../stores.ts'
import { ChatNodeSeat, type ChatNodeSeatProps } from './ChatNodeSeat.ts'
import { HiddenBox, PlainHidden } from './hidden-box.ts'
import { ProcessScroll, type ScrollEdges } from './process-scroll.ts'
import { processTitle } from './step-process.ts'
import css from './ChatGroupSeat.module.css'

type GroupState = GroupSnapshot<ConversationGroupData<'chat'>>

/** Props the flow binds for one process group. */
export type ChatGroupSeatProps = Omit<ChatNodeSeatProps, 'nodeKey' | 'groupPart'> & {
  readonly groupKey: GroupKey
}


const PROCESS_TITLE_MINIMUM_MS = 150

/** One activity icon chosen for a live process title. */
type ProcessTitleActivity = ProcessActivity | 'thinking'

interface LiveProcessTitle {
  readonly activity: ProcessTitleActivity
  readonly detail: string
  readonly preparing: boolean
}

const GroupRead = atomRead('ChatGroupSeat.group', (group: GroupState | undefined) => group)
const BottomRead = atomRead('ChatGroupSeat.bottom', (bottom: boolean | undefined) => bottom)
const ProcessRead = atomRead('ChatGroupSeat.process', (process: ChatTurnProcessPresentation | undefined) => process)
const NodeRead = atomRead('ChatGroupSeat.node', (node: ChatNode | undefined) => node)
const PolicyRead = atomRead('ChatGroupSeat.policy', (policy: ChatPresentationPolicy) => policy)
const EdgesRead = atomRead('ChatGroupSeat.edges', (edges: ScrollEdges) => edges)
const OpenRead = atomRead('ChatGroupSeat.open', (open: boolean) => open)
const StoredOpen = UiAtom.family(propsFamily((props: GroupBodyProps) => Atom.make((get) => {
  const process = get(props.processAtom)
  const spec = process?.spec
  return spec !== undefined && turnProcessOpen(get(props.store), spec, get(props.bottomAtom) === true && props.deferCollapse)
})), { name: 'ChatGroupSeat.storedOpen' })

const TitleArgs = Schema.Struct({
  activity: Schema.String,
  detail: Schema.String,
  preparing: Schema.Boolean,
  active: Schema.Boolean,
})

const StableTitle = Mount.makeStream(
  'ChatGroupSeat.StableTitle',
  { args: TitleArgs },
  (_element: HTMLElement, initial, changes) => Stream.callback<typeof initial>(queue => Effect.scoped(Effect.gen(function*() {
    let current = initial
    let timer: ReturnType<typeof setTimeout> | undefined
    let displayed = current
    let displayedAt = Date.now()
    const commit = (): void => {
      timer = undefined
      displayed = current
      displayedAt = Date.now()
      Queue.offerUnsafe(queue, displayed)
    }
    const sync = (): void => {
      if (!current.active) {
        if (timer !== undefined) clearTimeout(timer)
        timer = undefined
        Queue.offerUnsafe(queue, current)
        return
      }
      if (displayed.activity === current.activity && displayed.detail === current.detail
        && displayed.preparing === current.preparing) return
      if (timer !== undefined) clearTimeout(timer)
      const remaining = PROCESS_TITLE_MINIMUM_MS - (Date.now() - displayedAt)
      if (remaining <= 0) commit()
      else timer = setTimeout(commit, remaining)
    }
    yield* Effect.addFinalizer(() => Effect.sync(() => { if (timer !== undefined) clearTimeout(timer) }))
    sync()
    yield* Stream.runForEach(changes, next => Effect.sync(() => { current = next; sync() }))
  }))),
)

const ProcessBody = Mount.make(
  'ChatGroupSeat.ProcessBody',
  { args: { value: componentProps<{ scroll: ProcessScroll; open: boolean; grouped: boolean }>() } },
  (
    element: HTMLElement,
    initial: { readonly value: { scroll: ProcessScroll; open: boolean; grouped: boolean } },
    changes: Stream.Stream<{ readonly value: { scroll: ProcessScroll; open: boolean; grouped: boolean } }>,
  ) => Effect.scoped(Effect.gen(function*() {
    let current = initial.value
    const content = element.querySelector<HTMLElement>('[data-step-process-content]')
    current.scroll.bodyRef(element)
    current.scroll.contentRef(content)
    const release = current.scroll.mount()
    current.scroll.commit(current.open, current.grouped)
    yield* Effect.addFinalizer(() => Effect.sync(release))
    yield* Stream.runForEach(changes, next => Effect.sync(() => {
      current = next.value
      next.value.scroll.commit(next.value.open, next.value.grouped)
    }))
    return Component.noop
  })),
)

function activityIcon<Msg>(h: HtmlModule.H<Msg>, activity: ProcessTitleActivity) {
  switch (activity) {
    case 'thinking': return IconThinkOutlineRegular(h, { props: {} })
    case 'read':
    case 'readImage': return IconBrowseOutlineRegular(h, { props: { size: 14 } })
    case 'search': return IconSearchOutlineRegular(h, { props: { size: 14 } })
    case 'edit':
    case 'write': return IconEditOutlineRegular(h, { props: { size: 14 } })
    case 'commands': return IconApiOutlineRegular(h, { props: {} })
    case 'code': return IconCodeOutlineRegular(h, { props: { size: 14 } })
    case 'webSearch': return IconGlobeOutlineRegular(h, { props: {} })
    case 'webFetch': return IconBrowseOutlineRegular(h, { props: { size: 14 } })
    case 'subagents': return IconAgentPresetOutlineRegular(h, { props: { size: 14 } })
    case 'plan': return IconPlanOutlineRegular(h, { props: {} })
    case 'questions': return IconQuestionOutlineRegular(h, { props: {} })
    case 'tools': return IconSparkleRegular(h, { props: { size: 14 } })
    case 'context': return IconContextInjectionOutlineRegular(h, { props: { size: 14 } })
  }
}

/** Inputs one process-group header binds. */
interface GroupHeaderProps {
  readonly data: ConversationGroupData<'chat'>
  readonly t: ChatGroupSeatProps['t']
  readonly open: boolean
  readonly bodyId: string
  readonly policyAtom: Atom.Atom<ChatPresentationPolicy>
}

const GroupHeader = Html.component({
  name: 'ChatGroupSeatHeader',
  props: componentProps<GroupHeaderProps>(),
  model: componentProps<LiveProcessTitle>(),
  message: Schema.Union([
    Schema.Struct({ _tag: Schema.Literal('Title'), activity: Schema.String, detail: Schema.String, preparing: Schema.Boolean }),
    Schema.Struct({ _tag: Schema.Literal('Toggle') }),
  ]),
  events: Schema.Struct({ _tag: Schema.Literal('Toggled') }),
  reads: { policy: { owner: PolicyRead, select: (_model, props) => props.policyAtom } },
}).make({
  init: () => ({ activity: 'thinking', detail: '', preparing: false }),
  update: ($, message) => message._tag === 'Title'
    ? $.set({ activity: message.activity as ProcessTitleActivity, detail: message.detail, preparing: message.preparing })
    : $.emit({ _tag: 'Toggled' }),
  view: (h, live) => {
    const { data, t, open, bodyId } = h.props
    const detailed = data.closed === false && h.reads.policy.liveProcessDetail
    let label: string
    if (data.closed) label = processTitle(data.summary, t)
    else if (live.preparing) {
      const activityKey = live.activity === 'thinking' ? 'tools' : live.activity
      label = t(`message.stepProcess.prepare.${activityKey}` as ChatKey)
    } else {
      label = t(`message.stepProcess.${live.activity}` as ChatKey)
    }
    const detail = detailed && !data.closed ? live.detail : ''
    const title = detail === '' ? label : `${label}${t('message.turnProcess.separator')}${detail}`
    const activity = data.closed ? data.summary.counts[0]?.kind ?? 'thinking' : live.activity
    return h.button
      .class(css.title)
      .attr('type', 'button')
      .attr('aria-expanded', open ? 'true' : 'false')
      .attr('aria-controls', bodyId)
      .attr('data-process-activity', activity)
      .onMount(StableTitle({
        activity: data.summary.running ?? 'thinking',
        detail: data.summary.runningDetail ?? '',
        preparing: data.summary.preparing === true,
        active: data.closed === false,
      }).pipe(Mount.map(next => ({
        _tag: 'Title' as const,
        activity: next.activity,
        detail: next.detail,
        preparing: next.preparing,
      }))))
      .on('click', () => ({ _tag: 'Toggle' }))
      .children(
        h.span.class(css.leading).attr('aria-hidden', 'true').children(
          h.span.class(css.activityIcon).attr('data-step-process-icon', '').children(activityIcon(h, activity)),
          h.span.class(css.chevron).attr('data-step-process-chevron', '').children(
            open ? IconChevronUpOutlineRegular(h, { props: {} }) : IconChevronDownOutlineRegular(h, { props: {} }),
          ),
        ),
        h.span.class(css.label).children(title),
      )
  },
})

/** Inputs one process group's body binds. */
interface GroupBodyProps extends ChatGroupSeatProps {
  readonly state: GroupState
  readonly nodeAtom: Atom.Atom<ChatNode | undefined>
  readonly bottomAtom: Atom.Atom<boolean | undefined>
  readonly processAtom: Atom.Atom<ChatTurnProcessPresentation | undefined>
  readonly policyAtom: Atom.Atom<ChatPresentationPolicy>
}

const GroupBody = Html.component({
  name: 'ChatGroupSeatBody',
  props: componentProps<GroupBodyProps>(),
  model: componentProps<{
    open: SnapshotStore<boolean>
    lastShownCap: boolean
    scroll: ProcessScroll
    edges: SnapshotStore<ScrollEdges>
    atoms: SnapshotAtoms
  }>(),
  message: Schema.Struct({ _tag: Schema.Literal('Toggle') }),
  reads: {
    node: { owner: NodeRead, select: (_model, props) => props.nodeAtom },
    bottom: { owner: BottomRead, select: (_model, props) => props.bottomAtom },
    process: { owner: ProcessRead, select: (_model, props) => props.processAtom },
    policy: { owner: PolicyRead, select: (_model, props) => props.policyAtom },
    storedOpen: { owner: StoredOpen, select: (_model, props) => props },
    edges: { owner: EdgesRead, select: model => model.atoms.of(model.edges) },
    open: { owner: OpenRead, select: model => model.atoms.of(model.open) },
  },
}).make({
  init: () => {
    const edges = createSnapshotStore<ScrollEdges>({ canScrollUp: false, canScrollDown: false })
    return {
      open: createSnapshotStore(false),
      lastShownCap: true,
      scroll: new ProcessScroll((next) => { edges.set(next) }),
      edges,
      atoms: new SnapshotAtoms(),
    }
  },
  update: ($) => {
    const model = $.model
    const next = !model.open.getSnapshot()
    if (next) model.scroll.initialize($.props.state.data.closed === false ? 'bottom' : 'top')
    model.open.set(next)
    return $.set({ ...model, lastShownCap: next })
  },
  view: (h, model) => {
    const props = h.props
    const { state, t } = props
    const policy = h.reads.policy
    const presentation = h.reads.process
    const node = h.reads.node
    const bottom = h.reads.bottom
    const deferCollapse = bottom === true && props.deferCollapse
    const turnLocation = node?.location.kind === 'turn' || node?.location.kind === 'step' ? node.location.turn : undefined
    const grouped = policy.stepGrouping === 'collapsed'
      || (policy.stepGrouping === 'history' && turnLocation?.status !== 'open' && !deferCollapse)
    const reason = turnLocation?.end?.data.reason.kind
    const alwaysOpen = presentation?.turnClosed === false || presentation?.hasInterleavedInput === true
      || reason === 'aborted' || reason === 'interrupted' || reason === 'error'
    const spec = presentation?.spec
    const storedOpen = h.reads.storedOpen
    const outerHidden = policy.foldCompletedTurns && presentation?.turnClosed === true && spec !== undefined
      && !alwaysOpen && !storedOpen
    const targetOpen = h.reads.open || storedOpen
    const open = alwaysOpen || targetOpen
    const deferCompletedTurns = policy.collapseTiming === 'next-input'
    const bodyId = h.id('chat-group-body')
    let shownCap: boolean | undefined
    if (!grouped) shownCap = false
    else if (open) shownCap = true
    const capped = grouped && (!deferCompletedTurns || (shownCap ?? model.lastShownCap))
    const bodyClasses = [css.body, !capped ? css.expandedBody : '',
      capped && h.reads.edges.canScrollUp ? css.fadeTop : '',
      capped && h.reads.edges.canScrollDown ? css.fadeBottom : '']
    return h.div
      .class(css.root)
      .attr('data-chat-group-key', props.groupKey)
      .attr('data-chat-flow-key', props.groupKey)
      .attr('data-chat-anchor-key', `group:${props.groupKey}`)
      .attr('data-chat-turn', String(state.data.turn))
      .attr('data-chat-paging-anchor', grouped && !open ? '' : undefined)
      .attr('data-step-process', '')
      .attr('data-group-expanded-mode', !grouped ? '' : undefined)
      .attr('data-turn-process-hidden', outerHidden ? '' : undefined)
      .onMount(HiddenBox({ value: {
        motion: props.motion, hidden: outerHidden, grow: false, member: false,
        onReveal: () => {
          if (spec !== undefined && !alwaysOpen) props.actions.setTurnProcessOpen(spec.turn, spec.answerStep ?? 0, true)
        },
        onCollapsed: () => { model.open.set(false) },
      } }))
      .children(
        h.div.onMount(PlainHidden({ value: { motion: props.motion, hidden: !grouped || (deferCompletedTurns && outerHidden) } }))
          .children(GroupHeader(h, {
            key: 'group-header',
            props: { data: state.data, t, open, bodyId, policyAtom: props.policyAtom },
            onEmit: { Toggled: () => ({ _tag: 'Toggle' }) },
          })),
        h.div
          .attr('id', bodyId)
          .class(bodyClasses.join(' '))
          .attr('data-step-process-body', '')
          .attr('data-scroll-up', h.reads.edges.canScrollUp ? '' : undefined)
          .attr('data-scroll-down', h.reads.edges.canScrollDown ? '' : undefined)
          .onMount(ProcessBody({ value: { scroll: model.scroll, open, grouped } }))
          .children(
            h.div.class(css.content).attr('data-step-process-content', '').attr('data-chat-flow', '')
              .onMount(HiddenBox({ value: {
                motion: props.motion, hidden: grouped && !open, grow: true, member: false,
                onReveal: () => { model.open.set(true) },
              } }))
              .children(
                state.members.map(member => ChatNodeSeat(h, {
                  key: JSON.stringify(['node', member.key, member.groupPart ?? null]),
                  props: {
                    ...props,
                    nodeKey: member.key,
                    ...(member.groupPart === undefined ? {} : { groupPart: member.groupPart }),
                    deferCollapse: false,
                  },
                })),
              ),
          ),
      )
  },
})

/** Render a process group with local disclosure and the existing outer-Turn visibility. */
export const ChatGroupSeat = Html.component({
  name: 'ChatGroupSeat',
  props: componentProps<ChatGroupSeatProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
  reads: { group: { owner: GroupRead, select: (_model, props) => props.keyedSources.chatGroup(props.groupKey) } },
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const state = h.reads.group
    if (state === undefined) return h.span.attr('hidden', '')
    const first = state.members[0]?.key ?? ''
    return GroupBody(h, {
      key: 'group-body',
      props: {
        ...h.props,
        state,
        nodeAtom: h.props.keyedSources.chatNode(first),
        bottomAtom: h.props.keyedSources.chatNodeBottom(first),
        processAtom: h.props.keyedSources.chatNodeProcess(first),
        policyAtom: h.props.sources.presentation,
      },
    })
  },
})
