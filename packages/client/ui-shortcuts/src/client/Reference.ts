/** Searchable editable shortcut reference and its General Settings row. */
import { Command, Component, Mount, UiSchema } from '@effect/ui'
import { Effect, Queue, Schema, Stream } from 'effect'
import { Html } from '@effect/ui/html'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import {
  Button, IconCloseOutlineRegular, IconRefreshOutlineRegular, Modal, ShortcutKeys, Toast, Tooltip, focusWithoutRing,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { TextSearchIndex } from '@deepseek-ai/dsh-util-text-search'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import type {
  ShortcutCatalogEntry, ShortcutFixedCatalogEntry, ShortcutPlatform, Shortcuts,
} from '@deepseek-ai/dsh-client-shortcuts/client'
import type { ShortcutConfigSnapshot, ShortcutRevision, ShortcutRuntime, ShortcutSaveResult } from '@deepseek-ai/dsh-client-shortcuts/protocol'
import { ShortcutEditor, type ShortcutEditorTarget } from './Editor.ts'
import { ShortcutIcon } from './Icons.ts'
import { shortcutFailure, shortcutReadFailure } from './feedback.ts'
import type { createShortcutsStore } from './store.ts'
import css from './Reference.module.css'

/** Catalog and device labels delivered through renderer-bound sources. */
export interface ReferenceInjected {
  platform: ShortcutPlatform
  runtime: Shortcuts['runtime']
  edit: Shortcuts['edit']
  recording: Shortcuts['recording']
  describeBinding: Shortcuts['describeBinding']
  sources: {
    catalog: ObservableSnapshot<readonly ShortcutCatalogEntry[]>
    config: ObservableSnapshot<ShortcutConfigSnapshot>
    fixedCatalog: ObservableSnapshot<readonly ShortcutFixedCatalogEntry[]>
  }
}
/** Core reference positions are independent of labels and plugin registration order. */
const coreActionOrder = new Map<string, number>([
  'shortcuts.open',
  'session.new',
  'sidebar.left.toggle',
  'session.search',
  'workspace.add',
  'session.rename',
  'session.fork',
  'session.archive',
  'settings.open',
  'fontSize.increase',
  'fontSize.decrease',
  'workspace.openLocal',
  'sidebar.right.toggle',
  'workspace.files',
  'browser.new',
  'terminal.new',
  'pane.split',
  'pane.fullscreen.toggle',
  'page.refresh',
  'page.close',
].map((id, index) => [id, index]))

const Catalog = atomRead('ShortcutReference.catalog', (value: readonly ShortcutCatalogEntry[]) => value)
const Config = atomRead('ShortcutReference.config', (value: ShortcutConfigSnapshot) => value)
const Fixed = atomRead('ShortcutReference.fixed', (value: readonly ShortcutFixedCatalogEntry[]) => value)
const StoreState = atomRead('ShortcutReference.store', (value: { open: boolean; query: string; focusRequest: number }) => value)

const Notify = Schema.Struct({
  text: Schema.String,
  error: Schema.Boolean,
  seq: Schema.Number,
})

const ReferenceModel = Schema.Struct({
  targetId: Schema.NullOr(Schema.String),
  resetRevision: Schema.NullOr(Schema.String),
  busy: Schema.Boolean,
  toast: Schema.NullOr(Notify),
  focusTick: Schema.Number,
  dismissedReadFailure: Schema.NullOr(Schema.String),
})

const ReferenceMessage = UiSchema.TaggedEnum({
  SetTarget: { id: Schema.String },
  ClearTarget: {},
  RequestClose: {},
  ResetStart: { revision: Schema.String },
  ResetCancel: {},
  ResetSettled: { result: componentProps<ShortcutSaveResult>() },
  Notify: { text: Schema.String, error: Schema.Boolean },
  ToastDismiss: {},
  Busy: { busy: Schema.Boolean },
  Search: { value: Schema.String },
  ClearSearch: {},
  ResetConfirm: {},
  EditorClose: {},
  EditorSaved: {},
  EditorError: { message: Schema.String },
})

const ResetAllCommand = Command.make('ShortcutReference.resetAll', {
  args: Schema.Struct({
    edit: Schema.declare<Shortcuts['edit']>((value): value is Shortcuts['edit'] => typeof value === 'function'),
    revision: Schema.String,
  }),
}, ({ edit, revision }) =>
  Effect.promise(() => edit({ type: 'reset-all' }, revision as ShortcutRevision)).pipe(
    Effect.map(result => ReferenceMessage.ResetSettled({ result })),
  ))

/** Focus the search field whenever the clear control asks for it. */
const FocusOnTick = Mount.make('ShortcutReference.focusSearch', { args: { tick: Schema.Number } }, (node, args, changes) => Effect.gen(function*() {
  let current = args.tick
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    if (next.tick !== current) focusWithoutRing(node as HTMLInputElement)
    current = next.tick
  }))
  return Component.noop
}))

