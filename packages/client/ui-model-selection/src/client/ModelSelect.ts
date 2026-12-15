/**
 * ModelSelect: the composer's named model seat. Two-level selection:
 * the root menu is the Model / Effort row pair, each drilling into its own
 * list over the shared directory and the selected model's effort levels.
 */
import { Command, Component, Mount, UiSchema } from '@effect/ui'
import { Effect, Queue, Schema, Stream } from 'effect'
import { Html } from '@effect/ui/html'
import { atomRead, createSnapshotStore, SnapshotAtoms, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { Atom } from 'effect/reactivity'
import {
  componentProps, IconCheckOutlineRegular, IconChevronDownOutlineRegular, IconChevronRightOutlineRegular,
  IconCloseFillRegular, IconWarningOutlineRegular, IconDataOutlineRegular, Input, menuSurface, MenuGroup,
  observeStickyMenuGroups, StateDot, Tag, Toast,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import type { ModelReasoningEffort, ModelSelection } from '@deepseek-ai/dsh-api-remotes/client'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import type { ModelLabelOwner, ModelMenuControls, ModelMenuPaneRef, ModelSelectInjected } from './slots.ts'
import css from './ModelSelect.module.css'
import { TextSearchIndex } from '@deepseek-ai/dsh-util-text-search'
import { orderModelProviders } from './provider-order.ts'
import type { ModelDirectoryState } from './directory.ts'

interface EffortChoice {
  key: string
  effort: string | undefined
  label: string
}

/** Complete composer-seat props. */
export type ModelSelectProps = ComposedProps<
  'conversation.input.model', string,
  'conversation.input.model.label' | 'conversation.input.model.options' | 'conversation.input.model.pane',
  undefined, ModelSelectInjected, never, 'model'
>

interface Interaction {
  detail: string | null
  dismissSeq: number
  failure: { seq: number; text: string } | null
}

const Local = atomRead('ModelSelect.interaction', (value: Interaction) => value)

const Directory = atomRead('ModelSelect.directory', (value: ModelDirectoryState) => value)
const PatchStyle = { overflow: 'visible' } as const

const SelectMessage = UiSchema.TaggedEnum({
  Toggle: {},
  Close: {},
  CloseFocus: {},
  DrillModel: {},
  DrillEffort: {},
  DrillDetail: { key: Schema.String },
  Back: {},
  Search: { value: Schema.String },
  ClearSearch: {},
  Highlight: { index: Schema.Number },
  Choose: { provider: Schema.String, model: Schema.String },
  ChooseEffort: { effort: Schema.optional(Schema.String) },
  Reload: {},
  Dismissed: {},
  ReportFailure: { text: Schema.String },
  Settled: { result: Schema.NullOr(componentProps<RemoteResult<void>>()) },
  ToastDismiss: {},
})

const ModelModel = Schema.Struct({
  open: Schema.Boolean,
  pane: Schema.Literals(['root', 'model', 'effort', 'detail']),
  detailKey: Schema.String,
  query: Schema.String,
  highlighted: Schema.NullOr(Schema.Number),
  selectionFocus: Schema.Boolean,
  lastAction: Schema.Literals(['load', 'select']),
  toast: Schema.NullOr(Schema.Struct({ seq: Schema.Number, text: Schema.String })),
  focusTick: Schema.Number,
  dismissSeen: Schema.Number,
  interaction: componentProps<SnapshotStore<Interaction>>(),
  atom: componentProps<Atom.Atom<Interaction>>(),
})

const SelectCommand = Command.make('ModelSelect.select', {
  args: Schema.Struct({
    selection: componentProps<ModelSelection>(),
    select: Schema.declare<ModelSelectInjected['select']>((value): value is ModelSelectInjected['select'] => typeof value === 'function'),
  }),
}, ({ selection, select }) => Effect.promise(() => select(selection)).pipe(
  Effect.map(result => ({ _tag: 'Settled' as const, result: result ?? null })),
))

/** Pointer and focus containment for the portaled menu. */
const Dismiss = Mount.makeStream('ModelSelect.dismiss', {
  args: Schema.Struct({ open: Schema.Boolean, menuId: Schema.String }),
}, (node: HTMLElement, initial, changes) => Stream.callback<typeof SelectMessage.Type>(queue => Effect.gen(function*() {
  let current = initial
  const document = node.ownerDocument
  const menu = (): HTMLElement | null => document.getElementById(current.menuId)
  const outside = (event: Event): void => {
    if (!current.open || !(event.target instanceof Node)) return
    if (node.contains(event.target) || menu()?.contains(event.target) === true) return
    Queue.offerUnsafe(queue, { _tag: 'Close' })
  }
  const focusout = (event: FocusEvent): void => {
    if (!current.open) return
    const next = event.target
    if (next instanceof Node && !node.contains(next) && menu()?.contains(next) !== true) {
      Queue.offerUnsafe(queue, { _tag: 'Close' })
    }
  }
  document.addEventListener('pointerdown', outside)
  document.addEventListener('mousedown', outside)
  document.addEventListener('focusin', focusout)
  yield* Effect.addFinalizer(() => Effect.sync(() => {
    document.removeEventListener('pointerdown', outside)
    document.removeEventListener('mousedown', outside)
    document.removeEventListener('focusin', focusout)
  }))
  yield* Stream.runForEach(changes, next => Effect.sync(() => { current = next }))
})))

/** Keyboard routing needed by the menu's rows and search field. */
const Keys = Mount.makeStream('ModelSelect.keys', {
  args: Schema.Struct({
    open: Schema.Boolean,
    pane: Schema.Literals(['root', 'model', 'effort', 'detail']),
    showSearch: Schema.Boolean,
    detailKey: Schema.String,
    menuId: Schema.String,
    visibleCount: Schema.Number,
    activeIndex: Schema.Number,
    rowPrefix: Schema.String,
  }),
}, (node: HTMLElement, initial, changes) => Stream.callback<typeof SelectMessage.Type>(queue => Effect.gen(function*() {
  let current = initial
  const document = node.ownerDocument
  const menu = (): HTMLElement | null => document.getElementById(current.menuId)
  const rows = (): HTMLButtonElement[] => Array.from(menu()?.querySelectorAll<HTMLButtonElement>(
    'button[role="menuitem"]:not([disabled]), button[role="menuitemradio"]:not([disabled]), button[role="switch"]:not([disabled])',
  ) ?? [])
  const focusRow = (offset: number): void => {
    const items = rows()
    if (items.length === 0) return
    const active = items.findIndex(item => item === document.activeElement)
    let next: number
    if (active === -1) next = offset > 0 ? 0 : items.length - 1
    else next = (active + offset + items.length) % items.length
    items[next]?.focus()
  }
  const keydown = (event: KeyboardEvent): void => {
    if (event.isComposing || !(event.target instanceof Node)) return
    const target = event.target
    const inMenu = menu()?.contains(target) === true
    if (!inMenu && !node.contains(target)) return
    if (event.key === 'Escape' && current.open) {
      event.preventDefault()
      if (current.pane === 'detail' || current.pane !== 'root') Queue.offerUnsafe(queue, { _tag: 'Back' })
      else Queue.offerUnsafe(queue, { _tag: 'CloseFocus' })
      return
    }
    if (!current.open) return
    if (current.pane === 'detail' && event.key === 'Tab') {
      event.preventDefault()
      Queue.offerUnsafe(queue, { _tag: 'CloseFocus' })
      return
    }
    if (current.pane === 'model' && current.showSearch && target instanceof HTMLInputElement
      && (event.key === 'Enter' || (event.key === 'Tab' && !event.shiftKey))) {
      if (event.key === 'Tab' && current.visibleCount === 0) return
      event.preventDefault()
      if (current.visibleCount > 0) {
        menu()?.querySelector<HTMLButtonElement>(`#${current.rowPrefix}-model-${current.activeIndex}`)?.click()
      }
      return
    }
    if (current.pane === 'model' && current.showSearch
      && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault()
      Queue.offerUnsafe(queue, { _tag: 'Highlight', index: current.activeIndex + (event.key === 'ArrowDown' ? 1 : -1) })
      return
    }
    if (event.key === 'Tab') {
      event.preventDefault()
      if (event.shiftKey) {
        if (current.pane !== 'root') Queue.offerUnsafe(queue, { _tag: 'Back' })
        else Queue.offerUnsafe(queue, { _tag: 'CloseFocus' })
        return
      }
      const focused = document.activeElement
      if (focused instanceof HTMLButtonElement && rows().includes(focused)) { focused.click(); return }
      if (focused === node.querySelector('button')) return
      event.preventDefault()
      if (current.pane === 'model' && current.showSearch) {
        menu()?.querySelector<HTMLElement>('[role="searchbox"]')?.focus()
        return
      }
      const checked = menu()?.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"]:not([disabled])')
      ;(checked ?? rows().find(row => !row.disabled))?.focus()
      return
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      focusRow(event.key === 'ArrowDown' ? 1 : -1)
    }
  }
  document.addEventListener('keydown', keydown, true)
  yield* Effect.addFinalizer(() => Effect.sync(() => { document.removeEventListener('keydown', keydown, true) }))
  yield* Stream.runForEach(changes, next => Effect.sync(() => { current = next }))
})))

/** Focus the search field when the model pane opens. */
const FocusSearch = Mount.make('ModelSelect.focusSearch', {
  args: { pane: Schema.String, showSearch: Schema.Boolean, mobile: Schema.Boolean },
}, (node: HTMLElement, args, changes) => Effect.gen(function*() {
  let current = args
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    if (next.pane === 'model' && next.showSearch && !next.mobile && next.pane !== current.pane) {
      (node as HTMLInputElement).focus({ preventScroll: true })
    }
    current = next
  }))
  return Component.noop
}))

