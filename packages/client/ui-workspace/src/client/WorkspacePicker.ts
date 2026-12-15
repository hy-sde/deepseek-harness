/**
 * Workspace pick/add flow. WorkspacePickFlow is the reusable core (menu +
 * path error dialog) consumed directly by WorkspaceBrowser (same package) and
 * wrapped by WorkspacePicker for the conversation empty-state slot
 * registration and by WorkspacePickerFactory for the `workspace.picker`
 * Factory. Directory picking itself lives in the composed flow package's
 * slot occupant (see the contract module doc): this core only opens the flow,
 * adopts the picked path, and owns the error surface. Adding a workspace has
 * exactly one route — pick a host directory, new or existing — because the
 * occupant's own create-folder affordance already covers creating one.
 */
import { Command, Component, Mount, UiSchema } from '@effect/ui'
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Atom } from 'effect/reactivity'
import { Effect, Queue, Schema, Stream } from 'effect'
import {
  Button, IconFolderCloseRegular, IconPlusOutlineRegular, Menu, MenuPopup, Modal, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { MenuEntry } from '@deepseek-ai/dsh-client-ui-primitives'
import type {
  WorkspaceId, WorkspaceSnapshot, WorkspaceView,
} from '@deepseek-ai/dsh-api-workspace-controller/client'
import { workspaceDisplayTitle } from '@deepseek-ai/dsh-api-workspace-controller/default-workspace'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { TextSearchIndex } from '@deepseek-ai/dsh-util-text-search'
import type { DirectoryFlowOwnerProps, WorkspacePickerFactoryProps, WorkspacePickerProps } from './contract/slots.ts'
import { distinguishingPathSuffixes } from './path-suffix.ts'
import css from './WorkspacePicker.module.css'

/** Row id that opens the new-workspace directory flow. */
const ADD_WORKSPACE = '::add-workspace'
const VISIBLE_WORKSPACE_ROWS = 6

/** One picker-triggered directory interaction outcome, forwarded from the occupant. */
type FlowIntent =
  | { readonly kind: 'picked'; readonly path: string }
  | { readonly kind: 'cancel' }
  | { readonly kind: 'error'; readonly message: string }

/** Imperative bridge from the occupant's owner callbacks to this component's messages. */
interface FlowBridge {
  send(intent: FlowIntent): void
}

/** Core flow props: the owner supplies popover control and pick semantics. */
export interface WorkspacePickFlowProps {
  /** The standard locale seat, forwarded by whichever slot entry hosts the flow. */
  t: PropsLocale<'workspace'>['t']
  /** Popover visibility (anchor button toggle state, owner-local). */
  open: boolean
  /** The anchor element — the popover's placement anchor. */
  anchor?: HTMLElement | null | undefined
  /** Workspace registry snapshot. */
  workspaces: Atom.Atom<WorkspaceSnapshot>
  /** Adopt a picked host directory as a real Workspace. */
  createWorkspace: (input: { path: string }) => Promise<WorkspaceView>
  /** Bound occupancy atom for this surface's directory-flow hole. */
  directoryFlow: Atom.Atom<boolean>
  /** Render this surface's directory-flow hole with the owner conversation. */
  renderFlow: (h: Html.H<never>, owner: DirectoryFlowOwnerProps) => View.Content<never>
  /** A real Workspace was picked or created. */
  onPick: (workspaceId: WorkspaceId) => void
  /** Close the popover (outside click / Escape / post-pick). */
  onClose: () => void
  /** Report the picking interaction and adoption occupancy. */
  onBusyChange?: ((busy: boolean) => void) | undefined
  /** Only offer the add action, hide existing workspaces. */
  addOnly?: boolean | undefined
  /** Menu opening direction relative to the anchor. */
  side?: 'bottom' | 'top' | 'right' | undefined
  /** Currently active workspace (trailing check in the picker list). */
  selectedId?: WorkspaceId | undefined
}

const workspacesRead = atomRead('WorkspacePickFlow.workspaces', (value: WorkspaceSnapshot) => value)
const flowRead = atomRead('WorkspacePickFlow.directoryFlow', (value: boolean) => value)

interface FlowModel {
  readonly query: string
  readonly errorOpen: boolean
  readonly modalError: string | null
  readonly flowOpen: boolean
  readonly pickingFolder: boolean
  readonly bridge: FlowBridge
}

const Message = UiSchema.TaggedEnum({
  Query: { value: Schema.String },
  Select: { id: Schema.String },
  Dismiss: {},
  OpenFlow: {},
  FlowIntent: { intent: componentProps<FlowIntent>() },
  Adopted: { workspaceId: Schema.String },
  AdoptFailed: { message: Schema.String },
  CloseError: {},
  Retry: {},
  CloseFlow: {},
})

const runAction = (name: string, run: () => void) =>
  Command.make(name, { args: {} }, () => Effect.as(Effect.sync(run), Component.noop)).make({})

const Adopt = Command.make('WorkspacePickFlow.adopt', {
  args: {
    path: Schema.String,
    createWorkspace: componentProps<(input: { path: string }) => Promise<WorkspaceView>>(),
  },
}, ({ path, createWorkspace }) => Effect.match(Effect.tryPromise({ try: () => createWorkspace({ path }), catch: error => error }), {
  onFailure: (error): typeof Message.Type => Message.AdoptFailed({
    message: String(error instanceof Error ? error.message : error),
  }),
  onSuccess: workspace => Message.Adopted({ workspaceId: workspace.workspaceId }),
}))

/** Publish the occupant's imperative callbacks into this component's message stream. */
const FlowCallbacks = Mount.makeStream('WorkspacePickFlow.callbacks', {
  args: { bridge: componentProps<FlowBridge>() },
}, (_node, initial) => Stream.callback<typeof Message.Type>(queue => Effect.gen(function*() {
  initial.bridge.send = (intent) => { Queue.offerUnsafe(queue, Message.FlowIntent({ intent })) }
  yield* Effect.addFinalizer(() => Effect.sync(() => { initial.bridge.send = () => {} }))
  yield* Effect.never
})))

/** Emit an auto-open request once when the owner's open state names only the add action. */
const AutoOpenFlow = Mount.makeStream('WorkspacePickFlow.autoOpen', {
  args: { condition: Schema.Boolean },
}, (_node, initial, changes) => Stream.concat(
  Stream.succeed(initial.condition),
  changes.pipe(Stream.map(next => next.condition)),
).pipe(
  Stream.changes,
  Stream.filter(condition => condition),
  Stream.map(() => Message.OpenFlow()),
))

/** Withdraw an open flow whose occupant unloaded mid-interaction. */
const FlowGone = Mount.makeStream('WorkspacePickFlow.gone', {
  args: { open: Schema.Boolean, available: Schema.Boolean },
}, (_node, initial, changes) => Stream.concat(
  Stream.succeed(initial.open && !initial.available),
  changes.pipe(Stream.map(next => next.open && !next.available)),
).pipe(
  Stream.changes,
  Stream.filter(gone => gone),
  Stream.map(() => Message.CloseFlow()),
))

/** Report picking occupancy to the owner whenever it changes. */
const BusyNotify = Mount.make('WorkspacePickFlow.busy', {
  args: { busy: Schema.Boolean, notify: Schema.optional(componentProps<(busy: boolean) => void>()) },
}, (_node, initial, changes) => Effect.scoped(Effect.gen(function*() {
  let current = initial
  current.notify?.(current.busy)
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    const previous = current
    current = next
    if (previous.busy !== next.busy || previous.notify !== next.notify) next.notify?.(next.busy)
  }))
  return Component.noop
})))

