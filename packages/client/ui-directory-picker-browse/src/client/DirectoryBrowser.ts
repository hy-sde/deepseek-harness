/**
 * The in-app workspace-directory browser (figma Harness 813-23126 family): a
 * 680×500 dialog (clamped to short/narrow viewports — the Miller row scrolls
 * sideways, the columns scroll down) whose header carries the title, the selection-path
 * breadcrumb, and a click-to-edit path zone; below it a Miller view — one
 * full-width level until a row is selected, then two columns splitting the
 * row evenly (256px floor; level | selected folder's children) around a
 * hairline divider. Navigations land selection-anchored and quiet: the
 * previous view keeps rendering while a crumb jump or a submitted path is
 * scanned, then target and parent legs land as one two-pane frame (a slow
 * parent leg falls back to landing the target alone and upgrading in
 * place), so stepping back keeps two panes away from the display root and
 * navigation never flashes an intermediate frame. Selecting in the
 * right column shifts the view one level deeper. "New folder" opens a nested
 * create dialog targeting the selected folder (or the level itself) and
 * selects the created folder. Open adopts the selected folder, falling back
 * to the listed level. Pure consumer of the injected browse calls — the
 * owning flow decides what "Open" means and owns the workspace-creation
 * error surface. Hidden entries are host-flagged and hidden by default; the
 * footer's fixed-label "Show hidden files" toggle (aria-pressed, check when
 * on) reveals them (client-side only). The path editor announces itself with
 * a pencil glyph and a bar-wide hover-lit outline, opens seeded with a
 * trailing separator, and keeps the panes under the draft: the final segment
 * prefix-filters the LAST pane while that pane's level is the one the draft's
 * directory part names (a dot-led prefix also reveals the hidden entries it
 * names, and a prefix nobody matches releases the filter), while any other
 * directory part is scanned after a short debounce and lands like any other
 * navigation — selection-anchored and two-pane away from the display root,
 * both legs waited out so one keystroke moves the view once. The pane arity
 * holds throughout: the last pane is the level the path names and the one
 * beside it is its parent, so typing deeper descends and erasing segments
 * walks back up, moving the Miller view without leaving the editor. Panes the
 * draft walked to stay put when the editor closes (cancellation included):
 * the crumbs name where the walk ended, and Open's fallback target follows
 * them.
 */