/** Keep the highlighted row in view. */
const ScrollActive = Mount.make('ModelSelect.scrollActive', {
  args: { index: Schema.Number, count: Schema.Number },
}, (node: HTMLElement, args, changes) => Effect.gen(function*() {
  let current = args
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    if (next.index !== current.index || next.count !== current.count) {
      node.querySelector<HTMLElement>('[data-highlighted]')?.scrollIntoView({ block: 'nearest' })
    }
    current = next
  }))
  return Component.noop
}))

/** Observe sticky provider headings while the grouped list is mounted. */
const StickyGroups = Mount.make('ModelSelect.stickyGroups', { args: { signature: Schema.String } }, (node, _args) =>
  Effect.acquireRelease(
    Effect.sync(() => observeStickyMenuGroups(node as HTMLElement)),
    dispose => Effect.sync(dispose),
  ).pipe(Effect.as(Component.noop)))

/** Focus return after a selection or dismissal. */
const FocusTrigger = Mount.make('ModelSelect.focusTrigger', { args: { tick: Schema.Number } }, (node, args, changes) => Effect.gen(function*() {
  let current = args.tick
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    if (next.tick !== current) (node as HTMLButtonElement).focus({ preventScroll: true })
    current = next.tick
  }))
  return Component.noop
}))

