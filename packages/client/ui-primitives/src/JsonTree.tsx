import { Command, Component, Mount, UiSchema, type View } from '@effect/ui'
import { Html, HtmlCommand } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { IconCheckOutlineRegular, IconCopyOutlineRegular, IconWrapLinesOutlineRegular } from './icons/index.ts'
import { Menu, MenuPopup } from './Menu.tsx'
import { ariaExpandedAttr } from './aria.ts'
import { componentProps } from './props.ts'
import css from './JsonTree.module.css'

const OBJECT_PREVIEW_LIMIT = 4
const ARRAY_PREVIEW_LIMIT = 5
const PREVIEW_DEPTH_LIMIT = 2

/** Localized copy supplied by the owner of this Cordis-free inspector. */
export interface JsonTreeLabels {
  copyValue: string
  copyJson: string
  copyPath: string
  copyPrettyJson: string
  copyCompactJson: string
  copied: string
  copyFailed: string
  collapseNode: string
  expandNode: string
  copyButtonTitle: (action: string) => string
}

/** Props for the read-only, token-themed JSON tree. */
export interface JsonTreeProps {
  data: object | unknown[]
  label: string
  className?: string | undefined
  /** Maximum visible lines per collapsed string; defaults to 3. */
  collapsedStringLines?: number
  /** Each expansion samples the preference without changing other open strings. */
  stringWrapping?: {
    label: string
    getDefault: () => boolean
    setDefault: (wrapped: boolean) => void
  } | undefined
  copyable?: boolean
  expandTopLevel?: boolean
  labels: JsonTreeLabels
}

type JsonPath = readonly (number | string)[]
type CopyMode = 'json' | 'path' | 'prettyJson' | 'value'
interface RowTarget { path: JsonPath; value: unknown }
interface CopySnapshot {
  id: string
  target: RowTarget
  state: 'idle' | 'copied' | 'failed'
  menuOpen: boolean
}
interface StringState { expanded: boolean; wrapped: boolean; truncated: boolean }
type Entry = readonly [string, unknown]
interface TreeModel {
  data: object
  expandTopLevel: boolean
  expanded: Readonly<Record<string, boolean>>
  strings: Readonly<Record<string, StringState>>
  tabStopId: string | null
  copy: CopySnapshot | undefined
  sequence: number
  /** Per-instance projection cache keeps pointer feedback from re-reading JSON getters. */
  entries: WeakMap<object, readonly Entry[]>
}

const Target = Schema.Struct({ path: Schema.Array(Schema.Union([Schema.String, Schema.Number])), value: Schema.Unknown })
const Message = UiSchema.TaggedEnum({
  Hover: { target: Target },
  ClearCopy: {},
  CloseMenu: {},
  OpenMenu: { target: Target },
  Copy: { target: Target, mode: Schema.Literals(['json', 'path', 'prettyJson', 'value']) },
  Copied: { sequence: Schema.Number, state: Schema.Literals(['copied', 'failed']) },
  ResetCopy: { sequence: Schema.Number },
  Expand: { id: Schema.String, expanded: Schema.Boolean },
  Focus: { id: Schema.String },
  Walk: { id: Schema.String, direction: Schema.Number },
  ExpandString: { id: Schema.String, expanded: Schema.Boolean },
  WrapString: { id: Schema.String },
  MeasuredString: { id: Schema.String, truncated: Schema.Boolean },
})
type Message = typeof Message.Type

function isExpandableValue(value: unknown): value is object | unknown[] {
  return typeof value === 'object' && value !== null && !(value instanceof Date)
}

function entriesOf(value: object | unknown[]): readonly Entry[] {
  if (Array.isArray(value)) return value.map((item, index) => [String(index), item] as const)
  return Object.keys(value).map(key => [key, (value as Record<string, unknown>)[key]] as const)
}

function cachedEntries(model: TreeModel, value: object): readonly Entry[] {
  let entries = model.entries.get(value)
  if (entries === undefined) {
    entries = entriesOf(value)
    model.entries.set(value, entries)
  }
  return entries
}