import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import {
  Button, ButtonIcon, IconCheckOutlineRegular, IconChevronRightOutlineRegular, IconEditOutlineRegular,
  IconFolderCloseRegular, IconFolderOpenRegular, IconPlusOutlineRegular, Modal, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { DirectoryEntry, DirectoryListing } from '@deepseek-ai/dsh-api-remotes/client'
import type { Translate } from '@deepseek-ai/dsh-client-locale/client'
import {
  DRAFT_PREVIEW_DEBOUNCE_MS, PARENT_LEG_WAIT_MS, SLOW_SCAN_DELAY_MS, displayCrumbs, failureText,
  readDraft, separatorOf, visibleEntries,
} from './browser-logic.ts'
import type { ScannedDirectory } from './browser-logic.ts'
import css from './DirectoryBrowser.module.css'

/** Owner-supplied browser props: browse calls, pick semantics, and copy. */
export interface DirectoryBrowserProps {
  /** Dialog visibility (owner-local; closed unmounts nothing but resets on reopen). */
  open: boolean
  /**
   * List one directory level (absent path = the Host home directory); the
   * signal aborts a superseded scan on the wire. A rejection may carry
   * `{ rpcError: { message: string } }`; the dialog prefers that Host
   * business message over the ordinary Error text.
   */
  listDirectory: (path?: string, signal?: AbortSignal) => Promise<DirectoryListing>
  /**
   * Create one child directory under an existing parent. A rejection may
   * carry `{ rpcError: { message: string } }`; the dialog prefers that Host
   * business message over the ordinary Error text.
   */
  createDirectory: (path: string, name: string) => Promise<string>
  /** The operator confirmed a directory (the selection, else the listed level). */
  onOpen: (path: string) => void
  /** Close without picking (mask, Escape, Cancel). */
  onClose: () => void
  /** The owner's confirm is in flight: Open disables, the view freezes. */
  busy: boolean
  /** Localized copy. */
  t: Translate
}

/** One listing leg the dialog asked the Host for. */
interface ScanRequest {
  readonly seq: number
  readonly path: string | undefined
  readonly mode: 'land' | 'select' | 'level'
  readonly closeEditor: boolean
  readonly announce: boolean
}

/** One navigation landing while its target and parent legs settle. */
interface LandingState {
  readonly seq: number
  readonly target: DirectoryListing
  readonly closeEditor: boolean
  readonly announce: boolean
  landed: boolean
}

/** Per-instance machinery that is not rendered: invalidations and the last draft scan. */
interface BrowserRuntime {
  openGeneration: number
  scanned: ScannedDirectory | null
  previewSuspended: boolean
}

/** Dialog state plus the per-instance runtime. */
interface BrowserModel {
  parent: DirectoryListing | null
  selected: DirectoryEntry | null
  child: DirectoryListing | null
  loading: boolean
  slowScan: boolean
  scanWindow: number
  error: string | null
  pathDraft: string | null
  showHidden: boolean
  folderDraft: string | null
  creatingFolder: boolean
  createError: string | null
  seq: number
  scan: ScanRequest | null
  parentScan: { seq: number; path: string } | null
  landing: LandingState | null
  createSelection: { name: string; path: string } | null
  focus: { target: 'path' | 'pick' | 'zone' | null; token: number }
  runtime: BrowserRuntime
}

const Message = UiSchema.TaggedEnum({
  Opened: {},
  Closed: {},
  Pick: { entry: componentProps<DirectoryEntry>() },
  Advance: { entry: componentProps<DirectoryEntry>() },
  TargetLanded: { seq: Schema.Number, listing: componentProps<DirectoryListing>() },
  TargetFailed: { seq: Schema.Number, text: Schema.String },
  ParentLanded: { seq: Schema.Number, listing: componentProps<DirectoryListing>() },
  ParentFailed: { seq: Schema.Number },
  ParentWaitElapsed: { seq: Schema.Number },
  SlowScan: {},
  DraftRest: { draft: Schema.String },
  PathDraft: { value: Schema.String },
  OpenEditor: {},
  SubmitPath: {},
  CancelPath: { fromInput: Schema.Boolean },
  PickCrumb: { path: Schema.String },
  ToggleHidden: {},
  OpenCreate: {},
  CloseCreate: {},
  FolderDraft: { value: Schema.String },
  ConfirmCreate: {},
  CreateSucceeded: { generation: Schema.Number, path: Schema.String, targetPath: Schema.String, name: Schema.String },
  CreateFailed: { generation: Schema.Number, text: Schema.String },
})

type BrowserMessage = typeof Message.Type

/** Newer intent wins: bump the sequence so every in-flight leg's settlement is stale. */
function supersede(model: BrowserModel): BrowserModel {
  return { ...model, seq: model.seq + 1, scan: null, parentScan: null, landing: null, slowScan: false }
}

/** Restart the silence window for one fresh listing leg. */
function freshScanWindow(model: BrowserModel): Pick<BrowserModel, 'slowScan' | 'scanWindow'> {
  return { slowScan: false, scanWindow: model.scanWindow + 1 }
}

/** Start one landing: the target scan, and (once it arrives) its parent leg. */
function startLanding(
  model: BrowserModel,
  path: string | undefined,
  closeEditor: boolean,
  announce: boolean,
): BrowserModel {
  const seq = model.seq + 1
  return {
    ...model,
    ...freshScanWindow(model),
    seq,
    scan: { seq, path, mode: 'land', closeEditor, announce },
    parentScan: null,
    landing: null,
    loading: true,
    ...(announce ? { error: null } : {}),
  }
}

/** Start the child preview of one picked row. */
function startSelect(model: BrowserModel, entry: DirectoryEntry, closeEditor: boolean): BrowserModel {
  const seq = model.seq + 1
  const token = model.focus.token + 1
  return {
    ...model,
    ...freshScanWindow(model),
    seq,
    selected: entry,
    child: null,
    scan: { seq, path: entry.path, mode: 'select', closeEditor: false, announce: true },
    parentScan: null,
    landing: null,
    loading: true,
    error: null,
    ...(closeEditor
      ? { pathDraft: null, focus: { target: 'pick' as const, token } }
      : {}),
  }
}

/** The single-pane commit: the target alone, with its late parent leg still able to upgrade. */
function landSingle(model: BrowserModel): BrowserModel {
  const landing = model.landing
  if (landing === null || landing.landed) return model
  const token = model.focus.token + 1
  return {
    ...model,
    parent: landing.target,
    selected: null,
    child: null,
    loading: false,
    slowScan: false,
    scan: null,
    landing: { ...landing, landed: true },
    ...(landing.closeEditor
      ? { pathDraft: null, focus: { target: 'zone' as const, token } }
      : { error: null, focus: { target: 'path' as const, token } }),
  }
}

/** The one two-pane commit: level | selected target. */
function landBoth(model: BrowserModel, parentLevel: DirectoryListing, match: DirectoryEntry): BrowserModel {
  const landing = model.landing
  /* v8 ignore next -- narrowing guard: only a live landing commits a parent leg. */
  if (landing === null) return model
  const token = model.focus.token + 1
  const base: BrowserModel = {
    ...model,
    parent: parentLevel,
    selected: match,
    child: landing.target,
    loading: false,
    slowScan: false,
    scan: null,
    parentScan: null,
    landing: { ...landing, landed: true },
  }
  if (landing.landed) return base
  return {
    ...base,
    ...(landing.closeEditor
      ? { pathDraft: null, focus: { target: 'zone' as const, token } }
      : { error: null, focus: { target: 'path' as const, token } }),
  }
}

/** Scan one level under an abort finalizer; a superseded leg stops the wire request. */
function scanLeg(
  path: string | undefined,
  listDirectory: DirectoryBrowserProps['listDirectory'],
  onResult: (result: { ok: true; listing: DirectoryListing } | { ok: false; text: string }) => BrowserMessage,
): Stream.Stream<BrowserMessage> {
  return Stream.fromEffect(Effect.sync(() => new AbortController())).pipe(
    Stream.flatMap(controller => Stream.fromEffect(
      Effect.match(
        Effect.tryPromise({ try: () => listDirectory(path, controller.signal), catch: error => error }),
        {
          onFailure: (reason): BrowserMessage => onResult({ ok: false, text: failureText(reason) }),
          onSuccess: (listing): BrowserMessage => onResult({ ok: true, listing }),
        },
      ).pipe(Effect.ensuring(Effect.sync(() => { controller.abort() }))),
    )),
  )
}

/** Create the named folder under the current target. */
const CreateFolder = Command.make('DirectoryBrowser.create', {
  args: Schema.Struct({
    generation: Schema.Number,
    targetPath: Schema.String,
    name: Schema.String,
    createDirectory: Schema.declare<(path: string, name: string) => Promise<string>>(
      (value): value is (path: string, name: string) => Promise<string> => typeof value === 'function',
    ),
  }),
}, ({ generation, targetPath, name, createDirectory }) => Effect.match(
  Effect.tryPromise({ try: () => createDirectory(targetPath, name), catch: error => error }),
  {
    onFailure: (error): BrowserMessage => Message.CreateFailed({ generation, text: failureText(error) }),
    onSuccess: (path): BrowserMessage => Message.CreateSucceeded({ generation, path, targetPath, name }),
  },
))

/** Open the path editor; a pending listing must not close it under the operator. */
const FocusOnce = Mount.make('DirectoryBrowser.focusOnce', {}, (node: HTMLInputElement) =>
  Effect.sync(() => { node.focus({ preventScroll: true }) }).pipe(Effect.as(Component.noop)))

/** Card-scope editor keys, the focus-out cancel, and the focus parking each editor exit or walk asks for. */
const CardKeys = Mount.makeStream('DirectoryBrowser.cardKeys', {
  args: {
    editing: Schema.Boolean,
    token: Schema.Number,
    target: Schema.NullOr(Schema.Literals(['path', 'pick', 'zone'])),
  },
}, (node: HTMLElement, initial, changes) => Stream.callback<BrowserMessage>(queue => Effect.scoped(Effect.gen(function*() {
  let current = initial
  const keydown = (event: KeyboardEvent): void => {
    if (!current.editing || event.key !== 'Escape') return
    event.preventDefault()
    const active = node.ownerDocument.activeElement
    Queue.offerUnsafe(queue, Message.CancelPath({
      fromInput: active instanceof HTMLInputElement && active.hasAttribute('data-browser-path'),
    }))
  }
  // Focus leaving THIS dialog card while editing cancels like Escape. Guarded
  // non-cancel paths: window/tab focus loss; a focus move that stays inside
  // the card (Tab onto the filtered rows or the footer toggle); and the
  // editor's own opening, where the pressed edit zone is replaced by the input
  // and the browser reports that hand-off as focus falling to nowhere.
  const focusout = (event: FocusEvent): void => {
    if (event.target instanceof Element && event.target.hasAttribute('data-browser-edit-zone')) return
    if (!current.editing) return
    if (event.relatedTarget instanceof Node && node.contains(event.relatedTarget)) return
    if (!node.ownerDocument.hasFocus()) return
    Queue.offerUnsafe(queue, Message.CancelPath({ fromInput: false }))
  }
  node.addEventListener('keydown', keydown, true)
  node.addEventListener('focusout', focusout)
  yield* Effect.addFinalizer(() => Effect.sync(() => {
    node.removeEventListener('keydown', keydown, true)
    node.removeEventListener('focusout', focusout)
  }))
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    const requested = next.token !== current.token
    current = next
    if (!requested || next.target === null) return
    const document = node.ownerDocument
    if (next.target === 'path') {
      if (document.activeElement === document.body) node.querySelector<HTMLInputElement>('[data-browser-path]')?.focus()
    } else if (next.target === 'pick') {
      node.querySelector<HTMLElement>('button[aria-current="true"]')?.focus()
    } else if (!next.editing && document.activeElement === document.body) {
      node.querySelector<HTMLElement>('[data-browser-edit-zone]')?.focus()
    }
  }))
  yield* Effect.never
}))))

