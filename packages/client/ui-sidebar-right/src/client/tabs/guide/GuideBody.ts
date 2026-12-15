/**
 * The guide tab's body: a chain host, and the guide it falls back to.
 *
 * The chain is the replacement seam: a product with its own idea of what an
 * empty sidebar should say registers into `sidebar.right.tab.guide` and takes
 * the whole body; with no entry, or every entry declining, the shipped guide
 * renders. The shipped guide is the owner's fallback rather than a chain entry,
 * so there is always exactly one body.
 */
import { Command, Component } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import {
  Menu, MenuPopup, ShortcutKeys, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ShortcutCatalogEntry } from '@deepseek-ai/dsh-client-shortcuts/client'
import type { InjectFace, PropsLocale, PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { SidebarRightGuideActionsOwnerProps, SidebarRightTabInfo } from '../../contract/slots.ts'
import type { SidebarRightGuideBox } from '../../tab-registry.ts'
import { CompassGlyph, CubeGlyph } from './GuideTitle.ts'
import { GuideMoreIcon } from './GuideMoreIcon.ts'
import { FIXED_GUIDE_KIND, guideEntryId } from './guide-pins.ts'
import css from './GuideBody.module.css'

/** What the guide body needs from its host beyond the framework shares. */
export interface GuideInjected {
  /** Registry and pin sources, plus the owner's pin mutation. */
  readonly sources: {
    readonly shortcuts: ObservableSnapshot<readonly ShortcutCatalogEntry[]>
    readonly guideEntries: ObservableSnapshot<readonly SidebarRightGuideBox[]>
    readonly entryPins: ObservableSnapshot<readonly string[]>
    readonly entryActions: ObservableSnapshot<boolean>
  }
  setPinned: (id: string, pinned: boolean) => void
}

/** The guide body's composed props. */
export type GuideBodyProps =
  PropsRuntime<'sidebar.right.pane.tab'>
  & PropsRenderSlots<'sidebar.right.tab.guide' | 'sidebar.right.tab.guide.entry' | 'sidebar.right.tab.guide.actions'>
  & InjectFace<GuideInjected> & PropsLocale<'sidebarRight'>

/** Entry count past which the guide drops the capsules' descriptions to stay light. */
const MAX_DESCRIBED_ENTRIES = 4

const shortcutsRead = atomRead('GuideBody.shortcuts', (value: readonly ShortcutCatalogEntry[]) => value)
const entriesRead = atomRead('GuideBody.entries', (value: readonly SidebarRightGuideBox[]) => value)
const pinsRead = atomRead('GuideBody.pins', (value: readonly string[]) => value)
const actionsRead = atomRead('GuideBody.actions', (value: boolean) => value)
const tabRead = atomRead('GuideBody.tab', (value: SidebarRightTabInfo | undefined) => value)

const GuideMessage = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal('OpenMore') }),
  Schema.Struct({ _tag: Schema.Literal('CloseMore') }),
  Schema.Struct({ _tag: Schema.Literal('SetPinned'), id: Schema.String, pinned: Schema.Boolean }),
])

/** Runs a void owner callback as a silent side-effect Command. */
const forwardVoid = (name: string, run: () => void) =>
  Command.make(name, { args: {} }, () => Effect.as(Effect.sync(run), Component.noop)).make({})

/** One entry capsule. */
function EntryBox<Msg>(h: Html.H<Msg>, options: {
  readonly entry: SidebarRightGuideBox
  readonly described: boolean
  readonly shortcut: ShortcutCatalogEntry | undefined
  readonly open: (kind: string) => void
}) {
  const { entry, described, shortcut, open } = options
  const description = described ? entry.description?.() : undefined
  const iconSize = description === undefined ? 22 : 26
  return h.button
    .attr('type', 'button')
    .class(css.entry)
    .attr('data-sidebar-right-guide-entry', entry.kind)
    .attr('aria-keyshortcuts', shortcut?.aria)
    .on('click', () => { open(entry.kind); return undefined })
    .children(
      h.span.class(css.entryIcon).children(entry.icon === undefined
        ? CubeGlyph(h, iconSize, css.placeholderInk)
        : entry.icon(h, { props: { size: iconSize } })),
      h.span.class(css.entryText).children(
        h.span.class(css.entryTitle).children(entry.title()),
        description === undefined ? null : h.span.class(css.entryDescription).children(description),
      ),
      shortcut !== undefined && shortcut.keys.length > 0 ? ShortcutKeys(h, { keys: shortcut.keys }) : null,
    )
}

/**
 * Render the guide tab's body.
 * @param h - the owning component's native HTML helper.
 * @param props - the tab's framework shares, chain child, and entry sources.
 * @returns the replacement chain, or the shipped guide.
 */
