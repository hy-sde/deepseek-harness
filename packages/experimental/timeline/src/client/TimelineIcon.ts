/** Shared connected-timeline glyph; its owner supplies the accessible label. */
import type { Html } from '@effect/ui/html'

/**
 * Draw the Timeline glyph.
 * @param h - the owning view helper.
 * @param props - square edge and class.
 * @returns the decorative SVG.
 */
export function TimelineIcon<Msg>(h: Html.H<Msg>, { size = 16, className }: {
  size?: number | undefined
  className?: string | undefined
}) {
  return h.svg
    .attr('width', String(size)).attr('height', String(size)).class(className ?? false)
    .attr('viewBox', '0 0 16 16').attr('fill', 'none').attr('stroke', 'currentColor')
    .attr('stroke-width', '1').attr('stroke-linecap', 'round').attr('stroke-linejoin', 'round')
    .attr('aria-hidden', 'true')
    .children(
      h.path.attr('d', 'M3.5 4.75v2M3.5 9.25v2'),
      h.circle.attr('cx', '3.5').attr('cy', '3.5').attr('r', '1.25'),
      h.circle.attr('cx', '3.5').attr('cy', '8').attr('r', '1.25'),
      h.circle.attr('cx', '3.5').attr('cy', '12.5').attr('r', '1.25'),
      h.path.attr('d', 'M7 3.5h6M7 8h4M7 12.5h6'),
    )
}
