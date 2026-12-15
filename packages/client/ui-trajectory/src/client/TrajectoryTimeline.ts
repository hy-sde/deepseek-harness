/** Chrome-Network-style overview timeline for focusing the trajectory ledger. */

import { Mount, UiSchema } from '@effect/ui'
import { Effect, Queue, Schema, Stream } from 'effect'
import { Html } from '@effect/ui/html'
import { componentProps, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import type { TrajectoryTurnModel } from './layout.ts'
import type { TrajectoryTranslate } from './locales.ts'
import type { AssistantMetricDetail, TrajectoryCellKind, TrajectoryCellProps } from './trajectory-record.ts'
import {
  deriveTrajectoryTimeline,
  formatTimelineOffset,
  type TrajectoryTimelineMode,
  type TrajectoryTimeRange,
} from './timeline.ts'
import css from './TrajectoryTimeline.module.css'

const MINIMUM_DRAG_PX = 3
const MINIMUM_ZOOM_OPERATIONS = 4
const EDGE_PAN_ZONE_FRACTION = 0.08
const EDGE_PAN_STEP_FRACTION = 0.025
const MAXIMUM_EDGE_PAN_PX = 32
const TIMELINE_TOOLTIP_DELAY_MS = 500

interface TimelineRecordDetail {
  decodingMs?: number
  durationMs?: number
  startedAt?: number
  ttftMs?: number
}

interface FractionRange {
  start: number
  end: number
}

interface HoverPoint {
  fraction: number
  recordIndex: number | null
}

function assistantTimingDetail(
  metrics: AssistantMetricDetail | undefined,
): Pick<TimelineRecordDetail, 'ttftMs' | 'decodingMs'> {
  const start = metrics?.stepStartTime
  const first = metrics?.firstTokenTime
  const completed = metrics?.completedTime
  if (
    metrics?.timingRecorded !== true
    || typeof start !== 'number'
    || typeof first !== 'number'
    || typeof completed !== 'number'
    || !Number.isFinite(start)
    || !Number.isFinite(first)
    || !Number.isFinite(completed)
    || first < start
    || completed < first
  ) return {}
  return { ttftMs: first - start, decodingMs: completed - first }
}

function timelineRecordDetail(cell: TrajectoryCellProps): TimelineRecordDetail {
  const durationMs = cell.timeSeconds === null || !Number.isFinite(cell.timeSeconds)
    ? undefined
    : Math.max(0, cell.timeSeconds * 1_000)
  const startedAt = cell.startedAt === null || !Number.isFinite(cell.startedAt)
    ? undefined
    : cell.startedAt
  return {
    ...(durationMs === undefined ? {} : { durationMs }),
    ...(startedAt === undefined ? {} : { startedAt }),
    ...assistantTimingDetail(cell.assistantMetrics),
  }
}

function timelineKindLabel(kind: TrajectoryCellKind, t: TrajectoryTranslate): string {
  switch (kind) {
    case 'system': return t('kind.system')
    case 'user': return t('kind.user')
    case 'context': return t('kind.context')
    case 'compacted': return t('kind.compacted')
    case 'message': return t('kind.assistant')
    case 'tool': return t('kind.tool')
    case 'subtool': return t('kind.subtool')
  }
}

function formatRecordedTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    fractionalSecondDigits: 3,
  })
}

function timelineTooltipLabel(
  kind: TrajectoryCellKind,
  detail: TimelineRecordDetail | undefined,
  t: TrajectoryTranslate,
): string {
  const heading = timelineKindLabel(kind, t)
  if (detail === undefined) return heading
  const duration = detail.durationMs === undefined
    ? null
    : t('timeline.total', { duration: formatTimelineOffset(detail.durationMs, t) })
  let range: string | null = null
  if (detail.startedAt !== undefined) {
    range = detail.durationMs === undefined
      ? t('timeline.started', { time: formatRecordedTime(detail.startedAt) })
      : `${formatRecordedTime(detail.startedAt)} → ${formatRecordedTime(
        detail.startedAt + detail.durationMs,
      )}`
  }
  const segments = detail.ttftMs === undefined || detail.decodingMs === undefined
    ? null
    : t('timeline.ttftDecoding', {
      ttft: formatTimelineOffset(detail.ttftMs, t),
      decoding: formatTimelineOffset(detail.decodingMs, t),
    })
  const timing = [duration, segments].filter(value => value !== null).join(' · ')
  return [heading, range, timing].filter(value => value !== null && value !== '').join('\n')
}