/**
 * Render the pick menu plus the adoption error dialog.
 * @param props - owner-controlled flow props.
 * @returns menu + dialog elements.
 */
export const WorkspacePickFlow = Html.component({
  name: 'WorkspacePickFlow',
  props: componentProps<WorkspacePickFlowProps>(),
  model: componentProps<FlowModel>(),
  message: Message,
  reads: {
    workspaces: { owner: workspacesRead, select: (_model, props) => props.workspaces },
    flowAvailable: { owner: flowRead, select: (_model, props) => props.directoryFlow },
  },
}).make({
  init: (): FlowModel => ({
    query: '', errorOpen: false, modalError: null, flowOpen: false, pickingFolder: false,
    bridge: { send: () => {} },
  }),
  update: ($, message) => {
    const model = $.model
    const props = $.props
    switch (message._tag) {
      case 'Query': return { ...model, query: message.value }
      case 'Select': {
        if (message.id === ADD_WORKSPACE) {
          return $.set({ ...model, flowOpen: true, errorOpen: false, modalError: null, query: '' })
            .run(runAction('WorkspacePickFlow.openFlow', props.onClose))
        }
        return $.set({ ...model, query: '' }).run(runAction('WorkspacePickFlow.pick', () => { props.onPick(message.id as WorkspaceId) }))
      }
      case 'Dismiss': return $.set({ ...model, query: '' }).run(runAction('WorkspacePickFlow.close', props.onClose))
      case 'OpenFlow': {
        if (model.flowOpen || model.pickingFolder) return model
        return $.set({ ...model, flowOpen: true, errorOpen: false, modalError: null })
          .run(runAction('WorkspacePickFlow.opened', props.onClose))
      }
      case 'FlowIntent': {
        const intent = message.intent
        if (intent.kind === 'picked') {
          return $.set({ ...model, pickingFolder: true }).run(Adopt.make({ path: intent.path, createWorkspace: props.createWorkspace }))
        }
        if (intent.kind === 'cancel') return { ...model, flowOpen: false }
        return { ...model, flowOpen: false, modalError: intent.message, errorOpen: true }
      }
      case 'Adopted': return $.set({ ...model, flowOpen: false, pickingFolder: false })
        .run(runAction('WorkspacePickFlow.adopted', () => { props.onPick(message.workspaceId as WorkspaceId) }))
      case 'AdoptFailed': return { ...model, flowOpen: false, pickingFolder: false, modalError: message.message, errorOpen: true }
      case 'CloseError': return { ...model, errorOpen: false, modalError: null }
      case 'Retry':
        return $.set({ ...model, flowOpen: true, errorOpen: false, modalError: null, query: '' })
          .run(runAction('WorkspacePickFlow.retry', props.onClose))
      case 'CloseFlow': return { ...model, flowOpen: false }
    }
  },
  view: (h, model) => {
    const { t, open, anchor, addOnly = false, side = 'bottom', selectedId } = h.props
    const snapshot = h.reads.workspaces
    const workspaces = snapshot.items
    const showSearch = !addOnly && workspaces.length > 1
    const query = open && showSearch ? model.query : ''
    const flowAvailable = h.reads.flowAvailable
    const flowBusy = model.flowOpen || model.pickingFolder
    const addEntries: MenuEntry[] = flowAvailable
      ? [{ id: ADD_WORKSPACE, label: t('menu.addWorkspace'), icon: true, disabled: flowBusy }]
      : []
    // With workspaces listed, the add action pins below the scroll region
    // (divider + always visible); otherwise it IS the menu.
    const pinAdd = !addOnly && workspaces.length > 0
    // The resolved name, not `t`, is the memo dependency: the bound seat keeps
    // its identity across a language switch.
    const defaultWorkspaceName = t('workspace.defaultName')
    const listed = !pinAdd ? [] : workspaces.map(workspace => ({
      id: workspace.workspaceId,
      title: workspaceDisplayTitle(workspace.title, defaultWorkspaceName),
      path: workspace.path,
    }))
    const suffixes = distinguishingPathSuffixes(listed)
    const rows = listed.map(row => ({ ...row, suffix: suffixes.get(row.id) }))
    const searchIndex = open && showSearch
      ? new TextSearchIndex(rows, ({ title, path }) => ({ fuzzy: [title], substring: [path] }))
      : undefined
    const matching = searchIndex?.search(query) ?? rows
    const items: MenuEntry[] = pinAdd
      ? matching.map(row => ({
        id: row.id,
        label: row.title,
        icon: true,
        disabled: flowBusy,
      }))
      : addEntries
    // Nothing listed and nothing to add with (a composition that mounts this
    // package without any directory-picker): an empty popover would claim a
    // choice that does not exist, so the anchor gesture shows nothing at all.
    const menuIsEmpty = !pinAdd && addEntries.length === 0
    // A menu exists to disambiguate between targets. With no workspaces listed
    // and the add action the only entry left, the anchor gesture IS that action.
    const listSettled = addOnly || snapshot.phase === 'ready'
    const addIsTheOnlyEntry = !pinAdd && listSettled && addEntries.length === 1
    const menuOpen = open && !addIsTheOnlyEntry && !menuIsEmpty
    const flowOwner: DirectoryFlowOwnerProps = {
      open: model.flowOpen,
      busy: model.pickingFolder,
      onPicked: (path) =>{  model.bridge.send({ kind: 'picked', path }) },
      onCancel: () =>{  model.bridge.send({ kind: 'cancel' }) },
      onError: (message) =>{  model.bridge.send({ kind: 'error', message }) },
    }
    const byId = new Map(rows.map(row => [row.id, row]))
    return h.span.style({ display: 'contents' })
      .onMount(FlowCallbacks({ bridge: model.bridge }) as never)
      .children(
        h.span.attr('hidden', '').onMount(AutoOpenFlow({ condition: open && addIsTheOnlyEntry && !flowBusy }) as never),
        h.span.attr('hidden', '').onMount(FlowGone({ open: model.flowOpen, available: flowAvailable }) as never),
        h.span.attr('hidden', '').onMount(BusyNotify({ busy: flowBusy, notify: h.props.onBusyChange }) as never),
        Menu(h, {
          props: {
            open: menuOpen,
            items,
            ...pinAdd ? { footer: addEntries } : {},
            search: showSearch ? {
              label: t('picker.search'), value: query,
              onChange: undefined,
              emptyMessage: t('picker.noResults'),
              skipAutoFocusOnTouch: true,
            } : undefined,
            maxVisibleRows: pinAdd ? VISIBLE_WORKSPACE_ROWS : undefined,
            selectedId,
            anchor: () => anchor ?? null,
            side,
            portal: true,
            align: 'start',
          },
          onEmit: {
            Selected: ({ id }) => Message.Select({ id }),
            RequestedClose: () => Message.Dismiss(),
            SearchChanged: ({ value }) => Message.Query({ value }),
          },
          view: menu => h.span.style({ display: 'contents' }).children(
            MenuPopup(h, menu, {
              label: (mh, item) => {
                const row = byId.get(item.id as WorkspaceId)
                return row?.suffix === undefined
                  ? mh.span.children(row?.title ?? item.label)
                  : mh.span.class(css.disambiguated).attr('title', row.path).children(
                    mh.span.class(css.title).children(row.title),
                    ' ',
                    mh.span.class(css.pathSuffix).children(row.suffix),
                  )
              },
              icon: (mh, item) => item.id === ADD_WORKSPACE
                ? IconPlusOutlineRegular(mh, { props: { size: 16 } })
                : IconFolderCloseRegular(mh, { props: { size: 16 } }),
            }),
          ),
        }),
        menuOpen && snapshot.phase === 'pending'
          ? h.div.class(css.menuStatus).attr('role', 'status').children(t('picker.loading'))
          : null,
        h.props.renderFlow(h as never, flowOwner),
        Modal(h, {
          props: { open: model.errorOpen, title: t('folderError.title'), closeLabel: t('close') },
          onEmit: { RequestedClose: () => Message.CloseError() },
          slots: {
            body: h.div.class(css.modalError).attr('role', 'alert').children(model.modalError ?? ''),
            footer: h.span.style({ display: 'contents' }).children(
              Button(h, { variant: 'outline', className: css.modalAction })
                .on('click', () => Message.CloseError()).children(t('cancel')),
              // Retrying needs an occupant to serve the flow; without one the
              // button would open a flow nobody can answer or cancel.
              Button(h, { variant: 'primary', className: css.modalAction }).prop('disabled', !flowAvailable)
                .on('click', () => Message.Retry()).children(t('folderError.retry')),
            ),
          },
        }),
      )
  },
})

