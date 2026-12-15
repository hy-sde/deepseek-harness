/** Strict per-session header/body content inserted into the resident conversation layout. */
import { Component, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import {
  Button, IconEllipsisOutlineRegular, Tooltip, componentProps, Menu, MenuPopup,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { SessionListState, SessionSnapshot, SessionSummary } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import type {
  ConversationSessionHeaderSlotProps, ConversationSessionSlotProps, ConversationViewActionsOwnerProps,
} from '../contract/slots.ts'
import { conversationPhase, type ConversationSnapshot } from '../contract/snapshot.ts'
import type { ViewTab } from '../contract/views.ts'
import { resolveActiveView } from '../view-selection.ts'
import { FIXED_VIEW_ID } from '../view-pins.ts'
import type { ConversationStoreState } from '../contract/views.ts'
import type { DraftInput, DraftSnapshot } from '../contract/draft-editor.ts'
import css from './ConversationRoot.module.css'
import { ownerContent } from '../owner-content.ts'

/** Full props composed from the strict session body contract. */
export type ConversationSessionProps = ConversationSessionSlotProps

/** Full props composed from the strict session header contract. */
export type ConversationSessionHeaderProps = ConversationSessionHeaderSlotProps

/** Persistence binding retained across the Session body's lifetime. */
const BindDraftPersistence = Mount.make('ConversationSession.PersistDraft', {
  args: {
    input: componentProps<{
      readonly bind: (write: (draft: DraftSnapshot) => void) => () => void
      readonly persist: () => void
      readonly setDraft: (draft: DraftInput) => void
    }>(),
  },
}, (_node, initial) => Effect.gen(function*() {
  const unbind = initial.input.bind(initial.input.setDraft)
  yield* Effect.addFinalizer(() => Effect.sync(unbind))
  yield* Effect.sync(() => { initial.input.persist() })
  return Component.noop
}))

const SessionRead = atomRead('ConversationSession.session', (session: SessionSnapshot) => session)
const ConversationRead = atomRead('ConversationSession.conversation', (snapshot: ConversationSnapshot) => snapshot)
const TabsRead = atomRead('ConversationSession.tabs', (tabs: readonly ViewTab[]) => tabs)
const InspectCallRead = atomRead('ConversationSession.inspectCall', (inspect: ((callId: string) => void) | undefined) => inspect)
const ViewSelectionRead = atomRead('ConversationSession.view', (state: ConversationStoreState) => state)
const ViewRequestRead = atomRead('ConversationSession.viewRequest', (state: ConversationStoreState) => state.viewRequest)

/** The strict Session body: the selected View inside the resident scrollport. */
export const DefaultConversationViews = Html.component({
  name: 'DefaultConversationViews',
  props: componentProps<ConversationSessionSlotProps>(),
  model: Schema.Void,
  message: Schema.Never,
  reads: {
    session: { owner: SessionRead, select: (_model, props) => props.sources.session },
    conversation: { owner: ConversationRead, select: (_model, props) => props.sources.conversation },
    tabs: { owner: TabsRead, select: (_model, props) => props.sources.conversationViews },
    inspectCall: { owner: InspectCallRead, select: (_model, props) => props.sources.inspectCall },
    selection: { owner: ViewSelectionRead, select: (_model, props) => props.store },
    viewRequest: { owner: ViewRequestRead, select: (_model, props) => props.store },
  },
}).make({
  init: () => undefined,
  update: $ => $.model,
  view: (h) => {
    const props = h.props
    const active = resolveActiveView(h.reads.tabs, h.reads.selection.view)
    const blank = h.reads.session.blank && conversationPhase(h.reads.session, h.reads.conversation) === 'blank'
    const viewId = props.view ?? active?.id
    const viewArea = (() => {
      if (blank) return null
      const view = viewId === undefined
        ? null
        : props.renderSlot(h, 'conversation.view', {
          inspectCall: h.reads.inspectCall,
          viewRequest: h.reads.viewRequest,
          openView: props.openView,
          completeViewRequest: props.actions.completeViewRequest,
        }, { only: viewId })
      return h.div.class(css.viewArea).children(view)
    })()
    return h.span.style({ display: 'contents' })
      .onMount(BindDraftPersistence({
        input: {
          bind: props.bindDraftPersistence,
          persist: props.inputActions.persistDraft,
          setDraft: props.actions.setDraft,
        },
      }))
      .children(viewArea)
  },
})

/** The strict session body component. */
export const ConversationSession = Html.component({
  name: 'ConversationSession',
  props: componentProps<ConversationSessionSlotProps>(),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: $ => $.model,
  view: h => DefaultConversationViews(h, { props: h.props }),
})

type ViewsMoreMenuProps =
  Omit<ConversationViewActionsOwnerProps, 'onDismiss'>
  & Pick<ConversationSessionHeaderSlotProps, 'renderSlot'>
  & { readonly label: string; readonly current: boolean; readonly open: boolean }

/** Approximate 13px text advance: full-width glyphs take one em, other glyphs about half. */
const WIDE_GLYPH = /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]/u
const WIDE_GLYPH_WIDTH = 13
const NARROW_GLYPH_WIDTH = 7
/** Mirrors the `.tabLabel` max-width in `ConversationRoot.module.css`. */
const TAB_LABEL_MAX_WIDTH = 88

/** Estimate whether a View tab label exceeds its 88px cell. */
function labelNeedsTooltip(label: string): boolean {
  let width = 0
  for (const glyph of label) width += WIDE_GLYPH.test(glyph) ? WIDE_GLYPH_WIDTH : NARROW_GLYPH_WIDTH
  return width > TAB_LABEL_MAX_WIDTH
}

/** One View tab label; its full-name tooltip is offered only when the text is expected to overflow. */
function ViewTabLabel<Msg>(h: Html.H<Msg>, label: string, key: string) {
  return Tooltip(h, {
    key,
    props: { label, portal: true, disabled: !labelNeedsTooltip(label) },
    view: tip => h.span.style({ display: 'contents' }).children(
      tip.trigger(h.span.class(css.tabLabel).children(label)),
      tip.open ? tip.popup(h.span) : null,
    ),
  })
}

interface Breadcrumb {
  readonly id: SessionId
  readonly displayTitle: string
  readonly subagent: boolean
}

function deriveAncestry(list: SessionListState, id: SessionId): readonly Breadcrumb[] {
  const chain: Breadcrumb[] = []
  const seen = new Set<SessionId>()
  let cursor: SessionId | undefined = id
  while (cursor !== undefined) {
    if (seen.has(cursor)) break
    seen.add(cursor)
    const summary: SessionSummary | undefined = list.byId[cursor]
    if (summary === undefined) break
    chain.unshift({
      id: summary.id,
      displayTitle: summary.displayTitle,
      subagent: summary.origin === 'subagent',
    })
    if (summary.origin !== 'subagent') break
    cursor = summary.parentId
  }
  return chain
}

/** Crumb title used when no lineage renderer replaces it. */
const LineageFallback = Html.component({
  name: 'LineageFallback',
  props: componentProps<{
    readonly id: SessionId
    readonly displayTitle: string
    readonly current: boolean
    readonly open: (id: SessionId) => void
  }>(),
  model: Schema.Void,
  message: Schema.Struct({ _tag: Schema.Literal('Open') }),
}).make({
  init: () => undefined,
  update: ($, message) => {
    if (message._tag === 'Open') $.props.open($.props.id)
    return $.model
  },
  view: h => h.props.current
    ? h.span.class(css.crumb, css.crumbCurrent).children(h.props.displayTitle)
    : h.button.class(css.crumb).attr('type', 'button').on('click', { _tag: 'Open' }).children(h.props.displayTitle),
})

const HeaderSessionList = atomRead('ConversationSessionHeader.sessions', (list: SessionListState) => list)
const HeaderSession = atomRead('ConversationSessionHeader.session', (session: SessionSnapshot) => session)
const HeaderTabs = atomRead('ConversationSessionHeader.tabs', (tabs: readonly ViewTab[]) => tabs)
const HeaderPins = atomRead('ConversationSessionHeader.pins', (pins: readonly string[]) => pins)
const HeaderEntryActions = atomRead('ConversationSessionHeader.entryActions', (present: boolean) => present)
const HeaderViewSelection = atomRead('ConversationSessionHeader.view', (state: ConversationStoreState) => state)

/** Header messages: tab limit updates and the More menu's lifetime. */
const HeaderMessage = UiSchema.TaggedEnum({
  Limit: { value: Schema.Number }, ToggleMenu: {}, CloseMenu: {}, SelectTab: { id: Schema.String },
})

const ObserveTabRow = Mount.makeStream('ConversationSessionHeader.TabLimit', {},
  (node: HTMLElement) => Stream.callback<typeof HeaderMessage.Type>(queue => Effect.gen(function*() {
    const update = (width: number): void => {
      Queue.offerUnsafe(queue, HeaderMessage.Limit({ value: Math.max(1, Math.floor((width - 48) / 120)) }))
    }
    if (typeof ResizeObserver === 'undefined') return
    // The row has padding but no border or scrollbar; the delivered border-box
    // width, rounded like clientWidth, preserves the tab thresholds.
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        for (const size of entry.borderBoxSize) update(Math.round(size.inlineSize))
      }
    })
    observer.observe(node, { box: 'border-box' })
    yield* Effect.addFinalizer(() => Effect.sync(() => { observer.disconnect() }))
  })))

