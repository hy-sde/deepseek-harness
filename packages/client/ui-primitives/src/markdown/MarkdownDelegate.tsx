/** Owner-supplied Markdown navigation and native fence composition. */
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import type { FileDragActions } from '../file-drag-actions.ts'
import type { ImageLightboxLabels } from '../ImageLightbox.tsx'

export type MarkdownExternalLinkHandler = (href: string) => void
export type MarkdownMenuTarget =
  | { kind: 'file'; path: string; line?: number }
  | { kind: 'url'; url: string }
  | { kind: 'image'; url: string; path?: string; name?: string; mediaType?: string }

export interface MarkdownTriggerProps {
  readonly onContextMenu?: ((event: MouseEvent) => void) | undefined
  readonly onKeyDown?: ((event: KeyboardEvent) => void) | undefined
  readonly tabIndex?: number | undefined
}

export interface MarkdownDelegateFenceInfo {
  readonly lang: string
  readonly code: string
  readonly streaming: boolean
  readonly meta?: string | undefined
}

/** Explicit same-process capabilities; native composition is authored with the caller's h. */
export interface MarkdownDelegate {
  readonly getTriggerProps?: ((target: MarkdownMenuTarget) => MarkdownTriggerProps) | undefined
  readonly fileImages?: {
    fileDrag: FileDragActions
    resolve: (path: string) => string | undefined
    resourceAddress?: ((path: string) => string) | undefined
    labels: ImageLightboxLabels & { open: string; loading: string; failed: string }
  } | undefined
  readonly openExternalLink?: MarkdownExternalLinkHandler | undefined
  readonly openFile?: ((path: string, options?: { line?: number }) => void) | undefined
  readonly renderCode?: (<Msg>(h: Html.H<Msg>, fence: MarkdownDelegateFenceInfo) => View.Input<Msg, unknown>) | undefined
}