/** Props for the fixed full-domain overview above the trajectory ledger. */
export interface TrajectoryTimelineProps {
  t: TrajectoryTranslate
  turns: readonly TrajectoryTurnModel[]
  mode: TrajectoryTimelineMode
  range: TrajectoryTimeRange | null
  hasEarlierRecords?: boolean
  selectedIndex?: number | null
  searchMatchIndexes?: ReadonlySet<number> | null
}

function orderedRange(left: number, right: number): FractionRange {
  return left <= right ? { start: left, end: right } : { start: right, end: left }
}

function clampFraction(value: number): number {
  return Math.min(1, Math.max(0, value))
}

function centeredRange(center: number, width: number, minimum: number, maximum: number): FractionRange {
  const clampedWidth = Math.min(maximum - minimum, Math.max(0, width))
  const start = Math.min(Math.max(center - clampedWidth / 2, minimum), maximum - clampedWidth)
  return { start, end: start + clampedWidth }
}

function rangeFraction(
  range: TrajectoryTimeRange, start: number, duration: number, minimum: number, maximum: number,
): FractionRange {
  const bounded = orderedRange(
    Math.min(maximum, Math.max(minimum, range.start)),
    Math.min(maximum, Math.max(minimum, range.end)),
  )
  return { start: (bounded.start - start) / duration, end: (bounded.end - start) / duration }
}

/** Lane captions above the overview track. */
function LaneLabels<Msg>(h: Html.H<Msg>, t: TrajectoryTranslate) {
  return h.div.class(css.labels).attr('aria-hidden', 'true').children(
    h.span.children(t('column.input')),
    h.span.children(t('column.model')),
    h.span.children(t('column.tools')),
  )
}

interface EarlierHistoryBoundaryProps<Msg> {
  readonly loading: boolean
  readonly onLoad: Msg | undefined
  readonly t: TrajectoryTranslate
}

/** Truncation control offering one earlier history page. */
function EarlierHistoryBoundary<Msg>(h: Html.H<Msg>, props: EarlierHistoryBoundaryProps<Msg>) {
  const { loading, onLoad, t } = props
  return Tooltip(h, {
    props: { label: loading ? t('history.loadingEarlier') : t('history.clickToLoadEarlier'), side: 'right', delayMs: TIMELINE_TOOLTIP_DELAY_MS },
    view: tip => h.span.style({ display: 'contents' }).children(
      tip.trigger(h.button
        .class(css.earlierHistory)
        .attr('type', 'button')
        .attr('data-earlier-history', '')
        .attr('data-loading', loading ? '' : undefined)
        .attr('aria-label', loading ? t('history.loadingEarlierAria') : t('history.loadEarlier'))
        .attr('aria-disabled', loading || onLoad === undefined ? 'true' : undefined)
        .on('click', () => onLoad))
        .children('…'),
      tip.open ? tip.popup(h.span) : null,
    ),
  })
}

interface GestureModel {
  draft: TrajectoryTimeRange | null
  hover: HoverPoint | null
  loadingEarlier: boolean
  panning: boolean
  viewport: TrajectoryTimeRange | null
  animateViewport: boolean
  track: { element: HTMLElement | null }
  drag: { pointerId: number; anchorTime: number; anchorClientX: number; recordIndex: number | null } | null
  pan: { pointerId: number; anchorClientX: number; anchorStart: number; moved: boolean; pannable: boolean } | null
}

