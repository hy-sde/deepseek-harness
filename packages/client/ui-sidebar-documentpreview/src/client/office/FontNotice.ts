/** Toolbar warning and non-modal details for the current preview’s missing fonts. */
import { Component, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import {
  Button, IconCloseOutlineRegular, IconWarningTriangleOutlineRegular, Tooltip, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import common from '../TextPreview.module.css'
import css from './FontNotice.module.css'

/** Notice inputs supplied by the document owner and Office locale registration. */
export type FontNoticeProps = PropsLocale<'sidebarOffice'> & {
  readonly fonts: readonly string[]
}

const Message = UiSchema.TaggedEnum({ Open: {}, Close: {} })

const DetailsBehavior = Mount.makeStream('FontNotice.Details', { args: { anchorId: Schema.String } },
  (panel: HTMLElement,
    initial: { anchorId: string }) => Stream.callback<typeof Message.Type>(queue => Effect.scoped(Effect.gen(function*() {
    panel.focus()
    const document = panel.ownerDocument
    const anchor = document.getElementById(initial.anchorId)
    const close = (): void => { Queue.offerUnsafe(queue, Message.Close()) }
    const escape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      close()
    }
    const outside = (event: PointerEvent): void => {
      if (event.target instanceof Node && (panel.contains(event.target) || anchor?.contains(event.target) === true)) return
      close()
    }
    const blur = (event: FocusEvent): void => {
      if (event.relatedTarget instanceof Node && (panel.contains(event.relatedTarget)
          || anchor?.contains(event.relatedTarget) === true)) return
      close()
    }
    panel.addEventListener('keydown', escape)
    document.addEventListener('pointerdown', outside)
    panel.addEventListener('focusout', blur)
    yield* Effect.addFinalizer(() => Effect.sync(() => {
      panel.removeEventListener('keydown', escape)
      document.removeEventListener('pointerdown', outside)
      panel.removeEventListener('focusout', blur)
      anchor?.querySelector('button')?.focus()
    }))
    yield* Effect.never
    return Component.noop
  }))))

/**
 * Show a warning while fonts are unavailable for the current preview.
 */
export const FontNotice = Html.component({
  name: 'FontNotice',
  props: componentProps<FontNoticeProps>(),
  model: Schema.Boolean,
  message: Message,
}).make({
  init: () => false,
  update: (_$, message) => message._tag === 'Open',
  view: (h, open) => {
    const { fonts, t } = h.props
    if (fonts.length === 0) return h.span.attr('hidden', '')
    const id = h.id('font-notice')
    const anchorId = h.id('font-notice-anchor')
    const anchorName = `--dsh-font-notice-${id.replaceAll(':', '')}`
    const label = t('viewMissingFonts', { count: fonts.length })
    return h.span.style({ display: 'contents' }).children(
      Tooltip(h, {
        props: { label, side: 'bottom', delayMs: 500, disabled: open },
        view: tip => h.span.attr('id', anchorId).class(css.anchor).attr('data-office-font-warning', '').style({ anchorName }).children(
          tip.trigger(
            h.button
              .attr('type', 'button')
              .class(common.tool, css.warning)
              .attr('aria-label', label)
              .attr('aria-expanded', open ? 'true' : 'false')
              .attr('aria-controls', open ? id : undefined)
              .attr('aria-haspopup', 'dialog')
              .on('click', open ? Message.Close() : Message.Open())
              .children(IconWarningTriangleOutlineRegular(h, { props: {} })),
          ),
          tip.open ? tip.popup(h.span) : null,
        ),
      }),
      open
        ? h.div
          .attr('id', id)
          .attr('role', 'dialog')
          .attr('aria-labelledby', `${id}-title`)
          .attr('aria-describedby', `${id}-description`)
          .attr('tabindex', '-1')
          .class(css.panel)
          .style({ positionAnchor: anchorName })
          .onMount(DetailsBehavior({ anchorId }))
          .children(
            h.div.class(css.panelHeader).children(
              h.h3.attr('id', `${id}-title`).children(t('missingFontsTitle')),
              Button(h, { size: 'sm' }).attr('aria-label', t('closeDetails')).on('click', Message.Close())
                .children(IconCloseOutlineRegular(h, { props: {} })),
            ),
            h.p.attr('id', `${id}-description`).class(css.description).children(t('missingFontsDescription')),
            h.p.class(css.count).children(t('missingFontsCount', { count: fonts.length })),
            h.ul.class(css.fonts).children(fonts.map(font => h.li.key(font).children(font))),
          )
        : null,
    )
  },
})
