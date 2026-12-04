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
import { compassGlyph, css, cubeGlyph, guideMoreGlyph } from './shared.ts'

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
  /** Entry ids unpinned by the user, most recent first. */
  readonly unpinned: readonly string[]
  /** The user's pin mutation callback. */
  readonly setPinned: (unpinned: readonly string[]) => void
  /** Shortcut faces keyed by the entries' command ids. */
  readonly shortcuts: ReadonlyMap<string, { readonly aria: string | undefined; readonly keys: readonly string[] }>
  /** Opens one entry's tab. */
  readonly open: (kind: string) => void
  /** The `sidebar.right.tab.guide` chain slot's renderer. */
  readonly renderChain: (props: {
    readonly entries: readonly GuideBodyEffectEntry[]
    readonly onOpen: ((entryId: string) => void) | undefined
    readonly onPinnedChange: ((unpinned: readonly string[]) => void) | undefined
    readonly onDismiss: (() => void) | undefined
  }) => unknown
  /** The `sidebar.right.tab.guide.entry` slot's renderer (React fallback content). */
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
  const icon = <N>(node: Html.H<N>): unknown =>
    entry.description === undefined ? guideMoreGlyph(node) : cubeGlyph(node, described ? 26 : 22)
  const description = described ? entry.description?.() : undefined
  return h.div.class(css.entryCell).children(
    h.button
      .attr('type', 'button')
      .class(css.entry)
      .attr('data-sidebar-right-guide-entry', entry.kind)
      .attr('aria-keyshortcuts', shortcut?.aria ?? undefined)
      .on('click', () => { open(entry.kind) })
      .children(
        h.span.class(css.entryIcon).children(
          icon(h) as never,
        ),
        h.span.class(css.entryText).children(
          h.span.class(css.entryTitle).children(entry.title()),
          description === undefined ? undefined : h.span.class(css.entryDescription).children(description),
        ),
        shortcut === undefined || shortcut.keys.length === 0 ? undefined : shortcutKeysView(h, shortcut.keys) as never,
      ),
  )
}

/** The shortcut face's key list (React renders ShortcutKeys; the twin draws the keys inline). */
const shortcutKeysView = <M>(h: Html.H<M>, keys: readonly string[]): unknown =>
  h.span.class(css.shortcutKeys).children(
    ...keys.map(key => h.kbd.class(css.shortcutKey).children(key)),
  )

/** The shipped guide fallback: hero compass, entry cells, and the more menu. */
const ShippedGuide = <M>(h: Html.H<M>, props: GuideBodyEffectProps): unknown => {
  const visibleEntries = [...props.entries].sort((left, right) => {
    const leftPinned = !props.unpinned.includes(`${left.kind}:${left.id}`)
    const rightPinned = !props.unpinned.includes(`${right.kind}:${right.id}`)
    if (leftPinned !== rightPinned) return leftPinned ? -1 : 1
    return 0
  })
  const described = visibleEntries.length <= 4
  const hasEntryActions = props.entries.length > 0
  return h.div.class(css.guide).attr('data-sidebar-right-guide', '').children(
    h.span.class(css.hero).attr('aria-hidden', 'true').children(compassGlyph(h, 56) as never),
    ...visibleEntries.map(entry => EntryCell(h, entry, described, props.shortcuts.get(`${entry.kind}:${entry.id}`), (kind) => { props.open(kind) }) as never),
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
  return h.div.class(css.moreAnchor).children(
    h.button
      .attr('type', 'button')
      .class(css.entry)
      .attr('aria-label', props.labels.more)
      .attr('aria-haspopup', 'menu')
      .on('click', () => {
        props.renderChain({
          entries: moreEntries,
          onOpen: openEntry,
          onPinnedChange: (pinned) => { props.setPinned(pinned) },
          onDismiss: undefined,
        })
      })
      .children(
        h.span.class(css.entryIcon).children(guideMoreGlyph(h) as never),
        h.span.class(css.entryText).children(
          h.span.class(css.entryTitle).children(props.labels.more),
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
    const props = h.props as unknown as GuideBodyEffectProps
    return h.span.children(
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
