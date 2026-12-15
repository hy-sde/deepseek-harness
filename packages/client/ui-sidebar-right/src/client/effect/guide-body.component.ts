/**
 * Effect twin of {@link ../GuideBody.tsx | GuideBody}: a guide tab's chain
 * body, its shipped fallback content included.
 *
 * The React twin reads entries, pins, shortcuts, and the tab through the
 * injected faces and hook context; the twin receives the resolved facts as
 * props. The chain renderer stays React-owned until close-out: the twin
 * passes the same `renderChain` callback the React body passes to
 * `renderSlotChain`, with the shipped entries' DOM drawn by the twin itself.
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { compassGlyph, cubeGlyph, guideCss, guideMoreGlyph } from './shared.ts'

/** One guide entry's resolved faces (mirrors {@link ../tab-registry.ts | SidebarRightGuideBox}). */
export interface GuideBodyEffectEntry {
  readonly id: string
  readonly kind: string
  readonly title: () => string
  readonly description?: (() => string | undefined) | undefined
}

/** The guide body's resolved faces. */
export interface GuideBodyEffectProps {
  /** Visible entries in display order. */
  readonly entries: readonly GuideBodyEffectEntry[]
  /** Entry ids the user unpinned; unpinned entries drop out of the shipped list. */
  readonly unpinned: readonly string[]
  /** The user's pin mutation callback (id + target pin state, the contract's shape). */
  readonly setPinned: (id: string, pinned: boolean) => void
  /** Shortcut faces keyed by the entries' command ids. */
  readonly shortcuts: ReadonlyMap<string, { readonly aria: string | undefined; readonly keys: readonly string[] }>
  /** Opens one entry's tab. */
  readonly open: (kind: string) => void
  /** The `sidebar.right.tab.guide` chain slot's renderer. */
  readonly renderChain: (props: {
    readonly entries: readonly GuideBodyEffectEntry[]
    readonly onOpen: ((entryId: string) => void) | undefined
    readonly onPinnedChange: ((id: string, pinned: boolean) => void) | undefined
    readonly onDismiss: (() => void) | undefined
  }) => unknown
  /**
   * The `sidebar.right.tab.guide.entry` slot's renderer; when present it
   * replaces the twin-drawn cell for that entry, matching the React body's
   * `renderSlot` fallback layering.
   */
  readonly renderEntry: ((props: {
    readonly entryId: string
    readonly kind: string
    readonly title: string
    readonly description: string | undefined
  }) => unknown) | undefined
  readonly labels: { readonly more: string }
  /** The React `useTabInfo` hook context; kept for seat parity. */
  readonly hookContext: unknown
}

/** A shipped entry's cell: icon, title, optional description, and the shortcut face. */
const EntryCell = <M>(
  h: Html.H<M>,
  entry: GuideBodyEffectEntry,
  described: boolean,
  shortcut: { readonly aria: string | undefined; readonly keys: readonly string[] } | undefined,
  open: (kind: string) => void,
): unknown => {
  const description = described ? entry.description?.() : undefined
  // The glyph rides the capsule's height: 22 beside a bare title, 26 beside
  // two lines (the React EntryBox's sizing). The twin's entries ship no
  // glyph face, so the icon always carries the placeholder ink class.
  return h.div.class(guideCss.entryCell).children(
    h.button
      .attr('type', 'button')
      .class(guideCss.entry)
      .attr('data-sidebar-right-guide-entry', entry.kind)
      .attr('aria-keyshortcuts', shortcut?.aria ?? undefined)
      .on('click', () => { open(entry.kind) })
      .children(
        h.span.class(guideCss.entryIcon).children(
          cubeGlyph(h, description === undefined ? 22 : 26, guideCss.placeholderInk) as never,
        ),
        h.span.class(guideCss.entryText).children(
          h.span.class(guideCss.entryTitle).children(entry.title()),
          description === undefined ? undefined : h.span.class(guideCss.entryDescription).children(description),
        ),
        shortcut === undefined || shortcut.keys.length === 0 ? undefined : shortcutKeysView(h, shortcut.keys) as never,
      ),
  )
}