function bracketOf(value: object): readonly [string, string] {
  return Array.isArray(value) ? ['[', ']'] : ['{', '}']
}

function fieldText(field: string): string { return field === '' ? '""' : field }
function pathId(path: JsonPath): string {
  return path.map(part => typeof part === 'number' ? `n${String(part)}` : `s${String(part.length)}:${part}`).join('/')
}
function formattedPath(path: JsonPath): string {
  return path.reduce<string>((result, part) => {
    if (typeof part === 'number') return `${result}[${String(part)}]`
    return /^[A-Za-z_$][\w$]*$/.test(part) ? `${result}.${part}` : `${result}[${JSON.stringify(part)}]`
  }, '$')
}
function copyText(target: RowTarget, mode: CopyMode): string {
  if (mode === 'path') return formattedPath(target.path)
  if (mode === 'prettyJson') return JSON.stringify(target.value, null, 2)
  if (mode === 'json') return JSON.stringify(target.value)
  if (typeof target.value === 'string') return target.value
  if (typeof target.value === 'undefined') return 'undefined'
  if (typeof target.value === 'bigint') return target.value.toString()
  if (typeof target.value === 'symbol') return target.value.description ?? 'Symbol'
  if (typeof target.value === 'function') return target.value.name || 'Function'
  return JSON.stringify(target.value)
}

const CopyValue = Command.make('JsonTree.CopyValue', {
  args: { target: Target, mode: Schema.Literals(['json', 'path', 'prettyJson', 'value']), sequence: Schema.Number },
  mode: 'switch',
}, ({ target, mode, sequence }) => Effect.tryPromise(() => navigator.clipboard.writeText(copyText(target, mode))).pipe(
  Effect.match({
    onSuccess: () => Message.Copied({ sequence, state: 'copied' }),
    onFailure: () => Message.Copied({ sequence, state: 'failed' }),
  }),
))
const ResetCopy = Command.make('JsonTree.ResetCopy', {
  args: { sequence: Schema.Number }, mode: 'switch',
}, ({ sequence }) => Effect.sleep(1_500).pipe(Effect.as(Message.ResetCopy({ sequence }))))

const MeasureString = Mount.makeStream('JsonTree.MeasureString', {
  args: { lines: Schema.Number, value: Schema.String },
}, (content: HTMLSpanElement, _args, changes) => Stream.callback<boolean>(queue => Effect.gen(function*() {
  let disconnect = (): void => { }
  yield* Effect.addFinalizer(() => Effect.sync(() => { disconnect() }))
  yield* Stream.runForEach(changes, ({ lines }) => Effect.sync(() => {
    disconnect()
    const measure = () => {
      const lineHeight = Number.parseFloat(getComputedStyle(content).lineHeight)
      Queue.offerUnsafe(queue, content.scrollHeight > lineHeight * lines)
    }
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure)
    observer?.observe(content)
    disconnect = () => { observer?.disconnect() }
  }))
})))

const ConstrainString = Mount.make('JsonTree.ConstrainString', {
  args: { value: Schema.String },
}, (raw: HTMLPreElement, _args, changes) => Effect.gen(function*() {
  const clips: HTMLElement[] = []
  const tree = raw.closest<HTMLElement>(`.${css.root}`)
  for (let parent = tree?.parentElement ?? null; parent !== null; parent = parent.parentElement) {
    if (/auto|scroll|hidden|clip/.test(getComputedStyle(parent).overflowY)) clips.push(parent)
  }
  const measure = () => {
    let top = 0
    let bottom = window.innerHeight
    for (const clip of clips) {
      const rect = clip.getBoundingClientRect()
      top = Math.max(top, rect.top + clip.clientTop)
      bottom = Math.min(bottom, rect.top + clip.clientTop + clip.clientHeight
        - Number.parseFloat(getComputedStyle(clip).paddingBottom))
    }
    const available = bottom - Math.max(top, raw.getBoundingClientRect().top)
    raw.style.maxHeight = `${Math.max(16, available - 4)}px`
  }
  let dispose = (): void => { }
  yield* Effect.ensuring(Effect.sync(() => {
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure)
    observer?.observe(raw)
    for (const clip of clips) observer?.observe(clip)
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    dispose = () => {
      observer?.disconnect()
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
      raw.style.maxHeight = ''
    }
  }), Effect.sync(() => { dispose() }))
  yield* Stream.runForEach(changes, () => Effect.sync(measure))
  return Component.noop
}))

