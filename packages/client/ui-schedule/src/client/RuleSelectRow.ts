/** The existing task rule menu treatment shared by target and timing fields. */
import { Effect, Schema } from 'effect'
import { Component, Command } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Atom } from 'effect/reactivity'
import { createSnapshotStore, SnapshotAtoms } from '@deepseek-ai/dsh-client-store'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { componentProps, IconChevronDownOutlineRegular, Menu, MenuPopup } from '@deepseek-ai/dsh-client-ui-primitives'
import type { MenuEntry, MenuItem } from '@deepseek-ai/dsh-client-ui-primitives'
import type { View } from '@effect/ui'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'
import { TextSearchIndex } from '@deepseek-ai/dsh-util-text-search'
import { zoneChoices, zoneName } from './schedule-format.ts'
import { loadRecentTimeZones, rememberTimeZone } from './recent-time-zones.ts'
import css from './TaskManagerPage.module.css'

/** One selectable rule row; rich content keeps the caller's own view builder. */
export interface RuleMenuItem {
  readonly id: string
  /** Accessible row text; also what the native menu walks and matches. */
  readonly label: string
  readonly disabled?: boolean | undefined
  readonly danger?: boolean | undefined
  /** Rich visible row content; the label stays the accessible fallback. */
  readonly content?: (<Msg>(h: Html.H<Msg>) => View.Content<Msg>) | undefined
}

/** Hairline between item groups (not selectable). */
export interface RuleMenuSeparator {
  readonly type: 'separator'
  readonly id: string
}

/** Non-interactive heading row above a group of items. */
export interface RuleMenuLabel {
  readonly type: 'label'
  readonly id: string
  readonly text: string
}

/** One rule menu entry: a row, a separator, or a heading label. */
export type RuleMenuEntry = RuleMenuItem | RuleMenuSeparator | RuleMenuLabel

/** Search field shown above the rows. */
export interface RuleMenuSearch {
  readonly label: string
  readonly value: string
  readonly onChange: (value: string) => void
  readonly emptyMessage?: string | undefined
}

/** Inputs of the labelled menu row. */
export interface RuleSelectRowProps {
  readonly label: string
  readonly value: string
  readonly current: string
  readonly items: readonly RuleMenuEntry[]
  readonly disabled: boolean
  /** Whether the menu shows; the owning form decides which row is open. */
  readonly open: boolean
  readonly listClassName?: string | undefined
  readonly search?: RuleMenuSearch | undefined
}

/** Events the row reports to its owning form. */
const RuleSelectRowEvents = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal('Toggled') }),
  Schema.Struct({ _tag: Schema.Literal('Dismissed') }),
  Schema.Struct({ _tag: Schema.Literal('Changed'), id: Schema.String }),
])

const Message = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal('Toggle') }),
  Schema.Struct({ _tag: Schema.Literal('Close') }),
  Schema.Struct({ _tag: Schema.Literal('Select'), id: Schema.String }),
])

function isMenuEntry(entry: RuleMenuEntry): entry is RuleMenuItem {
  return !('type' in entry)
}

/** Strip the caller's rich content; the native menu owns its own rows. */
function withoutContent(entry: RuleMenuEntry): MenuEntry {
  if (!isMenuEntry(entry)) return entry
  return {
    id: entry.id, label: entry.label,
    ...(entry.disabled === undefined ? {} : { disabled: entry.disabled }),
    ...(entry.danger === undefined ? {} : { danger: entry.danger }),
  }
}

/**
 * One labelled menu row using the native menu's trigger, portal, and keyboard
 * behavior. The owning form holds the open state, so only one rule row can
 * expand at a time.
 */
export const RuleSelectRow = Html.component({
  name: 'RuleSelectRow',
  props: componentProps<RuleSelectRowProps>(),
  model: Schema.Null,
  message: Message,
  events: RuleSelectRowEvents,
}).make({
  init: () => null,
  update: ($, message) => {
    switch (message._tag) {
      case 'Toggle': return $.emit({ _tag: 'Toggled' })
      case 'Close': return $.emit({ _tag: 'Dismissed' })
      case 'Select': return $.emit({ _tag: 'Changed', id: message.id })
    }
  },
  view: (h) => {
    const props = h.props
    const open = props.open && !props.disabled
    const content = new Map(
      props.items.filter(isMenuEntry).flatMap(item => item.content === undefined ? [] : [[item.id, item.content] as const]),
    )
    const searchProps = (() => {
      if (props.search === undefined) return {}
      const emptyMessage = props.search.emptyMessage === undefined ? {} : { emptyMessage: props.search.emptyMessage }
      return {
        search: {
          label: props.search.label,
          value: props.search.value,
          onChange: props.search.onChange,
          ...emptyMessage,
        },
      }
    })()
    return Menu(h, {
      props: {
        open,
        items: props.items.map(withoutContent),
        selectedId: props.value,
        align: 'end',
        portal: true,
        listClassName: props.listClassName ?? css.ruleRowMenu,
        ...searchProps,
      },
      onEmit: {
        RequestedClose: () => ({ _tag: 'Close' }),
        Selected: ({ id }) => ({ _tag: 'Select', id }),
        SearchChanged: () => undefined,
      },
      view: menu => h.span.style({ display: 'contents' }).children(
        menu.trigger(
          h.button
            .attr('type', 'button')
            .class(css.ruleValue ?? false)
            .prop('disabled', props.disabled)
            .attr('aria-haspopup', 'menu')
            .attr('aria-expanded', open ? 'true' : 'false')
            .on('click', { _tag: 'Toggle' })
            .children(
              h.span.class(css.ruleLabel ?? false).children(props.label),
              ' ',
              h.span.class(css.ruleValueFace ?? false).class(css.ruleControl ?? false).children(
                h.span.class(css.ruleCurrent ?? false).children(props.current),
                IconChevronDownOutlineRegular(h, {}),
              ),
            ),
        ),
        MenuPopup(h, menu, {
          label: (h, item: MenuItem) => {
            const render = content.get(item.id)
            return render === undefined ? h.text(item.label) : render(h)
          },
        }),
      ),
    })
  },
})