/**
 * The flow inputs both picker surfaces forward unchanged; each surface
 * supplies only the render function of its own directory-flow hole.
 */
type PickerSurfaceProps = Pick<
  WorkspacePickFlowProps,
  't' | 'open' | 'anchor' | 'workspaces' | 'createWorkspace' | 'directoryFlow' | 'selectedId' | 'onPick' | 'onClose'
>

/**
 * The conversation empty-state registration: adapts the owner share to the
 * core flow (all state and semantics live in the flow / the owner).
 * @param props - empty-state slot props (owner share + injected creation callback).
 * @returns the flow element.
 */
export const WorkspacePicker = Html.component({
  name: 'WorkspacePicker',
  props: componentProps<WorkspacePickerProps>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const props = h.props
    const surface: PickerSurfaceProps = {
      t: props.t, open: props.open, anchor: props.anchor, selectedId: props.selectedId,
      workspaces: props.sources.workspaces, directoryFlow: props.sources.directoryFlow,
      createWorkspace: props.createWorkspace, onPick: props.onPick, onClose: props.onClose,
    }
    return WorkspacePickFlow(h, {
      props: {
        ...surface,
        renderFlow: (mh, owner) => props.renderSlot(mh as never, 'conversation.hero.workspace.directoryFlow', owner),
      },
    })
  },
})

/**
 * The `workspace.picker` Factory definition: the same flow for another
 * plugin's surface, under the Factory's own directory-flow hole.
 * @param props - caller input, injected creation share, and the locale seat.
 * @returns the flow element.
 */
export const WorkspacePickerFactory = Html.component({
  name: 'WorkspacePickerFactory',
  props: componentProps<WorkspacePickerFactoryProps>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const props = h.props
    const surface: PickerSurfaceProps = {
      t: props.t, open: props.open, anchor: props.anchor, selectedId: props.selectedId,
      workspaces: props.sources.workspaces, directoryFlow: props.sources.directoryFlow,
      createWorkspace: props.createWorkspace, onPick: props.onPick, onClose: props.onClose,
    }
    return WorkspacePickFlow(h, {
      props: {
        ...surface,
        renderFlow: (mh, owner) => props.renderSlot(mh as never, 'workspace.picker.directoryFlow', owner),
      },
    })
  },
})

/** The optional ambient flow used by the browser's own add button. */
export { ADD_WORKSPACE }