function primitiveValue<Msg>(h: Html.H<Msg>, value: unknown, preview = false): View.Content<Msg> | undefined {
  if (value === null) return h.span.class(css.keywordValue).children('null')
  switch (typeof value) {
    case 'string': return h.span.class(css.stringValue).children(JSON.stringify(value))
    case 'boolean': return h.span.class(css.keywordValue).children(String(value))
    case 'number': return h.span.class(css.numberValue).children(String(value))
    case 'bigint': return h.span.class(preview ? css.otherValue : css.numberValue)
      .children(`${value.toString()}${preview ? '' : 'n'}`)
    case 'undefined': return h.span.class(css.otherValue).children('undefined')
    case 'symbol': return h.span.class(css.otherValue).children(preview ? value.description ?? 'Symbol' : value.toString())
    case 'function': return h.span.class(css.otherValue).children(preview ? value.name || 'Function' : 'function() { }')
    default: return value instanceof Date && !preview ? h.span.class(css.otherValue).children(value.toISOString()) : undefined
  }
}

function previewValue<Msg>(h: Html.H<Msg>, model: TreeModel, value: unknown, depth: number): View.Children<Msg, never> {
  if (!isExpandableValue(value)) return [primitiveValue(h, value, true)]
  const array = Array.isArray(value)
  const entries = cachedEntries(model, value)
  const limit = array ? ARRAY_PREVIEW_LIMIT : OBJECT_PREVIEW_LIMIT
  const [open, close] = bracketOf(value)
  return [
    h.span.class(css.punctuation).children(open),
    ...(depth >= PREVIEW_DEPTH_LIMIT ? [h.span.class(css.previewEllipsis).children('…')]
      : entries.slice(0, limit).map(([key, item], index) => h.span.key(key).children(
        index > 0 && h.span.class(css.punctuation).children(', '),
        !array && h.span.class(css.previewProperty).children(key),
        !array && h.span.class(css.punctuation).children(': '),
        ...previewValue(h, model, item, depth + 1),
      ))),
    depth < PREVIEW_DEPTH_LIMIT && entries.length > limit && h.span.class(css.previewEllipsis).children(', …'),
    h.span.class(css.punctuation).children(close),
  ]
}

function isExpanded(model: TreeModel, id: string): boolean { return model.expanded[id] ?? id === '' }
function stringState(model: TreeModel, id: string): StringState {
  return model.strings[id] ?? { expanded: false, wrapped: false, truncated: false }
}
function visibleExpanders(model: TreeModel, props: JsonTreeProps): string[] {
  const result: string[] = []
  const visit = (value: unknown, path: JsonPath) => {
    if (!isExpandableValue(value)) return
    const entries = cachedEntries(model, value)
    if (entries.length === 0) return
    const id = pathId(path)
    result.push(id)
    if (isExpanded(model, id)) {
      entries.forEach(([key, item], index) => { visit(item, [...path, Array.isArray(value) ? index : key]) })
    }
  }
  if (props.expandTopLevel === false) visit(props.data, [])
  else cachedEntries(model, props.data).forEach(([key, item], index) => {
    visit(item, [Array.isArray(props.data) ? index : key])
  })
  return result
}
function freshModel(props: JsonTreeProps): TreeModel {
  return {
    data: props.data, expandTopLevel: props.expandTopLevel !== false, entries: new WeakMap(),
    expanded: {}, strings: {}, tabStopId: null, copy: undefined, sequence: 0,
  }
}

