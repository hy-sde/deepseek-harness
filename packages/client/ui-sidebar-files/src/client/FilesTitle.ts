/**
 * The files type's chip title: the folder sheet before the type's label.
 * Registered under `sidebar.right.pane.tab.title`.
 */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { FileTypeIcon, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { SidebarRightTabInjected, SidebarRightTabInfo } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type { InjectFace } from '@deepseek-ai/dsh-client-ui-slots'
import css from './FilesBody.module.css'

/** The title seat's composed props. */
export type FilesTitleProps =
  PropsRuntime<'sidebar.right.pane.tab.title'> & InjectFace<SidebarRightTabInjected>

const infoRead = atomRead('FilesTitle.info', (value: SidebarRightTabInfo | undefined) => value)

/**
 * The title as the chip and a floating panel's header show it.
 * @param h - the owning component's native HTML helper.
 * @returns the folder sheet followed by the tab's title text.
 */
export const FilesTitle = Html.component({
  name: 'FilesTitle',
  props: componentProps<FilesTitleProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { info: { owner: infoRead, select: (_model, props) => props.sources.tabInfo } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const info = h.reads.info
    if (info === undefined) return h.span
    // The chip spaces `gap` between the glyph and the label, so this wrapper must
    // add no box of its own.
    return h.span.style({ display: 'contents' }).children(
      FileTypeIcon(h, { props: { kind: 'folder', size: 16, className: css.titleIcon } }),
      info.tab.title,
    )
  },
})
