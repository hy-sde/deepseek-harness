/** Reverse time ruler over the saved hierarchy levels. */
import { Component, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { Button, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { TimelineView, IntervalReport } from '../records.ts'
import type { ViewState } from './store.ts'
import { formatDuration, formatPeriod, reportPeriods, savedPeriod } from '../periods.ts'
import { HISTORY_MS, MINUTE_MS, minuteAt } from '../policy.ts'
import { TimeScale } from './TimeScale.ts'

const hour = 3600000

function scaleAt(zoom: number, scales: readonly number[]): number {
  const position = Math.max(0, Math.min(scales.length - 1, zoom))
  const lower = Math.floor(position)
  const start = scales[lower] as number
  const end = scales[Math.ceil(position)] as number
  return start * (end / start) ** (position - lower)
}
function zoomFor(pixels: number, scales: readonly number[]): number {
  const upper = scales.findIndex(value => value >= pixels)
  if (upper <= 0) return upper === 0 ? 0 : scales.length - 1
  const low = scales[upper - 1] as number
  const high = scales[upper] as number
  return upper - 1 + Math.log(pixels / low) / Math.log(high / low)
}

/** Props of the reports timeline. */
export interface ScheduleProps extends PropsLocale<'timeline'> {
  readonly locale?: string
  readonly cadence: Parameters<typeof reportPeriods>[0]
  readonly view: TimelineView
  readonly state: ViewState
  readonly now: number
  readonly update: (patch: Partial<ViewState>) => void
  readonly openReport: (id: IntervalReport['id']) => void
}

interface ScheduleHandles {
  scroll?: HTMLDivElement
  horizontal?: HTMLDivElement
  metric?: HTMLSpanElement
}

const Message = UiSchema.TaggedEnum({
  Handled: {},
  Metrics: { viewport: Schema.NullOr(Schema.Number), frameInset: Schema.Number, fontSize: Schema.NullOr(Schema.Number) },
})

const CaptureMetric = Mount.make('TimelineSchedule.captureMetric', {
  args: { handles: componentProps<ScheduleHandles>() },
}, (node, { handles }) => Effect.sync(() => { handles.metric = node as HTMLSpanElement })
  .pipe(Effect.as(Component.noop)))

/** Measure the scrollport and follow the requested vertical offset. */
const ScrollLifecycle = Mount.makeStream('TimelineSchedule.scroll', {
  args: {
    offset: Schema.Number,
    handles: componentProps<ScheduleHandles>(),
    wheel: componentProps<(event: WheelEvent) => void>(),
  },
}, (node, initial, changes) => Stream.callback<typeof Message.Type>(queue => Effect.gen(function*() {
  const element = node as HTMLDivElement
  const handles = initial.handles
  handles.scroll = element
  let wheel = initial.wheel
  const onWheel = (event: WheelEvent): void => { wheel(event) }
  element.addEventListener('wheel', onWheel, { passive: false })
  const measure = (): void => {
    Queue.offerUnsafe(queue, Message.Metrics({
      viewport: element.clientHeight > 0 ? element.clientHeight : null,
      frameInset: element.offsetWidth - element.clientWidth,
      fontSize: handles.metric === undefined ? null : handles.metric.getBoundingClientRect().height,
    }))
  }
  const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure)
  observer?.observe(element)
  measure()
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    wheel = next.wheel
    if (Math.abs(element.scrollTop - next.offset) > 0.5) element.scrollTop = next.offset
  })).pipe(Effect.ensuring(Effect.sync(() => {
    observer?.disconnect()
    element.removeEventListener('wheel', onWheel)
  })))
})))

