/**
 * A controlled file tree Component Factory over flat entries. The caller owns
 * the data, which directories are expanded, each directory's listing state, and
 * what a click does; the tree derives each entry's level from its path, adds the
 * directories the paths imply, orders every drawn level, and draws the rows and
 * their icons.
 */
import { Component, Mount } from '@effect/ui'
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { FactoryComponentPropsOf, SlotComponent } from '@deepseek-ai/dsh-client-ui-slots'
import { FileTypeIcon, classifyFileType, IconFolderCloseRegular, IconFolderOpenRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import type {} from './locales.ts'
import { matchRanges } from './search-tree.ts'
import css from './FileTree.module.css'

/** What a row is: a directory toggles, a file opens, and anything else is listed without either. */
export type TreeEntryKind = 'file' | 'directory' | 'other'

/** The standard facts the tree reads about an entry; every field is optional. */
export interface TreeEntryMeta {
  /** What the entry is. Without it, an entry with other entries below its path is a directory, and any other is a file. */
  readonly kind?: TreeEntryKind
  /** The row is drawn subdued; the entry and those below it are still listed. */
  readonly hidden?: boolean
  /** Size in bytes; absent means unknown. The tree does not draw it. */
  readonly size?: number
}

/** One tree entry. */
export interface TreeEntry {
  /** The entry's key; only `/` separates levels. */
  readonly path: string
  /** The name drawn on the row. */
  readonly name: string
  /** The standard facts the tree reads. */
  readonly meta?: TreeEntryMeta
}

/** What the caller knows about one directory's listing besides its entries; every field is optional. */
export interface TreeDirectoryState {
  readonly loading?: true
  readonly failure?: string
  readonly truncated?: true
  readonly omitted?: 'hidden' | 'unmatched'
}

/** A decorator over a row's real button: adds the caller's menu gesture without a wrapper. */
export type RowTrigger = <Msg, Scope, E, Node, Tag extends string>(
  builder: Html.Element<Msg, Scope, E, Node, Tag>,
) => Html.Element<Msg, Scope, E, Node, Tag>

/** The `sidebar.files.tree` Factory's input: data and callbacks only. */
export interface FileTreeInput {
  readonly root: string
  readonly entries: readonly TreeEntry[]
  readonly expanded: readonly string[]
  readonly directories?: Readonly<Record<string, TreeDirectoryState>> | undefined
  readonly highlight?: string | undefined
  readonly current?: string | undefined
  readonly currentRef?: ((row: HTMLElement | null) => void) | undefined
  readonly onToggle: (entry: TreeEntry, expanded: boolean) => void
  readonly onOpen: (entry: TreeEntry) => void
  readonly canOpen?: ((entry: TreeEntry) => boolean) | undefined
  /** Menu gesture decorator for a directory row or an openable file row's button. */
  readonly rowTrigger?: ((entry: TreeEntry, kind: 'file' | 'directory') => RowTrigger) | undefined
}

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface SlotFactoryMap {
    /** A controlled file tree over caller-supplied entries; the caller decides what a click does. */
    'sidebar.files.tree': {
      scope: 'root'
      props: FileTreeInput
      locale: 'sidebarFiles'
      slots: {
        /** Independent content beside each row's main action. */
        accessory: { scope: 'root'; props: { readonly entry: TreeEntry } }
      }
    }
  }
}

/** One entry with the kind the tree resolved for it. */
interface TreeNode {
  readonly entry: TreeEntry
  readonly kind: TreeEntryKind
}

/** Natural, case-insensitive name order, so `file2` precedes `file10`. */
const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/** The key of the level an entry is listed in. */
function parentOf(path: string, root: string): string {
  const slash = path.lastIndexOf('/')
  return slash < 0 ? root : path.slice(0, slash)
}