export const GuideBody = Html.component({
  name: 'GuideBody',
  props: componentProps<GuideBodyProps>(),
  model: Schema.Struct({ moreOpen: Schema.Boolean }),
  message: GuideMessage,
  reads: {
    shortcuts: { owner: shortcutsRead, select: (_model, props) => props.sources.shortcuts },
    entries: { owner: entriesRead, select: (_model, props) => props.sources.guideEntries },
    pins: { owner: pinsRead, select: (_model, props) => props.sources.entryPins },
    entryActions: { owner: actionsRead, select: (_model, props) => props.sources.entryActions },
    tabInfo: { owner: tabRead, select: (_model, props) => props.sources.tabInfo },
  },
}).make({
  init: () => ({ moreOpen: false }),
  update: ($, message) => {
    switch (message._tag) {
      case 'OpenMore': return { moreOpen: !$.model.moreOpen }
      case 'CloseMore': return { moreOpen: false }
      case 'SetPinned': {
        const setPinned = $.props.setPinned
        return $.run(forwardVoid('GuideBody.setPinned', () => { setPinned(message.id, message.pinned) }))
      }
    }
  },
  view: (h, model) => {
    const info = h.reads.tabInfo
    const entries = h.reads.entries
    const unpinned = h.reads.pins
    const shortcuts = h.reads.shortcuts
    const visibleEntries = entries.filter(entry => entry.kind === FIXED_GUIDE_KIND || !unpinned.includes(guideEntryId(entry)))
    const described = visibleEntries.length <= MAX_DESCRIBED_ENTRIES
    const moreOpen = model.moreOpen
    const openKind = (kind: string): void => { if (info !== undefined) { info.tab.actions.openTab(kind,
      { replaceTab: true }); info.tab.actions.close() } }
    const moreEntries = entries.filter(entry => entry.kind !== FIXED_GUIDE_KIND)
      .map(entry => ({ id: guideEntryId(entry), label: entry.title(), pinned: !unpinned.includes(guideEntryId(entry)) }))
    const openMenu = (): { _tag: 'OpenMore' } => ({ _tag: 'OpenMore' })
    const more = h.reads.entryActions && moreEntries.length > 0
      ? Menu(h, {
        key: 'guide-more',
        props: {
          open: moreOpen, portal: true, autoFocus: true, align: 'end', minWidthFromAnchor: true,
          anchor: () => document.querySelector<HTMLElement>('[data-guide-more]'),
          items: [],
        },
        onEmit: { RequestedClose: () => ({ _tag: 'CloseMore' as const }), Selected: () => ({ _tag: 'CloseMore' as const }), SearchChanged: () => undefined },
        view: parts => h.span.style({ display: 'contents' }).children(
          parts.trigger(h.button
            .attr('type', 'button').class(css.entry)
            .attr('aria-label', h.props.t('tab.guide.more')).attr('aria-haspopup', 'menu')
            .attr('aria-expanded', moreOpen ? 'true' : 'false')
            .attr('data-guide-more', '')
            .on('click', openMenu)
            .children(
              h.span.class(css.entryIcon).children(GuideMoreIcon(h)),
              h.span.class(css.entryText).children(h.span.class(css.entryTitle).children(h.props.t('tab.guide.more'))),
            )),
          MenuPopup(h, parts, {
            rows: h.props.renderSlot(h, 'sidebar.right.tab.guide.actions', {
              entries: moreEntries,
              onOpen: (id: string) => {
                const entry = entries.find(candidate => guideEntryId(candidate) === id)
                if (entry !== undefined) openKind(entry.kind)
              },
              onPinnedChange: (id: string, pinned: boolean) => { h.props.setPinned(id, pinned) },
              onDismiss: () => { document.querySelector<HTMLElement>('[data-guide-more]')?.click() },
            }),
          }),
        ),
      })
      : null
    const shipped = h.div.class(css.guide).attr('data-sidebar-right-guide', '').children(
      h.span.class(css.hero).attr('aria-hidden', 'true').children(CompassGlyph(h, 56)),
      visibleEntries.map((entry) => {
        const description = described ? entry.description?.() : undefined
        return h.div.key(JSON.stringify([entry.providerId, entry.id])).class(css.entryCell).children(
          h.props.renderSlot(h, 'sidebar.right.tab.guide.entry', {
            entryId: entry.id,
            kind: entry.kind,
            title: entry.title(),
            ...(description === undefined ? {} : { description }),
          }, {
            entryKey: entry.providerId,
            hookContext: info,
            fallback: EntryBox(h, {
              entry, described,
              shortcut: shortcuts.find(shortcut => shortcut.id === entry.commandId),
              open: openKind,
            }),
          } as never),
        )
      }),
      more,
    )
    // The shipped guide is the tab body's flex child, so it measures the pane
    // and scrolls inside it; this wrapper must add no box of its own.
    return h.span.style({ display: 'contents' }).children(
      h.props.renderSlotChain(h, 'sidebar.right.tab.guide', {}, { hookContext: info, fallback: shipped as never } as never),
    )
  },
})

export type { SidebarRightGuideActionsOwnerProps }