/** The copy button's label for the state it shows and the value it would copy. */
function copyTitle(labels: JsonTreeProps['labels'], state: CopySnapshot['state'], object: boolean): string {
  if (state === 'copied') return labels.copied
  if (state === 'failed') return labels.copyFailed
  return object ? labels.copyPrettyJson : labels.copyValue
}

/** The root when the top level is expanded: brackets around the rows a tree lists. */
function expandedRoot(h: Html.H<Message>, scope: {
  model: TreeModel
  props: JsonTreeProps
  entries: readonly Entry[]
  rootTarget: RowTarget
  copy: CopySnapshot | undefined
  open: string
  close: string
  tabStopId: string | null
}): View.Content<Message> {
  const { model, props, entries, rootTarget, copy, open, close, tabStopId } = scope
  return h.div.class(css.expandedTopLevel).children(
    h.div.class(css.row, css.topLevelBracket).attr('data-json-root-row', '')
      .attr('data-json-copy-active', copy?.id === '' ? '' : undefined)
      .on('pointermove', () => Message.Hover({ target: rootTarget })).children(
        props.copyable !== false && copyAction(h, model, props, rootTarget), h.span.class(css.punctuation).children(open)),
    h.div.attr('aria-label', props.label).class(css.container, css.expandedTopLevelContainer).attr('role', 'tree').children(
      ...entries.map(([key, value], index) => treeNode(h, model, props,
        { path: [Array.isArray(props.data) ? index : key], value }, key, index === entries.length - 1, tabStopId))),
    h.div.class(css.row, css.topLevelBracket).children(h.span.class(css.punctuation).children(close)),
  )
}

/** The root when the top level is collapsed to its single row. */
function collapsedRoot(h: Html.H<Message>, scope: {
  model: TreeModel
  props: JsonTreeProps
  rootTarget: RowTarget
  tabStopId: string | null
}): View.Content<Message> {
  const { model, props, rootTarget, tabStopId } = scope
  return h.div.attr('aria-label', props.label).class(css.container).attr('role', 'tree').children(
    treeNode(h, model, props, rootTarget, undefined, true, tabStopId))
}

function copyAction(h: Html.H<Message>, model: TreeModel, props: JsonTreeProps, target: RowTarget, persistent = false) {
  const id = pathId(target.path)
  const snapshot = model.data === props.data && model.copy?.id === id ? model.copy : undefined
  const object = typeof target.value === 'object' && target.value !== null
  const state = snapshot?.state ?? 'idle'
  const title = copyTitle(props.labels, state, object)
  const button = h.button
    .attr('id', h.id('copy', id)).attr('type', 'button').class(css.actionButton)
    .attr('data-json-copy-button', '').attr('data-state', state).attr('aria-label', title)
    .attr('title', props.labels.copyButtonTitle(title))
    .on('pointermove', () => Message.Hover({ target }))
    .on('click', Message.Copy({ target, mode: object ? 'prettyJson' : 'value' }))
    .on('contextmenu', Message.OpenMenu({ target }), { preventDefault: true })
    .children(state === 'copied'
      ? IconCheckOutlineRegular(h, { key: `check:${id}`, props: { size: 12 } })
      : IconCopyOutlineRegular(h, { key: `copy:${id}`, props: { size: 12 } }))
  // The slot stays mounted while the pointer is away so a copy state can play out.
  return h.span.class(css.copySlot).children(...(persistent || snapshot !== undefined ? [button] : []))
}

