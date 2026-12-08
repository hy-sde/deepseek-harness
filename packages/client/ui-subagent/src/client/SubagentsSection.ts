/** Session panel section listing the current Session's subagents. */
import { Schema } from 'effect'
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { UiAtom } from '@effect/ui'
import { Atom } from 'effect/reactivity'
import { atomRead, propsFamily } from '@deepseek-ai/dsh-client-store'
import type { SessionListState, SessionSummary } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionStatusSnapshot } from '@deepseek-ai/dsh-client-ui-session-status/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { componentProps, HoverCardGroup } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRenderFactories, PropsRuntime, PropsStore, PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots'
import type { PanelDetailsProps } from '@deepseek-ai/dsh-client-ui-session-panel/client'
import type { NS } from './locales.ts'
import {
  CatalogTree, deriveCatalogs, levelPreparer, progressOf,
  type Catalogs, type SubagentCatalogInjected, type SubagentCatalogSnapshot,
} from './SubagentCatalog.ts'
import type { createSubagentsSectionStore } from './subagents-store.ts'
import css from './SubagentCatalog.module.css'

/** Full props of the subagents section. */
export type SubagentsSectionProps =
  PropsRuntime<'conversation.session.panel.section'> & PropsRenderSlots<never> & PropsRenderFactories

  & PropsStore<ReturnType<typeof createSubagentsSectionStore>>
  & { readonly openChild: SubagentCatalogInjected['openChild']
    readonly openChildAside: SubagentCatalogInjected['openChildAside']
    readonly refreshProjection: SubagentCatalogInjected['refreshProjection']
    readonly prepareCatalog: SubagentCatalogInjected['prepareCatalog'] }
  & PropsLocale<typeof NS>

/** Rows the list shows before its fold control holds the rest back. */
const FOLD_LIMIT = 5
const NO_ENTRIES: SubagentCatalogSnapshot['entries'] = []

/** Full props of the section's progress title control. */
export type SubagentsProgressProps =
  PropsRuntime<'conversation.session.panel.section.actions'> & PropsRenderSlots<never> & PropsRenderFactories & PropsLocale<typeof NS>

/** Full props of the running dot on the Session panel toggle. */
export type SubagentsRunningIndicatorProps =
  PropsRuntime<'conversation.session.panel.indicator'> & PropsRenderSlots<never> & PropsRenderFactories & PropsLocale<typeof NS>

/**
 * Order the section's rows: running subagents first, the most recently started
 * first, then the others, the most recently active first.
 * @param entries - the Session's direct subagents in catalog order.
 * @param summaries - Session list rows by id.
 * @returns the entries in display order.
 */
function sectionOrder(
  entries: SubagentCatalogSnapshot['entries'],
  summaries: Readonly<Record<SessionId, SessionSummary>>,
): SubagentCatalogSnapshot['entries'] {
  return entries
    .map((entry) => {
      const summary = summaries[entry.id]
      const running = entry.activity === 'running'
      const at = running
        ? summary?.projectionValues?.subagentTiming?.active?.since ?? entry.createdAt
        : Math.max(summary?.updatedAt ?? 0, entry.createdAt)
      return { entry, running, at }
    })
    .sort((left, right) => Number(right.running) - Number(left.running) || right.at - left.at)
    .map(row => row.entry)
}

interface SectionFacts {
  readonly catalogs: Catalogs
  readonly summaries: SessionListState['byId']
}

const FactsRead = UiAtom.family(propsFamily((props: {
  sources: { sessions: Atom.Atom<SessionListState>; sessionStatus: Atom.Atom<SessionStatusSnapshot> }
}) =>
  Atom.readable((get) => {
    const list = get(props.sources.sessions)
    const statuses = get(props.sources.sessionStatus)
    return { catalogs: deriveCatalogs(list.projectionsBySession, list.byId, statuses), summaries: list.byId } satisfies SectionFacts
  })), { name: 'ui-subagent/facts' })

