import { propsFamily } from '@deepseek-ai/dsh-client-store'
/**
 * The review tab: one turn's changed files behind a file selector, with the
 * selected file's turn-start and turn-end comparison drawn unified or side by
 * side, wrapped or scrolling, and controls to open the file itself.
 */
import { Effect, Schema, Stream } from 'effect'
import { Component, Mount, UiAtom } from '@effect/ui'
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Atom } from 'effect/reactivity'
import { componentProps, IconChevronDownOutlineRegular, IconCompareSplitOutlineRegular, IconInspectOutlineRegular, IconNowrapFillRegular, IconWrapFillRegular, Menu, MenuPopup, PathLabel, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import { selectSessionDirectory } from '@deepseek-ai/dsh-api-session-controller/client/directories'
import type { HostObservable, InjectFace, PropsLocale, PropsRenderSlots, PropsRuntime, PropsStore, PropsRenderFactories } from '@deepseek-ai/dsh-client-ui-slots'
import { fileAddressFor, resolveWorkspacePath } from '@deepseek-ai/dsh-util-workspace-path'
import type { WorkspaceChangedFile } from '@deepseek-ai/dsh-workspace-changes/types'
import type { SidebarRightTabInfo } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { changedFileUrl, changesDiffUrl, changesSummaryUrl, parseChangesReviewAddress } from '../changes.ts'
import type { ChangesDiffStore } from './changes-diff.ts'
import type { ChangesSummaryState } from './changes-summary.ts'
import type { PresentedHost } from '../presented.ts'
import type { PresentedOpenController } from './present-open.ts'
import type { ChangesReviewParams } from './review-definition.ts'
import type { createReviewStore, ReviewState } from './review-store.ts'
import type { NS } from './locales.ts'
import { FileDiff } from './FileDiff.ts'
import diffCss from './FileDiff.module.css'
import css from './ReviewTab.module.css'

const GROUPED = new Intl.NumberFormat('en-US')

/** Summary and comparison reads, desktop metadata, and the native open supplied by the plugin. */
export interface ReviewInjected {
  sources: {
    changesDiff: HostObservable<ReturnType<ChangesDiffStore['state']['getSnapshot']>>
    presentedOpen: HostObservable<ReturnType<PresentedOpenController['state']['getSnapshot']>>
    presentedHost: HostObservable<PresentedHost | 'error' | null>
  }
  keyedSources: {
    changesSummary: (url: string) => HostObservable<ChangesSummaryState | undefined>
  }
  loadChangesSummary: (sessionId: SessionId, seq: number) => Promise<void>
  loadChangesDiff: (sessionId: SessionId, seq: number, index: number) => Promise<void>
  reloadPresentedHost: PresentedOpenController['loadHost']
  openChanged: PresentedOpenController['openChanged']
}

/** The body's composed props: the tab it draws, its store, its injected face, and its copy. */
export type ReviewTabProps = PropsRuntime<'sidebar.right.pane.tab'> & PropsRenderSlots<never> & PropsRenderFactories & PropsStore<ReturnType<typeof createReviewStore>>
  & InjectFace<ReviewInjected> & PropsLocale<typeof NS> & PropsRenderSlots<'deliverables.review.file.actions'>

/** The file index a navigation names, when it names one. */
function navigatedIndex(params: unknown): number | undefined {
  const index = (params as ChangesReviewParams | undefined)?.index
  return typeof index === 'number' && Number.isSafeInteger(index) && index >= 0 ? index : undefined
}

interface ReviewView {
  readonly info: SidebarRightTabInfo | undefined
  readonly coordinates: ReturnType<typeof parseChangesReviewAddress>
  readonly state: ReviewState['byTab'][keyof ReviewState['byTab']] | undefined
  readonly summary: ChangesSummaryState | undefined
  readonly files: readonly WorkspaceChangedFile[]
  readonly turnCwd: string | undefined
  readonly index: number
  readonly file: WorkspaceChangedFile | undefined
  readonly diff: ReturnType<ChangesDiffStore['state']['getSnapshot']>[string] | undefined
  readonly phase: ReturnType<PresentedOpenController['state']['getSnapshot']>[string] | undefined
  readonly host: PresentedHost | 'error' | null
  readonly cwd: string | undefined
  readonly split: boolean
  readonly wrap: boolean
  readonly native: boolean
  readonly summaryState: 'loading' | 'missing' | 'ready'
}

const ReviewRead = UiAtom.family(propsFamily((props: ReviewTabProps) => Atom.readable((get) => {
  const info = get(props.sources.tabInfo)
  if (info === undefined) {
    return {
      info, coordinates: undefined, state: undefined, summary: undefined, files: [], turnCwd: undefined,
      index: 0, file: undefined, diff: undefined, phase: undefined, host: null, cwd: undefined,
      split: false, wrap: false, native: false, summaryState: 'loading' as const,
    } satisfies ReviewView
  }
  const coordinates = parseChangesReviewAddress(info.tab.contentId)
  const state = get(props.store).byTab[info.tab.id]
  const summary = coordinates === undefined
    ? undefined
    : get(props.keyedSources.changesSummary(changesSummaryUrl(props.sessionId, coordinates.seq)))
  const files = typeof summary === 'object' ? summary.files : []
  const turnCwd = typeof summary === 'object' ? summary.cwd : undefined
  const index = state !== undefined && files[state.index] !== undefined ? state.index : 0
  const file = files[index]
  const host = get(props.sources.presentedHost)
  const phase = file === undefined
    ? undefined
    : get(props.sources.presentedOpen)[changedFileUrl(props.sessionId, coordinates?.seq ?? 0, index)]
  const diff = file === undefined || coordinates === undefined
    ? undefined
    : get(props.sources.changesDiff)[changesDiffUrl(props.sessionId, coordinates.seq, index)]
  const cwd = selectSessionDirectory(get(props.sources.sessions), props.sessionId)
  let summaryState: 'loading' | 'missing' | 'ready' = 'ready'
  if (summary === undefined || summary === 'loading') summaryState = 'loading'
  else if (summary === 'missing') summaryState = 'missing'
  return {
    info,
    coordinates,
    state,
    summary,
    files,
    turnCwd,
    index,
    file,
    diff,
    phase,
    host,
    cwd,
    split: state?.split === true,
    wrap: state?.wrap === true,
    native: host !== null && host !== 'error' && host.available && phase !== 'nativeUnavailable',
    summaryState,
  } satisfies ReviewView
})), { name: 'ui-deliverables/review' })

/** Added and deleted line counts in the card's colors. */
function Counts<Msg>(h: Html.H<Msg>, file: WorkspaceChangedFile, t: PropsLocale<typeof NS>['t']) {
  if (file.binary === true) return h.span.class(css.label).children(t('changes.binary'))
  if (file.oversized === true) return h.span.class(css.label).children(t('changes.oversized'))
  return [
    h.span.class(css.added).children(t('changes.added', { count: GROUPED.format(file.added) })),
    h.span.class(css.deleted).children(t('changes.deleted', { count: GROUPED.format(file.deleted) })),
  ]
}

/** Everything the tab's lifetime effects follow, captured from the read at render time. */
interface ReviewEffectsArgs {
  readonly tabId: SidebarRightTabInfo['tab']['id']
  readonly abortSignal: AbortSignal
  readonly revision: number
  readonly navigated: number | undefined
  readonly navigatedIndex: number
  readonly summaryPending: boolean
  readonly seq: number
  readonly diffPending: boolean
  readonly index: number
  readonly hostMissing: boolean
  readonly sessionId: SessionId
  readonly actions: ReviewTabProps['actions']
  readonly loadChangesSummary: ReviewInjected['loadChangesSummary']
  readonly loadChangesDiff: ReviewInjected['loadChangesDiff']
  readonly reloadPresentedHost: ReviewInjected['reloadPresentedHost']
}

/**
 * Seed each navigation once, forget the tab's state when it closes, and read
 * the summary, host metadata, and comparison the current file needs.
 */
const ReviewEffects = Mount.make('ReviewTab.effects', { args: { effects: componentProps<ReviewEffectsArgs>() } }, (_node, initial: { readonly effects: ReviewEffectsArgs }, changes: Stream.Stream<{ readonly effects: ReviewEffectsArgs }>) =>
  Effect.gen(function*() {
    const removers = new Map<string, () => void>()
    const apply = (effects: ReviewEffectsArgs): void => {
      for (const [id, remove] of removers) {
        if (id === effects.tabId) continue
        remove()
        removers.delete(id)
      }
      if (!removers.has(effects.tabId)) {
        const forget = (): void => { effects.actions.forget(effects.tabId) }
        effects.abortSignal.addEventListener('abort', forget, { once: true })
        removers.set(effects.tabId, () => { effects.abortSignal.removeEventListener('abort', forget) })
      }
      if (effects.navigated !== effects.revision) {
        effects.actions.navigated(effects.tabId, effects.revision, effects.navigatedIndex)
      }
      if (effects.summaryPending) void effects.loadChangesSummary(effects.sessionId, effects.seq)
      if (effects.hostMissing) void effects.reloadPresentedHost()
      if (effects.diffPending) void effects.loadChangesDiff(effects.sessionId, effects.seq, effects.index)
    }
    yield* Effect.addFinalizer(() => Effect.sync(() => {
      for (const remove of removers.values()) remove()
      removers.clear()
    }))
    apply(initial.effects)
    yield* Stream.runForEach(changes, next => Effect.sync(() => { apply(next.effects) }))
    return Component.noop
  }))

const ReviewTabMessage = Schema.Struct({
  _tag: Schema.Literals(['ToggleMenu', 'CloseMenu', 'Select', 'ToggleSplit', 'ToggleWrap']),
  id: Schema.optional(Schema.String),
})

/**
 * The review type's body, registered under `sidebar.right.pane.tab` as `changes-review`.
 * @returns the selected file's comparison behind the file selector, or the state that stands in for it.
 */
export const ReviewTab = Html.component({
  name: 'ReviewTab',
  props: componentProps<ReviewTabProps>(),
  model: Schema.Struct({ menuOpen: Schema.optional(Schema.Boolean) }),
  message: ReviewTabMessage,
  reads: { review: { owner: ReviewRead, select: (_model, props) => props } },
}).make({
  init: () => ({}),
  update: ($, message) => {
    const view = $.reads.review
    const info = view.info
    if (info === undefined) return $.model
    switch (message._tag) {
      case 'CloseMenu': return $.set({ menuOpen: false })
      case 'ToggleMenu': return $.evolve({ menuOpen: open => open !== true })
      case 'Select': {
        $.props.actions.selected(info.tab.id, Number(message.id))
        return $.set({ menuOpen: false })
      }
      case 'ToggleSplit': {
        $.props.actions.toggledSplit(info.tab.id)
        return $.model
      }
      case 'ToggleWrap': {
        $.props.actions.toggledWrap(info.tab.id)
        return $.model
      }
    }
  },
  view: (h, model) => {
    const view = h.reads.review
    const { info, coordinates } = view
    if (info === undefined) {
      return h.div.class(diffCss.root, css.root).attr('data-changes-review', '').attr('data-review-state', 'loading').children(
        h.p.class(diffCss.status).attr('role', 'status').children(h.props.t('diff.loading')),
      )
    }
    if (coordinates === undefined) throw new Error(`ui-deliverables: not a review address "${info.tab.contentId}"`)
    const { t, sessionId, renderSlot, openChanged } = h.props
    const { file, files, index, split, wrap, host, phase, diff, cwd, turnCwd, summaryState, native } = view
    const menuOpen = model.menuOpen === true
    const menu = file === undefined
      ? h.span.class(css.selectorLabel).children(t('review.title', { turn: String(coordinates.turn) }))
      : Menu(h, {
        props: {
          open: menuOpen,
          autoFocus: true,
          portal: true,
          align: 'start',
          dense: true,
          selectedId: String(index),
          items: files.map((entry, at) => ({ id: String(at), label: entry.display })),
        },
        onEmit: (events) => {
          if (events._tag === 'RequestedClose') return { _tag: 'CloseMenu' } as const
          if (events._tag === 'Selected') return { _tag: 'Select', id: events.id } as const
          return undefined
        },
        view: parts => h.span.style({ display: 'contents' }).children(
          parts.trigger(
            h.button
              .class(css.selectorButton)
              .attr('type', 'button')
              .attr('aria-haspopup', 'menu')
              .attr('aria-expanded', menuOpen ? 'true' : 'false')
              .attr('aria-label', t('review.selectFile'))
              .attr('title', file.display)
              .attr('data-review-file', file.path)
              .on('click', () => ({ _tag: 'ToggleMenu' }) as const)
              .children(
                PathLabel(h, { path: file.display }),
                IconChevronDownOutlineRegular(h, { props: { size: 12 } }),
              ),
          ),
          MenuPopup(h, parts, {
            label: (labelH, item) => {
              const entry = files[Number(item.id)]
              return entry === undefined
                ? labelH.span.children(item.label)
                : labelH.span.class(css.item).children(
                  labelH.span.class(css.itemPath).children(entry.display),
                  labelH.span.class(css.itemCounts).children(Counts(labelH, entry, t)),
                )
            },
          }),
        ),
      })
    const tool = (
      label: string,
      pressed: boolean,
      aria: string,
      data: string,
      icon: () => View.Content<typeof ReviewTabMessage.Type>,
      message: () => { readonly _tag: 'ToggleSplit' | 'ToggleWrap' },
    ) =>
      Tooltip(h, {
        key: data,
        props: { label, side: 'bottom', delayMs: 500 },
        view: tip => h.span.style({ display: 'contents' }).children(
          tip.trigger(h.button
            .class(css.tool)
            .attr('type', 'button')
            .attr('aria-pressed', pressed ? 'true' : 'false')
            .attr('aria-label', aria)
            .attr('data-review-tool', data)
            .on('click', message)
            .children(icon())),
          tip.open ? tip.popup(h.span) : null,
        ),
      })
    return h.div
      .class(diffCss.root, css.root)
      .attr('data-changes-review', '')
      .attr('data-review-state', summaryState)
      .onMount(ReviewEffects({
        effects: {
          tabId: info.tab.id,
          abortSignal: info.tab.signal,
          revision: info.tab.navigation.revision,
          navigated: view.state?.navigated,
          navigatedIndex: navigatedIndex(info.tab.navigation.params) ?? view.state?.index ?? 0,
          summaryPending: view.summary === undefined,
          seq: coordinates.seq,
          diffPending: file !== undefined && diff === undefined,
          index,
          hostMissing: host === null,
          sessionId,
          actions: h.props.actions,
          loadChangesSummary: h.props.loadChangesSummary,
          loadChangesDiff: h.props.loadChangesDiff,
          reloadPresentedHost: h.props.reloadPresentedHost,
        },
      }))
      .children(
        h.div.class(diffCss.header).children(
          menu,
          file === undefined ? undefined : h.span.class(css.counts).children(Counts(h, file, t)),
          h.span.class(css.tools).children(
            tool(t(split ? 'review.unified' : 'review.split'), split, t('review.splitAria'), 'split',
              () => IconCompareSplitOutlineRegular(h, { props: { className: css.compareIcon } }),
              () => ({ _tag: 'ToggleSplit' })),
            tool(t(wrap ? 'review.nowrap' : 'review.wrap'), wrap, t('review.wrapAria'), 'wrap',
              () => wrap ? IconNowrapFillRegular(h, {}) : IconWrapFillRegular(h, {}),
              () => ({ _tag: 'ToggleWrap' })),
            file === undefined
              ? undefined
              : Tooltip(h, {
                key: 'open-file',
                props: { label: t('review.openFile'), side: 'bottom', delayMs: 500 },
                view: tip => h.span.style({ display: 'contents' }).children(
                  tip.trigger(h.button
                    .class(css.tool)
                    .attr('type', 'button')
                    .attr('aria-label', t('review.openFileAria', { name: file.display }))
                    .attr('data-review-tool', 'open-file')
                    .on('click', () => {
                      info.tab.actions.openResource(fileAddressFor(sessionId, cwd, resolveWorkspacePath(turnCwd, file.path)))
                      return undefined
                    })).children(IconInspectOutlineRegular(h, {})),
                  tip.open ? tip.popup(h.span) : null,
                ),
              }),
            file === undefined
              ? undefined
              : renderSlot(h, 'deliverables.review.file.actions', {
                actionUrl: changedFileUrl(sessionId, coordinates.seq, index),
                available: native,
                pending: phase === 'opening' || phase === 'revealing',
                onAction: (action, application) => openChanged(sessionId, coordinates.seq, index, action, application),
              }),
          ),
        ),
        summaryState === 'loading' ? h.p.class(diffCss.status).attr('role', 'status').children(t('diff.loading')) : undefined,
        summaryState === 'missing' ? h.p.class(diffCss.status).children(t('diff.missing')) : undefined,
        file === undefined
          ? undefined
          : FileDiff(h, {
            props: {
              state: diff,
              split,
              wrap,
              t,
              retry: () => { void h.props.loadChangesDiff(sessionId, coordinates.seq, index) },
            },
          }),
      )
  },
})