function stringValue(h: Html.H<Message>, model: TreeModel, props: JsonTreeProps, target: RowTarget,
  value: string, field: string | undefined, lastElement: boolean): View.Children<Message, never> {
  const id = pathId(target.path)
  const contentsId = h.id('contents', id)
  const state = stringState(model, id)
  const fieldId = `${contentsId}-field`
  if (state.expanded) return [h.div.key('raw-string').class(css.stringField).attr('data-expanded', '').children(
    field !== undefined && h.span.attr('id', fieldId).class(css.label).children(`${fieldText(field)}:`),
    h.pre.attr('id', contentsId).class(css.stringRaw).attr('data-wrap', String(state.wrapped)).prop('tabIndex', 0)
      .attr('aria-labelledby', field === undefined ? undefined : fieldId)
      .onMount(ConstrainString({ value })).children(value),
    !lastElement && h.span.class(css.punctuation).children(','),
    h.div.class(css.stringActions).children(
      props.stringWrapping !== undefined && h.button.attr('type', 'button').class(css.actionButton)
        .attr('aria-label', props.stringWrapping.label).attr('title', props.stringWrapping.label)
        .attr('aria-pressed', state.wrapped ? 'true' : 'false').attr('aria-controls', contentsId)
        .on('click', Message.WrapString({ id })).children(IconWrapLinesOutlineRegular(h, { key: `wrap:${id}`, props: { size: 12 } })),
      h.button.attr('type', 'button').class(css.actionButton).attr('aria-label', props.labels.collapseNode)
        .attr('title', props.labels.collapseNode).attr('aria-expanded', 'true').attr('aria-controls', contentsId)
        .on('click', Message.ExpandString({ id, expanded: false })).children(
          h.svg.attr('width', '12').attr('height', '12').attr('viewBox', '0 0 16 16').attr('fill', 'none')
            .attr('stroke', 'currentColor').attr('aria-hidden', 'true').children(
              h.path.attr('d', 'M9.5 1.5V6.5H14.5M1.5 9.5H6.5V14.5'))),
      props.copyable !== false && copyAction(h, model, props, target, true),
    ),
  )]
  return [
    props.copyable !== false && copyAction(h, model, props, target),
    h.span.key('collapsed-string').class(css.stringField).attr('data-expanded', 'false').children(
      h.span.attr('id', contentsId).class(css.stringText).onMount(MeasureString({
        lines: props.collapsedStringLines ?? 3, value,
      }).pipe(Mount.map(truncated => Message.MeasuredString({ id, truncated })))).children(
        state.truncated && h.span.class(css.stringToggleSlot).children(
          h.button.attr('type', 'button').class(css.stringToggle).attr('aria-label', props.labels.expandNode)
            .attr('aria-expanded', 'false').attr('aria-controls', contentsId)
            .on('click', Message.ExpandString({ id, expanded: true }))
            .children(h.span.attr('aria-hidden', 'true').children('…'), props.labels.expandNode)),
        field !== undefined && h.span.class(css.label).children(`${fieldText(field)}:`),
        primitiveValue(h, value), !lastElement && h.span.class(css.punctuation).children(','),
      ),
    ),
  ]
}

