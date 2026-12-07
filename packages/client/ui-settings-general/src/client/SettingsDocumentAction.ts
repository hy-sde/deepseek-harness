/** Optional settings-header action for opening a file-backed Host document. */
import { Component, Mount } from '@effect/ui'
import { Effect, Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { Button, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import type { SettingsDocumentStore } from './settings-document-store.ts'
import css from './SettingsDocumentAction.module.css'

/** Registrant-owned dependencies of {@link SettingsDocumentAction}. */
export interface SettingsDocumentActionInjected {
  controller: SettingsDocumentStore
  sources: { snapshot: SettingsDocumentStore['store'] }
}

/** Header-action owner share, localized copy, and the registrant's state face. */
export type SettingsDocumentActionProps = ComposedProps<
  'settings.action', string, never, undefined, SettingsDocumentActionInjected, never, 'settings'
>

const Snapshot = atomRead('SettingsDocumentAction.snapshot', (value: SettingsDocumentStore['store'] extends { getSnapshot(): infer S } ? S : never) => value)

const Load = Mount.make('SettingsDocumentAction.load', {
  args: Schema.Struct({
    load: Schema.declare<() => Promise<void>>((value): value is () => Promise<void> => typeof value === 'function'),
  }),
}, (_node, args) => Effect.sync(() => { void args.load() }).pipe(Effect.as(Component.noop)))

/**
 * Render the open-document action only after Host metadata confirms document availability.
 * @param h - the owning view helper.
 * @returns the action, or nothing while unavailable or unresolved.
 */
export const SettingsDocumentAction = Html.component({
  name: 'SettingsDocumentAction',
  props: componentProps<SettingsDocumentActionProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { snapshot: { owner: Snapshot, select: (_model, props) => props.sources.snapshot } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const state = h.reads.snapshot
    const load = () => h.props.controller.load()
    if (state.status !== 'ready') return h.span.attr('hidden', '').onMount(Load({ load }))
    return h.div.class(css.action).children(
      state.error === null ? null : h.span.class(css.error).attr('role', 'alert').children(h.props.t('openDocument.error')),
      Button(h, { variant: 'outline', size: 'sm' }).prop('disabled', state.opening)
        .on('click', () => { void h.props.controller.open() })
        .children(h.props.t('openDocument')),
    )
  },
})