type TimelineMessage =
  | { readonly _tag: 'Draft'; readonly range: TrajectoryTimeRange | null }
  | { readonly _tag: 'Hover'; readonly point: HoverPoint | null }
  | { readonly _tag: 'Panning'; readonly value: boolean }
  | { readonly _tag: 'Viewport'; readonly range: TrajectoryTimeRange | null }
  | { readonly _tag: 'Animate'; readonly value: boolean }
  | { readonly _tag: 'Loading'; readonly value: boolean }
  | { readonly _tag: 'Drag'; readonly drag: GestureModel['drag'] }
  | { readonly _tag: 'DragMove'; readonly range: TrajectoryTimeRange; readonly viewport: TrajectoryTimeRange }
  | { readonly _tag: 'Pan'; readonly pan: GestureModel['pan']; readonly clear: boolean }
  | { readonly _tag: 'RequestRange'; readonly range: TrajectoryTimeRange | null }
  | { readonly _tag: 'RequestSelect'; readonly index: number }
  | { readonly _tag: 'RequestFocus'; readonly index: number }
  | { readonly _tag: 'RequestEarlier' }
  | { readonly _tag: 'ClickRecord'; readonly index: number }
  | { readonly _tag: 'CommitRange'; readonly range: TrajectoryTimeRange; readonly focusIndex: number | null }

const Message = componentProps<TimelineMessage>()

/** What the timeline asks its owner to change outside its own Model. */
const TimelineEvents = UiSchema.TaggedEnum({
  RangeChanged: { range: Schema.NullOr(Schema.Struct({ start: Schema.Number, end: Schema.Number })) },
  RecordSelect: { index: Schema.Number },
  RecordFocus: { index: Schema.Number },
  LoadEarlier: {},
})

interface TrackArgs {
  readonly element: GestureModel['track']
  readonly modelStart: number
  readonly fullDuration: number
  readonly domainStart: number
  readonly domainDuration: number
  readonly mode: TrajectoryTimelineMode
}

/**
 * Binds the track node for hit testing and zooms the viewport from its wheel.
 * An element takes one mount, so both jobs share this one.
 */
const Track = Mount.makeStream('TrajectoryTimeline.track', { args: { track: componentProps<TrackArgs>() } }, (node: HTMLElement, initial, changes) =>
  Stream.callback<TimelineMessage>(queue => Effect.gen(function*() {
    initial.track.element.element = node
    let current = initial.track
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault()
      const track = current.element.element
      if (track === null) return
      const rect = track.getBoundingClientRect()
      const anchorFraction = clampFraction((event.clientX - rect.left) / Math.max(1, rect.width))
      const nextDuration = Math.min(
        current.fullDuration,
        Math.max(
          Math.min(current.mode === 'sequence' ? MINIMUM_ZOOM_OPERATIONS : 20, current.fullDuration),
          current.domainDuration * Math.exp(event.deltaY * 0.0015),
        ),
      )
      if (nextDuration >= current.fullDuration * 0.999) {
        Queue.offerUnsafe(queue, { _tag: 'Viewport', range: null })
        return
      }
      const anchorTime = current.domainStart + anchorFraction * current.domainDuration
      const nextStart = Math.min(
        Math.max(anchorTime - anchorFraction * nextDuration, current.modelStart),
        current.modelStart + current.fullDuration - nextDuration,
      )
      Queue.offerUnsafe(queue, { _tag: 'Animate', value: false })
      Queue.offerUnsafe(queue, { _tag: 'Viewport', range: { start: nextStart, end: nextStart + nextDuration } })
    }
    node.addEventListener('wheel', onWheel, { passive: false })
    yield* Effect.addFinalizer(() => Effect.sync(() => { node.removeEventListener('wheel', onWheel) }))
    yield* Stream.runForEach(changes, next => Effect.sync(() => { current = next.track }))
  })))