/** Group entries under their parent keys, adding the directories their paths imply. */
function levelsOf(entries: readonly TreeEntry[], root: string): ReadonlyMap<string, readonly TreeNode[]> {
  const byPath = new Map<string, TreeEntry>()
  for (const entry of entries) if (entry.path !== root && !byPath.has(entry.path)) byPath.set(entry.path, entry)
  for (const entry of entries) {
    if (entry.path === root) continue
    for (let parent = parentOf(entry.path, root); parent !== root && parent !== '' && !byPath.has(parent); parent = parentOf(parent, root)) {
      byPath.set(parent, { path: parent, name: parent.slice(parent.lastIndexOf('/') + 1), meta: { kind: 'directory' } })
    }
  }
  const groups = new Map<string, TreeEntry[]>()
  for (const entry of byPath.values()) {
    const parent = parentOf(entry.path, root)
    const group = groups.get(parent)
    if (group === undefined) groups.set(parent, [entry])
    else group.push(entry)
  }
  const levels = new Map<string, readonly TreeNode[]>()
  for (const [parent, group] of groups) {
    levels.set(parent, group.map(entry => ({ entry, kind: entry.meta?.kind ?? (groups.has(entry.path) ? 'directory' : 'file') })))
  }
  return levels
}

/** One level's display order: directories first, then everything else, each by name. */
function orderOf(level: readonly TreeNode[]): readonly number[] {
  return level.map((node, index) => ({ node, index })).sort(({ node: left }, { node: right }) => {
    const group = Number(right.kind === 'directory') - Number(left.kind === 'directory')
    return group !== 0 ? group : byName.compare(left.entry.name, right.entry.name)
  }).map(({ index }) => index)
}

/** What every level shares. */
interface TreeContext<Msg> {
  readonly h: Html.H<Msg>
  readonly levels: ReadonlyMap<string, readonly TreeNode[]>
  readonly expanded: ReadonlySet<string>
  readonly input: FileTreeInput
  readonly t: FactoryComponentPropsOf<'sidebar.files.tree'>['t']
  readonly factorySlot: FactoryComponentPropsOf<'sidebar.files.tree'>['factorySlot']
}

/** Keep the current row's reference bound while it draws, and clear it when the row goes. */
const CurrentRow = Mount.make('FilesTreeCurrentRow', { args: { ref: componentProps<(row: HTMLElement | null) => void>() } },
  (node: HTMLElement, initial: { readonly ref: (row: HTMLElement | null) => void }) => Effect.acquireRelease(
    Effect.sync(() => {
      initial.ref(node)
      return Component.noop
    }),
    () => Effect.sync(() => { initial.ref(null) }),
  ))

/** One entry's name, with the occurrences of the text to highlight marked. */
function Name<Msg>(h: Html.H<Msg>, name: string, highlight: string | undefined): View.Content<Msg> {
  const ranges = highlight === undefined ? [] : matchRanges(name, highlight)
  if (ranges.length === 0) return h.span.class(css.name).children(h.text(name))
  const parts: View.Content<Msg>[] = []
  let at = 0
  for (const [start, end] of ranges) {
    if (start > at) parts.push(h.text(name.slice(at, start)))
    parts.push(h.mark.key(String(start)).class(css.match).children(name.slice(start, end)))
    at = end
  }
  if (at < name.length) parts.push(h.text(name.slice(at)))
  return h.span.class(css.name).children(...parts)
}

/**
 * One row's local accessory. Each row renders its own instance, because a
 * local slot hands every occurrence the same child key: two accessories in one
 * view would share a path, and the renderer refuses that.
 */
const RowAccessory = Html.component({
  name: 'FilesTreeRowAccessory',
  props: componentProps<{ readonly entry: TreeEntry; readonly factorySlot: FactoryComponentPropsOf<'sidebar.files.tree'>['factorySlot'] }>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => h.div.class(css.accessory).children(h.props.factorySlot(h, 'accessory', EmptyAccessory as never, { entry: h.props.entry })),
})

