/** Calendar glyph for the date row's picker trigger. */
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'

/** Inputs of the calendar glyph, matching the product icon set's props. */
export interface CalendarIconProps {
  /** Extra class for layout placement; color rides currentColor. */
  readonly className?: string | undefined
}

/**
 * Draw the 14px calendar outline the Date row's trigger carries.
 *
 * The shared product icon set has no calendar glyph, so this package draws the
 * one its own picker needs, at that set's regular 1px stroke.
 * @param h - The owning component's native HTML helper.
 * @param props - Extra class for layout placement.
 * @returns The decorative glyph.
 */
export function IconCalendarOutlineRegular<Msg>(h: Html.H<Msg>, props: CalendarIconProps = {}): View.Content<Msg> {
  const { className } = props
  return h.svg
    .class(className ?? false)
    .attr('width', '14')
    .attr('height', '14')
    .attr('viewBox', '0 0 14 14')
    .attr('fill', 'none')
    .attr('xmlns', 'http://www.w3.org/2000/svg')
    .attr('aria-hidden', 'true')
    .attr('stroke-width', '1')
    .children(
      h.rect.attrs({
        x: '1.4', y: '2.6', width: '11.2', height: '10', rx: '1.6', stroke: 'currentColor',
      }),
      h.path.attrs({ d: 'M1.4 5.6H12.6', stroke: 'currentColor' }),
      h.path.attrs({ d: 'M4.4 1.4V3.6M9.6 1.4V3.6', stroke: 'currentColor' }),
    )
}