/** Restore the horizontal position after a column change. */
const HorizontalLifecycle = Mount.makeStream('TimelineSchedule.horizontal', {
  args: {
    scrollLeft: Schema.Number,
    frameInset: Schema.NullOr(Schema.Number),
    spans: Schema.Number,
    handles: componentProps<ScheduleHandles>(),
  },
}, (node, initial, changes) => Stream.callback<never>(queue => Effect.gen(function*() {
  void queue
  const element = node as HTMLDivElement
  initial.handles.horizontal = element
  const apply = (scrollLeft: number, frameInset: number | null): void => {
    if (frameInset !== null) element.scrollLeft = scrollLeft
  }
  apply(initial.scrollLeft, initial.frameInset)
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    apply(next.scrollLeft, next.frameInset)
  }))
})))

/** All hierarchy levels share one reverse time ruler; focus changes width and scale, never report identity. */
export const Schedule = Html.component({
  name: 'TimelineSchedule',
  props: componentProps<ScheduleProps>(),
  model: Schema.Struct({
    viewport: Schema.Number,
    fontSize: Schema.Number,
    frameInset: Schema.NullOr(Schema.Number),
    handles: componentProps<ScheduleHandles>(),
  }),
  message: Message,
}).make({
  init: () => ({ viewport: 420, fontSize: 13, frameInset: null, handles: {} }),
  update: ($, message) => {
    if (message._tag === 'Handled') return $.model
    return {
      ...$.model,
      viewport: message.viewport ?? $.model.viewport,
      fontSize: message.fontSize ?? $.model.fontSize,
      frameInset: message.frameInset,
    }
  },
  view: (h, model) => {
    const { view, cadence, state, now, update, openReport, t, locale = 'en' } = h.props
    const { viewport, fontSize, frameInset } = model
    const clock = minuteAt(now)
    const liveAnchor = view.reports.reduce(
      (latest, report) => (report.end < clock + MINUTE_MS ? Math.max(latest, report.end) : latest),
      clock,
    )
    const anchor = state.anchor ?? liveAnchor
    const pastLiveWindow = anchor <= liveAnchor - HISTORY_MS
    const scales = [2, 24, 120, 360, 1200, 3600, viewport * 60]
    const configured = reportPeriods(cadence)
    const spans = Array.from(
      { length: view.reports.reduce((count, report) => Math.max(count, report.level + 1), configured.length) },
      (_, index) => {
        const saved = view.reports.findLast(report => report.level === index)
        return configured[index] ?? (saved && savedPeriod(saved)) ?? MINUTE_MS
      },
    )
    const blocks = [...view.reports].sort((a, b) => b.end - a.end)
    const available = blocks.filter(report => report.end > anchor - HISTORY_MS && report.start < anchor)
    const latest = blocks.find(report => report.end <= liveAnchor)
    const lastReceived = view.reports.at(-1)?.id ?? null
    const newReports = state.historyReport !== undefined && state.historyReport !== lastReceived && lastReceived !== null
    const historyReport = state.anchor === null ? lastReceived : state.historyReport
    const firstLevel = Math.max(0, spans.findIndex((_, index) => available.some(report => report.level === index)))
    const canCollapse = spans.length > 1
    const level = state.level === 'all' && canCollapse
      ? null
      : typeof state.level === 'number' && state.level >= 0 && state.level < spans.length
        ? state.level
        : firstLevel
    const windowFor = (index: number, target?: IntervalReport, at = anchor, near = at - state.scrollMs) => {
      const candidates = blocks.filter(report => report.level === index && report.end > at - HISTORY_MS && report.start < at)
      const distance = (report: IntervalReport) => Math.max(report.start - near, near - report.end, 0)
      const nearest = target ?? candidates.reduce<IntervalReport | undefined>(
        (best, report) => (best === undefined || distance(report) < distance(best) ? report : best), undefined,
      )
      const position = candidates.findIndex(report => report === nearest)
      const first = Math.max(0, Math.min(position - 1, candidates.length - 3))
      const durations = candidates.slice(first, first + 3).map(report => report.end - report.start).sort((a, b) => a - b)
      const span = spans[index] as number
      const typical = Math.max(MINUTE_MS, target === undefined
        ? durations[Math.floor(durations.length / 2)] ?? span
        : target.end - target.start)
      const fitted = (viewport * hour) / (typical * (target === undefined ? (durations.length || 3) + 0.5 : 1.25))
      const readable = target === undefined ? 0 : (fontSize * 8 * hour) / Math.max(1, target.end - target.start)
      const density = Math.max(viewport / (HISTORY_MS / hour), Math.min(viewport * 60, Math.max(fitted, readable)))
      const next = new TimeScale(at, density)
      const offset = Math.max(0, Math.min(next.height - viewport, next.position(nearest?.end ?? at) - viewport * 0.08))
      return { zoom: zoomFor(density, scales), scrollMs: at - next.time(offset) }
    }
    const initial = state.zoom === null ? windowFor(level ?? firstLevel) : { zoom: state.zoom, scrollMs: state.scrollMs }
    const { zoom, scrollMs } = initial
    const pixelsPerHour = Math.max(scaleAt(zoom, scales), viewport / (HISTORY_MS / hour))
    const scale = new TimeScale(anchor, pixelsPerHour)
    const height = Math.max(viewport, scale.height)
    const followLatest = state.anchor === null && state.zoom !== null && state.scrollMs > 0
    const position = followLatest
      ? scale.position(available[0]?.end ?? anchor) - viewport * 0.08
      : scale.position(anchor - scrollMs)
    const offset = Math.max(0, Math.min(height - viewport, position))
    const columns = `52px ${spans.map((_, index) => `minmax(48px, ${index === level ? 12 : 1}fr)`).join(' ')}`
    const upper = scale.time(Math.max(0, offset - viewport))
    const lower = scale.time(offset + viewport * 2)
    const reports = available.filter(report => report.level < spans.length && report.end >= lower && report.start <= upper)
    const major = scale.ticks(Math.max(0, offset - viewport), viewport * 3, fontSize * 8)
    const majorTimes = new Set(major.map(Number))
    const minor = scale.ticks(Math.max(0, offset - viewport), viewport * 3, fontSize * 3)
      .filter(tick => !majorTimes.has(Number(tick))
        && major.every(value => Math.abs(scale.position(Number(value)) - scale.position(Number(tick))) > fontSize * 1.6))
    const time = (value: number, precise = false) => new Date(value).toLocaleString(locale, {
      month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
      ...(precise ? { second: '2-digit' as const } : {}),
    })
    const tickLabel = (value: number) => new Date(value).toLocaleString(locale, {
      ...(new Date(value).toDateString() !== new Date(anchor).toDateString()
        || (viewport / pixelsPerHour) * hour >= 86400000
        ? { month: 'short' as const, day: 'numeric' as const } : {}),
      ...((viewport / pixelsPerHour) * hour >= 86400000 ? {} : { hour: '2-digit' as const, minute: '2-digit' as const }),
    })
    if (state.zoom === null && available.length > 0) {
      // Fit once when reports arrive; a later render reads the committed zoom.
      queueMicrotask(() => { update({ zoom, scrollMs }) })
    }
    const zoomAt = (value: number, pointer: number, scrollTop: number) => {
      const nextZoom = Math.max(0, Math.min(scales.length - 1, value))
      const nextScale = Math.max(scaleAt(nextZoom, scales), viewport / (HISTORY_MS / hour))
      const atPointer = scale.time(scrollTop + pointer)
      const next = new TimeScale(anchor, nextScale)
      const nextOffset = Math.max(0, Math.min(Math.max(0, next.height - viewport), next.position(atPointer) - pointer))
      const pinned = state.anchor !== null || nextOffset > 0
      update({
        zoom: nextZoom,
        anchor: pinned ? anchor : null,
        historyReport: pinned ? historyReport : undefined,
        scrollMs: anchor - next.time(nextOffset),
      })
    }
    const focus = (index: number, target?: IntervalReport) => {
      const nextAnchor = target === undefined && !pastLiveWindow ? liveAnchor : anchor
      const fitted = windowFor(index, target, nextAnchor, scale.time(offset + viewport * 0.35))
      const pinned = state.anchor !== null || fitted.scrollMs > 0
      update({ level: index, ...fitted, anchor: pinned ? nextAnchor : null, historyReport: pinned ? historyReport : undefined })
    }
    const ticks = (values: Date[], kind: 'major' | 'minor') =>
      values.map(tick => h.div.class(`timeline-tick timeline-tick-${kind}`).key(`${kind}-${Number(tick)}`)
        .attr('data-tick', String(Number(tick))).style({ top: `${scale.position(Number(tick))}px` })
        .children(h.time.children(tickLabel(Number(tick)))))
    const viewer = h.div.class('timeline-scroll').attr('aria-label', t('history')).attr('tabindex', '0')
      .onMount(ScrollLifecycle({
        offset,
        handles: model.handles,
        wheel: (event) => {
          if ((!event.ctrlKey && !event.metaKey) || event.deltaY === 0) return
          event.preventDefault()
          const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport : 1)
          const element = model.handles.scroll
          zoomAt(
            zoom - Math.max(-240, Math.min(240, delta)) / 300,
            Math.max(0, Math.min(viewport, event.clientY - (element?.getBoundingClientRect().top ?? 0))),
            element?.scrollTop ?? 0,
          )
        },
      }))
      .on('keydown', (event) => {
        if (event.key !== '+' && event.key !== '=' && event.key !== '-') return undefined
        zoomAt(zoom + (event.key === '-' ? -1 : 1), viewport / 2, model.handles.scroll?.scrollTop ?? 0)
        return Message.Handled()
      }, { preventDefault: true })
      .on('scroll', () => {
        const scrollTop = model.handles.scroll?.scrollTop ?? 0
        if (Math.abs(scrollTop - offset) < 1) return undefined
        const scrollMs = anchor - scale.time(scrollTop)
        const pinned = scrollMs > 0 || pastLiveWindow
        update({ zoom, scrollMs, anchor: pinned ? anchor : null, historyReport: pinned ? historyReport : undefined })
        return undefined
      })
      .children(h.div.class('timeline-canvas').style({ height: `${height}px` }).children(
        h.div.class('timeline-now').children(`${state.anchor === null ? t('now') : t('history')} · ${time(anchor)}`),
        ticks(minor, 'minor'),
        ticks(major, 'major'),
        h.div.class('timeline-columns').style({ gridTemplateColumns: columns }).children(
          h.span,
          spans.map((_, index) => h.div.class('timeline-column').key(String(index)).attr('data-level', String(index))
            .attr('data-focused', level === index ? 'true' : 'false')
            .children(reports.filter(report => report.level === index).map((report) => {
              const { start, end } = report
              const [excerpt] = report.summary.progress
              const top = scale.position(Math.min(anchor, end))
              const size = Math.max(1, Math.min(height, scale.position(start)) - top)
              const contentTop = Math.max(0, offset - top)
              const visibleSize = Math.max(0, Math.min(top + size, offset + viewport) - Math.max(top, offset))
              const timeHeight = fontSize * 0.8 * 1.4
              const lines = Math.min(4, Math.floor((visibleSize - 14 - timeHeight - 4) / (fontSize * 1.5)))
              const density = lines > 0 ? 'full' : visibleSize >= fontSize * 1.5 + 4 ? 'compact' : 'bar'
              const needsFocus = report.level !== level
                || (density === 'bar' && zoom < zoomFor((fontSize * 8 * hour) / Math.max(1, end - start), scales) - 0.001)
              return h.button.class('timeline-block').key(report.id).attr('data-report-id', report.id)
                .attr('data-report-start', String(start)).attr('data-source', String(report.source))
                .attr('data-level', String(report.level)).attr('data-density', density)
                .attr('data-needs-focus', needsFocus ? 'true' : undefined)
                .attr('aria-label', `${t(needsFocus ? 'showReport' : 'openReport')}: ${time(start, end - start < MINUTE_MS)} – ${time(end, end - start < MINUTE_MS)}: ${excerpt}`)
                .style({ top: `${top}px`, height: `${size}px` })
                .on('click', () => { if (needsFocus) focus(report.level, report); else openReport(report.id) })
                .children(h.span.class('timeline-block-content')
                  .style({ top: `${contentTop}px`, ...(density === 'bar' ? { height: `${Math.max(1, visibleSize)}px` } : {}) })
                  .children(
                    h.span.class('timeline-block-open').attr('aria-hidden', 'true')
                      .children(`${t(needsFocus ? 'showShort' : 'openShort')} ↗`),
                    h.span.class('timeline-block-mark').attr('aria-hidden', 'true').children('⋯'),
                    density !== 'full' ? null : h.span.class('timeline-block-time').children(
                      `${new Date(end).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })} · ${end - start < 1000 ? t('underSecond') : formatDuration(end - start)}`,
                    ),
                    density === 'bar' ? null : h.span.class('timeline-block-copy')
                      .style({ webkitLineClamp: String(Math.max(1, lines)) }).children(excerpt),
                  ))
            })),
          ),
        )))
    const horizontal = h.div.class('timeline-table-scroll')
      .onMount(HorizontalLifecycle({ scrollLeft: state.scrollLeft, frameInset, spans: spans.length, handles: model.handles }))
      .on('scroll', () => {
        const scrollLeft = model.handles.horizontal?.scrollLeft ?? 0
        if (scrollLeft !== state.scrollLeft) update({ scrollLeft })
        return undefined
      })
      .children(h.div.style({ minWidth: `${52 + spans.length * 48 + (frameInset ?? 0)}px` }).children(
        h.div.class('timeline-column-headers').style({ gridTemplateColumns: columns })
          .attr('role', 'group').attr('aria-label', t('hierarchy')).children(
            h.span.class('timeline-ruler-heading').children(t('time')),
            spans.map((span, index) => h.button.key(String(index)).attr('data-level', String(index))
              .attr('data-history', index >= configured.length ? 'true' : 'false')
              .attr('aria-description', index >= configured.length ? t('savedPeriod') : undefined)
              .attr('aria-pressed', level === index ? 'true' : 'false')
              .attr('aria-label', `${formatPeriod(span)} ${t('column')}`)
              .attr('title', canCollapse && level === index ? t('equalColumns') : undefined)
              .on('click', () => {
                if (canCollapse && level === index) update({ level: 'all' })
                else focus(index)
              })
              .children(
                h.span.class('timeline-level-dot').attr('aria-hidden', 'true'),
                h.strong.children(formatPeriod(span)),
              )),
          ),
        viewer,
      ))
    return h.section.class('timeline-schedule').attr('aria-label', t('reports')).children(
      h.p.class('timeline-muted timeline-scroll-hint').children(t('scrollHint')),
      h.div.class('timeline-viewport').children(
        h.span.class('timeline-font-metric').attr('aria-hidden', 'true').onMount(CaptureMetric({ handles: model.handles })),
        horizontal,
        (state.anchor !== null || offset > 0) && Button(h, { className: 'timeline-return-now' })
          .on('click', () => {
            model.handles.scroll?.focus({ preventScroll: true })
            update({ anchor: null, historyReport: undefined, scrollMs: 0, zoom })
          })
          .children(
            h.span.attr('aria-hidden', 'true').children('↑'),
            t(newReports ? 'returnNowNewReports' : 'returnNow'),
          ),
      ),
      available.length === 0 && h.div.class('timeline-empty').children(
        h.p.class('timeline-muted').attr('role', 'status').children(t('emptyReports')),
        latest !== undefined && Button(h, {})
          .on('click', () => {
            update({ level: latest.level, anchor: Math.max(latest.end, latest.start + 1), historyReport, scrollMs: 0, zoom: null })
            model.handles.scroll?.focus({ preventScroll: true })
          })
          .children(t('jumpToLastReport')),
      ),
    )
  },
})
