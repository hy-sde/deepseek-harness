/** Window-local Inspector frontend in the layout's bottom slot. */
import type { Context } from '@deepseek-ai/cordis'
import { Component, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { Button, IconCloseOutlineRegular, Tooltip, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps, HostObservable } from '@deepseek-ai/dsh-client-ui-slots'
import type { ShortcutCommandId } from '@deepseek-ai/dsh-client-shortcuts/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { InspectorSourceId } from '../../shared/bridge/ids.ts'
import { bindInspectorKeyboard } from './keyboard.ts'
import { InspectorResizeHandle } from './resize.ts'
import { zh, en, ja, es, fr, de, ru, pt } from './locales.ts'
import css from './page.module.css'

const ID = 'inspector.toggle' as ShortcutCommandId
type PanelState = 'unopened' | 'visible' | 'hidden'

interface InspectorPanelInjected {
  readonly frontendUrl: string
  readonly close: () => void
  readonly bindFrame: (frame: HTMLIFrameElement) => () => void
  readonly sources: { readonly panel: HostObservable<PanelState> }
}

const PanelRead = atomRead('InspectorPanel.panel', (state: PanelState) => state)

const BindFrame = Mount.make('InspectorPage.bindFrame', {
  args: { bindFrame: componentProps<(frame: HTMLIFrameElement) => () => void>() },
}, (node: HTMLIFrameElement, { bindFrame }) => Effect.acquireRelease(
  Effect.sync(() => bindFrame(node)),
  release => Effect.sync(release),
).pipe(Effect.as(Component.noop)))

const InspectorMessage = UiSchema.TaggedEnum({ Resized: { height: Schema.Number } })

type InspectorPageProps = ComposedProps<'shell.bottom', string, never, undefined, InspectorPanelInjected, never, 'inspectorPanel'>

const InspectorPage = Html.component({
  name: 'InspectorPage',
  props: componentProps<InspectorPageProps>(),
  model: Schema.Struct({ height: Schema.Number }),
  message: InspectorMessage,
  reads: { panel: { owner: PanelRead, select: (_model, props) => props.sources.panel } },
}).make({
  init: () => ({ height: 45 }),
  update: ($, message) => message._tag === 'Resized'
    ? { ...$.model, height: message.height }
    : $.model,
  view: (h, model) => {
    const { t, frontendUrl, close, bindFrame } = h.props
    const state = h.reads.panel
    const visible = state === 'visible'
    const panelId = h.id('panel')
    return h.section.attr('id', panelId).class(css.panel)
      .attr('style', `--inspector-height:${model.height}dvh`)
      .attr('hidden', visible ? undefined : 'true')
      .attr('aria-label', t('title')).attr('data-inspector-panel', '').children(
        visible ? InspectorResizeHandle(h, {
          key: 'resize',
          props: { height: model.height, label: t('resize'), panelId },
          onEmit: { Resized: event => InspectorMessage.Resized({ height: event.height }) },
        }) : null,
        h.header.class(css.header).children(
          h.span.children(t('title')),
          Tooltip(h, {
            key: 'close',
            props: { label: t('close'), side: 'top', portal: true },
            view: tip => h.span.style({ display: 'contents' }).children(
              tip.trigger(Button(h, { variant: 'ghost', size: 'sm', className: css.close })
                .attr('aria-label', t('close'))
                .on('click', () => { close() })
                .children(IconCloseOutlineRegular(h, { props: { size: 14 } }))),
              tip.open ? tip.popup(h.span) : null,
            ),
          }),
        ),
        state !== 'unopened' && h.iframe.class(css.page).attr('src', frontendUrl).attr('title', t('frameTitle'))
          .attr('name', 'dsh-nodejs-inspector').attr('referrerpolicy', 'no-referrer')
          .attr('data-inspector-devtools', '').onMount(BindFrame({ bindFrame })),
      )
  },
})

/**
 * Register bottom content and its window-local toggle command for one Client source.
 * @param ctx - Inspector context owning the registrations.
 * @param sourceId - Claimed identity of the embedding page's Client source.
 */
export function registerInspectorPage(ctx: Context, sourceId: InspectorSourceId): void {
  const query = new URLSearchParams({ disableLocaleInfoBar: 'true', clientSourceId: sourceId })
  const frontendUrl = `inspector/devtools/devtools_app.html?${query}`
  ctx.effect(() => ctx.locale.register('inspectorPanel', { zh, en, ja, es, fr, de, ru, pt }))
  const t = ctx.locale.bind('inspectorPanel')
  ctx.slots.inject('shell.bottom', function* () {
    const panel = createSnapshotStore<PanelState>('unopened')
    let opener: HTMLElement | undefined
    const close = (): void => {
      if (panel.getSnapshot() !== 'visible') return
      panel.set('hidden')
      if (opener?.isConnected) opener.focus()
    }
    yield ctx.shortcuts.register({
      id: ID, label: () => t('toggle'), aliases: ['inspector', 'nodejs', 'devtools'],
      defaults: {
        'desktop:macos': { code: 'Period', modifiers: ['primary', 'shift'] },
        'desktop:windows': { code: 'Period', modifiers: ['primary', 'shift'] },
        'desktop:linux': { code: 'Period', modifiers: ['primary', 'shift'] },
        'web:macos': { code: 'Period', modifiers: ['primary', 'shift'] },
        'web:windows': { code: 'Period', modifiers: ['primary', 'shift'] },
        'web:linux': { code: 'Period', modifiers: ['primary', 'shift'] },
      },
      regions: ['page', 'editable', 'terminal'], modals: [],
      resolve: ({ target }) => ({ status: 'handled', run: () => {
        if (panel.getSnapshot() === 'visible') close()
        else {
          opener = target instanceof HTMLElement ? target : undefined
          panel.set('visible')
        }
      } }),
    })
    yield ctx.slots.register({
      name: 'shell.bottom', locale: 'inspectorPanel',
      inject: (): InspectorPanelInjected => ({
        frontendUrl, close, sources: { panel },
        bindFrame: frame => bindInspectorKeyboard(frame, () => ctx.shortcuts.catalog.getSnapshot().find(row => row.id === ID)?.binding),
      }),
    }, InspectorPage)
  })
}