const UnfoldedRead = atomRead('ui-subagent/unfolded', (state: { unfolded: boolean }) => state.unfolded)

/**
 * Render the Session's subagent tree, running subagents first and then the
 * most recently active ones.
 * @returns the section body, or nothing with nothing to show.
 */
export const SubagentsSection = Html.component({
  name: 'SubagentsSection',
  props: componentProps<SubagentsSectionProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: {
    facts: { owner: FactsRead, select: (_model, props) => props },
    unfolded: { owner: UnfoldedRead, select: (_model, props) => props.store },
  },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { sessionId, actions, renderFactorySlot, openChild, openChildAside, prepareCatalog, t } = h.props
    const { catalogs, summaries } = h.reads.facts
    const unfolded = h.reads.unfolded
    const catalog = catalogs[sessionId]
    const prepareLevel = levelPreparer(prepareCatalog)
    const ordered = catalog === undefined ? NO_ENTRIES : sectionOrder(catalog.entries, summaries)
    if (catalog === undefined || (catalog.state !== 'error' && ordered.length === 0)) {
      return h.el('span').attr('style', 'display: contents')
    }
    // Folding holds back two rows or more, since the fold control takes a row itself.
    const foldable = ordered.length > FOLD_LIMIT + 1
    const shown: SubagentCatalogSnapshot = {
      ...catalog,
      entries: foldable && !unfolded ? ordered.slice(0, FOLD_LIMIT) : ordered,
    }
    const label = unfolded ? t('list.less') : t('list.more', { count: ordered.length - FOLD_LIMIT })
    const panelDetails = (details: PanelDetailsProps): View.Content<never> =>
      renderFactorySlot(h, 'conversation.session.panel.details', details)
    return h.div.class(css.sectionBody).attr('data-subagents-section', '').children(
      HoverCardGroup(h, {
        props: {},
        view: group => group.root(h.div.style({ display: 'contents' })).children(
          CatalogTree(h, {
            props: {
              rootSessionId: sessionId,
              catalog: shown,
              catalogs,
              summaries,
              openChild,
              openChildAside,
              prepareLevel,
              onOpened: h.props.dismissOverlay,
              panelDetails,
              t,
            },
          }),
        ),
      }),
      foldable
        ? renderFactorySlot(h, 'conversation.session.panel.fold', {
          expanded: unfolded,
          label,
          name: t('list.foldName', { label }),
          onToggle: () => { actions.unfoldedSet(!unfolded) },
        })
        : undefined,
    )
  },
})

/**
 * Render the direct subagents' progress beside the section title.
 * @returns the progress phrase, or nothing without subagents.
 */
export const SubagentsProgress = Html.component({
  name: 'SubagentsProgress',
  props: componentProps<SubagentsProgressProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { facts: { owner: FactsRead, select: (_model, props) => props } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const catalog = h.reads.facts.catalogs[h.props.sessionId]
    const progress = catalog === undefined ? '' : progressOf(catalog, h.reads.facts.summaries, h.props.t)
    if (progress === '') return h.el('span').attr('style', 'display: contents')
    return h.span.class(css.sectionProgress).children(progress)
  },
})

/**
 * Show on the panel toggle that direct subagents run while the panel does not
 * show them.
 * @returns the dot with its name for assistive technology, or nothing with nothing to report.
 */
export const SubagentsRunningIndicator = Html.component({
  name: 'SubagentsRunningIndicator',
  props: componentProps<SubagentsRunningIndicatorProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { facts: { owner: FactsRead, select: (_model, props) => props } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const running = h.reads.facts.catalogs[h.props.sessionId]?.entries
      .filter(entry => entry.mode !== 'external' && entry.activity === 'running').length ?? 0
    if (h.props.panelShown || running === 0) return h.el('span').attr('style', 'display: contents')
    return h.span.class(css.runningIndicator).attr('data-subagents-running', '').children(
      h.span.class(css.visuallyHidden).children(h.props.t('indicator.running', { count: running })),
    )
  },
})
