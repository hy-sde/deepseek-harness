/** File identity, Sidebar preview, and contributed native actions for one delivery. */
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ContextMenuPartFactory, ContextMenuTarget } from '@deepseek-ai/dsh-client-ui-context-menu/client'
import { resolveWorkspacePath } from '@deepseek-ai/dsh-util-workspace-path'
import { FileTypeIcon, fileExtension } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { PresentedHost } from '../presented.ts'
import type { PresentedOpenPhase } from './present-open.ts'
import { basename, type PresentedPath } from './turn-deliverables.ts'
import type { NS } from './locales.ts'
import css from './Deliverables.module.css'

/**
 * Choose the card's second line: the delivered description with its size
 * parenthetical removed, or the file type.
 * @param description - model-authored description.
 * @param fallback - localized file type.
 * @returns the line to show.
 */
function cardDescription(description: string | undefined, fallback: string): string {
  const trimmed = description?.replace(/\s*(?:\([^()]*\)|（[^（）]*）)\s*$/u, '').trim()
  return trimmed === undefined || trimmed === '' ? fallback : trimmed
}

/** Everything one delivery card draws. */
export interface PresentedFileCardProps<Msg = never> {
  readonly file: PresentedPath
  readonly cwd: string | undefined
  readonly phase: PresentedOpenPhase | undefined
  readonly host: PresentedHost | null
  readonly onPreview: () => void
  readonly menuTarget: ContextMenuTarget
  readonly contextMenuPart?: ContextMenuPartFactory | undefined
  readonly actions: View.Content<Msg>
  readonly t: PropsLocale<typeof NS>['t']
}

/**
 * Render independent file actions without nesting buttons inside a clickable card.
 * @param h - the contributing view's HTML helper.
 * @param props - durable file metadata, Sidebar preview, Host capabilities, gesture status, and localized copy.
 * @returns the file card and its anchored action menu.
 */
export function PresentedFileCard<Msg>(h: Html.H<Msg>, props: PresentedFileCardProps<Msg>) {
  const { file, cwd, phase, host, onPreview, menuTarget, contextMenuPart, actions, t } = props
  const reveal = host?.fileManager ?? 'directory'
  const name = basename(file.path)
  const metadata = fileExtension(name).toUpperCase() || t('presented.file')
  const status = phase === undefined
    ? cardDescription(file.description, metadata)
    : t(reveal === 'directory' && phase === 'revealing' ? 'presented.directoryOpening'
      : reveal === 'directory' && phase === 'revealError' ? 'presented.directoryError' : `presented.${phase}`)
  const previewButton = h.button
    .class(css.cardPreview)
    .attr('type', 'button')
    .attr('title', resolveWorkspacePath(cwd, file.path))
    .attr('aria-label', t('presented.previewCard', { name: file.path }))
    .on('click', () => { onPreview(); return undefined })
  const preview = contextMenuPart === undefined ? previewButton : contextMenuPart(menuTarget)(previewButton)
  return h.div.class(css.file).attr('data-presented-file', '').children(
    preview,
    h.span.class(css.fileIcon).children(FileTypeIcon(h, { key: file.path, props: { path: file.path, size: 20 } })),
    h.div.class(css.fileBody).children(
      h.div.class(css.details).children(
        h.span.class(css.fileName).children(name),
        h.span
          .class(css.description)
          .attr('data-presented-description', '')
          .attr('role', phase === undefined ? undefined : 'status')
          .attr('data-error', phase === 'error' || phase === 'revealError' || phase === 'nativeUnavailable' ? 'true' : undefined)
          .children(
            h.span.class(css.secondaryText).children(status),
            h.span.class(css.previewHint).children(t('presented.preview')),
          ),
      ),
      h.div.class(css.actions).children(actions),
    ),
  )
}
