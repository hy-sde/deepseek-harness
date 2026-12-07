/**
 * The web-search settings page: the switch between Messages search and the
 * Search and Fetch APIs, the selected API's endpoint and per-search limit, and
 * the key — which is written through the credentials domain, never into the
 * settings section, so the literal never rides a response.
 */

import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import { Component, Mount } from '@effect/ui'
import { Effect, Schema, Stream } from 'effect'
import { Html } from '@effect/ui/html'
import { atomRead, type ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import {
  componentProps, settingsFormFrame, settingsSecretField, settingsValueField, Switch,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import { formLabels } from './locales.ts'
import styles from './WebSearchCard.module.css'
import type { WebSearchCardState } from './web-search-card-controller.ts'

/** Registration-side form snapshot and the page's write face. */
export interface WebSearchCardInjected {
  /** The staged form projection, rebound through the framework source atoms. */
  sources: { webSearchCard: ObservableSnapshot<WebSearchCardState> }
  /** Stage one field's draft text. */
  edit: (field: string, text: string) => void
  /** Stage a clear so one field re-inherits the composition layer. */
  resetField: (field: string) => void
  /** Stage the API switch: true selects the Search and Fetch APIs. */
  setSearchApi: (enabled: boolean) => void
  /** Write every staged edit. */
  save: () => void
  /** Drop every staged edit. */
  discard: () => void
}

/** Props the renderer binds for the web-search page. */
export type WebSearchCardProps = ComposedProps<'plugins.item', string, never, undefined, WebSearchCardInjected, never, 'settings.webSearch'>

const CardState = atomRead('WebSearchCard.state', (state: WebSearchCardState) => state)

/** The page's staged edits leave with it: closing the page drops every draft. */
const DiscardOnLeave = Mount.make('WebSearchCard.discardOnLeave', {
  args: Schema.Struct({
    discard: Schema.declare<() => void>((value): value is () => void => typeof value === 'function'),
  }),
}, (_element, initial, changes) => Effect.gen(function*() {
  let current = initial
  yield* Effect.addFinalizer(() => Effect.sync(() => { current.discard() }))
  yield* Stream.runForEach(changes, next => Effect.sync(() => { current = next }))
  return Component.noop
}))

const CardMessage = Schema.Struct({
  _tag: Schema.Literal('SetSearchApi'),
  enabled: Schema.Boolean,
})

export const WebSearchCard = Html.component({
  name: 'WebSearchCard',
  props: componentProps<WebSearchCardProps>(),
  model: Schema.Null,
  message: CardMessage,
  reads: { state: { owner: CardState, select: (_model, props) => props.sources.webSearchCard } },
}).make({
  init: () => null,
  update: ($, message) => {
    if (message._tag === 'SetSearchApi') $.props.setSearchApi(message.enabled)
    return $.model
  },
  view: (h) => {
    const { t } = h.props
    const state = h.reads.state
    if (h.props.view === 'summary') return h.span.children(t('description'))
    const disabled = !state.writable || state.saving
    const searchApi = state.useSearchApi
    const limitField = searchApi ? 'count' : 'maxUses'
    return settingsFormFrame(h, {
      labels: formLabels(t),
      state,
      onSave: () => { h.props.save() },
      children: [
        state.apiSwitchAvailable && h.div.class(styles.feature).children(
          h.label.class(styles.toggleRow).children(
            h.span.children(t('useSearchApi')),
            Switch(h, {
              checked: searchApi,
              label: t('useSearchApi'),
              disabled: disabled || state.apiSwitchBlocked,
            }).on('click', { _tag: 'SetSearchApi', enabled: !searchApi }),
          ),
          h.p.class(styles.hint).children(
            t('useSearchApiHint'),
            h.a.class(styles.link).attr('href', t('searchGuideUrl')).attr('target', '_blank')
              .attr('rel', 'noopener noreferrer').children(t('searchGuide')),
          ),
        ),
        settingsSecretField(h, {
          key: 'api-key',
          id: 'plugin-config-web-search-key',
          label: t('apiKey'),
          hint: t('apiKeyHint'),
          // The credentials domain accepts a key even when the settings
          // document is read-only; its own writability is what disables this.
          disabled: !state.apiKeyWritable,
          text: state.apiKey.text,
          configured: state.apiKeyConfigured,
          stateLabel: state.apiKeyConfigured ? t('apiKeySet') : t('apiKeyUnset'),
          onEdit: (text) => { h.props.edit('apiKey', text) },
        }),
        settingsValueField(h, {
          key: 'base-url',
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
          onEdit: (text) => { h.props.edit('baseURL', text) },
          onReset: () => { h.props.resetField('baseURL') },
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
          onEdit: (text) => { h.props.edit(limitField, text) },
          onReset: () => { h.props.resetField(limitField) },
        }),
      ],
    }).onMount(DiscardOnLeave({ discard: () => { h.props.discard() } }))
  },
})
