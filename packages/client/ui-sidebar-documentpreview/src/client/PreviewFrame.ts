/**
 * The text preview's layout: an optional banner, the path header, and the
 * content row, with the workspace navigator Factories in fixed positions.
 *
 * Every preview state renders this one layout, so the navigator and its header
 * toggle keep their DOM nodes, focus, and scroll position while the preview
 * moves between unsupported, loading, and text.
 */
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import type { PropsRenderFactories } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-files/client'
import type { ContextMenuPart } from '@deepseek-ai/dsh-client-ui-context-menu/client'
import { PathLabel } from '@deepseek-ai/dsh-client-ui-primitives'
import css from './TextPreview.module.css'

/** Content of one preview state and the owner's header facts. */
export interface PreviewFrameProps<Msg> {
  /** The path the header shows. */
  readonly path: string
  /** Context menu binding for the header path. */
  readonly pathTrigger: ContextMenuPart
  /** A notice above the header. */
  readonly banner?: View.Content<Msg> | undefined
  /** Controls between the path and the file handoff. */
  readonly tools?: View.Content<Msg> | undefined
  /** The contributions that hand the file to the Host, before the navigator toggle. */
  readonly handoff?: View.Content<Msg> | undefined
  /** The content before the navigator. */
  readonly children: View.Content<Msg>
  /** Factory rendering capability from the body registration. */
  readonly renderFactorySlot: PropsRenderFactories['renderFactorySlot']
  /** Open a file resource in this tab. @param address - complete file resource address. */
  readonly openResource: (address: string) => void
  /** Values for the root's `data-textpreview-*` state attributes. */
  readonly state: string
  /** The tab's content address, for the root's `data-textpreview-url`. */
  readonly url: string | undefined
  /** The selected renderer's id, for the root's `data-document-preview`. */
  readonly renderer: string | undefined
}

/**
 * Render the preview layout for every state.
 * @param h - owning component's native HTML helper.
 * @param props - header/content parts, navigator inputs, and state attributes.
 * @returns the preview root.
 */
export function PreviewFrame<Msg>(h: Html.H<Msg>, props: PreviewFrameProps<Msg>): View.Content<Msg> {
  // The label takes the single mount that measures its clipping, so the menu
  // trigger's gesture mounts on a wrapper rather than on the label itself.
  const pathLabel = props.pathTrigger(h.span.style({ display: 'contents' }).children(
    PathLabel(h, { path: props.path, className: css.path }).attr('data-textpreview-path', ''),
  ))
  const root = h.div.class(css.preview)
    .attr('data-textpreview-state', props.state)
    .attr('data-textpreview-url', props.url)
    .attr('data-document-preview', props.renderer)
    .children(
      props.banner,
      h.div.class(css.header).children(
        pathLabel as never,
        props.tools,
        h.div.class(css.externalActions).children(props.handoff),
        props.renderFactorySlot(h, 'sidebar.files.navigator.toggle', {} as never),
      ),
      h.div.class(css.content).attr('data-textpreview-content', '').attr('data-files-navigator-row', '').children(
        props.children,
        props.renderFactorySlot(h, 'sidebar.files.navigator', { page: false, onOpen: props.openResource } as never),
      ),
    )
  return root
}
