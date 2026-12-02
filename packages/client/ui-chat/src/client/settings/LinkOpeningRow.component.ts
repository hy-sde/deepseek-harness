/**
 * Effect UI port of the General Settings link-destination row: same DOM shape
 * as the React {@link ./LinkOpeningRow.tsx | LinkOpeningRow} through the shared
 * {@link ./PreferenceRow.component.ts | PreferenceRowEffect} selector mounted
 * as a child. The destination and the built-in-browser availability arrive as
 * plain props read by the owner from the `useLinkOpening`/`useBrowserAvailable`
 * hooks at mount; the write face stays a callback prop (`onSelect`), so every
 * consumer dispatch point keeps firing. Like the React twin, the row renders
 * nothing (an empty `span` placeholder — the Html view face requires one
 * element) when the built-in browser is not registered.
 *
 * @module
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import type { LinkOpening } from '../../chat-settings.ts'
import { PreferenceRowEffect } from './PreferenceRow.component.ts'

/** Props the Effect mount binds for the link-destination row. */
export interface LinkOpeningRowEffectProps {
  /** Current persisted destination (owner reads the hook at mount). */
  readonly linkOpening: LinkOpening
  /** Whether the built-in browser is registered (owner reads the hook at mount). */
  readonly browserAvailable: boolean
  /** Publish the changed destination through the owner's face. */
  readonly onSelect: (destination: LinkOpening) => void
  /** Localized copy for this entry. */
  readonly t: (key: string) => string
}

const OPTION_LABEL_KEY = {
  sidebar: 'settings.links.sidebar',
  'new-tab': 'settings.links.newTab',
} as const

const OPTIONS: readonly LinkOpening[] = ['sidebar', 'new-tab']

export const LinkOpeningRowEffect = Html.component({
  name: 'LinkOpeningRow',
  model: Schema.Struct({}),
  message: Schema.Never,
  props: Schema.Struct({
    linkOpening: Schema.String,
    browserAvailable: Schema.Boolean,
    onSelect: Schema.Unknown,
    t: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const linkOpening = h.props.linkOpening as LinkOpening
    const onSelect = h.props.onSelect as (destination: LinkOpening) => void
    const t = h.props.t as (key: string) => string
    if (!h.props.browserAvailable) return h.el('span', '')
    return PreferenceRowEffect(h, {
      key: 'link-opening',
      props: {
        title: t('settings.links.title'),
        description: t('settings.links.description'),
        value: linkOpening,
        selectedLabel: t(OPTION_LABEL_KEY[linkOpening]),
        options: OPTIONS.map(id => ({ id, label: t(OPTION_LABEL_KEY[id]) })),
        onSelect,
      },
    })
  },
})