function treeNode(h: Html.H<Message>, model: TreeModel, props: JsonTreeProps,
  target: RowTarget, field: string | undefined, lastElement: boolean, tabStopId: string | null): View.Content<Message> {
  const { value, path } = target
  const id = pathId(path)
  const container = isExpandableValue(value)
  const entries = container ? cachedEntries(model, value) : []
  const expandable = entries.length > 0
  const expanded = isExpanded(model, id)
  const toggle = Message.Expand({ id, expanded: !expanded })
  const fieldClick = expandable ? toggle : (): undefined => undefined
  const fieldNode = field === undefined
    ? undefined
    : h.span.class(css.label, expandable && css.clickableLabel)
      .on('click', fieldClick).children(`${fieldText(field)}:`)
  const row = h.div.key(id).class(css.row).attr('role', 'treeitem')
    .attr('data-json-copy-active', model.data === props.data && model.copy?.id === id ? '' : undefined)
    .attr('aria-expanded', ariaExpandedAttr(expandable, expanded))
    .on('pointermove', () => Message.Hover({ target }))
  if (typeof value === 'string') return row.children(...stringValue(h, model, props, target, value, field, lastElement))
  const copy = props.copyable !== false && copyAction(h, model, props, target)
  if (!container) return row.children(copy, fieldNode, primitiveValue(h, value), !lastElement && h.span.class(css.punctuation).children(','))
  const [open, close] = bracketOf(value)
  if (!expandable) return row.children(copy, fieldNode, h.span.class(css.punctuation).children(open),
    h.span.class(css.punctuation).children(close), !lastElement && h.span.class(css.punctuation).children(','))
  return row.children(copy,
    h.span.ref(Html.ref(`expander:${id}`, 'span')).class(css.expander, expanded ? css.collapseIcon : css.expandIcon)
      .attr('data-json-expander', '').attr('role', 'button').attr('aria-label', expanded ? props.labels.collapseNode : props.labels.expandNode)
      .attr('aria-expanded', expanded ? 'true' : 'false').attr('aria-controls', expanded ? h.id('contents', id) : undefined)
      .prop('tabIndex', tabStopId === id ? 0 : -1).on('focus', Message.Focus({ id })).on('click', toggle)
      .on('keydown', ({ key }) => {
        if (key === 'ArrowRight' || key === 'ArrowLeft') return Message.Expand({ id, expanded: key === 'ArrowRight' })
        if (key === 'ArrowUp' || key === 'ArrowDown') return Message.Walk({ id, direction: key === 'ArrowUp' ? -1 : 1 })
        return undefined
      }, { preventDefault: true }),
    h.span.class(css.summary).children(fieldNode, h.span.class(css.preview).children(...previewValue(h, model, value, 0)),
      !lastElement && h.span.class(css.punctuation).children(',')),
    expanded && h.ul.attr('id', h.id('contents', id)).attr('role', 'group').class(css.children).children(
      ...entries.map(([key, item], index) => treeNode(h, model, props,
        { path: [...path, Array.isArray(value) ? index : key], value: item }, key, index === entries.length - 1, tabStopId))),
  )
}