/**
 * Renders Session header chrome above the resident conversation scrollport.
 */
export const ConversationSessionHeader = Html.component({
  name: 'ConversationSessionHeader',
  props: componentProps<ConversationSessionHeaderSlotProps>(),
  model: Schema.Struct({ visibleViewLimit: Schema.Number, menuOpen: Schema.Boolean }),
  message: HeaderMessage,
  reads: {
    sessions: { owner: HeaderSessionList, select: (_model, props) => props.sources.sessions },
    session: { owner: HeaderSession, select: (_model, props) => props.sources.session },
    tabs: { owner: HeaderTabs, select: (_model, props) => props.sources.conversationViews },
    unpinned: { owner: HeaderPins, select: (_model, props) => props.sources.entryPins },
    hasEntryActions: { owner: HeaderEntryActions, select: (_model, props) => props.sources.entryActions },
    selection: { owner: HeaderViewSelection, select: (_model, props) => props.store },
  },
}).make({
  // Until the row reports its width every preferred View stays visible; that
  // is already correct when they fit, and a narrow row folds them after the
  // first delivery instead of showing only Chat.
  init: () => ({ visibleViewLimit: Number.POSITIVE_INFINITY, menuOpen: false }),
  update: ($, message) => {
    switch (message._tag) {
      case 'Limit': return $.evolve({ visibleViewLimit: message.value })
      case 'ToggleMenu': return $.evolve({ menuOpen: !$.model.menuOpen })
      case 'CloseMenu': return $.evolve({ menuOpen: false })
      case 'SelectTab': $.props.selectView(message.id); return $.model
    }
  },
  view: (h, model) => {
    const props = h.props
    const { t, sessionId, hideChrome } = props
    const tabs = h.reads.tabs
    const active = resolveActiveView(tabs, h.reads.selection.view)
    const ancestry = deriveAncestry(h.reads.sessions, sessionId)
    const unpinned = h.reads.unpinned
    const hasEntryActions = h.reads.hasEntryActions
    const showTabs = !hideChrome && tabs.length > 1
    const preferred = [
      ...tabs.filter(tab => tab.id === FIXED_VIEW_ID),
      ...tabs.filter(tab => tab.id !== FIXED_VIEW_ID && !unpinned.includes(tab.id)),
    ]
    const visibleTabs = hasEntryActions ? preferred.slice(0, model.visibleViewLimit) : preferred
    const visibleIds = new Set(visibleTabs.map(tab => tab.id))
    const moreTabs = tabs.filter(tab => !visibleIds.has(tab.id))
    const currentInMore = moreTabs.some(tab => tab.id === active?.id)
    const tabsRow = (() => {
      if (!showTabs) return null
      const tabsView = h.div.class(css.viewTabs).attr('role', 'tablist').attr('data-conversation-tabs', '')
      const tabsContent = tabsView.children(visibleTabs.map(viewTab => h.button.key(viewTab.id)
        .class(css.tab, viewTab.id === active?.id && css.tabActive)
        .attr('type', 'button').attr('role', 'tab')
        .attr('aria-selected', viewTab.id === active?.id ? 'true' : 'false')
        .on('click', HeaderMessage.SelectTab({ id: viewTab.id }))
        .children(ViewTabLabel(h, viewTab.label, viewTab.id))))
      const moreMenu = hasEntryActions
        ? ViewsMoreMenu(h, {
          label: t('session.moreViews'),
          current: currentInMore,
          open: model.menuOpen,
          entries: moreTabs.map(viewTab => ({
            id: viewTab.id, label: viewTab.label,
            pinned: !unpinned.includes(viewTab.id), active: viewTab.id === active?.id,
          })),
          onOpen: props.selectView,
          onPinnedChange: (id, pinned) => { props.setPinned(id, pinned) },
          renderSlot: props.renderSlot,
          onToggle: () => HeaderMessage.ToggleMenu(),
          onClose: () => HeaderMessage.CloseMenu(),
        })
        : null
      const tabsRowElement = h.div.class(css.tabs)
      return (hasEntryActions ? tabsRowElement.onMount(ObserveTabRow({})) : tabsRowElement).children(tabsContent, moreMenu)
    })()
    const chrome = (() => {
      if (hideChrome) return null
      return [
        h.div.class(css.titleCluster).children(
          h.nav.class(css.crumbs).attr('aria-label', t('session.hierarchy')).children(
            ...ancestry.map((summary, index) => {
              const last = index === ancestry.length - 1
              // The current crumb has no navigation, so it is plain text rather
              // than a disabled button (darwin desktop drag-row geometry).
              const title = LineageFallback(h, { key: summary.id, props: {
                id: summary.id, displayTitle: summary.displayTitle, current: last, open: props.open,
              } })
              const lineage = last || summary.subagent
              const lineageOwner = {
                lineageSessionId: summary.id,
                displayTitle: summary.displayTitle,
                ...last ? {} : { openTitle: () => { props.open(summary.id) } },
              }
              const crumb = h.span.class(css.crumbSeg)
              const segment = props.contextMenuPart?.({
                kind: 'session', value: { sessionId: summary.id, displayTitle: summary.displayTitle },
              })(crumb) ?? crumb
              let crumbContent
              if (lineage) {
                if (summary.subagent) {
                  crumbContent = props.renderSlot(h, 'conversation.session.header.lineage', lineageOwner, { fallback: ownerContent(title) })
                } else {
                  crumbContent = [title, props.renderSlot(h, 'conversation.session.header.lineage', lineageOwner)]
                }
              } else {
                crumbContent = title
              }
              return segment.key(summary.id).children(
                index > 0 ? h.span.class(css.crumbSep).children('/') : null,
                crumbContent,
              )
            }),
            ancestry.length === 0 ? h.span.class(css.crumbCurrent).children(sessionId) : null,
          ),
          h.div.class(css.headerActions).children(
            props.renderSlot(h, 'conversation.session.header.actions', {}),
          ),
        ),
        h.div.class(css.headerUtilities).children(
          props.renderSlot(h, 'conversation.session.header.utilities', {}),
          props.renderFactorySlot(h, 'contextMenu.button', {
            target: { kind: 'sessionHeader', value: { sessionId } },
            label: t('header.more'), className: css.headerMenuButton, size: 'sm',
          }),
        ),
      ]
    })()
    return h.div.children(
      h.div.class(css.titleRow).children(
        chrome,
        h.div.class(css.headerCorner).attr('data-conversation-header-corner', '').children(
          props.renderSlot(h, 'conversation.session.header.corner', {}),
        ),
      ),
      tabsRow,
    )
  },
})

