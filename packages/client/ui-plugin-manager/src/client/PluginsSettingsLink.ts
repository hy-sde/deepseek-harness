/** The Settings navigation entry that leaves Settings for the Plugins page. */
import { Component, Mount } from '@effect/ui'
import { Effect, Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'

/** What the entry receives from the plugin manager. */
export interface PluginsSettingsLinkInjected {
  /** Show the Plugins page's main list. */
  readonly openPlugins: () => void
}

/** Full component props assembled by the settings shell. */
export type PluginsSettingsLinkProps = ComposedProps<
  'settings.section', string, never, undefined, PluginsSettingsLinkInjected
>

const Enter = Mount.make('PluginsSettingsLink.enter', {
  args: Schema.Struct({
    close: Schema.declare<() => void>((value): value is () => void => typeof value === 'function'),
    openPlugins: Schema.declare<() => void>((value): value is () => void => typeof value === 'function'),
  }),
}, (_node, args) => Effect.sync(() => { args.close(); args.openPlugins() }).pipe(Effect.as(Component.noop)))

/**
 * Selecting the entry closes Settings and opens the Plugins page; the entry has no page of its own.
 * @param h - the owning view helper.
 * @returns nothing; the entry renders no content.
 */
export const PluginsSettingsLink = Html.component({
  name: 'PluginsSettingsLink',
  props: componentProps<PluginsSettingsLinkProps>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => h.span.attr('hidden', '').onMount(Enter({ close: h.props.close, openPlugins: h.props.openPlugins })),
})