/** Native inspector; all interaction state belongs to its Effect component instance. */
export const JsonTree = Html.component({
  name: 'JsonTree', props: componentProps<JsonTreeProps>(), model: componentProps<TreeModel>(), message: Message,
}).make({
  init: $ => freshModel($.props),
  update: ($, message) => {
    const changed = $.model.data !== $.props.data || $.model.expandTopLevel !== ($.props.expandTopLevel !== false)
    const model = changed ? {
      ...$.model, data: $.props.data, expandTopLevel: $.props.expandTopLevel !== false,
      tabStopId: null, copy: undefined, sequence: $.model.sequence + 1,
    } : $.model
    switch (message._tag) {
      case 'Hover': {
        if ($.props.copyable === false || model.copy?.menuOpen) return model
        const id = pathId(message.target.path)
        if (model.copy?.id === id) return model
        return { ...model, sequence: model.sequence + 1, copy: { id, target: message.target, state: 'idle' as const, menuOpen: false } }
      }
      case 'ClearCopy': return model.copy?.menuOpen ? model : { ...model, sequence: model.sequence + 1, copy: undefined }
      case 'CloseMenu': return { ...model, sequence: model.sequence + 1, copy: undefined }
      case 'OpenMenu': return {
        ...model, copy: {
          id: pathId(message.target.path), target: message.target,
          state: model.copy?.state ?? 'idle', menuOpen: true,
        },
      }
      case 'Copy': {
        const sequence = model.sequence + 1
        return $.set({ ...model, sequence, copy: { id: pathId(message.target.path), target: message.target, state: 'idle', menuOpen: false } })
          .run(CopyValue.make({ target: message.target, mode: message.mode, sequence }))
      }
      case 'Copied': return changed || message.sequence !== model.sequence || model.copy === undefined ? model
        : $.set({ ...model, copy: { ...model.copy, state: message.state } }).run(ResetCopy.make({ sequence: message.sequence }))
      case 'ResetCopy': return message.sequence !== model.sequence || model.copy === undefined ? model
        : { ...model, copy: { ...model.copy, state: 'idle' as const } }
      case 'Expand': {
        const dropped = (id: string): boolean => id.startsWith(`${message.id}/`) || message.id === '' && id !== ''
        const expanded = Object.fromEntries(Object.entries({
          ...model.expanded, [message.id]: message.expanded,
        }).filter(([id]) => message.expanded || !dropped(id)))
        const strings = Object.fromEntries(Object.entries(model.strings)
          .filter(([id]) => message.expanded || !dropped(id)))
        return $.set({ ...model, expanded, strings, tabStopId: message.id })
          .run(HtmlCommand.focus(Html.ref(`expander:${message.id}`, 'span'), () => Component.noop))
      }
      case 'Focus': return model.tabStopId === message.id ? model : { ...model, tabStopId: message.id }
      case 'Walk': {
        const ids = visibleExpanders(model, $.props)
        const index = ids.indexOf(message.id)
        const id = ids[(index + message.direction + ids.length) % ids.length]
        return id === undefined ? model : $.set({ ...model, tabStopId: id })
          .run(HtmlCommand.focus(Html.ref(`expander:${id}`, 'span'), () => Component.noop))
      }
      case 'ExpandString': {
        const state = stringState(model, message.id)
        return {
          ...model, strings: {
            ...model.strings, [message.id]: {
              ...state, expanded: message.expanded,
              wrapped: message.expanded ? $.props.stringWrapping?.getDefault() ?? false : state.wrapped,
            },
          },
        }
      }
      case 'WrapString': {
        const state = stringState(model, message.id)
        const wrapped = !state.wrapped
        $.props.stringWrapping?.setDefault(wrapped)
        return { ...model, strings: { ...model.strings, [message.id]: { ...state, wrapped } } }
      }
      case 'MeasuredString': {
        const state = stringState(model, message.id)
        return state.truncated === message.truncated ? model
          : { ...model, strings: { ...model.strings, [message.id]: { ...state, truncated: message.truncated } } }
      }
    }
  },
  view: (h, model) => {
    const props = h.props
    const entries = cachedEntries(model, props.data)
    const ids = visibleExpanders(model, props)
    const tabStopId = model.data === props.data && ids.includes(model.tabStopId ?? '') ? model.tabStopId : ids[0] ?? null
    const [open, close] = bracketOf(props.data)
    const copy = model.data === props.data ? model.copy : undefined
    const rootTarget = { path: [], value: props.data }
    return h.div.class(css.root, props.className ?? false)
      .style({ '--json-tree-collapsed-lines': String(props.collapsedStringLines ?? 3) })
      .on('pointermove', Message.ClearCopy()).on('pointerleave', Message.ClearCopy()).children(
        props.expandTopLevel === false
          ? collapsedRoot(h, { model, props, rootTarget, tabStopId })
          : expandedRoot(h, { model, props, entries, rootTarget, copy, open, close, tabStopId }),
        copy?.menuOpen === true && Menu(h, {
          key: 'copy-menu',
          props: {
            open: true, compact: true, portal: true, align: 'end', contextual: true,
            anchor: () => document.getElementById(h.id('copy', copy.id)),
            items: typeof copy.target.value === 'object' && copy.target.value !== null ? [
              { id: 'prettyJson', label: props.labels.copyPrettyJson },
              { id: 'json', label: props.labels.copyCompactJson }, { id: 'path', label: props.labels.copyPath },
            ] : [
              { id: 'value', label: props.labels.copyValue },
              { id: 'json', label: props.labels.copyJson }, { id: 'path', label: props.labels.copyPath },
            ],
          },
          onEmit: {
            Selected: ({ id }) => Message.Copy({ target: copy.target, mode: id as CopyMode }),
            RequestedClose: () => Message.CloseMenu(),
            SearchChanged: () => undefined,
          },
          view: menu => h.span.style({ display: 'contents' }).children(...(MenuPopup(h, menu) ?? [])),
        }),
      )
  },
})