/** Inputs of the searchable, localized time-zone row. */
export interface RuleZoneRowProps {
  readonly value: string
  readonly disabled: boolean
  readonly onChange: (value: string) => void
  readonly t: TranslateNS<'schedule.manager'>
}

interface RuleZoneRowState {
  readonly query: SnapshotStore<string>
  readonly queryAtom: Atom.Atom<string>
  readonly recent: readonly string[]
  readonly fallbackId: string
  readonly open: boolean
}

const Call = Command.make(
  'RuleZoneRow.Call',
  { args: { run: componentProps<() => void>() } },
  ({ run }) => Effect.sync(() => { run(); return Component.noop }),
)

const QueryRead = atomRead('RuleZoneRow.query', (value: string) => value)

/** The current task detail's searchable, localized zone menu with recent choices. */
export const RuleZoneRow = Html.component({
  name: 'RuleZoneRow',
  props: componentProps<RuleZoneRowProps>(),
  model: componentProps<RuleZoneRowState>(),
  message: Schema.Union([
    Schema.Struct({ _tag: Schema.Literal('Toggle') }),
    Schema.Struct({ _tag: Schema.Literal('Dismiss') }),
    Schema.Struct({ _tag: Schema.Literal('Pick'), zone: Schema.String }),
  ]),
  reads: {
    query: { owner: QueryRead, select: model => model.queryAtom },
  },
}).make({
  init: () => {
    const systemZone = Intl.DateTimeFormat().resolvedOptions().timeZone
    const query = createSnapshotStore('')
    return {
      query,
      queryAtom: new SnapshotAtoms().of(query),
      recent: loadRecentTimeZones(systemZone),
      fallbackId: globalThis.crypto.randomUUID(),
      open: false,
    }
  },
  update: ($, message) => {
    switch (message._tag) {
      case 'Toggle': return $.evolve({ open: !$.model.open })
      case 'Dismiss': return $.evolve({ open: false }).run(Call.make({ run: () => { $.model.query.set('') } }))
      case 'Pick': return $.evolve({ open: false, recent: rememberTimeZone($.model.recent, message.zone) })
        .run(Call.make({ run: () => {
          $.model.query.set('')
          $.props.onChange(message.zone)
        } }))
    }
  },
  view: (h, model) => {
    const { value, disabled, t } = h.props
    const query = h.reads.query
    const systemZone = Intl.DateTimeFormat().resolvedOptions().timeZone
    const catalog = (() => {
      const byLabel = new Map<string, { id: string; label: string; zones: string[] }>()
      const at = Date.now()
      for (const zone of zoneChoices(value, systemZone, at)) {
        const label = zoneName(zone, systemZone, t, at)
        const existing = byLabel.get(label)
        if (existing === undefined) byLabel.set(label, { id: zone, label, zones: [zone] })
        else {
          existing.zones.push(zone)
          if (zone === value) existing.id = zone
        }
      }
      return [...byLabel.values()]
    })()
    // A row groups zones that share one label. The zone saved is the one the query
    // names, by the same matching that kept the row; the row's own id wins only
    // while the query names it or names no zone at all. The label answers query
    // terms that name no zone, such as a localized city name.
    const rowIndex = new TextSearchIndex(
      catalog.map(item => ({ item, zones: new TextSearchIndex(item.zones, zone => ({ fuzzy: [zone, item.label] })) })),
      ({ item }) => ({ fuzzy: [...item.zones, item.label] }),
    )
    const searching = query.trim() !== ''
    const matches = rowIndex.search(query).map(({ item, zones }) => {
      if (!searching) return item
      const named = zones.search(query)
      return { ...item, id: named.includes(item.id) ? item.id : named[0] ?? item.id }
    })
    const recentItems = !searching ? model.recent.flatMap((zone) => {
      const item = catalog.find(candidate => candidate.zones.includes(zone))
      return item === undefined ? [] : [{ ...item, id: zone }]
    }).filter((item, index, items) => items.findIndex(candidate => candidate.label === item.label) === index) : []
    const available = matches.filter(item => !recentItems.some(recent => recent.label === item.label))
    let items: RuleMenuEntry[]
    if (recentItems.length === 0) items = available
    else if (available.length === 0) items = recentItems
    else items = [...recentItems, { type: 'separator', id: `${model.fallbackId}-recent` }, ...available]
    return RuleSelectRow(h, {
      key: 'zone-row',
      props: {
        label: t('timing.zone'),
        value,
        current: zoneName(value, systemZone, t),
        disabled,
        open: model.open,
        items: items.length === 0 ? [{ id: `${model.fallbackId}-empty`, label: t('timing.zoneNoResults'), disabled: true }] : items,
        listClassName: css.zoneMenu,
        search: {
          label: t('timing.zoneSearch'),
          value: query,
          onChange: (next) => { model.query.set(next) },
          ...(items.length === 0 ? { emptyMessage: t('timing.zoneNoResults') } : {}),
        },
      },
      onEmit: {
        Toggled: () => ({ _tag: 'Toggle' }),
        Dismissed: () => ({ _tag: 'Dismiss' }),
        Changed: ({ id }) => ({ _tag: 'Pick', zone: id }),
      },
    })
  },
})