/** The View tab row's More launcher; its menu rows come from the views-actions slot. */
function ViewsMoreMenu<Msg>(h: Html.H<Msg>, props: ViewsMoreMenuProps & {
  readonly onToggle: () => Msg
  readonly onClose: () => Msg
}) {
  return Menu(h, {
    props: { open: props.open, items: [], align: 'end', portal: true },
    onEmit: {
      Selected: () => props.onClose(),
      RequestedClose: () => props.onClose(),
      SearchChanged: () => undefined,
    },
    view: (menu) => {
      const anchor = Button(h, { size: 'sm', className: [css.viewsMore, props.current && css.viewsMoreActive].filter(Boolean).join(' ') })
        .attr('aria-label', props.label)
        .attr('aria-haspopup', 'menu')
        .attr('aria-expanded', props.open ? 'true' : 'false')
        .on('click', () => props.onToggle())
        .children(IconEllipsisOutlineRegular(h, { props: { size: 13 } }))
      return h.span.style({ display: 'contents' }).children(
        Tooltip(h, {
          props: { label: props.label, portal: true },
          view: tip => h.span.style({ display: 'contents' }).children(
            tip.trigger(menu.trigger(anchor)),
            tip.open ? tip.popup(h.span) : null,
          ),
        }),
        MenuPopup(h, menu, {
          rows: props.renderSlot(h, 'conversation.session.header.views.actions', {
            entries: props.entries,
            onOpen: props.onOpen,
            onPinnedChange: props.onPinnedChange,
            onDismiss: () => { props.onClose() },
          }),
        }),
      )
    },
  })
}
