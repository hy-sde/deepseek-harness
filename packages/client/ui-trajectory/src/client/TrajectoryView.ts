/** Trajectory view: compact summary over a turn-aware event ledger. */
import { Effect, Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { Command } from '@effect/ui'
import { atomRead, type ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import type {
  AssistantBlock, AssistantMessageNode, ConvViewProps, MessageImageLoader, ToolCallBlock,
} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { InjectFace, PropsLocale, PropsRenderFactories, PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots'
import type { JsonTreeProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { SessionSnapshot } from '@deepseek-ai/dsh-api-session-controller/client'
import { TrajectoryTable, type TrajectoryRequestNumber, type TrajectoryUsage } from './TrajectoryTable.ts'
import type { WatchToolResult } from './watch-tool-result.ts'
import { TrajectoryToolbar } from './TrajectoryToolbar.ts'
import { TrajectoryTimeline } from './TrajectoryTimeline.ts'
import {
  appendTrajectoryPartialLayout, deriveTrajectoryLayout,
  type TrajectoryTurnModel,
} from './layout.ts'
import {
  trajectoryTimelineFocusIndexes,
  type TrajectoryTimelineMode,
  type TrajectoryTimeRange,
} from './timeline.ts'
import { trajectoryRecordId } from './trajectory-record.ts'
import { TrajectorySearchIndex } from './trajectory-search-index.ts'
import type { TrajectorySnapshot } from './trajectory-contract.ts'
import css from './views.module.css'

const EMPTY_TURN_IDS: ReadonlySet<number> = new Set()
const EMPTY_RECORD_IDS: ReadonlySet<string> = new Set()
const HISTORY_PAGE_NODES = 50

function containsCall(calls: readonly ToolCallBlock[], callId: string): boolean {
  for (const call of calls) {
    if (call.callId === callId || containsCall(call.subCalls, callId)) return true
  }
  return false
}

function lastCellIndex(turns: readonly TrajectoryTurnModel[]): number {
  let last = 0
  for (const turn of turns) {
    for (const group of turn.groups) {
      for (const cell of group.cells) last = Math.max(last, cell.index)
    }
  }
  return last
}

function timelineBlock(block: AssistantBlock): AssistantBlock {
  switch (block.kind) {
    case 'text': return { kind: 'text', text: '' }
    case 'reasoning': return { kind: 'reasoning', text: '' }
    case 'image': return block
    case 'tool-call': return {
      kind: 'tool-call',
      callId: block.callId,
      name: block.name,
      argsRaw: '',
    }
    case 'other': return { kind: 'other', block: null }
  }
}

/** Session-bound controls not already supplied by the conversation view slot. */
export interface TrajectoryViewInjected {
  /** Shared wrapping preference read by expansion handlers. */
  jsonStringWrapping?: Omit<NonNullable<JsonTreeProps['stringWrapping']>, 'label'>
  sources: {
    duration: ObservableSnapshot<boolean>
  }
  loadOlder: () => Promise<boolean>
  loadImage: MessageImageLoader
  setActualDuration: (actualDuration: boolean) => void
  watchToolResult?: WatchToolResult
}

interface UsageLike {
  inputTokens?: number
  cacheReadTokens?: number
  cacheWriteTokens?: number
  outputTokens?: number
  reasoningTokens?: number
}

function requestUsage(value: unknown): TrajectoryUsage | undefined {
  const usage = value as UsageLike | undefined
  if (usage === undefined) return undefined
  return {
    ...(usage.inputTokens === undefined ? {} : { input: usage.inputTokens }),
    ...(usage.cacheReadTokens === undefined ? {} : { cacheRead: usage.cacheReadTokens }),
    ...(usage.cacheWriteTokens === undefined ? {} : { cacheWrite: usage.cacheWriteTokens }),
    ...(usage.outputTokens === undefined ? {} : { output: usage.outputTokens }),
    ...(usage.reasoningTokens === undefined ? {} : { reasoning: usage.reasoningTokens }),
  }
}

function addUsage(
  total: TrajectoryUsage | undefined,
  usage: TrajectoryUsage | undefined,
): TrajectoryUsage | undefined {
  if (usage === undefined) return total
  return {
    ...(total?.input === undefined && usage.input === undefined
      ? {}
      : { input: (total?.input ?? 0) + (usage.input ?? 0) }),
    ...(total?.cacheRead === undefined && usage.cacheRead === undefined
      ? {}
      : { cacheRead: (total?.cacheRead ?? 0) + (usage.cacheRead ?? 0) }),
    ...(total?.cacheWrite === undefined && usage.cacheWrite === undefined
      ? {}
      : { cacheWrite: (total?.cacheWrite ?? 0) + (usage.cacheWrite ?? 0) }),
    ...(total?.output === undefined && usage.output === undefined
      ? {}
      : { output: (total?.output ?? 0) + (usage.output ?? 0) }),
    ...(total?.reasoning === undefined && usage.reasoning === undefined
      ? {}
      : { reasoning: (total?.reasoning ?? 0) + (usage.reasoning ?? 0) }),
  }
}


type TrajectoryViewMessage =
  | { readonly _tag: 'ToggleTurn'; readonly turn: number }
  | { readonly _tag: 'ToggleAllTurns'; readonly ids: readonly number[]; readonly collapse: boolean }
  | { readonly _tag: 'ToggleAssistant'; readonly id: string }
  | { readonly _tag: 'ToggleAllAssistants'; readonly ids: readonly string[]; readonly collapse: boolean }
  | { readonly _tag: 'ToggleTool'; readonly id: string }
  | { readonly _tag: 'ToggleAllSubCalls'; readonly ids: readonly string[]; readonly collapse: boolean }
  | { readonly _tag: 'Range'; readonly range: TrajectoryTimeRange | null }
  | { readonly _tag: 'ActualTime'; readonly value: boolean }
  | { readonly _tag: 'Search'; readonly query: string }
  | { readonly _tag: 'SelectedIndex'; readonly index: number | null }
  | { readonly _tag: 'RecordSelection'; readonly index: number }
  | { readonly _tag: 'RecordFocus'; readonly index: number }
  | { readonly _tag: 'LoadEarlier'; readonly load: () => Promise<boolean> }
  | { readonly _tag: 'LoadEarlierDone'; readonly done: boolean }

interface TrajectoryViewModel {
  readonly collapsedTurns: ReadonlySet<number>
  readonly collapsedAssistants: ReadonlySet<string>
  readonly collapsedTools: ReadonlySet<string>
  readonly timelineSelection: TrajectoryTimeRange | null
  readonly actualTime: boolean
  readonly searchQuery: string
  readonly searchIndex: TrajectorySearchIndex
  readonly selectedTimelineIndex: number | null
  readonly timelineRecordSelection: { readonly index: number } | null
  readonly timelineRecordFocus: { readonly index: number } | null
  readonly historyNodeLimit: number
  readonly loadingEarlier: boolean
}

const TrajectoryRead = atomRead('ui-trajectory/snapshot', (snapshot: TrajectorySnapshot) => snapshot)
const SessionRead = atomRead('ui-trajectory/session', (session: SessionSnapshot) => session)
const DurationRead = atomRead('ui-trajectory/duration', (value: boolean) => value)

const setWith = <T>(current: ReadonlySet<T>, value: T): ReadonlySet<T> => {
  const next = new Set(current)
  if (next.has(value)) next.delete(value)
  else next.add(value)
  return next
}

/** Trajectory view props. */
export type TrajectoryViewProps = ConvViewProps
  & PropsRenderSlots<'conversation.trajectory.images'>
  & PropsRenderFactories
  & InjectFace<TrajectoryViewInjected>
  & PropsLocale<'trajectory'>

const LoadOlder = Command.make(
  'TrajectoryView.loadOlder',
  { args: { load: Schema.declare<() => Promise<boolean>>((value): value is () => Promise<boolean> => typeof value === 'function') } },
  ({ load }) => Effect.promise(load).pipe(Effect.map(done => ({ _tag: 'LoadEarlierDone' as const, done }))),
)

/**
 * Render the trajectory ledger, its overview timeline, and its toolbar.
 * @returns the trajectory view for the current Conversation occurrence.
 */
export const TrajectoryView = Html.component({
  name: 'TrajectoryView',
  props: componentProps<TrajectoryViewProps>(),
  model: componentProps<TrajectoryViewModel>(),
  message: componentProps<TrajectoryViewMessage>(),
  reads: {
    trajectory: { owner: TrajectoryRead, select: (_model, props) => props.sources.trajectory },
    session: { owner: SessionRead, select: (_model, props) => props.sources.session },
    duration: { owner: DurationRead, select: (_model, props) => props.sources.duration },
  },
}).make({
  init: () => ({
    collapsedTurns: EMPTY_TURN_IDS,
    collapsedAssistants: EMPTY_RECORD_IDS,
    collapsedTools: EMPTY_RECORD_IDS,
    timelineSelection: null,
    actualTime: false,
    searchQuery: '',
    searchIndex: new TrajectorySearchIndex(),
    selectedTimelineIndex: null,
    timelineRecordSelection: null,
    timelineRecordFocus: null,
    historyNodeLimit: HISTORY_PAGE_NODES,
    loadingEarlier: false,
  }),
  update: ($, message) => {
    switch (message._tag) {
      case 'ToggleTurn':
        return { ...$.model, collapsedTurns: setWith($.model.collapsedTurns, message.turn) }
      case 'ToggleAssistant':
        return { ...$.model, collapsedAssistants: setWith($.model.collapsedAssistants, message.id) }
      case 'ToggleTool':
        return { ...$.model, collapsedTools: setWith($.model.collapsedTools, message.id) }
      case 'ToggleAllTurns': {
        const next = new Set($.model.collapsedTurns)
        for (const turn of message.ids) {
          if (message.collapse) next.add(turn)
          else next.delete(turn)
        }
        return { ...$.model, collapsedTurns: next }
      }
      case 'ToggleAllAssistants': {
        const next = new Set($.model.collapsedAssistants)
        for (const id of message.ids) {
          if (message.collapse) next.add(id)
          else next.delete(id)
        }
        return { ...$.model, collapsedAssistants: next }
      }
      case 'ToggleAllSubCalls': {
        const next = new Set($.model.collapsedTools)
        for (const id of message.ids) {
          if (message.collapse) next.add(id)
          else next.delete(id)
        }
        return { ...$.model, collapsedTools: next }
      }
      case 'Range':
        return { ...$.model, timelineSelection: message.range }
      case 'ActualTime':
        return { ...$.model, actualTime: message.value, timelineSelection: null }
      case 'Search':
        return { ...$.model, searchQuery: message.query }
      case 'SelectedIndex':
        return { ...$.model, selectedTimelineIndex: message.index }
      case 'RecordSelection':
        return {
          ...$.model,
          timelineSelection: null,
          timelineRecordSelection: { index: message.index },
          selectedTimelineIndex: message.index,
        }
      case 'RecordFocus':
        return { ...$.model, timelineRecordFocus: { index: message.index } }
      case 'LoadEarlier':
        return $.evolve({ loadingEarlier: true }).run(LoadOlder.make({ load: message.load }))
      case 'LoadEarlierDone':
        return $.evolve({ loadingEarlier: false })
    }
  },
  view: (h, model) => {
    const props = h.props
    const { t } = props
    const completeInspection = h.reads.trajectory
    const session = h.reads.session
    const actualDuration = h.reads.duration
    const latestNodeSeq = completeInspection.eventNodes.at(-1)?.seq
    const fixedTailSeq = latestNodeSeq
    let historyTailIndex = fixedTailSeq === undefined
      ? -1
      : completeInspection.eventNodes.findLastIndex(node => node.seq <= fixedTailSeq)
    if (historyTailIndex < 0 && latestNodeSeq !== undefined) historyTailIndex = completeInspection.eventNodes.length - 1
    const historyEndIndex = historyTailIndex + 1
    let historyStartIndex = Math.max(0, historyEndIndex - model.historyNodeLimit)
    const inspectCallId = props.viewRequest?.view === 'trajectory' ? props.viewRequest.focus : null
    const inspectNodeIndex = inspectCallId === null
      ? -1
      : completeInspection.eventNodes.findIndex(node => node.kind === 'assistant'
        ? node.blocks.some(block => block.kind === 'tool-call' && block.callId === inspectCallId)
        : node.kind === 'tool-result' && containsCall([node], inspectCallId))
    if (inspectNodeIndex >= 0 && inspectNodeIndex < historyStartIndex) historyStartIndex = inspectNodeIndex
    const inspection: TrajectorySnapshot = historyStartIndex === 0
      ? completeInspection
      : {
        ...completeInspection,
        eventNodes: completeInspection.eventNodes.slice(historyStartIndex),
        requests: completeInspection.requests.filter(request =>
          request.startSeq >= (completeInspection.eventNodes[historyStartIndex]?.seq ?? 0)
          || (request.resultSeq ?? -1) >= (completeInspection.eventNodes[historyStartIndex]?.seq ?? 0)),
      }
    const historyLoading = session.openState === 'loading'
    const olderHistoryLoading = session.loadingOlder
    const hasResidentOlderHistory = historyStartIndex > 0
    const hasOlderHistory = hasResidentOlderHistory || session.hasMore
    const nodes = inspection.eventNodes
    const partial = inspection.partial
    const requestNumbers: readonly TrajectoryRequestNumber[] = (() => {
      const assistantsByStep = new Map<string, AssistantMessageNode>()
      for (const node of completeInspection.eventNodes) {
        if (node.kind !== 'assistant' || node.step <= 0) continue
        assistantsByStep.set(`${node.turn}\u0000${node.step}`, node)
      }
      const requestsByStep = new Map(completeInspection.requests
        .filter(request => request.purpose === 'assistant')
        .map(request => [`${request.turn}\u0000${request.step}`, request]))
      const ordered = [
        ...completeInspection.requests.map(request => ({
          seq: request.startSeq,
          request,
          node: request.purpose === 'assistant' ? assistantsByStep.get(`${request.turn}\u0000${request.step}`) : undefined,
        })),
        ...[...assistantsByStep.entries()].flatMap(([key, node]) =>
          requestsByStep.has(key) ? [] : [{ seq: node.seq, request: undefined, node }]),
      ].sort((left, right) => left.seq - right.seq)
      const numbered: TrajectoryRequestNumber[] = []
      let cumulativeUsage: TrajectoryUsage | undefined
      for (const [index, entry] of ordered.entries()) {
        const request = entry.request
        const node = entry.node
        const usage = requestUsage(request?.usage ?? node?.usage)
        cumulativeUsage = addUsage(cumulativeUsage, usage)
        if (request?.purpose !== 'compaction') {
          const turn = request?.turn ?? node?.turn
          const step = request?.step ?? node?.step
          if (turn === undefined || step === undefined) continue
          const provider = request?.providerMetadata?.provider ?? node?.providerMetadata?.provider
          const requestModel = request?.providerMetadata?.model ?? node?.providerMetadata?.model
          const requestConfig = request?.requestConfig ?? node?.requestConfig
          const startedAt = request?.startedAt
          const completedAt = request === undefined ? node?.time : request.completedAt
          const resultSeq = request?.resultSeq ?? node?.seq
          numbered.push({
            seq: entry.seq, turn, step, group: t('group.step', { step }), number: index + 1,
            status: request?.status ?? (node?.interrupted === true ? 'error' : 'complete'),
            ...(startedAt === undefined ? {} : { startedAt }),
            ...(completedAt === undefined ? {} : { completedAt }),
            ...(request?.error === undefined ? {} : { error: request.error }),
            ...(request?.errorCode === undefined ? {} : { errorCode: request.errorCode }),
            ...(resultSeq === undefined ? {} : { resultSeq }),
            ...(request?.retry === undefined ? {} : { retry: request.retry }),
            ...(request?.maxRetries === undefined ? {} : { maxRetries: request.maxRetries }),
            ...(request?.retryDelayMs === undefined ? {} : { retryDelayMs: request.retryDelayMs }),
            ...(provider === undefined ? {} : { provider }),
            ...(requestModel === undefined ? {} : { model: requestModel }),
            ...(requestConfig === undefined ? {} : { requestConfig }),
            ...(usage === undefined ? {} : { usage }),
            ...(cumulativeUsage === undefined ? {} : { cumulativeUsage }),
          })
          continue
        }
        if (request === undefined) continue
        numbered.push({
          seq: request.startSeq, turn: request.turn, step: 0,
          group: t('group.compaction', { seq: request.startSeq }), number: index + 1,
          purpose: 'compaction', status: request.status, startedAt: request.startedAt,
          completedAt: request.completedAt,
          ...(request.error === undefined ? {} : { error: request.error }),
          ...(request.errorCode === undefined ? {} : { errorCode: request.errorCode }),
          ...(request.status === 'running' ? {} : { resultSeq: request.startSeq }),
          ...(request.providerMetadata?.provider === undefined ? {} : { provider: request.providerMetadata.provider }),
          ...(request.providerMetadata?.model === undefined ? {} : { model: request.providerMetadata.model }),
          ...(request.requestConfig === undefined ? {} : { requestConfig: request.requestConfig }),
          ...(usage === undefined ? {} : { usage }),
          ...(cumulativeUsage === undefined ? {} : { cumulativeUsage }),
        })
      }
      return numbered
    })()
    const partialTurn = partial?.turn ?? null
    const partialStep = partial?.step ?? null
    const finalized = deriveTrajectoryLayout({
      nodes,
      eventLocations: inspection.eventLocations,
      partial: partialTurn === null || partialStep === null ? null : { turn: partialTurn, step: partialStep, blocks: [] },
      runningCalls: inspection.runningCalls,
      requests: inspection.requests,
      systemPrompts: inspection.systemPrompts,
      callSchemas: inspection.callSchemas,
    }, t)
    const lastIndex = lastCellIndex(finalized)
    const timelinePartial = (() => {
      if (partial === null) return null
      const timing = partial.timing === undefined ? {} : { timing: partial.timing }
      return {
        turn: partial.turn,
        step: partial.step,
        blocks: partial.blocks.map(block => timelineBlock(block)),
        ...timing,
      }
    })()
    const timelineTurns = appendTrajectoryPartialLayout(finalized, timelinePartial, lastIndex, t)
    let timelineMode: TrajectoryTimelineMode
    if (actualDuration) timelineMode = model.actualTime ? 'actual' : 'duration'
    else timelineMode = model.actualTime ? 'time' : 'sequence'
    const partialSearchTurns = appendTrajectoryPartialLayout([], partial, lastIndex, t)
    const searchLayouts = [finalized, partialSearchTurns] as const
    model.searchIndex.update(searchLayouts)
    const streamingCells = partialSearchTurns.flatMap(turn => turn.groups.flatMap(group => group.cells))
    const searchMatchRecordIds = model.searchIndex.search(model.searchQuery)
    const searchMatchIndexes = searchMatchRecordIds === null
      ? null
      : (() => {
        const indexes = new Set<number>()
        for (const turns of searchLayouts) {
          for (const turn of turns) {
            for (const group of turn.groups) {
              for (const cell of group.cells) {
                if (searchMatchRecordIds.has(trajectoryRecordId(cell))) indexes.add(cell.index)
              }
            }
          }
        }
        return indexes
      })()
    const timelineFocusIndexes = model.timelineSelection === null
      ? null
      : trajectoryTimelineFocusIndexes(timelineTurns, model.timelineSelection, timelineMode)
    const collapsibleTurnIds = timelineTurns
      .filter(turn => turn.turn !== null && turn.groups.reduce((count, group) =>
        count + group.cells.filter(cell => cell.requestOnly !== true && cell.kind !== 'system').length, 0) > 1)
      .flatMap(turn => turn.turn === null ? [] : [turn.turn])
    const allTurnsCollapsed = collapsibleTurnIds.length > 0
      && collapsibleTurnIds.every(turn => model.collapsedTurns.has(turn))
    const collapsibleAssistantIds: string[] = []
    for (const turn of timelineTurns) {
      const cells = turn.groups.flatMap(group => group.cells)
      for (let index = 0; index < cells.length; index++) {
        const cell = cells[index]
        if (cell?.kind !== 'message') continue
        const next = cells[index + 1]
        if (next?.kind === 'tool' || next?.kind === 'subtool') collapsibleAssistantIds.push(trajectoryRecordId(cell))
      }
    }
    const allAssistantsCollapsed = collapsibleAssistantIds.length > 0
      && collapsibleAssistantIds.every(id => model.collapsedAssistants.has(id))
    const collapsibleToolIds = timelineTurns.flatMap(turn => turn.groups.flatMap(group =>
      group.cells.flatMap((cell, index) =>
        cell.kind === 'tool' && group.cells[index + 1]?.kind === 'subtool' ? [trajectoryRecordId(cell)] : [])))
    const allSubCallsCollapsed = collapsibleToolIds.length > 0
      && collapsibleToolIds.every(id => model.collapsedTools.has(id))
    return h.div.class(css.root).attr('data-conversation-composer-overlay', '').children(
      TrajectoryToolbar(h, {
        props: {
          actualDuration,
          actualTime: model.actualTime,
          allTurnsCollapsed,
          allAssistantsCollapsed,
          allSubCallsCollapsed,
          searchQuery: model.searchQuery,
          t,
        },
        onEmit: (event) => {
          switch (event._tag) {
            case 'ActualDuration': props.setActualDuration(event.value); return undefined
            case 'ActualTime': return { _tag: 'ActualTime', value: event.value }
            case 'ToggleTurns': return { _tag: 'ToggleAllTurns', ids: collapsibleTurnIds, collapse: !allTurnsCollapsed }
            case 'ToggleAssistants': return { _tag: 'ToggleAllAssistants', ids: collapsibleAssistantIds, collapse: !allAssistantsCollapsed }
            case 'ToggleSubCalls': return { _tag: 'ToggleAllSubCalls', ids: collapsibleToolIds, collapse: !allSubCallsCollapsed }
            case 'Search': return { _tag: 'Search', query: event.query }
          }
        },
      }),
      TrajectoryTimeline(h, {
        props: {
          t,
          turns: timelineTurns,
          mode: timelineMode,
          range: model.timelineSelection,
          hasEarlierRecords: hasOlderHistory,
          selectedIndex: model.selectedTimelineIndex,
          searchMatchIndexes,
        },
        onEmit: (event) => {
          switch (event._tag) {
            case 'RangeChanged': return { _tag: 'Range', range: event.range }
            case 'RecordSelect': return { _tag: 'RecordSelection', index: event.index }
            case 'RecordFocus': return { _tag: 'RecordFocus', index: event.index }
            case 'LoadEarlier': return {
              _tag: 'LoadEarlier',
              load: async () => {
                if (!hasResidentOlderHistory) await props.loadOlder()
                return true
              },
            }
          }
        },
      }),
      h.div.class(css.ledger).children(
        TrajectoryTable(h, {
          props: {
            t,
            watchToolResult: props.watchToolResult,
            stringWrapping: props.jsonStringWrapping === undefined ? undefined : { ...props.jsonStringWrapping, label: t('record.wrapLines') },
            renderSlot: props.renderSlot,
            loadImage: props.loadImage,
            requestNumbers,
            turns: timelineTurns,
            streamingCells,
            timelineFocusIndexes,
            searchMatchIndexes,
            onToggleTurn: () => {},
            onToggleAssistant: () => {},
            onToggleTool: () => {},
            onLoadOlder: async () => {
              if (hasResidentOlderHistory) return true
              return props.loadOlder()
            },
            onClearSelection: () => {},
            onSelectedIndexChange: () => {},
            onRecordSelect: () => {},
            recordSelection: model.timelineRecordSelection,
            recordFocus: model.timelineRecordFocus,
            historyLoading,
            olderHistoryLoading,
            historyStartSeq: nodes[0]?.seq ?? 0,
            hasOlderRecords: hasOlderHistory,
            collapsedTurns: model.collapsedTurns,
            collapsedAssistants: model.collapsedAssistants,
            collapsedTools: model.collapsedTools,
            inspectCallId,
            onInspectApplied: () => { props.completeViewRequest() },
            viewportHeight: typeof globalThis.window === 'undefined' ? 600 : globalThis.window.innerHeight,
          },
          onEmit: (event) => {
            switch (event._tag) {
              case 'Select': return { _tag: 'SelectedIndex', index: event.index }
              case 'ClearSelection': return { _tag: 'Range', range: null }
              case 'ToggleTurn': return { _tag: 'ToggleTurn', turn: event.turn }
              case 'ToggleSummary': return event.kind === 'assistant'
                ? { _tag: 'ToggleAssistant', id: event.id }
                : { _tag: 'ToggleTool', id: event.id }
              case 'LoadOlder': return {
                _tag: 'LoadEarlier',
                load: async () => hasResidentOlderHistory ? true : props.loadOlder(),
              }
              default: return undefined
            }
          },
        }),
      ),
    )
  },
})
