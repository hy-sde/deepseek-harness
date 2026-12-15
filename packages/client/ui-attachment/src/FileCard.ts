/** One pending draft-file card: type glyph, name, size or upload status, remove, retry. */
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { fileExtension, FileTypeIcon, fileSizeText, IconCloseFillRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import css from './FileCard.module.css'

/** Localized strings consumed by one pending-file card. */
export interface FileCardLabels {
  /** Card body announcement, e.g. "Pending file {name}". */
  readonly label: string
  /** Remove-button label. */
  readonly remove: string
  /** Status line while the upload is in flight. */
  readonly uploading: string
  /** Status line and retry affordance after a failed upload. */
  readonly failed: string
  /** Retry-button label. */
  readonly retry: string
}

/** Upload display state resolved by the owner. */
export type FileCardState = 'uploading' | 'ready' | 'error'

/**
 * Render one pending file card.
 * @param h - native builder for the consuming component's messages.
 * @param props - file identity, upload display state, copy, and owner actions.
 * @returns the card with its glyph, metadata, progress, remove, and retry controls.
 */
export function FileCard<Msg>(h: Html.H<Msg>, props: {
  /** Draft identity: keeps repeated card components on distinct paths. */
  identity: string
  name: string
  bytes: number
  state: FileCardState
  progress?: number
  labels: FileCardLabels
  onRemove: () => void
  onRetry: () => void
}): View.Content<Msg> {
  const { identity, name, bytes, state, progress, labels, onRemove, onRetry } = props
  const extension = fileExtension(name).toUpperCase().slice(0, 8)
  let meta: string
  if (state === 'uploading') meta = labels.uploading
  else if (state === 'error') meta = labels.failed
  else meta = [extension, fileSizeText(bytes)].filter(part => part !== '').join(' ')
  const retryable = state === 'error'
  const progressBar = h.span.class(css.progressBar)
  const progressChild = progress === undefined
    ? progressBar
    : progressBar.style({ width: `${String(Math.min(1, Math.max(0, progress)) * 100)}%` })
  return h.div
    .class(css.card, retryable && css.failed)
    .attr('title', name)
    .children(
      h.span.class(css.icon).attr('aria-hidden', 'true').children(
        state === 'uploading'
          ? h.span.class(css.spinner)
          : FileTypeIcon(h, { key: `${identity}:type`, props: { path: name } }),
      ),
      retryable
        ? h.button
          .class(css.body, css.retry)
          .attr('type', 'button')
          .attr('aria-label', labels.retry)
          .on('click', () => { onRetry(); return undefined })
          .children(
            h.span.class(css.name).children(name),
            h.span.class(css.meta, css.metaFailed).children(meta),
          )
        : h.span.class(css.body).attr('aria-label', labels.label).children(
          h.span.class(css.name).children(name),
          h.span.class(css.meta).children(meta),
        ),
      h.button
        .class(css.remove, retryable && css.removeFailed)
        .attr('type', 'button')
        .attr('aria-label', labels.remove)
        .on('click', () => { onRemove(); return undefined })
        .children(IconCloseFillRegular(h, { key: `${identity}:remove`, props: { size: 12 } })),
      state === 'uploading'
        ? h.span.class(css.progressTrack).attr('aria-hidden', 'true').children(progressChild)
        : null,
    )
}