/** Pin the walk's current level into view whenever the crumb tail changes. */
const ScrollCrumbTail = Mount.make('DirectoryBrowser.crumbScroll', {
  args: { tail: Schema.NullOr(Schema.String) },
}, (node: HTMLElement, initial, changes) => Effect.scoped(Effect.gen(function*() {
  let current = initial.tail
  node.scrollLeft = node.scrollWidth
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    const changed = next.tail !== current
    current = next.tail
    if (changed) node.scrollLeft = node.scrollWidth
  }))
  return Component.noop
})))

/** Desktop Miller row: pin the child pane into view whenever a preview lands. */
const ScrollChildPane = Mount.make('DirectoryBrowser.childScroll', {
  args: { path: Schema.NullOr(Schema.String) },
}, (node: HTMLElement, initial, changes) => Effect.scoped(Effect.gen(function*() {
  let current = initial.path
  if (current !== null) node.scrollLeft = node.scrollWidth
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    const landed = next.path !== null && next.path !== current
    current = next.path
    if (landed) node.scrollLeft = node.scrollWidth
  }))
  return Component.noop
})))

/** One column of folder rows (the Miller view renders one or two of these). */
function LevelColumn<Msg>(h: Html.H<Msg>, options: {
  entries: readonly DirectoryEntry[]
  selectedPath: string | null
  busy: boolean
  showHidden: boolean
  filterPrefix: string | null
  pathEditing: boolean
  onPick: (entry: DirectoryEntry) => Msg | undefined
}): View.Content<Msg> {
  const visible = visibleEntries(options.entries, options.selectedPath, options.showHidden, options.filterPrefix)
  return h.div.class(css.column).attr('role', 'list').children(
    visible.map((entry) => {
      const selected = entry.path === options.selectedPath
      return (
        // The wrapper carries the list semantics; the row keeps its NATIVE
        // button role so assistive technology exposes an actionable control.
        h.span.key(entry.path).attr('role', 'listitem').class(css.rowSeat).children(
          h.button.attr('type', 'button')
            .attr('aria-current', selected ? 'true' : undefined)
            .class(css.row, selected && css.rowSelected)
            .prop('disabled', options.busy)
            // While the path editor is open, keep focus in it: a focus steal
            // on mousedown would blur the editor and drop this click.
            .on('mousedown', () => undefined, { preventDefault: options.pathEditing })
            .on('click', () => options.onPick(entry))
            .children(
              selected
                ? IconFolderOpenRegular(h, { key: entry.path, props: { size: 16, className: css.rowIconSelected } })
                : IconFolderCloseRegular(h, { key: entry.path, props: { size: 16, className: css.rowIcon } }),
              h.span.class(css.rowName).children(entry.name),
              IconChevronRightOutlineRegular(h, {
                key: `${entry.path}:chevron`, props: { size: 12, className: css.rowChevron },
              }),
            ),
        )
      )
    }),
  )
}