/**
 * Keep the dialog's own focus and editor lifetime: a press on its blank space closes
 * the inline editor, and closing the editor hands focus back to the dialog.
 */
const FocusDialog = Mount.makeStream('ShortcutReference.focusDialog', {
  args: { editing: Schema.Boolean, open: Schema.Boolean, confirming: Schema.Boolean, busy: Schema.Boolean },
}, (node: HTMLElement, initial, changes) => Stream.callback<typeof ReferenceMessage.Type>(queue => Effect.scoped(Effect.gen(function*() {
  let current = initial
  let invoking: HTMLElement | null = null
  const down = (event: Event): void => {
    if (!current.editing || current.busy) return
    const target = event.target
    if (!(target instanceof Element) || !node.contains(target)) return
    if (target.closest('button, input, a, [contenteditable="true"], [role="group"]') !== null) return
    event.preventDefault()
    Queue.offerUnsafe(queue, ReferenceMessage.EditorClose())
  }
  yield* Effect.acquireRelease(
    Effect.sync(() => { node.addEventListener('pointerdown', down, true) }),
    () => Effect.sync(() => { node.removeEventListener('pointerdown', down, true) }),
  )
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    if (current.editing && !next.editing && next.open && !next.confirming) {
      const dialog = node.closest<HTMLElement>('[role="dialog"]')
      if (dialog !== null) focusWithoutRing(dialog, { preventScroll: true })
    }
    if (!current.confirming && next.confirming) {
      const active = node.ownerDocument.activeElement
      invoking = active instanceof HTMLElement && active !== node && active !== node.ownerDocument.body ? active : null
    }
    if (current.confirming && !next.confirming && next.open) {
      const resetAll = node.querySelector<HTMLButtonElement>('[data-shortcut-reset-all]')
      const target = restoreFocusTarget(node, invoking, resetAll)
      // The controls re-render with the confirmation, so their disabled state settles a microtask later.
      if (target !== null) queueMicrotask(() => { if (target.isConnected) focusWithoutRing(target, { preventScroll: true }) })
      invoking = null
    }
    current = next
  }))
}))))

/** The element to focus when a reset confirmation closes: the control that opened it, else the reset button or the search box. */
function restoreFocusTarget(
  node: HTMLElement,
  invoking: HTMLElement | null,
  resetAll: HTMLButtonElement | null,
): HTMLElement | null {
  if (invoking?.isConnected === true && !(invoking as HTMLButtonElement).disabled) return invoking
  if (resetAll !== null && !resetAll.disabled) return resetAll
  return node.querySelector<HTMLElement>('input[type="search"]')
}

/** The message a settled reset reports, naming the failure when the write did not land. */
function resetOutcomeText(
  result: ShortcutSaveResult,
  catalog: Parameters<typeof shortcutFailure>[1],
  t: Parameters<typeof shortcutFailure>[2],
  runtime: ShortcutRuntime,
): string {
  if (result.status === 'saved') return t('reset-saved')
  if (result.status === 'write-failed') return t('reset-failed')
  return shortcutFailure(result, catalog, t, runtime)
}

/**
 * Render the General Settings action that opens the shortcut reference.
 * @param h - the owning view helper.
 * @returns the settings row.
 */
export const ShortcutsRow = Html.component({
  name: 'ShortcutsRow',
  props: componentProps<ComposedProps<
    'settings.general.item', string, never, ReturnType<typeof createShortcutsStore>, ReferenceInjected, never, 'shortcuts'
  >>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { catalog: { owner: Catalog, select: (_model, props) => props.sources.catalog } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { t } = h.props
    const shortcut = h.reads.catalog.find(row => row.id === 'shortcuts.open')
    return h.div.class(css.setting).children(
      h.div.class(css.settingText).children(
        h.div.class(css.settingTitle).children(t('settings')),
        h.p.class(css.settingDescription).children(t('description')),
      ),
      Tooltip(h, {
        props: {
          disabled: shortcut === undefined || shortcut.keys.length === 0,
          label: t('global-hint'),
          ...(shortcut === undefined ? {} : { shortcutKeys: shortcut.keys }),
        },
        view: tip => h.span.style({ display: 'contents' }).children(
          tip.trigger(
            h.button.class(css.button).attr('type', 'button').attr('aria-label', t('view'))
              .attr('aria-keyshortcuts', shortcut?.aria).on('click', () => { h.props.actions.open() })
              .children(t('view')),
          ),
          tip.open ? tip.popup(h.span) : null,
        ),
      }),
    )
  },
})

