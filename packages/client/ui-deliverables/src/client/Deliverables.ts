/** The changed-files card, shown only while the Host serves the turn's summary, and explicitly declared files for a closing turn. */
import { Effect, Schema, Stream } from 'effect'
import { Component, Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Atom } from 'effect/reactivity'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { selectSessionDirectory } from '@deepseek-ai/dsh-api-session-controller/client/directories'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { TurnTailOwnerProps } from '@deepseek-ai/dsh-client-ui-chat/client'
import { Button, componentProps, IconChevronDownOutlineRegular, IconChevronUpOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import type { HostObservable, InjectFace, PropsLocale, PropsRenderSlots, PropsRuntime, PropsRenderFactories } from '@deepseek-ai/dsh-client-ui-slots'
import { changesSummaryUrl, type ChangesReviewCoordinates } from '../changes.ts'
import type { PresentedHost } from '../presented.ts'
import { presentedFileUrl } from '../presented.ts'
import type { PresentedOpenController } from './present-open.ts'
import type { ChangesDiffStore } from './changes-diff.ts'
import type { ChangesSummaryStore, ChangesSummaryState } from './changes-summary.ts'
import { ChangedFiles } from './ChangedFiles.ts'
import { changesForClosing, presentedForClosing, type ChangesTurnData, type PresentedPath } from './turn-deliverables.ts'
import { PresentedFileCard } from './PresentedFileCard.ts'
import type { NS } from './locales.ts'
import css from './Deliverables.module.css'

interface DeliverablesMatch { changes: ChangesTurnData | null; presented: readonly PresentedPath[] }

const COLLAPSED_PRESENTED_COUNT = 4
const ABSENT: Atom.Atom<ChangesSummaryState | undefined> = Atom.make(undefined)

/** Summary reads, native-open callbacks, and shared gesture status supplied by the plugin. */
export interface DeliverablesInjected {
  sources: {
    presentedOpen: HostObservable<ReturnType<PresentedOpenController['state']['getSnapshot']>>
    presentedHost: HostObservable<PresentedHost | 'error' | null>
    showCodeDiff: HostObservable<boolean>
  }
  keyedSources: {
    changesDiff: (url: string) => HostObservable<ReturnType<ChangesDiffStore['state']['getSnapshot']>[string] | undefined>
    changesSummary: (url: string) => HostObservable<ChangesSummaryState | undefined>
  }
  reloadPresentedHost: PresentedOpenController['loadHost']
  loadChangesDiff: ChangesDiffStore['load']
  loadChangesSummary: ChangesSummaryStore['load']
  openPresented: PresentedOpenController['open']
  openChanged: PresentedOpenController['openChanged']
  /** Open one turn's review in the right Sidebar on the file at an index. */
  openChangesReview: (coordinates: ChangesReviewCoordinates, index: number) => void
}

/**
 * Claim turns with a change announcement or declared files.
 * @param owner - closing turn.
 * @returns matched announcement and deliveries, or null for a turn with neither.
 */
export function selectDeliverables(owner: TurnTailOwnerProps): DeliverablesMatch | null {
  const changes = changesForClosing(owner)
  const presented = presentedForClosing(owner)
  return changes === null && presented.length === 0 ? null : { changes, presented }
}

const HostRead = atomRead('deliverables/presented-host', (host: PresentedHost | 'error' | null) => host)
const ShowCodeDiffRead = atomRead('deliverables/show-code-diff', (shown: boolean) => shown)

/** The summary and host reads a turn tail follows once its component is mounted. */
interface DeliverablesEffectsArgs {
  readonly sessionId: SessionId
  readonly changesSeq: number | null
  readonly summaryPending: boolean
  readonly hostMissing: boolean
  readonly loadChangesSummary: DeliverablesInjected['loadChangesSummary']
  readonly reloadPresentedHost: DeliverablesInjected['reloadPresentedHost']
}

/** Read the turn's summary and host metadata once the tail is drawn. */
const DeliverablesEffects = Mount.make('Deliverables.effects', { args: { effects: componentProps<DeliverablesEffectsArgs>() } }, (_node, initial, changes) =>
  Effect.gen(function*() {
    const apply = (effects: DeliverablesEffectsArgs): void => {
      if (effects.changesSeq !== null && effects.summaryPending) {
        void effects.loadChangesSummary(effects.sessionId, effects.changesSeq)
      }
      if (effects.hostMissing) void effects.reloadPresentedHost()
    }
    apply(initial.effects)
    yield* Stream.runForEach(changes, next => Effect.sync(() => { apply(next.effects) }))
    return Component.noop
  }))

/**
 * Contribute file deliveries alongside other completed-Turn artifacts.
 * @returns file rows, or null when the Turn declares none.
 */
export const DeliverablesTail = Html.component({
  name: 'DeliverablesTail',
  props: componentProps<
    PropsRuntime<'conversation.chat.turnTail'> & PropsRenderSlots<never> & PropsRenderFactories
    & PropsLocale<typeof NS>
    & InjectFace<DeliverablesInjected>
    & PropsRenderSlots<'deliverables.file.actions'>
  >(),
  model: Schema.Struct({ expanded: Schema.optional(Schema.Boolean) }),
  message: Schema.Struct({ _tag: Schema.Literal('ToggleExpanded') }),
  reads: {
    summary: {
      owner: atomRead('deliverables/summary', (summary: ChangesSummaryState | undefined) => summary),
      select: (_model, props) => {
        const changes = changesForClosing(props)
        return changes === null ? ABSENT : props.keyedSources.changesSummary(changesSummaryUrl(props.sessionId, changes.seq))
      },
    },
    host: { owner: HostRead, select: (_model, props) => props.sources.presentedHost },
    showCodeDiff: { owner: ShowCodeDiffRead, select: (_model, props) => props.sources.showCodeDiff },
    sessions: { owner: atomRead('deliverables/sessions', (state: SessionListState) => state), select: (_model, props) => props.sources.sessions },
    states: {
      owner: atomRead('deliverables/states', (states: ReturnType<PresentedOpenController['state']['getSnapshot']>) => states),
      select: (_model, props) => props.sources.presentedOpen,
    },
  },
}).make({
  init: () => ({}),
  update: $ => $.evolve({ expanded: current => current !== true }),
  view: (h, model) => {
    const matched = selectDeliverables(h.props)
    if (matched === null) return h.span.attr('hidden', '')
    const { sessionId, t, openFile, openPresented, openChangesReview, loadChangesDiff, renderSlot } = h.props
    const summary = h.reads.summary
    const host = h.reads.host
    const state = summary !== undefined && summary !== 'loading' && summary !== 'missing' && typeof summary === 'object' ? summary : undefined
    const changes = h.reads.showCodeDiff && matched.changes !== null && state !== undefined && state.files.length > 0
      ? { seq: matched.changes.seq, ...state }
      : null
    const cwd = selectSessionDirectory(h.reads.sessions, sessionId)
    const expanded = model.expanded === true
    const collapsible = matched.presented.length > COLLAPSED_PRESENTED_COUNT
    const toggleCount = { count: matched.presented.length }
    const toggleLabel = t(expanded ? 'presented.collapseAria' : 'presented.expandAria', toggleCount)
    const toggleText = t(expanded ? 'presented.collapse' : 'presented.all', toggleCount)
    const toggleIcon = expanded ? IconChevronUpOutlineRegular(h, {}) : IconChevronDownOutlineRegular(h, {})
    // The card appears only when something was presented for this turn.
    const presentedBlock = matched.presented.length > 0 ? matched.presented : undefined
    const afterChanges = changes !== null ? '' : undefined
    const singlePresented = matched.presented.length === 1 ? 'true' : undefined
    const cardHost = host === 'error' ? null : host
    const hostErrorNote = host === 'error'
      ? h.div.class(css.hostStatus).children(
        h.span.children(t('presented.hostError')),
        Button(h, { size: 'sm' }).on('click', () => { void h.props.reloadPresentedHost(); return undefined }).children(t('presented.retry')),
      )
      : undefined
    const hostUnavailableNote = host !== null && host !== 'error' && !host.available
      ? h.span.class(css.hostStatus).children(t('presented.unavailable'))
      : undefined
    const toggleButton = h.button
      .class(css.toggle)
      .attr('type', 'button')
      .attr('aria-expanded', expanded ? 'true' : 'false')
      .attr('aria-label', toggleLabel)
      .on('click', () => ({ _tag: 'ToggleExpanded' }) as const)
      .children(h.span.children(toggleText), toggleIcon)
    const collapsibleToggle = collapsible ? toggleButton : undefined
    const presented = collapsible && !expanded
      ? matched.presented.slice(0, COLLAPSED_PRESENTED_COUNT)
      : matched.presented
    const states = h.reads.states
    const effects = {
      sessionId,
      changesSeq: matched.changes === null ? null : matched.changes.seq,
      summaryPending: matched.changes !== null && summary === undefined,
      hostMissing: host === null,
      loadChangesSummary: h.props.loadChangesSummary,
      reloadPresentedHost: h.props.reloadPresentedHost,
    }
    return h.span.attr('style', 'display: contents').onMount(DeliverablesEffects({ effects })).children([
      changes !== null
        ? ChangedFiles(h, {
          props: {
            changes,
            sessionId,
            t,
            openReview: (index) => { openChangesReview({ sessionId, seq: changes.seq, turn: changes.turn }, index) },
            diffOf: url => h.props.keyedSources.changesDiff(url),
            loadChangesDiff,
          },
        })
        : undefined,
      presentedBlock !== undefined
        ? h.div.class(css.root).attr('data-after-changes', afterChanges).children(
          hostErrorNote,
          hostUnavailableNote,
          h.div
            .class(css.presented)
            .attr('data-presented-files-row', '')
            .attr('data-single', singlePresented)
            .children(presented.map((file) => {
              const url = presentedFileUrl(sessionId, file.seq, file.index)
              const phase = states[url]
              return h.div.key(`${String(file.seq)}:${String(file.index)}`).attr('style', 'display: contents').children(PresentedFileCard(h, {
                file,
                cwd,
                phase,
                host: cardHost,
                t,
                onPreview: () => { openFile(file.path) },
                menuTarget: { kind: 'file', value: { sessionId, path: file.path } },
                contextMenuPart: h.props.contextMenuPart,
                actions: renderSlot(h, 'deliverables.file.actions', {
                  actionUrl: url,
                  available: host !== null && host !== 'error' && host.available,
                  pending: phase === 'opening' || phase === 'revealing',
                  onAction: (action, application) => openPresented(sessionId, file.seq, file.index, action, application),
                }),
              }))
            })),
          collapsibleToggle,
        )
        : undefined,
    ])
  },
})