/** The in-app directory browser dialog. */
export const DirectoryBrowser = Html.component({
  name: 'DirectoryBrowser',
  props: componentProps<DirectoryBrowserProps>(),
  model: componentProps<BrowserModel>(),
  message: Message,
}).make({
  init: (): BrowserModel => ({
    parent: null,
    selected: null,
    child: null,
    loading: false,
    slowScan: false,
    scanWindow: 0,
    error: null,
    pathDraft: null,
    showHidden: false,
    folderDraft: null,
    creatingFolder: false,
    createError: null,
    seq: 0,
    scan: null,
    parentScan: null,
    landing: null,
    createSelection: null,
    focus: { target: null, token: 0 },
    runtime: { openGeneration: 0, scanned: null, previewSuspended: false },
  }),
  update: ($, message) => {
    const model = $.model
    const props = $.props
    const runtime = model.runtime
    switch (message._tag) {
      case 'Opened': {
        runtime.openGeneration += 1
        const reset: BrowserModel = {
          ...model,
          parent: null, selected: null, child: null, pathDraft: null, folderDraft: null,
          createError: null, creatingFolder: false, error: null, showHidden: false,
          landing: null, parentScan: null, createSelection: null,
        }
        return startLanding(reset, undefined, true, true)
      }
      case 'Closed':
        runtime.openGeneration += 1
        return {
          ...supersede(model),
          loading: false,
          error: null,
          pathDraft: null,
          folderDraft: null,
          createError: null,
          creatingFolder: false,
          createSelection: null,
          focus: { target: null, token: model.focus.token + 1 },
        }
      case 'Pick':
        return startSelect(model, message.entry, model.pathDraft !== null)
      case 'Advance':
        return model.child === null
          ? model
          : startSelect({ ...model, parent: model.child }, message.entry, model.pathDraft !== null)
      case 'TargetLanded': {
        const scan = model.scan
        if (scan === null || scan.seq !== message.seq) return model
        if (scan.mode === 'select') {
          return { ...model, child: message.listing, loading: false, slowScan: false, scan: null }
        }
        if (scan.mode === 'level') {
          const created = model.createSelection
          const level: BrowserModel = {
            ...model, parent: message.listing, loading: false, slowScan: false, scan: null,
            createSelection: null, error: null,
          }
          return created === null ? level : startSelect(level, { name: created.name, path: created.path, hidden: false }, false)
        }
        // The level the panes will present as current answers this exact
        // directory text, however the host respelled it (`..`, a Windows
        // forward slash): the tail filters, and the same text asks for no
        // second scan.
        if (!scan.closeEditor && scan.path !== undefined) {
          runtime.scanned = { directory: scan.path, landed: message.listing.path }
        }
        const landing: LandingState = {
          seq: scan.seq, target: message.listing, closeEditor: scan.closeEditor,
          announce: scan.announce, landed: false,
        }
        const base: BrowserModel = {
          ...model, ...freshScanWindow(model), scan: null, landing,
        }
        if (displayCrumbs(message.listing, '').length < 2) return landSingle(base)
        const parentCrumb = message.listing.crumbs.at(-2)
        /* v8 ignore next -- narrowing: a two-deep display chain implies a parent crumb. */
        if (parentCrumb === undefined) return landSingle(base)
        return { ...base, parentScan: { seq: scan.seq, path: parentCrumb.path } }
      }
      case 'TargetFailed': {
        const scan = model.scan
        if (scan === null || scan.seq !== message.seq) return model
        if (scan.mode === 'select') {
          return {
            ...model, scan: null, loading: false, slowScan: false, error: message.text, selected: null,
            focus: { target: 'zone', token: model.focus.token + 1 },
          }
        }
        if (scan.mode === 'level') {
          return { ...model, scan: null, loading: false, slowScan: false, error: message.text, createSelection: null }
        }
        return {
          ...model, scan: null, loading: false, slowScan: false,
          ...(!scan.announce ? {} : { error: message.text }),
        }
      }
      case 'ParentLanded': {
        const landing = model.landing
        if (landing === null || landing.seq !== message.seq || model.seq !== message.seq) return model
        const sep = separatorOf(message.listing)
        const fold = (value: string): string => (sep === '\\' ? value.toLowerCase() : value)
        const match = message.listing.entries.find(entry => fold(entry.path) === fold(landing.target.path))
        if (match === undefined) return landSingle({ ...model, parentScan: null })
        return landBoth(model, message.listing, match)
      }
      case 'ParentFailed': {
        if (model.landing === null || model.landing.seq !== message.seq) return model
        return landSingle({ ...model, parentScan: null })
      }
      case 'ParentWaitElapsed': {
        const landing = model.landing
        if (landing === null || landing.seq !== message.seq || landing.landed) return model
        return landSingle(model)
      }
      case 'SlowScan':
        return model.loading ? { ...model, slowScan: true } : model
      case 'DraftRest': {
        if (model.pathDraft !== message.draft || runtime.previewSuspended) return model
        const current = model.child ?? model.parent
        if (current === null) return model
        const { directory, tail } = readDraft(current, message.draft, runtime.scanned)
        if (directory === null || tail !== null) return model
        return startLanding(model, directory, false, false)
      }
      case 'PathDraft':
        runtime.previewSuspended = false
        return { ...supersede(model), loading: false, pathDraft: message.value }
      case 'OpenEditor': {
        runtime.previewSuspended = false
        const next: BrowserModel = { ...supersede(model), loading: false, error: null }
        if (model.parent === null) return { ...next, pathDraft: '' }
        const base = model.selected?.path ?? model.parent.path
        const sep = separatorOf(model.parent)
        return { ...next, pathDraft: base.endsWith(sep) ? base : `${base}${sep}` }
      }
      case 'SubmitPath': {
        if (model.pathDraft === null || model.pathDraft.trim() === '') return model
        runtime.previewSuspended = true
        const token = model.focus.token + 1
        return startLanding({ ...model, focus: { target: 'zone', token } }, model.pathDraft, true, true)
      }
      case 'CancelPath': {
        if (model.pathDraft === null) return model
        const next: BrowserModel = {
          ...supersede(model),
          loading: false,
          pathDraft: null,
          error: null,
          ...(model.child === null ? { selected: null } : {}),
          ...(message.fromInput ? { focus: { target: 'zone' as const, token: model.focus.token + 1 } } : {}),
        }
        // With no level listed yet the editor superseded the initial home
        // listing; plain cancellation must not strand a blank picker.
        return model.parent === null ? startLanding(next, undefined, true, true) : next
      }
      case 'PickCrumb':
        return startLanding(model, message.path, true, true)
      case 'ToggleHidden':
        return { ...model, showHidden: !model.showHidden }
      case 'OpenCreate':
        return { ...model, folderDraft: '', createError: null }
      case 'CloseCreate':
        return model.creatingFolder ? model : { ...model, folderDraft: null, createError: null }
      case 'FolderDraft':
        return { ...model, folderDraft: message.value }
      case 'ConfirmCreate': {
        const targetPath = model.selected?.path ?? model.parent?.path ?? null
        const name = model.folderDraft
        if (targetPath === null || name === null || model.creatingFolder || name.trim() === '') return model
        return $.set({ ...model, creatingFolder: true, createError: null }).run(
          CreateFolder.make({ generation: runtime.openGeneration, targetPath, name, createDirectory: props.createDirectory }),
        )
      }
      case 'CreateSucceeded': {
        if (message.generation !== runtime.openGeneration) return model
        const seq = model.seq + 1
        return {
          ...model,
          ...freshScanWindow(model),
          seq,
          creatingFolder: false,
          folderDraft: null,
          loading: true,
          error: null,
          landing: null,
          parentScan: null,
          scan: { seq, path: message.targetPath, mode: 'level', closeEditor: false, announce: true },
          createSelection: { name: message.name, path: message.path },
        }
      }
      case 'CreateFailed':
        if (message.generation !== runtime.openGeneration) return model
        return { ...model, creatingFolder: false, createError: message.text }
    }
  },
  subscriptions: ({ model, props }) => {
    const subscriptions: Subscription.Subscription<BrowserMessage>[] = []
    subscriptions.push(Subscription.make(
      'open-state',
      props.open ? 'open' : 'closed',
      state => Stream.fromEffect(Effect.sync(() => (state === 'open' ? Message.Opened() : Message.Closed()))),
    ))
    if (model.loading) {
      subscriptions.push(Subscription.make(
        'slow-scan',
        [model.loading, model.scanWindow],
        () => Stream.fromEffect(Effect.sleep(`${SLOW_SCAN_DELAY_MS} millis`).pipe(Effect.as(Message.SlowScan()))),
      ))
    }
    if (model.scan !== null) {
      const scan = model.scan
      subscriptions.push(Subscription.make(
        'scan',
        [scan.seq, scan.path ?? '', scan.mode],
        () => scanLeg(scan.path, props.listDirectory, result => result.ok
          ? Message.TargetLanded({ seq: scan.seq, listing: result.listing })
          : Message.TargetFailed({ seq: scan.seq, text: result.text })),
      ))
    }
    if (model.parentScan !== null) {
      const parentScan = model.parentScan
      subscriptions.push(Subscription.make(
        'parent-scan',
        [parentScan.seq, parentScan.path],
        () => scanLeg(parentScan.path, props.listDirectory, result => result.ok
          ? Message.ParentLanded({ seq: parentScan.seq, listing: result.listing })
          : Message.ParentFailed({ seq: parentScan.seq })),
      ))
    }
    if (model.landing !== null && !model.landing.landed && model.landing.closeEditor) {
      const landing = model.landing
      subscriptions.push(Subscription.make(
        'parent-wait',
        [landing.seq],
        () => Stream.fromEffect(
          Effect.sleep(`${PARENT_LEG_WAIT_MS} millis`).pipe(Effect.as(Message.ParentWaitElapsed({ seq: landing.seq }))),
        ),
      ))
    }
    if (model.pathDraft !== null) {
      const draft = model.pathDraft
      subscriptions.push(Subscription.make(
        'draft-wait',
        [draft, model.parent?.path ?? '', model.child?.path ?? ''],
        () => Stream.fromEffect(
          Effect.sleep(`${DRAFT_PREVIEW_DEBOUNCE_MS} millis`).pipe(Effect.as(Message.DraftRest({ draft }))),
        ),
      ))
    }
    return subscriptions
  },
  view: (h, model) => {
    const props = h.props
    const { t } = props
    if (!props.open) return h.span.attr('hidden', '')
    const parentInert = props.busy || model.folderDraft !== null
    const draftPending = model.pathDraft !== null
    const twoPane = model.selected !== null
    const targetPath = model.selected?.path ?? model.parent?.path ?? null
    const targetName = model.selected?.name
      ?? (model.parent === null ? '' : (displayCrumbs(model.parent, t('browser.home')).at(-1)?.name ?? model.parent.path))
    const crumbSource = model.child ?? model.parent
    // The draft's tail filters the level it names, which by the pane invariant
    // is the LAST pane — never a pane the draft has already walked away from.
    const typedPrefix = crumbSource === null || model.pathDraft === null
      ? null
      : readDraft(crumbSource, model.pathDraft, model.runtime.scanned).tail
    const crumbs = crumbSource === null ? [] : displayCrumbs(crumbSource, t('browser.home'))
    const crumbTail = crumbs.at(-1)?.path ?? null

    const header = h.div.class(css.header).children(
      h.h2.class(css.title).children(t('browser.title')),
      h.div.class(css.crumbBar).children(
        model.pathDraft === null
          ? h.span.style({ display: 'contents' }).children(
            h.span.class(css.crumbTrail).attr('role', 'navigation')
              .onMount(ScrollCrumbTail({ tail: crumbTail }))
              .children(crumbs.map((crumb, index) => h.span.key(crumb.path).class(css.crumbSeat).children(
                index > 0
                  ? IconChevronRightOutlineRegular(h, {
                    key: `chevron-${crumb.path}`, props: { size: 12, className: css.crumbChevron },
                  })
                  : null,
                h.button.attr('type', 'button').class(css.crumb).prop('disabled', parentInert)
                  .on('click', () => Message.PickCrumb({ path: crumb.path }))
                  .children(crumb.name),
              ))),
            // The empty zone right of the crumbs is the path-edit
            // affordance: the whole remainder of the bar clicks into the
            // editor, and the pencil glyph parked at its right edge is what
            // says so. It stays available with no listed level: when the
            // home listing itself fails, typing an absolute path is the one
            // remaining way forward.
            h.button.attr('type', 'button').class(css.crumbEditZone)
              .attr('aria-label', t('browser.editPath')).attr('title', t('browser.editPath'))
              .attr('data-browser-edit-zone', '')
              .prop('disabled', parentInert)
              .on('click', () => Message.OpenEditor())
              .children(IconEditOutlineRegular(h, { key: 'edit-path', props: { size: 14, className: css.crumbEditGlyph } })),
          )
          : h.input.class(css.pathInput)
            .attr('data-browser-path', '')
            .attr('aria-label', t('browser.editPath'))
            .value(model.pathDraft)
            .prop('disabled', parentInert)
            .onMount(FocusOnce())
            .on('input', ({ value }) => Message.PathDraft({ value }))
            .on('keydown', ({ key, composing }) =>
              key === 'Enter' && !composing ? Message.SubmitPath() : undefined),
      ),
    )

    const parentFilterPrefix = model.child === null ? typedPrefix : null
    const createErrorView = model.createError === null ? null : h.div.class(css.error).attr('role', 'alert').children(model.createError)
    const content = h.div.class(css.content).children(
      h.div.class(css.millerRow)
        .onMount(ScrollChildPane({ path: model.child?.path ?? null }))
        .children(
          model.parent === null ? null : LevelColumn(h, {
            entries: model.parent.entries,
            selectedPath: model.selected?.path ?? null,
            busy: parentInert,
            showHidden: model.showHidden,
            filterPrefix: parentFilterPrefix,
            pathEditing: draftPending,
            onPick: entry => Message.Pick({ entry }),
          }),
          twoPane ? h.span.class(css.divider) : null,
          twoPane && model.child !== null
            ? LevelColumn(h, {
              entries: model.child.entries,
              selectedPath: null,
              busy: parentInert,
              showHidden: model.showHidden,
              filterPrefix: typedPrefix,
              pathEditing: draftPending,
              onPick: entry => Message.Advance({ entry }),
            })
            : null,
        ),
      model.loading && model.slowScan
        ? h.div.class(css.status, css.loadingFloat).attr('role', 'status').children(t('browser.loading'))
        : null,
      // The note describes the panes on screen, so an in-flight scan leaves
      // it alone; hiding it while the stale view still shows the cut level
      // would shift the columns on every navigation away from it.
      model.parent?.truncated === true || model.child?.truncated === true
        ? h.div.class(css.status).attr('role', 'status').children(t('browser.truncated'))
        : null,
      model.error === null ? null : h.div.class(css.error).attr('role', 'alert').children(model.error),
    )

    const footer = h.div.class(css.footerBar).children(
      Button(h, { variant: 'outline' })
        .prop('disabled', model.parent === null || model.loading || parentInert || draftPending)
        .on('click', () => Message.OpenCreate())
        .children(ButtonIcon(h).children(IconPlusOutlineRegular(h, { key: 'new-folder', props: { size: 14 } })), t('browser.newFolder')),
      h.button.attr('type', 'button')
        .class(css.showHiddenToggle, model.showHidden && css.showHiddenToggleActive)
        .attr('aria-pressed', model.showHidden ? 'true' : 'false')
        .prop('disabled', parentInert)
        // While editing, don't steal focus, so toggling never blur-cancels a
        // draft mid-thought. Outside editing it keeps native focus behavior.
        .on('mousedown', () => undefined, { preventDefault: draftPending })
        .on('click', () => Message.ToggleHidden())
        .children(
          t('browser.showHidden'),
          // Trailing check (Menu's selected vocabulary): the label never
          // shifts when the pressed state toggles.
          model.showHidden ? IconCheckOutlineRegular(h, { key: 'show-hidden', props: { size: 14 } }) : null,
        ),
      h.span.class(css.footerGap),
      Button(h, { variant: 'outline', className: css.footerAction })
        .prop('disabled', parentInert)
        .on('click', () => { props.onClose(); return undefined })
        .children(t('browser.cancel')),
      Button(h, { variant: 'primary', className: css.footerAction })
        .prop('disabled', targetPath === null || model.loading || parentInert || draftPending)
        .on('click', () => targetPath === null ? undefined : (props.onOpen(targetPath), undefined))
        .children(t('browser.open')),
    )

    const createDialog = model.folderDraft === null ? null : Modal(h, {
      props: {
        open: true,
        title: t('browser.newFolder'),
        className: css.createDialog,
        headless: true,
      },
      onEmit: {
        RequestedClose: () => Message.CloseCreate(),
      },
      slots: {
        body: h.div.class(css.createBody).children(
          h.h3.class(css.createTitle).children(t('browser.newFolder')),
          h.p.class(css.createIn).children(t('browser.createIn', { name: targetName })),
          h.input.class(css.createInput)
            .value(model.folderDraft)
            .attr('aria-label', t('browser.folderName'))
            .attr('placeholder', t('browser.untitledFolder'))
            .attr('data-modal-autofocus', '')
            .prop('disabled', model.creatingFolder)
            .on('input', ({ value }) => Message.FolderDraft({ value }))
            .on('keydown', ({ key, composing }) => {
              if (key === 'Enter' && !composing) return Message.ConfirmCreate()
              return undefined
            }),
          createErrorView,
          h.div.class(css.createActions).children(
            Button(h, { variant: 'outline' }).prop('disabled', model.creatingFolder)
              .on('click', () => Message.CloseCreate()).children(t('browser.cancel')),
            Button(h, { variant: 'primary' })
              .prop('disabled', model.creatingFolder || model.folderDraft.trim() === '')
              .on('click', () => Message.ConfirmCreate()).children(t('browser.create')),
          ),
        ),
      },
    } as never)

    return Modal(h, {
      props: {
        open: true,
        title: t('browser.title'),
        className: css.dialog,
        headless: true,
      },
      // Escape and mask reach the topmost modal only: while the nested create
      // dialog is up it alone may close, and an in-flight adoption pins the
      // flow — dismissing it would leave the owner's createWorkspace to land
      // after an apparent cancel.
      onEmit: {
        RequestedClose: () => {
          if (model.folderDraft === null && !props.busy) props.onClose()
          return undefined as never
        },
      },
      slots: {
        body: [
          h.div.class(css.editorScope)
            .onMount(CardKeys({
              editing: model.pathDraft !== null, token: model.focus.token, target: model.focus.target,
            }))
            .children(header, content, footer),
          createDialog,
        ],
      },
    } as never)
  },
})
