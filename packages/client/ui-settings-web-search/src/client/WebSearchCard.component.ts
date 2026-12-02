/**
 * Effect UI port of the web-search settings page: the switch between Messages
 * search and the Search and Fetch APIs, the selected API's endpoint and
 * per-search limit, and the key — which is written through the credentials
 * domain, never into the settings section, so the literal never rides a
 * response. Same DOM shape as the React {@link ./WebSearchCard.tsx | WebSearchCard}
 * class-for-class so both engines render identically.
 *
 * State and actions arrive through plain-data props: `state` is the
 * {@link WebSearchCardState} projection the React peer reads through its bound
 * hook, and `actions` is the {@link WebSearchCardFace} write face. The
 * component holds no model of its own; every press translates into a call the
 * owner's actions object performs, and the owner re-renders with the new
 * `state` prop. Locale copy arrives through the `t` reader prop.
 *
 * Interop contract: the React WebSearchCard stays registered on the
 * `plugins.item` slot for the dual-runtime period; Effect trees (M6+ wiring)
 * mount this component with the same face. The React frame discards staged
 * edits on unmount; here the owner sends `Discard` when the page leaves —
 * the component has no unmount effect contract.
 *
 * @module
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import {
  settingsFormFrame, settingsSecretField, settingsValueField,
  type SettingsFormLabelsEffect,
} from '@deepseek-ai/dsh-client-ui-primitives/src/settings-form/view.ts'
import { SwitchEffect } from '@deepseek-ai/dsh-client-ui-primitives/src/Switch.component.ts'
import { formLabels } from './locales.ts'
import styles from './WebSearchCard.module.css'
import type {
  WebSearchCardState,
} from './web-search-card-controller.ts'

/** Locale reader over the page's dictionary keys. */
export type WebSearchCardRead = (key: string) => string

/** The write face the card's owner binds, mirroring {@link WebSearchCardState}. */
export interface WebSearchCardEffectActions {
  readonly edit: (field: string, text: string) => void
  readonly resetField: (field: string) => void
  readonly save: () => void
  readonly discard: () => void
  readonly setSearchApi: (enabled: boolean) => void
}

/** Props the Effect mount binds for the web-search page. */
export interface WebSearchCardEffectProps {
  /** `'summary'` renders the one-liner; otherwise the settings form. */
  readonly view?: 'summary' | 'page'
  readonly state: WebSearchCardState
  readonly actions: WebSearchCardEffectActions
  readonly t: WebSearchCardRead
}

/** Messages the page's controls report. */
export type WebSearchCardEffectMessage =
  | { readonly _tag: 'Edited'; readonly field: string; readonly text: string }
  | { readonly _tag: 'Reset'; readonly field: string }
  | { readonly _tag: 'SearchApiSet'; readonly enabled: boolean }
  | { readonly _tag: 'Saved' }
  | { readonly _tag: 'Discarded' }

export const WebSearchCardEffect = Html.component({
  name: 'WebSearchCard',
  model: Schema.Struct({}),
  message: Schema.Struct({
    _tag: Schema.Literals(['Edited', 'Reset', 'SearchApiSet', 'Saved', 'Discarded']),
    field: Schema.optional(Schema.String),
    text: Schema.optional(Schema.String),
    enabled: Schema.optional(Schema.Boolean),
  }),
  props: Schema.Struct({
    view: Schema.optional(Schema.Literals(['summary', 'page'])),
    state: Schema.Unknown,
    actions: Schema.Unknown,
    t: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: ($, message) => {
    const actions = $.props.actions as WebSearchCardEffectActions
    if (message._tag === 'Edited') actions.edit(message.field as string, message.text as string)
    else if (message._tag === 'Reset') actions.resetField(message.field as string)
    else if (message._tag === 'SearchApiSet') actions.setSearchApi(message.enabled as boolean)
    else if (message._tag === 'Saved') actions.save()
    else actions.discard()
    return $.model
  },
  view: (h, _model) => {
    const state = h.props.state as WebSearchCardState
    const actions = h.props.actions as WebSearchCardEffectActions
    const t = h.props.t as WebSearchCardRead
    if (h.props.view === 'summary') return h.el('p', t('description'))
    const labels: SettingsFormLabelsEffect = formLabels(t)
    const disabled = !state.writable || state.saving
    const searchApi = state.useSearchApi
    const limitField = searchApi ? 'count' : 'maxUses'
    return settingsFormFrame(h, {
      labels,
      state,
      onSave: () => { actions.save() },
      children: [
        state.apiSwitchAvailable &&
        h.div.class(styles.feature).children(
          h.label.class(styles.toggleRow).children(
            h.span.children(t('useSearchApi')),
            SwitchEffect(h, {
              key: 'api-switch',
              props: {
                checked: searchApi,
                label: t('useSearchApi'),
                disabled: disabled || state.apiSwitchBlocked,
              },
              onEmit: event => ({ _tag: 'SearchApiSet', enabled: event.checked }),
            }),
          ),
          h.p.class(styles.hint).children(
            t('useSearchApiHint'),
            h.a
              .class(styles.link)
              .attr('href', t('searchGuideUrl'))
              .attr('target', '_blank')
              .attr('rel', 'noopener noreferrer')
              .children(t('searchGuide')),
          ),
        ),
        settingsSecretField(h, {
          key: 'api-key',
          id: 'plugin-config-web-search-key',
          label: t('apiKey'),
          hint: t('apiKeyHint'),
          disabled: !state.apiKeyWritable,
          text: state.apiKey.text,
          configured: state.apiKeyConfigured,
          stateLabel: state.apiKeyConfigured ? t('apiKeySet') : t('apiKeyUnset'),
          onEdit: (text) => { actions.edit('apiKey', text) },
        }),
        settingsValueField(h, {
          key: 'endpoint',
          id: 'plugin-config-web-search-endpoint',
          label: t(searchApi ? 'searchApiBaseUrl' : 'baseUrl'),
          hint: t(searchApi ? 'searchApiBaseUrlHint' : 'baseUrlHint'),
          overriddenLabel: t('overridden'),
          resetLabel: t('reset'),
          invalidLabel: t('invalidNumber'),
          disabled,
          text: state.baseURL.text,
          overridden: state.baseURL.overridden,
          invalid: state.baseURL.invalid,
          onEdit: (text) => { actions.edit('baseURL', text) },
          onReset: () => { actions.resetField('baseURL') },
        }),
        settingsValueField(h, {
          key: 'limit',
          id: searchApi ? 'plugin-config-web-search-count' : 'plugin-config-web-search-max-uses',
          label: t(limitField),
          hint: t(searchApi ? 'countHint' : 'maxUsesHint'),
          overriddenLabel: t('overridden'),
          resetLabel: t('reset'),
          invalidLabel: t(searchApi ? 'invalidCount' : 'invalidNumber'),
          numeric: true,
          disabled,
          text: state[limitField].text,
          overridden: state[limitField].overridden,
          invalid: state[limitField].invalid,
          onEdit: (text) => { actions.edit(limitField, text) },
          onReset: () => { actions.resetField(limitField) },
        }),
      ],
    })
  },
})
