/** Effect twin of PluginManagerPage: the plugin-manager main-panel shell. */
import { Effect, Schema } from 'effect'
import { Command, Component } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'
import type { PluginManagerLocaleKey } from './locales.ts'
import css from './PluginManagerPage.module.css'

/** View state the twin renders: package-catalog load state plus refresh progress. */
export type PluginManagerEffectState = {
  readonly status: 'loading' | 'ready' | 'closeout' | 'error'
  readonly refreshing: boolean
}

/** Refresh action forwarded to the registration wiring. */
export type PluginManagerRefresh = () => void | Promise<void>

/** Props face of the twin: plain data the closeout wiring composes from the shares. */
export interface PluginManagerPageEffectProps {
  /** Catalog load state; loading renders an inert bar with aria-busy on the root. */
  readonly state: PluginManagerEffectState
  /** Reload the package catalog. */
  readonly onRefresh: PluginManagerRefresh
  /** Localized copy from the `pluginManager` namespace. */
  readonly t: TranslateNS<'pluginManager'>
}

/** Messages the view dispatches; the refresh action rides the props callback. */
export type PluginManagerPageMessage =
  | { readonly _tag: 'Refresh' }

export const PluginManagerPageMessageSchema = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal('Refresh') }),
])

/** Runs a void owner callback as a silent side-effect Command (AppFrame idiom). */
const forwardVoid = (name: string, run: () => void) =>
  Command.make(name, { args: {} }, () => Effect.as(Effect.sync(run), Component.noop)).make({})

/** Effect twin of the plugin-manager page shell. */
export const PluginManagerPageEffect = Html.component({
  name: 'PluginManagerPage',
  model: Schema.Struct({}),
  message: PluginManagerPageMessageSchema,
  props: Schema.Unknown,
}).make({
  init: () => ({}),
  update: ($, _message: PluginManagerPageMessage) => {
    return $.run(forwardVoid('PluginManagerPage.Refresh', () => {
      void ($.props as PluginManagerPageEffectProps).onRefresh()
    }))
  },
  view: (h) => {
    const props = h.props as PluginManagerPageEffectProps
    const { state, t } = props
    const busy = state.status === 'loading' || state.refreshing

    return h.section
      .class(css.page ?? '')
      .attr('data-plugin-panel', '')
      .attr('aria-busy', busy ? 'true' : 'false')
      .children(
        h.div.class(css.pageBody ?? '').children(
          h.div.class(css.pageBar ?? '').children(
            h.header.class(css.pageHead ?? '').children(
              h.div.class(css.pageHeading ?? '').children(
                h.h1.class(css.pageTitle ?? '').attr('data-plugin-header-part', 'title').children(t('title')),
                h.div.class(css.pageIntro ?? '').attr('data-plugin-header-part', 'intro').children(
                  h.span.children(t('intro')),
                  h.button
                    .class(css.infoButton ?? '')
                    .attr('type', 'button')
                    .attr('aria-label', t('infoLabel'))
                    .children(
                      h.svg
                        .attr('width', '11')
                        .attr('height', '11')
                        .attr('data-icon', 'dsw-icon-info-outline-regular')
                        .attr('aria-hidden', 'true')
                        .children(h.use.attr('href', '#dsw-icon-info-outline-regular')),
                    ),
                ),
              ),
              h.div
                .class(css.toolbar ?? '')
                .attr('data-plugin-toolbar', '')
                .attr('data-plugin-header-part', 'toolbar')
                .attr('hidden', state.status === 'loading' ? 'true' : undefined)
                .children(
                  h.button
                    .class(css.addButton ?? '')
                    .attr('type', 'button')
                    .attr('aria-label', t('refresh'))
                    .attr('aria-busy', state.refreshing ? 'true' : 'false')
                    .attr('disabled', state.status === 'error' || state.refreshing ? 'true' : undefined)
                    .on('click', () => ({ _tag: 'Refresh' }))
                    .children(
                      h.svg
                        .attr('width', '13')
                        .attr('height', '13')
                        .attr('data-icon', 'dsw-icon-refresh-outline-regular')
                        .attr('aria-hidden', 'true')
                        .children(h.use.attr('href', '#dsw-icon-refresh-outline-regular')),
                      h.span.class(css.toolbarLabel ?? '').children(t('refresh')),
                    ),
                  h.div
                    .class(css.addGroup ?? '')
                    .attr('role', 'group')
                    .attr('aria-label', t('addPlugin'))
                    .children(
                      h.button
                        .class(css.addPrimary ?? '')
                        .attr('type', 'button')
                        .attr('aria-label', t('addPlugin'))
                        .children(
                          h.svg
                            .attr('width', '13')
                            .attr('height', '13')
                            .attr('data-icon', 'dsw-icon-plus-outline-regular')
                            .attr('aria-hidden', 'true')
                            .children(h.use.attr('href', '#dsw-icon-plus-outline-regular')),
                          h.span.class(css.toolbarLabel ?? '').children(t('addPlugin')),
                        ),
                      h.button
                        .class(css.addMore ?? '')
                        .attr('aria-label', t('chooseAddMethod'))
                        .attr('aria-haspopup', 'menu')
                        .attr('aria-expanded', 'false')
                        .children(
                          h.svg
                            .attr('width', '12')
                            .attr('height', '12')
                            .attr('data-icon', 'dsw-icon-chevron-down-outline-regular')
                            .attr('aria-hidden', 'true')
                            .children(h.use.attr('href', '#dsw-icon-chevron-down-outline-regular')),
                        ),
                    ),
                ),
            ),
          ),
        ),
      )
  },
})

export type PluginManagerPageKey = PluginManagerLocaleKey
