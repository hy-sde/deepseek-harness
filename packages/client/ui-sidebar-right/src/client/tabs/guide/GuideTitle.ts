/**
 * The guide type's chip title: the compass before the type's label, and the two
 * glyphs the guide body shares.
 */
import { Html } from '@effect/ui/html'
import type { View } from '@effect/ui'
import { Schema } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { SidebarRightTabInjected } from '../../contract/slots.ts'
import type { SidebarRightTabInfo } from '../../contract/slots.ts'
import css from './GuideBody.module.css'

/**
 * The compass: a ring with the needle's rhombus pointing north-east.
 * @param h - the owning component's native HTML helper.
 * @param size - rendered square edge in pixels.
 * @param className - optional class.
 * @returns the compass glyph.
 */
export function CompassGlyph<Msg>(h: Html.H<Msg>, size = 16, className?: string): View.Content<Msg> {
  return h.svg.attrs({ width: `${size}`, height: `${size}`, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true', class: className }).children(
    h.path.attrs({ d: 'M8 14C11.3137 14 14 11.3137 14 8C14 4.68629 11.3137 2 8 2C4.68629 2 2 4.68629 2 8C2 11.3137 4.68629 14 8 14Z', stroke: 'currentColor' }),
    h.path.attrs({ d: 'M10.6101 5.39014L8.99014 8.99014L5.39014 10.6101L7.01014 7.01014L10.6101 5.39014Z', fill: 'currentColor' }),
  )
}

/**
 * The cube: an isometric box for a capsule whose type registered no glyph.
 * @param h - the owning component's native HTML helper.
 * @param size - rendered square edge in pixels.
 * @param className - optional class.
 * @returns the cube glyph.
 */
export function CubeGlyph<Msg>(h: Html.H<Msg>, size = 16, className?: string): View.Content<Msg> {
  return h.svg.attrs({ width: `${size}`, height: `${size}`, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true', class: className }).children(
    h.path.attrs({ d: 'M7.99998 2.5L12.9 5.2V10.8L7.99998 13.5L3.09998 10.8V5.2L7.99998 2.5Z', stroke: 'currentColor', 'stroke-linejoin': 'round' }),
    h.path.attrs({ d: 'M3.09998 5.19995L7.99998 7.89995M7.99998 7.89995L12.9 5.19995M7.99998 7.89995V13.5', stroke: 'currentColor', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
  )
}

/** Full props of the guide title seat. */
export type GuideTitleProps =
  PropsRuntime<'sidebar.right.pane.tab.title'>
  & InjectFace<SidebarRightTabInjected>
  & PropsLocale<'sidebarRight'>

const tabInfoRead = atomRead('GuideTitle.tabInfo', (value: SidebarRightTabInfo | undefined) => value)

/** The compass followed by the tab's title text. */
export const GuideTitle = Html.component({
  name: 'GuideTitle',
  props: componentProps<GuideTitleProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
  reads: { info: { owner: tabInfoRead, select: (_model, props) => props.sources.tabInfo } },
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const info = h.reads.info
    if (info === undefined) return h.span
    // The chip spaces `gap` between the compass and the label, so this wrapper
    // must add no box of its own.
    return h.span.style({ display: 'contents' }).children(CompassGlyph(h, 16, css.titleIcon), info.tab.title)
  },
})