/**
 * Render core actions in product order, then other commands by ID within each group.
 * @param h - the owning view helper.
 * @param model - editor target, reset confirmation, and feedback state.
 * @returns the single reference dialog when open.
 */
export const ShortcutReference = Html.component({
  name: 'ShortcutReference',
  props: componentProps<ComposedProps<
    'shell.overlay', string, never, ReturnType<typeof createShortcutsStore>, ReferenceInjected, never, 'shortcuts'
  >>(),
  model: ReferenceModel,
  message: ReferenceMessage,
  reads: {
    store: { owner: StoreState, select: (_model, props) => props.store },
    catalog: { owner: Catalog, select: (_model, props) => props.sources.catalog },
    config: { owner: Config, select: (_model, props) => props.sources.config },
    fixed: { owner: Fixed, select: (_model, props) => props.sources.fixedCatalog },
  },
}).make({
  init: () => ({
    targetId: null,
    resetRevision: null,
    busy: false,
    toast: null,
    focusTick: 0,
    dismissedReadFailure: null,
  }),
  update: ($, message) => {
    const props = $.props
    const { t } = props
    const notify = (text: string, error = false) => {
      const previous = $.model.toast
      if (error && previous !== null && previous.error && previous.text === text) return
      return { text, error, seq: (previous?.seq ?? 0) + 1 }
    }
    if (message._tag === 'SetTarget') return $.evolve({ targetId: message.id })
    if (message._tag === 'ClearTarget' || message._tag === 'EditorClose') {
      return $.evolve({ targetId: null, focusTick: $.model.focusTick + 1 })
    }
    if (message._tag === 'Busy') return $.evolve({ busy: message.busy })
    if (message._tag === 'EditorSaved') {
      const toast = notify(t('saved'))
      return $.evolve({
        busy: false, targetId: null, focusTick: $.model.focusTick + 1,
        ...toast === undefined ? {} : { toast },
      })
    }
    if (message._tag === 'EditorError') {
      const toast = notify(message.message, true)
      return $.evolve({ busy: false, ...toast === undefined ? {} : { toast } })
    }
    if (message._tag === 'Search') { props.actions.search(message.value); return $.model }
    if (message._tag === 'ClearSearch') {
      props.actions.search('')
      return $.evolve({ focusTick: $.model.focusTick + 1 })
    }
    if (message._tag === 'Notify') {
      const toast = notify(message.text, message.error)
      return toast === undefined ? $.model : $.evolve({ toast })
    }
    if (message._tag === 'ToastDismiss') {
      const dismissed = $.model.toast?.text ?? null
      return $.evolve({ toast: null, dismissedReadFailure: dismissed })
    }
    if (message._tag === 'ResetStart') return $.evolve({ resetRevision: message.revision, targetId: null })
    if (message._tag === 'ResetCancel') return $.model.busy ? $.model : $.evolve({ resetRevision: null })
    if (message._tag === 'ResetConfirm') {
      return $.model.resetRevision === null
        ? $.model
        : $.evolve({ busy: true }).run(ResetAllCommand.make({ edit: props.edit, revision: $.model.resetRevision }))
    }
    if (message._tag === 'RequestClose') {
      if ($.model.busy) return $.model
      if ($.model.resetRevision !== null) return $.evolve({ resetRevision: null })
      if ($.model.targetId !== null) return $.evolve({ targetId: null, focusTick: $.model.focusTick + 1 })
      props.actions.close()
      return $.model
    }
    // ResetSettled
    const result = message.result
    const closed = result.status === 'saved' || result.status === 'stale'
    const text = resetOutcomeText(result, $.reads.catalog, t, $.props.runtime)
    const toast = notify(text, result.status !== 'saved')
    return $.evolve({
      busy: false,
      ...closed ? { resetRevision: null } : {},
      ...toast === undefined ? {} : { toast },
    })
  },
  view: (h, model) => {
    const { t } = h.props
    const state = h.reads.store
    const config = h.reads.config
    const catalog = h.reads.catalog
    const fixed = h.reads.fixed
    const open = state.open
    const query = state.query
    const targetRow = model.targetId === null ? undefined : catalog.find(row => row.id === model.targetId)
    const modifiedCount = Object.keys(config.document.profiles[`${h.props.runtime}:${h.props.platform}`] ?? {}).length
    const entryIndex = new TextSearchIndex([
      ...catalog.map(row => ({
        ...row,
        names: [...row.aliases, row.keys.filter(key => key !== '+').join('+'), row.keys.filter(key => key !== '+').join(''), row.aria ?? '', row.aria?.replace('Meta', 'Cmd') ?? ''],
        group: 'application' as const,
      })),
      ...fixed.map(row => ({ ...row, names: [row.id, row.keys.join(' ')] })),
    ].sort((left, right) => Number(left.id === 'response.stop') - Number(right.id === 'response.stop')
      || (coreActionOrder.get(left.id) ?? coreActionOrder.size) - (coreActionOrder.get(right.id) ?? coreActionOrder.size)
      || Number(left.id > right.id) - Number(left.id < right.id)), row => ({ fuzzy: [row.label, ...row.names] }))
    const matches = entryIndex.search(query)
    const readFailure = open && config.status === 'unreadable'
      ? shortcutReadFailure(config, h.props.runtime, t)
      : null
    const readToast = readFailure !== null && readFailure !== model.dismissedReadFailure
      ? { text: readFailure, error: true, seq: -1 }
      : null
    const toast = model.toast ?? readToast
    const groups = ['application', 'input', 'menus', 'approval'] as const
    const closeReference = () => ReferenceMessage.RequestClose()
    return h.div.children(
      Modal(h, {
        props: {
          open,
          title: t('title'),
          headless: true,
          shortcutModal: 'shortcuts',
          className: css.dialog ?? '',
        },
        onEmit: { RequestedClose: closeReference },
        slots: {
          body: h.div.class(css.contents).children(
            h.header.class(css.header).children(
              h.h2.class(css.title).children(t('title')),
              h.button.attr('type', 'button').class(css.close).attr('aria-label', t('close'))
                .prop('disabled', model.busy).on('click', closeReference())
                .children(IconCloseOutlineRegular(h, { key: 'close', props: { size: 14 } })),
            ),
            h.div.class(css.searchRow).children(
              h.div.class(css.searchField).attr('role', 'search').attr('aria-label', t('search')).children(
                h.svg.attr('class', css.searchIcon).attr('width', '14').attr('height', '14')
                  .attr('viewBox', '0 0 14 14').attr('fill', 'none').attr('aria-hidden', 'true').children(
                    h.path.attr('d', 'M10.28 5.86536C10.28 3.41381 8.29245 1.42644 5.84094 1.42627C3.38929 1.42627 1.40186 3.4137 1.40186 5.86536C1.40203 8.31686 3.38939 10.3044 5.84094 10.3044C8.29234 10.3043 10.2799 8.31676 10.28 5.86536ZM11.4174 5.86536C11.4172 8.94498 8.92057 11.4416 5.84094 11.4418C2.76117 11.4418 0.263843 8.94509 0.263672 5.86536C0.263672 2.78548 2.76106 0.288086 5.84094 0.288086C8.92067 0.288258 11.4174 2.78559 11.4174 5.86536Z').attr('fill', 'currentColor'),
                    h.path.attr('d', 'M13.7372 12.9078L12.9323 13.7127L9.9732 10.7536L10.7781 9.94867L13.7372 12.9078Z').attr('fill', 'currentColor'),
                  ),
                h.input.class(css.search).attr('type', 'search').attr('data-modal-autofocus', '')
                  .attr('aria-label', t('search')).attr('placeholder', t('search'))
                  .value(query).on('input', ({ value }: { readonly value: string }) => ReferenceMessage.Search({ value }))
                  .onMount(FocusOnTick({ tick: model.focusTick })),
                query !== '' && h.button.attr('type', 'button').class(css.clearSearch)
                  .attr('aria-label', t('clear-search')).on('click', ReferenceMessage.ClearSearch())
                  .children(IconCloseOutlineRegular(h, { key: 'clear-search', props: { size: 10 } })),
              ),
            ),
            h.div.class(css.list).attr('aria-busy', config.status === 'loading' ? 'true' as const : 'false' as const).children(
              groups.map((group) => {
                const rows = matches.filter(row => row.group === group)
                if (rows.length === 0) return null
                return h.section.key(group).attr('aria-label', t(group)).children(
                  group !== 'application' && h.h3.class(css.group).children(t(group)),
                  h.ul.class(css.rows).children(rows.map((row) => {
                    const editable = 'modified' in row
                    const editorSlot = (() => {
                      if (model.targetId !== row.id || targetRow === undefined || !('modified' in targetRow)) {
                        return h.span.children(
                          h.span.class(css.rowActions).children(ShortcutIcon(h, { kind: 'edit' })),
                          row.keys.length === 0
                            ? h.span.class(css.unbound).children(t('unbound'))
                            : ShortcutKeys(h, { keys: row.keys, className: css.keyBadge }),
                        )
                      }
                      return ShortcutEditor(h, {
                        key: row.id,
                        props: {
                          target: {
                            id: targetRow.id,
                            label: targetRow.label,
                            binding: targetRow.binding,
                            keys: targetRow.keys,
                          } satisfies ShortcutEditorTarget,
                          catalog,
                          fixed,
                          config,
                          runtime: h.props.runtime,
                          platform: h.props.platform,
                          edit: h.props.edit,
                          recording: h.props.recording,
                          describeBinding: h.props.describeBinding,
                          t: (key, params) => t(key as never, params),
                        },
                        onEmit: {
                          Close: () => ReferenceMessage.EditorClose(),
                          Saved: () => ReferenceMessage.EditorSaved(),
                          Error: ({ message }) => ReferenceMessage.EditorError({ message }),
                          Busy: ({ busy }) => ReferenceMessage.Busy({ busy }),
                        },
                      })
                    })()
                    // A fixed row shows its keys; an editable one shows the editor or the edit affordance.
                    const bindingSlot = editable
                      ? editorSlot
                      : ShortcutKeys(h, { keys: row.keys, className: css.fixedKeyBadge })
                    return h.li.key(row.id).class(css.row).children(
                      editable && model.targetId !== row.id && h.button.attr('type', 'button').class(css.rowButton)
                        .attr('aria-label', t('edit-label', { command: row.label }))
                        .prop('disabled', model.busy || config.status !== 'ready')
                        .on('click', ReferenceMessage.SetTarget({ id: row.id })),
                      h.span.class(css.commandLabel).children(row.label),
                      h.span.class(css.binding).children(bindingSlot),
                    )
                  })),
                )
              }),
              matches.length === 0 && h.p.class(css.hint).attr('role', 'status').children(t('empty')),
            ),
            h.footer.class(css.footer).children(
              h.button.attr('type', 'button').class(css.resetAll).attr('data-shortcut-reset-all', '')
                .prop('disabled', model.busy || config.status !== 'ready' || modifiedCount === 0)
                .on('click', ReferenceMessage.ResetStart({ revision: config.revision }))
                .children(IconRefreshOutlineRegular(h, { props: { size: 12 } }), t('reset-all')),
              modifiedCount > 0 && h.span.class(css.modifiedCount).children(t('modified-count', { count: modifiedCount })),
            ),
            // The confirmation nests inside the reference dialog, which the host stacks above;
            // two dialogs cannot be siblings of one view.
            Modal(h, {
              props: {
                open: open && model.resetRevision !== null,
                title: t('reset-title'),
                description: t('reset-description'),
                closeLabel: t('close-confirmation'),
              },
              onEmit: { RequestedClose: () => ReferenceMessage.ResetCancel() },
              slots: {
                footer: [
                  Button(h).attr('data-modal-autofocus', '')
                    .prop('disabled', model.busy).on('click', ReferenceMessage.ResetCancel()).children(t('cancel')),
                  Button(h, { variant: 'primary' }).prop('disabled', model.busy || config.status !== 'ready')
                    .on('click', ReferenceMessage.ResetConfirm())
                    .children(t('reset')),
                ],
              },
            }),
          ).onMount(FocusDialog({
            editing: model.targetId !== null, open, confirming: model.resetRevision !== null, busy: model.busy,
          })),
        },
      }),
      toast !== null && Toast(h, {
        key: `${toast.seq}:${toast.text}`,
        props: { text: toast.text },
        onEmit: { Done: () => ReferenceMessage.ToastDismiss() },
        slots: { icon: ShortcutIcon(h, { kind: toast.error ? 'error' : 'success', className: toast.error ? css.toastError : css.toastSuccess }) },
      } as never),
    )
  },
})