/** Overview renderer with drag ranges, click-sized focus, and Escape reset. */
export const TrajectoryTimeline = Html.component({
  name: 'TrajectoryTimeline',
  props: componentProps<TrajectoryTimelineProps>(),
  model: componentProps<GestureModel>(),
  message: Message,
  events: TimelineEvents,
}).make({
  init: () => ({
    draft: null,
    hover: null,
    loadingEarlier: false,
    panning: false,
    viewport: null,
    animateViewport: false,
    track: { element: null },
    drag: null,
    pan: null,
  }),
  update: ($, message) => {
    switch (message._tag) {
      case 'Draft': return { ...$.model, draft: message.range }
      case 'Hover': return { ...$.model, hover: message.point }
      case 'Panning': return { ...$.model, panning: message.value }
      case 'Viewport': return { ...$.model, viewport: message.range }
      case 'Animate': return { ...$.model, animateViewport: message.value }
      case 'Loading': return { ...$.model, loadingEarlier: message.value }
      case 'Drag': return { ...$.model, drag: message.drag }
      case 'DragMove': return { ...$.model, draft: message.range, viewport: message.viewport }
      case 'Pan': {
        const next = {
          ...$.model,
          pan: message.pan,
          panning: message.pan !== null,
          animateViewport: message.pan === null ? $.model.animateViewport : false,
        }
        return message.clear
          ? $.set(next).emit(TimelineEvents.RangeChanged({ range: null }))
          : next
      }
      case 'RequestRange': return $.emit(TimelineEvents.RangeChanged({ range: message.range }))
      case 'RequestSelect': return $.emit(TimelineEvents.RecordSelect({ index: message.index }))
      case 'RequestFocus': return $.emit(TimelineEvents.RecordFocus({ index: message.index }))
      case 'RequestEarlier': return $.emit(TimelineEvents.LoadEarlier())
      case 'ClickRecord':
        return $.set({ ...$.model, draft: null }).emit(
          TimelineEvents.RangeChanged({ range: null }),
          TimelineEvents.RecordSelect({ index: message.index }),
        )
      case 'CommitRange':
        return $.set({ ...$.model, draft: null }).emit(
          TimelineEvents.RangeChanged({ range: message.range }),
          ...(message.focusIndex === null ? [] : [TimelineEvents.RecordFocus({ index: message.focusIndex })]),
        )
    }
  },
  view: (h, model) => {
    const props = h.props
    const { t } = props
    const derived = deriveTrajectoryTimeline(props.turns, props.mode)
    const detailByIndex = new Map(props.turns.flatMap(turn =>
      turn.groups.flatMap(group => group.cells.map(cell => [cell.index, timelineRecordDetail(cell)] as const)),
    ))
    const selectedIndex = props.selectedIndex ?? null
    const searchMatchIndexes = props.searchMatchIndexes ?? null
    if (derived === null) {
      const loadEarlier = props.hasEarlierRecords === true ? { _tag: 'RequestEarlier' } as const : undefined
      return h.section.class(css.root).attr('aria-label', t('timeline.aria')).children(
        h.div.class(css.plot).children(
          LaneLabels(h, t),
          h.div.class(css.track).children(
            h.span.class(css.empty).children(t('timeline.noTimingData')),
            props.hasEarlierRecords === true
              ? EarlierHistoryBoundary(h, { loading: model.loadingEarlier, onLoad: loadEarlier, t })
              : undefined,
          ),
        ),
      )
    }
    const viewport = model.viewport
    const fullDuration = Math.max(1, derived.end - derived.start)
    const viewportDuration = Math.min(fullDuration, Math.max(1, (viewport?.end ?? 0) - (viewport?.start ?? 0)))
    const viewportStart = viewport === null
      ? derived.start
      : Math.min(Math.max(viewport.start, derived.start), derived.end - viewportDuration)
    const domainDuration = viewport === null ? fullDuration : viewportDuration
    const domainStart = viewport === null ? derived.start : viewportStart
    const showsEarlier = props.hasEarlierRecords === true && domainStart === derived.start
    const minimumSelectionDuration = Math.min(domainDuration, fullDuration / Math.max(1, derived.spans.length))
    const committed = props.range === null ? null : rangeFraction(props.range, domainStart, domainDuration, derived.start, derived.end)
    const draftFraction = model.draft === null ? null : rangeFraction(model.draft, domainStart, domainDuration, derived.start, derived.end)
    const visibleRange = draftFraction ?? committed
    const activeRange = model.draft ?? props.range
    const projectedStyle = {
      '--trajectory-domain-left': `${-(domainStart - derived.start) / domainDuration * 100}%`,
      '--trajectory-domain-width': `${fullDuration / domainDuration * 100}%`,
    }
    const track = model.track
    const fractionAt = (clientX: number): number => {
      const element = track.element
      if (element === null) return 0
      const rect = element.getBoundingClientRect()
      return clampFraction((clientX - rect.left) / Math.max(1, rect.width))
    }
    const recordAt = (clientX: number, clientY: number): number | null => {
      const target = track.element?.ownerDocument.elementFromPoint(clientX, clientY)
      const value = target?.closest('[data-timeline-record-index]')?.getAttribute('data-timeline-record-index')
      if (value === null || value === undefined) return null
      const index = Number(value)
      return Number.isFinite(index) ? index : null
    }
    const loadEarlier = props.hasEarlierRecords === true ? { _tag: 'RequestEarlier' } as const : undefined
    return h.section.class(css.root).attr('aria-label', t('timeline.aria')).children(
      h.div.class(css.plot).children(
        LaneLabels(h, t),
        h.div
          .class(css.track)
          .attr('data-panning', model.panning ? '' : undefined)
          .attr('aria-label', t('timeline.overviewAria'))
          .attr('tabindex', '0')
          .onMount(Track({ track: { element: track, modelStart: derived.start, fullDuration, domainStart, domainDuration,
            mode: props.mode } }))
          .on('keydown', (event) => {
            if (event.key !== 'Escape' || props.range === null) return undefined
            return { _tag: 'RequestRange', range: null }
          })
          .on('dblclick', () => ({ _tag: 'RequestRange', range: null }))
          .on('contextmenu', () => undefined, { preventDefault: 'always' })
          .on('pointerdown', (event) => {
            const element = track.element
            if (event.button === 2) {
              element?.setPointerCapture(event.pointerId)
              return {
                _tag: 'Pan',
                pan: {
                  pointerId: event.pointerId,
                  anchorClientX: event.x,
                  anchorStart: domainStart,
                  moved: false,
                  pannable: viewport !== null,
                },
                clear: false,
              }
            }
            if (event.button !== 0) return undefined
            const anchor = fractionAt(event.x)
            const anchorTime = domainStart + anchor * domainDuration
            const recordIndex = recordAt(event.x, event.y)
            element?.setPointerCapture(event.pointerId)
            return { _tag: 'Drag', drag: { pointerId: event.pointerId, anchorTime, anchorClientX: event.x, recordIndex } }
          })
          .on('pointermove', (event) => {
            const fraction = fractionAt(event.x)
            if (model.pan !== null && model.pan.pointerId === event.pointerId) {
              if (!model.pan.pannable) return { _tag: 'Hover', point: { fraction, recordIndex: recordAt(event.x, event.y) } }
              const element = track.element
              const width = element === null ? 1 : Math.max(1, element.getBoundingClientRect().width)
              const delta = (event.x - model.pan.anchorClientX) / width
              const nextStart = Math.min(
                Math.max(model.pan.anchorStart - delta * domainDuration, derived.start),
                derived.end - domainDuration,
              )
              return { _tag: 'Viewport', range: { start: nextStart, end: nextStart + domainDuration } }
            }
            const drag = model.drag
            if (drag === null || drag.pointerId !== event.pointerId) {
              return { _tag: 'Hover', point: { fraction, recordIndex: recordAt(event.x, event.y) } }
            }
            let nextDomainStart = domainStart
            let nextViewport = viewport
            const element = track.element
            if (viewport !== null && element !== null) {
              const rect = element.getBoundingClientRect()
              const localX = event.x - rect.left
              const edgeWidth = Math.min(MAXIMUM_EDGE_PAN_PX, Math.max(1, rect.width * EDGE_PAN_ZONE_FRACTION))
              let direction = 0
              if (localX < edgeWidth) direction = -1
              else if (localX > rect.width - edgeWidth) direction = 1
              if (direction !== 0) {
                const edgeDistance = direction < 0 ? edgeWidth - localX : localX - (rect.width - edgeWidth)
                const strength = clampFraction(edgeDistance / edgeWidth)
                const desiredStart = domainStart + direction * domainDuration * EDGE_PAN_STEP_FRACTION * Math.max(0.2, strength)
                nextDomainStart = Math.min(Math.max(desiredStart, derived.start), derived.end - domainDuration)
                if (nextDomainStart !== domainStart) {
                  nextViewport = { start: nextDomainStart, end: nextDomainStart + domainDuration }
                }
              }
            }
            const pointTime = nextDomainStart + fraction * domainDuration
            const range = orderedRange(drag.anchorTime, pointTime)
            if (nextViewport !== viewport && nextViewport !== null) {
              return { _tag: 'DragMove', range, viewport: nextViewport }
            }
            return { _tag: 'Draft', range }
          })
          .on('pointerup', (event) => {
            if (model.pan !== null && model.pan.pointerId === event.pointerId) {
              const moved = Math.abs(event.x - model.pan.anchorClientX) >= MINIMUM_DRAG_PX
              return { _tag: 'Pan', pan: null, clear: !moved }
            }
            const drag = model.drag
            if (drag === null || drag.pointerId !== event.pointerId) return undefined
            const pointFraction = fractionAt(event.x)
            const pointTime = domainStart + pointFraction * domainDuration
            const selected = orderedRange(drag.anchorTime, pointTime)
            const click = Math.abs(event.x - drag.anchorClientX) < MINIMUM_DRAG_PX
            const clickedSpan = click && drag.recordIndex !== null
              ? derived.spans.find(span => span.index === drag.recordIndex)
              : undefined
            if (clickedSpan !== undefined) {
              return { _tag: 'ClickRecord', index: clickedSpan.index }
            }
            const selectedCenter = click ? selected.start : (selected.start + selected.end) / 2
            const committedRange = selected.end - selected.start < minimumSelectionDuration
              ? centeredRange(selectedCenter, minimumSelectionDuration, derived.start, derived.end)
              : selected
            let focusIndex: number | null = null
            if (click && derived.spans.length > 0) {
              const nearest = derived.spans.reduce((candidate, span) => {
                const point = selected.start
                const distance = (target: typeof span): number => {
                  if (point < target.start) return target.start - point
                  if (point > target.end) return point - target.end
                  return 0
                }
                return distance(span) < distance(candidate) ? span : candidate
              }, derived.spans[0] as (typeof derived.spans)[number])
              focusIndex = nearest.index
            }
            return { _tag: 'CommitRange', range: committedRange, focusIndex }
          })
          .on('pointercancel', () => ({ _tag: 'Draft', range: null }))
          .on('pointerleave', () => model.drag === null && model.pan === null
            ? { _tag: 'Hover', point: null }
            : undefined)
          .children(
            showsEarlier ? EarlierHistoryBoundary(h, { loading: model.loadingEarlier, onLoad: loadEarlier, t }) : undefined,
            model.hover !== null && model.hover.recordIndex === null && model.draft === null
              ? h.div.class(css.hoverLine).attr('data-timeline-hover-line', '').attr('aria-hidden', 'true')
                .style({ '--trajectory-hover-left': `${model.hover.fraction * 100}%` })
              : undefined,
            (() => {
              if (visibleRange === null) return undefined
              const dragging = model.draft === null ? undefined : 'true'
              return [
                h.div.class(css.selection).attr('data-dragging', dragging).attr('aria-hidden', 'true')
                  .style({ '--trajectory-selection-left': `${visibleRange.start * 100}%`, '--trajectory-selection-width': `${(visibleRange.end - visibleRange.start) * 100}%` }),
                h.div.class(css.selectionEdges).attr('data-dragging', dragging).attr('aria-hidden', 'true')
                  .style({ '--trajectory-selection-left': `${visibleRange.start * 100}%`, '--trajectory-selection-width': `${(visibleRange.end - visibleRange.start) * 100}%` }),
              ]
            })(),
            h.div.class(css.turnBoundaries).attr('data-animate-viewport', model.animateViewport ? '' : undefined).attr('aria-hidden', 'true').style(projectedStyle).children(
              derived.turnBoundaries
                .filter(boundary => boundary.time > derived.start && boundary.time >= domainStart
                    && boundary.time <= domainStart + domainDuration)
                .map(boundary => h.span.key(String(boundary.turn)).class(css.turnBoundary).attr('data-turn', String(boundary.turn))
                  .style({ '--trajectory-turn-left': `${(boundary.time - derived.start) / fullDuration * 100}%` })),
            ),
            h.div.class(css.lanes).attr('data-animate-viewport', model.animateViewport ? '' : undefined).attr('data-timeline-domain', '').style(projectedStyle).children(
              derived.spans
                .filter(span => span.index === selectedIndex || (span.end >= domainStart && span.start <= domainStart + domainDuration))
                .map((span) => {
                  const left = (span.start - derived.start) / fullDuration
                  const width = (span.end - span.start) / fullDuration
                  const widthPercent = width * 100
                  const detail = detailByIndex.get(span.index)
                  const ttftFraction = detail?.ttftMs === undefined || detail.decodingMs === undefined
                    || detail.ttftMs + detail.decodingMs <= 0
                    ? null
                    : detail.ttftMs / (detail.ttftMs + detail.decodingMs)
                  let searchMatch: 'true' | 'false' | undefined
                  if (searchMatchIndexes !== null) {
                    searchMatch = searchMatchIndexes.has(span.index) ? 'true' : 'false'
                  }
                  let selectedAttr: 'true' | 'false' | undefined
                  if (activeRange !== null) {
                    selectedAttr = span.start <= activeRange.end && span.end >= activeRange.start ? 'true' : 'false'
                  }
                  return Tooltip(h, {
                    key: String(span.index),
                    props: { label: timelineTooltipLabel(span.kind, detail, t), side: 'bottom', delayMs: TIMELINE_TOOLTIP_DELAY_MS },
                    view: tip => h.span.style({ display: 'contents' }).children(
                      tip.trigger(h.span
                        .class(css.span)
                        .attr('aria-hidden', 'true')
                        .attr('data-timeline-span', span.kind)
                        .attr('data-timeline-record-index', String(span.index))
                        .attr('data-assistant-timing', ttftFraction === null ? undefined : 'true')
                        .attr('data-error', span.isError ? '' : undefined)
                        .attr('data-equal-duration', props.mode === 'time' ? '' : undefined)
                        .attr('data-current', span.index === selectedIndex ? '' : undefined)
                        .attr('data-hovered', model.hover?.recordIndex === span.index ? '' : undefined)
                        .attr('data-search-match', searchMatch)
                        .attr('data-selected', selectedAttr)
                        .style({
                          '--trajectory-span-left': `${left * 100}%`,
                          '--trajectory-span-width': `${widthPercent}%`,
                          '--trajectory-span-gap': `min(${widthPercent * 0.08}%, 1px)`,
                          '--trajectory-span-lane': String(span.lane),
                          ...(ttftFraction === null ? {} : { '--trajectory-assistant-ttft': `${ttftFraction * 100}%` }),
                        })),
                      tip.open ? tip.popup(h.span) : null,
                    ),
                  })
                }),
            ),
          ),
      ),
    )
  },
})