/** The shortcut face's keycaps (React renders ShortcutKeys; the twin draws the same span + kbd shape). */
const shortcutKeysView = <M>(h: Html.H<M>, keys: readonly string[]): unknown =>
  h.span.class(guideCss.shortcutKeys).children(
    ...keys.map(key => h.kbd.class(guideCss.shortcutKey).children(key)),
  )

/** The shipped guide fallback: hero compass, entry cells, and the more menu. */
const ShippedGuide = <M>(h: Html.H<M>, props: GuideBodyEffectProps): unknown => {
  const visibleEntries = props.entries.filter(
    entry => entry.kind === 'files' || !props.unpinned.includes(`${entry.kind}:${entry.id}`),
  )
  const described = visibleEntries.length <= 4
  const hasEntryActions = props.entries.length > 0
  return h.div.class(guideCss.guide).attr('data-sidebar-right-guide', '').children(
    h.span.class(guideCss.hero).attr('aria-hidden', 'true').children(compassGlyph(h, 56) as never),
    ...visibleEntries.map((entry) => {
      if (props.renderEntry === undefined) {
        return EntryCell(h, entry, described, props.shortcuts.get(`${entry.kind}:${entry.id}`), (kind) => { props.open(kind) })
      }
      return props.renderEntry({
        entryId: entry.id,
        kind: entry.kind,
        title: entry.title(),
        description: described ? entry.description?.() : undefined,
      })
    }) as never,
    hasEntryActions ? MoreMenu(h, props, visibleEntries) as never : undefined,
  )
}

/** The guide's overflow menu anchor and its shipped action list. */
const MoreMenu = <M>(h: Html.H<M>, props: GuideBodyEffectProps, visibleEntries: readonly GuideBodyEffectEntry[]): unknown => {
  const moreEntries = visibleEntries.filter(entry => entry.kind !== 'files')
  if (moreEntries.length === 0) return undefined
  const openEntry = (entryId: string): void => {
    const entry = moreEntries.find(candidate => `${candidate.kind}:${candidate.id}` === entryId)
    if (entry !== undefined) props.open(entry.kind)
  }
  return h.div.class(guideCss.moreAnchor).children(
    h.button
      .attr('type', 'button')
      .class(guideCss.entry)
      .attr('aria-label', props.labels.more)
      .attr('aria-haspopup', 'menu')
      .on('click', () => {
        props.renderChain({
          entries: moreEntries,
          onOpen: openEntry,
          // The store action owns the pin mutation; the menu rows see it in
          // the contract's (id, pinned) shape and the menu closes itself.
          onPinnedChange: (id, pinned) => { props.setPinned(id, pinned) },
          onDismiss: () => { },
        })
      })
      .children(
        h.span.class(guideCss.entryIcon).children(guideMoreGlyph(h) as never),
        h.span.class(guideCss.entryText).children(
          h.span.class(guideCss.entryTitle).children(props.labels.more),
        ),
      ),
  )
}

/** A guide tab's chain body. */
export const GuideBodyEffect = Html.component({
  name: 'GuideBodyEffect',
  props: Schema.Struct({
    entries: Schema.Unknown,
    unpinned: Schema.Unknown,
    setPinned: Schema.Unknown,
    shortcuts: Schema.Unknown,
    open: Schema.Unknown,
    renderChain: Schema.Unknown,
    renderEntry: Schema.Unknown,
    labels: Schema.Unknown,
    hookContext: Schema.Unknown,
  }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($, _message) => $.model,
  view: (h, _model) => {
    const props = h.props as GuideBodyEffectProps
    // Same box-free wrapper as the shipped body: the guide is the tab body's
    // flex child, so it measures the pane and scrolls inside it.
    return h.span.style({ display: 'contents' }).children(
      props.renderChain({
        entries: props.entries,
        onOpen: undefined,
        onPinnedChange: undefined,
        onDismiss: undefined,
      }) as never,
      ShippedGuide(h, props) as never,
    )
  },
})
