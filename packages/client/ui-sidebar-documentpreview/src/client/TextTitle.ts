import { propsFamily } from '@deepseek-ai/dsh-client-store'
/**
 * The text type's chip title: the file type's coloured sheet before the name
 * the registry captured at open time. Registered under
 * `sidebar.right.pane.tab.title`; without it the chip would show the bare name.
 */
import { Schema } from 'effect'
import { UiAtom } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Atom } from 'effect/reactivity'
import { componentProps, FileTypeIcon, classifyFileType } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { DocumentSlotCapabilities } from './contract/document.ts'
import css from './TextPreview.module.css'

/** The title seat's composed props. */
export type TextTitleProps = PropsRuntime<'sidebar.right.pane.tab.title'> & DocumentSlotCapabilities

const TitleRead = UiAtom.family(propsFamily((props: TextTitleProps) => Atom.map(props.sources.tabInfo, info => info?.tab.title)), {
  name: 'sidebarDocumentPreview/textTitle',
})

/** The title as the chip and a floating panel's header show it. */
export const TextTitle = Html.component({
  name: 'TextTitle',
  props: componentProps<TextTitleProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { title: { owner: TitleRead, select: (_model, props) => props } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const title = h.reads.title
    return title === undefined
      ? h.span.attr('hidden', '')
      : h.span.style({ display: 'contents' }).children(
        FileTypeIcon(h, { props: { kind: classifyFileType(title), size: 16, className: css.titleIcon } }),
        title,
      )
  },
})