/**
 * Render the composer model seat.
 * @param h - the owning view helper.
 * @param model - menu pane, search, highlight, and toast state.
 * @returns the trigger and, while open, the two-level menu.
 */
export const ModelSelect = Html.component({
  name: 'ModelSelect',
  props: componentProps<ModelSelectProps>(),
  model: ModelModel,
  message: SelectMessage,
  reads: {
    state: { owner: Directory, select: (_model, props) => props.sources.directory },
    local: { owner: Local, select: model => model.atom },
  },
}).make({
  init: () => {
    const interaction = createSnapshotStore<Interaction>({ detail: null, dismissSeq: 0, failure: null })
    const atoms = new SnapshotAtoms()
    return {
      open: false, pane: 'root' as const, detailKey: '', query: '', highlighted: null,
      selectionFocus: false, lastAction: 'load' as const, toast: null, focusTick: 0, dismissSeen: 0,
      interaction, atoms, atom: atoms.of(interaction),
    }
  },
  update: ($, message) => {
    const state = $.reads.state
    const props = $.props
    const { t } = props
    const pane = $.model.pane
    const local = $.reads.local
    const clearDetail = (): void => { $.model.interaction.update((state) => { state.detail = null }) }
    if (message._tag === 'Toggle') {
      if ($.model.open) {
        clearDetail()
        return $.evolve({ open: false, pane: 'root', focusTick: $.model.focusTick + 1, dismissSeen: local.dismissSeq })
      }
      props.load()
      return $.evolve({ open: true, pane: 'root', query: '', highlighted: null, selectionFocus: false, lastAction: 'load', dismissSeen: local.dismissSeq })
    }
    if (message._tag === 'Close') return $.evolve({ open: false, pane: 'root', dismissSeen: local.dismissSeq })
    if (message._tag === 'CloseFocus') {
      clearDetail()
      return $.evolve({ open: false, pane: 'root', focusTick: $.model.focusTick + 1, dismissSeen: local.dismissSeq })
    }
    if (message._tag === 'DrillModel') return $.evolve({ pane: 'model', query: '', highlighted: null })
    if (message._tag === 'DrillEffort') return $.evolve({ pane: 'effort', query: '', highlighted: null })
    if (message._tag === 'DrillDetail') return $.evolve({ pane: 'detail', detailKey: message.key })
    if (message._tag === 'Back') {
      clearDetail()
      return $.evolve({ pane: 'root', query: '', highlighted: null })
    }
    if (message._tag === 'Search') return $.evolve({ query: message.value, highlighted: 0 })
    if (message._tag === 'ClearSearch') return $.evolve({ query: '', highlighted: null })
    if (message._tag === 'Highlight') return $.evolve({ highlighted: message.index })
    if (message._tag === 'Reload') { props.load(); return $.evolve({ lastAction: 'load' }) }
    if (message._tag === 'ToastDismiss') {
      $.model.interaction.update((state) => { state.failure = null })
      return $.evolve({ toast: null })
    }
    if (message._tag === 'Dismissed') {
      clearDetail()
      return $.evolve({ open: false, pane: 'root', focusTick: $.model.focusTick + 1, dismissSeen: local.dismissSeq })
    }
    if (message._tag === 'ReportFailure') {
      return $.model
    }
    if (message._tag === 'Settled') {
      const result = message.result
      if (result === null) return $.model
      if (result.ok) {
        return $.evolve({ selectionFocus: true, open: false, pane: 'root', focusTick: $.model.focusTick + 1 })
      }
      const error = result.error
      const text = error.code === 'session/writer-held'
        ? t('error.sessionInUse')
        : t('error.action', { message: `${error.code}: ${error.message}` })
      return $.evolve({ lastAction: 'select', toast: { seq: ($.model.toast?.seq ?? 0) + 1, text } })
    }
    if (message._tag === 'ChooseEffort') {
      if (state.current === null) return $.model
      const effort = message.effort
      const selection: ModelSelection = {
        provider: state.current.provider,
        model: state.current.model,
        ...effort === undefined ? {} : { reasoningEffort: effort },
      }
      return $.evolve({ selectionFocus: true }).run(SelectCommand.make({ selection, select: props.select }))
    }
    // Choose a provider/model pair from the visible list.
    const provider = message.provider
    const modelId = message.model
    if (state.current?.provider === provider && state.current.model === modelId) {
      return $.evolve({ selectionFocus: true, open: false, pane: 'root', focusTick: $.model.focusTick + 1 })
    }
    const model = state.groups.find(group => group.id === provider)?.models.find(entry => entry.id === modelId)
    const selection: ModelSelection = {
      provider,
      model: modelId,
      ...model?.reasoning?.defaultEffort === undefined ? {} : { reasoningEffort: model.reasoning.defaultEffort },
    }
    void pane
    return $.evolve({ selectionFocus: true }).run(SelectCommand.make({ selection, select: props.select }))
  },
  view: (h, model) => {
    const { t, available, resolveText } = h.props
    if (!available) return h.span.attr('hidden', '')
    const state = h.reads.state
    const local = h.reads.local
    const open = model.open && local.dismissSeq === model.dismissSeen
    const pane = local.detail !== null ? 'detail' as const : model.pane
    const detailKey = local.detail ?? model.detailKey
    const toast = local.failure ?? model.toast
    const id = h.id('model')
    const menuId = `${id}-menu`
    const anchorStyle = { '--dsh-model-anchor': `--dsh-model-${id}` } as const
    const groups = orderModelProviders(state.groups).map(group => ({ ...group, provider: { id: group.id, name: group.name } }))
    const choices = groups.flatMap(group => group.models.map(entry => ({
      group,
      model: entry,
      selection: {
        provider: group.id,
        model: entry.id,
        ...entry.reasoning?.defaultEffort === undefined ? {} : { reasoningEffort: entry.reasoning.defaultEffort },
      } satisfies ModelSelection,
    })))
    const showSearch = choices.length > 4
    const groupIndexes = groups.map(group => ({
      group,
      index: new TextSearchIndex(group.models, entry => ({ fuzzy: [entry.name, entry.id], substring: [entry.description] })),
    }))
    const filteredGroups = groupIndexes.map(({ group, index }) => ({
      ...group, models: index.search(showSearch ? model.query : ''),
    })).filter(group => group.models.length > 0)
    const visibleModels = filteredGroups.flatMap(group => group.models.map(entry => ({ provider: group.id, model: entry.id })))
    const currentVisibleIndex = visibleModels.findIndex(entry =>
      entry.provider === state.current?.provider && entry.model === state.current.model)
    const activeModelIndex = Math.max(0, Math.min(model.highlighted ?? Math.max(0, currentVisibleIndex), visibleModels.length - 1))
    const selectedIndex = state.current === null ? -1
      : choices.findIndex(choice => choice.selection.provider === state.current?.provider && choice.selection.model === state.current.model)
    const currentChoice = choices[selectedIndex]
    const reasoning = currentChoice?.model.reasoning
    const effectiveEffort = state.current?.reasoningEffort ?? reasoning?.defaultEffort
    let effortLabel: string | undefined
    if (currentChoice !== undefined) {
      if (reasoning === undefined) effortLabel = state.retainedEffort
      else if (effectiveEffort === undefined) effortLabel = t('effort.providerDefault')
      else effortLabel = reasoning.efforts.find((level: ModelReasoningEffort) => level.id === effectiveEffort)?.name ?? effectiveEffort
    }
    const effortChoices: readonly EffortChoice[] = (() => {
      if (reasoning === undefined) return []
      const defaultChoice: readonly EffortChoice[] = reasoning.defaultEffort === undefined
        ? [{ key: 'provider-default', effort: undefined, label: t('effort.providerDefault') }]
        : []
      return [
        ...defaultChoice,
        ...reasoning.efforts.map((effort: ModelReasoningEffort) => ({ key: `effort:${effort.id}`, effort: effort.id, label: effort.name })),
      ]
    })()
    const pending = state.pending
    const busy = pending !== null
    const waiting = currentChoice === undefined && state.status === 'loading'
    const modelLabel = waiting ? t('trigger.loading') : currentChoice?.model.name ?? t('trigger.fallback')
    const triggerLabel = effortLabel === undefined ? modelLabel : `${modelLabel} · ${effortLabel}`
    let triggerAria: string
    if (waiting) triggerAria = t('trigger.loading')
    else if (currentChoice === undefined) triggerAria = t('trigger.selectAria')
    else if (effortLabel === undefined) triggerAria = t('trigger.aria', { model: modelLabel })
    else triggerAria = t('trigger.ariaEffort', { model: modelLabel, effort: effortLabel })
    const interaction = model.interaction
    const controls: ModelMenuControls & { openPane: (pane: ModelMenuPaneRef) => void } = {
      locked: h.props.locked || busy,
      dismiss: () => { interaction.update((state) => { state.dismissSeq++ }) },
      reportFailure: (text: string) => {
        interaction.update((state) => { state.failure = { seq: (state.failure?.seq ?? 0) + 1, text } })
      },
      openPane: (next: ModelMenuPaneRef) => {
        interaction.update((state) => { state.detail = next.key })
      },
    }
    const renderModelLabel = (
      provider: ModelLabelOwner['provider'], entry: ModelLabelOwner['model'],
      placement: ModelLabelOwner['placement'], selected: boolean,
    ) => h.span.attr('data-provider-id', provider.id).attr('data-model-id', entry.id).children(
      h.props.renderSlot(h, 'conversation.input.model.label', { provider, model: entry, placement, selected }, {
        fallback: (entry.badge === undefined ? h.span.children(entry.name) : h.span.class(css.badgedName).children(
          placement === 'trigger' && h.span.children(
            Tag(h, { className: css.badge, tone: entry.badge.tone }).children(resolveText(entry.badge.text)), ' ',
          ),
          h.span.class(css.badgedNameText).children(entry.name),
          placement !== 'trigger' && h.span.children(
            ' ', Tag(h, { className: css.badge, tone: entry.badge.tone }).children(resolveText(entry.badge.text)),
          ),
        )) as never,
      }),
    )
    const chevronClass = open ? `${css.chevron} ${css.chevronOpen}` : css.chevron
    return h.div.class(css.root)
      .onMount(Dismiss({ open, menuId }))
      .children(
        h.span.key('model-keys').style({ display: 'contents' }).onMount(Keys({
          open, pane, showSearch, detailKey, menuId,
          visibleCount: visibleModels.length, activeIndex: activeModelIndex, rowPrefix: id,
        })),
        h.button.attr('type', 'button').class(css.trigger).style(anchorStyle)
          .attr('aria-label', triggerAria).attr('aria-haspopup', 'menu')
          .attr('aria-expanded', open ? 'true' as const : 'false' as const)
          .attr('aria-controls', open ? menuId : undefined).attr('title', triggerLabel)
          .attr('aria-busy', busy ? 'true' as const : 'false' as const)
          .attr('data-selection-focus', model.selectionFocus ? '' : undefined)
          .prop('disabled', h.props.locked).on('click', { _tag: 'Toggle' })
          .onMount(FocusTrigger({ tick: model.focusTick }))
          // One view places several instances of the same icon or spinner, and the
          // renderer requires a distinct child path per instance.
          .children(
            IconDataOutlineRegular(h, { key: 'trigger-icon', props: { className: css.triggerIcon, size: 16 } }),
            h.span.class(css.triggerLabel).children(
              currentChoice === undefined ? modelLabel : renderModelLabel(currentChoice.group.provider, currentChoice.model, 'trigger', true),
            ),
            effortLabel !== undefined && h.span.class(css.triggerEffort).children(effortLabel),
            busy
              ? StateDot(h, { key: 'trigger-state', props: { state: 'ongoing' } })
              : IconChevronDownOutlineRegular(h, { props: { className: chevronClass } }),
          ),
        open && menuSurface(h, {
          id: menuId,
          role: pane === 'model' || pane === 'detail' ? 'group' : 'menu',
          className: `${css.menu} ${pane === 'root' || pane === 'detail' ? css.settingsMenu : ''}`,
          style: { ...anchorStyle, ...PatchStyle },
        }).attr('data-model-menu', '').attr('tabindex', pane === 'detail' ? '-1' : undefined)
          .attr('aria-label', pane === 'detail' ? detailKey : t('menu.aria'))
          .attr('aria-busy', state.status === 'loading' || busy ? 'true' as const : 'false' as const)
          .children(
            pane === 'root' && h.div.style({ display: 'contents' }).children(
              h.button.attr('type', 'button').attr('role', 'menuitem').class(css.cell)
                .on('click', { _tag: 'DrillModel' }).children(
                  h.span.class(css.cellLabel).children(t('menu.model')),
                  h.span.class(css.cellValue).children(
                    currentChoice === undefined ? modelLabel : renderModelLabel(currentChoice.group.provider, currentChoice.model, 'menu', true),
                  ),
                  IconChevronRightOutlineRegular(h, { key: 'model-cell-chevron', props: { className: css.cellChevron } }),
                ),
              reasoning !== undefined && h.button.attr('type', 'button').attr('role', 'menuitem').class(css.cell)
                .on('click', { _tag: 'DrillEffort' }).children(
                  h.span.class(css.cellLabel).children(t('menu.effort')),
                  h.span.class(css.cellValue).children(effortLabel),
                  IconChevronRightOutlineRegular(h, { key: 'effort-cell-chevron', props: { className: css.cellChevron } }),
                ),
              h.props.renderSlot(h, 'conversation.input.model.options', controls),
            ),
            pane === 'model' && h.div.style({ display: 'contents' }).children(
              showSearch && h.div.class(css.searchRow).children(
                Input(h, { className: model.query !== '' ? `${css.search} ${css.searchWithQuery}` : css.search },
                  IconDataOutlineRegular(h, { key: 'search-icon', props: { size: 14, className: css.searchIcon } }),
                ).attr('type', 'text').attr('role', 'searchbox').attr('aria-label', t('search.placeholder'))
                  .attr('aria-controls', `${id}-models`)
                  .attr('aria-activedescendant', activeModelIndex < 0 ? undefined : `${id}-model-${activeModelIndex}`)
                  .attr('placeholder', t('search.placeholder')).value(model.query).prop('readOnly', busy)
                  .on('input', ({ value }: { readonly value: string }) => ({ _tag: 'Search', value }))
                  .onMount(FocusSearch({ pane, showSearch, mobile: false })),
                model.query !== '' && h.button.attr('type', 'button').class(css.searchClear)
                  .attr('aria-label', t('search.clear')).prop('disabled', busy)
                  .on('click', { _tag: 'ClearSearch' })
                  .children(IconCloseFillRegular(h, {})),
              ),
              state.status === 'loading' && h.div.class(css.status).children(t('status.loading')),
              state.error !== null && model.lastAction === 'load' && h.div.class(css.error).children(
                h.span.children(t('error.action', { message: state.error })),
                h.button.attr('type', 'button').class(css.retry).on('click', { _tag: 'Reload' }).children(t('retry')),
              ),
              state.failures.map(failure => h.div.key(failure.id).class(css.warning).children(
                h.span.children(t('warning.groupLoad', { name: failure.name, message: failure.message })),
                h.button.attr('type', 'button').class(css.retry).on('click', { _tag: 'Reload' }).children(t('retry')),
              )),
              h.div.attr('id', `${id}-models`).class(css.groups, 'scrollable').attr('role', 'menu')
                .attr('aria-label', t('menu.model')).attr('hidden', filteredGroups.length === 0 ? '' : undefined)
                .onMount(StickyGroups({ signature: `${filteredGroups.length}:${model.query}` }))
                .children(h.div.style({ display: 'contents' })
                  .onMount(ScrollActive({ index: activeModelIndex, count: visibleModels.length }))
                  .children(filteredGroups.map((group) => {
                    return MenuGroup(h, {
                      key: group.id,
                      props: { label: group.provider.name },
                      slots: {
                        rows: group.models.map((entry) => {
                          const index = visibleModels.findIndex(v => v.provider === group.id && v.model === entry.id)
                          const selected = state.current?.provider === group.id && state.current.model === entry.id
                          let rowCheck
                          if (pending?.provider === group.id && pending.model === entry.id) {
                            rowCheck = StateDot(h, { key: 'model-row-state', props: { state: 'ongoing' } })
                          } else if (selected) {
                            rowCheck = IconCheckOutlineRegular(h, {})
                          } else {
                            rowCheck = null
                          }
                          return h.button.key(entry.id).attr('type', 'button').attr('role', 'menuitemradio')
                            .attr('aria-checked', selected ? 'true' as const : 'false' as const)
                            .attr('id', `${id}-model-${index}`).attr('tabindex', showSearch ? '-1' : '0')
                            .attr('data-highlighted', index === activeModelIndex ? '' : undefined)
                            .class(css.option, css.modelOption, selected ? css.selected : undefined, index === activeModelIndex
                              ? css.optionActive : undefined)
                            .attr('title', entry.name).prop('disabled', busy)
                            .on('focus', { _tag: 'Highlight', index })
                            .on('click', { _tag: 'Choose', provider: group.id, model: entry.id })
                            .children(
                              h.span.class(css.optionCopy).children(
                                h.span.class(css.modelName).children(renderModelLabel(group.provider, entry, 'option', selected)),
                              ),
                              h.span.class(css.check).children(rowCheck),
                            )
                        }),
                      },
                    })
                  })),
                ),
              state.status === 'ready' && filteredGroups.length === 0 &&
              h.div.class(css.empty).attr('role', 'status').children(t(choices.length === 0 ? 'empty.models' : 'search.empty')),
            ),
            pane === 'effort' && h.div.style({ display: 'contents' }).children(
              state.error !== null && model.lastAction === 'load' && h.div.class(css.error).children(
                h.span.children(t('error.action', { message: state.error })),
                h.button.attr('type', 'button').class(css.retry).on('click', { _tag: 'Reload' }).children(t('action.reload')),
              ),
              h.div.class(css.groups, 'scrollable').children(
                effortChoices.length === 0
                  ? h.div.class(css.empty).children(t('empty.efforts'))
                  : effortChoices.map((level) => {
                    let effortCheck
                    if (pending !== null && pending.provider === state.current?.provider
                      && pending.model === state.current.model && pending.reasoningEffort === level.effort) {
                      effortCheck = StateDot(h, { key: 'effort-row-state', props: { state: 'ongoing' } })
                    } else if (effectiveEffort === level.effort) {
                      effortCheck = IconCheckOutlineRegular(h, {})
                    } else {
                      effortCheck = null
                    }
                    return h.button.key(level.key).attr('type', 'button').attr('role', 'menuitemradio')
                      .attr('aria-checked', effectiveEffort === level.effort ? 'true' as const : 'false' as const)
                      .class(css.option, effectiveEffort === level.effort ? css.selected : undefined)
                      .prop('disabled', busy)
                      .on('click', { _tag: 'ChooseEffort', effort: level.effort })
                      .children(
                        h.span.class(css.optionCopy).children(h.span.class(css.modelName).children(level.label)),
                        h.span.class(css.check).children(effortCheck),
                      )
                  }),
              ),
            ),
            pane === 'detail' && h.div.class(css.groups, 'scrollable').children(
              h.props.renderSlot(h, 'conversation.input.model.pane', controls, { entryKey: detailKey }),
            ),
          ),
        toast !== null && Toast(h, {
          key: String(toast.seq),
          props: {
            text: toast.text,
            anchor: typeof document === 'undefined' ? null : document.querySelector<HTMLElement>('[data-composer-card]'),
          },
          slots: { icon: IconWarningOutlineRegular(h, {}) },
          onEmit: { Done: () => ({ _tag: 'ToastDismiss' }) },
        }),
      )
  },
})