/** One entry's row, and its children when it is an expanded directory. */
function Entry<Msg>(node: TreeNode, tree: TreeContext<Msg>): View.Content<Msg> {
  const { h, input, factorySlot } = tree
  const { entry, kind } = node
  const hidden = entry.meta?.hidden === true
  const label = Name(h, entry.name, input.highlight)
  const accessory = RowAccessory(h, { key: entry.path, props: { entry, factorySlot } as never })
  if (kind === 'directory') {
    const expanded = tree.expanded.has(entry.path)
    const button = h.button
      .attr('type', 'button')
      .class(css.action, hidden && css.hidden)
      .attr('aria-expanded', expanded ? 'true' : 'false')
      .on('click', () => { input.onToggle(entry, !expanded); return undefined })
      .children(
        expanded
          ? IconFolderOpenRegular(h, { key: `${entry.path}:icon`, props: { className: css.icon } })
          : IconFolderCloseRegular(h, { key: `${entry.path}:icon`, props: { className: css.icon } }),
        label,
      )
    // The menu trigger takes the row's one mount, so the button keeps its own.
    const row = h.div.class(css.row)
    const triggered = input.rowTrigger?.(entry, 'directory')?.(row) ?? row
    return h.li.class(css.item).attr('data-files-entry', 'directory').attr('data-files-path', entry.path).children(
      triggered.children(button as never, accessory as never),
      expanded ? h.ul.class(css.level).children(Level(h, entry.path, tree)) : null,
    )
  }
  if (kind === 'file' && input.canOpen?.(entry) !== false) {
    const current = entry.path === input.current
    const plain = h.button
      .attr('type', 'button')
      .class(css.action, hidden && css.hidden)
      .attr('aria-current', current ? 'true' : undefined)
      .on('click', () => { input.onOpen(entry); return undefined })
      .children(
        FileTypeIcon(h, { key: `${entry.path}:icon`, props: { kind: classifyFileType(entry.name), size: 16, className: css.fileIcon } }),
        label,
      )
    // The current row's mount adds a tracked row, which widens the element's scope.
    const button = current && input.currentRef !== undefined ? plain.onMount(CurrentRow({ ref: input.currentRef })) : plain
    const row = h.div.class(css.row, current && css.current)
    const triggered = input.rowTrigger?.(entry, 'file')?.(row) ?? row
    return h.li.class(css.item).attr('data-files-entry', 'file').attr('data-files-path', entry.path).children(
      triggered.children(button as never, accessory as never),
    )
  }
  const file = kind === 'file'
  return h.li.class(css.item).attr('data-files-entry', kind).attr('data-files-path', entry.path).children(
    h.div.class(css.row, css.inactive).children(
      h.span.class(css.action, hidden && css.hidden, css.other).attr('aria-disabled', 'true')
        .attr('title', tree.t(file ? 'entry.noViewer' : 'entry.other'))
        .children(file
          ? FileTypeIcon(h, { key: `${entry.path}:icon`, props: { kind: classifyFileType(entry.name), size: 16, className: css.fileIcon } })
          : null,
        label),
      accessory,
    ),
  )
}

/** No entries, shared so that an empty level orders nothing. */
const NO_ENTRIES: readonly never[] = []

/** One directory's rows: a loading line until it is listed, then its entries and notes. */
function Level<Msg>(h: Html.H<Msg>, path: string, tree: TreeContext<Msg>): View.Content<Msg> {
  const { t, input } = tree
  const state = input.directories?.[path]
  const level = tree.levels.get(path) ?? NO_ENTRIES
  if (state?.loading === true) return h.li.class(css.note).attr('data-files-row', 'loading').children(t('loading'))
  const emptyNote = (() => {
    if (!(level.length === 0 && state?.failure === undefined && state?.omitted !== 'unmatched')) return null
    if (state?.omitted === 'hidden') return h.li.class(css.note).attr('data-files-row', 'hidden-only').children(t('emptyHidden'))
    return h.li.class(css.note).attr('data-files-row', 'empty').children(t('empty'))
  })()
  return h.span.style({ display: 'contents' }).children(
    state?.failure !== undefined ? h.li.class(css.note).attr('data-files-row', 'failed').children(state.failure) : null,
    emptyNote,
    ...orderOf(level).map(index => level[index]).filter(node => node !== undefined).map(node => Entry(node, tree)),
    state?.truncated === true ? h.li.class(css.note).attr('data-files-row', 'truncated').children(t('truncated')) : null,
  )
}

/** The tree's empty accessory fallback: zero-length content, which leaves the wrapper empty and CSS-hidden. */
const EmptyAccessory: SlotComponent<{ readonly entry: TreeEntry }> = Html.component({
  name: 'FilesTreeEmptyAccessory',
  props: componentProps<{ readonly entry: TreeEntry }>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({ init: () => null, update: $ => $.model, view: h => h.text('') })

/** The file tree. */
export const FileTree = Html.component({
  name: 'FilesTree',
  props: componentProps<FactoryComponentPropsOf<'sidebar.files.tree'>>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const input = h.props
    const levels = levelsOf(input.entries, input.root)
    const expanded = new Set(input.expanded)
    const tree: TreeContext<never> = { h, levels, expanded, input, t: input.t, factorySlot: input.factorySlot }
    return h.ul.class(css.level).children(Level(h, input.root, tree))
  },
})
