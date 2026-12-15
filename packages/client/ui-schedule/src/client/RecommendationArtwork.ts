/**
 * Tile glyphs for recommended tasks: a 20px grid drawn 1:1 at 20px with 1.25px
 * `currentColor` strokes, the shared icons' Regular weight (one unit on their
 * 16-unit grid) at this size, with round caps and round joins. Each glyph marks
 * its main shape with `data-fill`; the page stylesheet supplies that fill color.
 */
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'

/** Props every tile glyph accepts. */
export interface TileGlyphProps {
  readonly className?: string | undefined
}

/** One 20px tile-glyph root wrapping the caller's SVG shapes. */
function Glyph<Msg>(
  h: Html.H<Msg>,
  { className }: TileGlyphProps,
  ...children: ReadonlyArray<View.Input<Msg, unknown>>
) {
  return h.svg
    .class(className ?? false)
    .attrs({
      width: '20', height: '20', viewBox: '0 0 20 20', fill: 'none', stroke: 'currentColor',
      'stroke-width': '1.25', 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
      'aria-hidden': 'true', xmlns: 'http://www.w3.org/2000/svg',
    })
    .children(...children)
}

/**
 * Half sun over a horizon: a morning brief.
 * @param h - the owning component's native HTML helper.
 * @param props - optional class for tile placement.
 * @returns the decorative glyph SVG.
 */
export function SunriseGlyph<Msg>(h: Html.H<Msg>, props: TileGlyphProps): Html.SvgElement<Msg, unknown, SVGSVGElement, 'svg'> {
  return Glyph(h, props,
    h.path.attrs({ 'data-fill': '', d: 'M5 14A5 5 0 0 1 15 14Z' }),
    h.path.attr('d', 'M2.5 14H17.5'),
    h.path.attr('d', 'M6.5 17H13.5'),
    h.path.attr('d', 'M10 4.75V6.75'),
    h.path.attr('d', 'M3.92 7.92L5.19 9.19'),
    h.path.attr('d', 'M16.08 7.92L14.81 9.19'),
  )
}

/**
 * Calendar page with a check: a week in review.
 * @param h - the owning component's native HTML helper.
 * @param props - optional class for tile placement.
 * @returns the decorative glyph SVG.
 */
export function CalendarCheckGlyph<Msg>(h: Html.H<Msg>, props: TileGlyphProps): Html.SvgElement<Msg, unknown, SVGSVGElement, 'svg'> {
  return Glyph(h, props,
    h.path.attrs({ 'data-fill': '', d: 'M5 4.5H15A2 2 0 0 1 17 6.5V15A2 2 0 0 1 15 17H5A2 2 0 0 1 3 15V6.5A2 2 0 0 1 5 4.5Z' }),
    h.path.attr('d', 'M3 8.5H17'),
    h.path.attr('d', 'M7 2.75V6'),
    h.path.attr('d', 'M13 2.75V6'),
    h.path.attr('d', 'M7.5 12.75L9.25 14.5L12.75 11'),
  )
}

/**
 * Open-issue mark: a ring with a center dot.
 * @param h - the owning component's native HTML helper.
 * @param props - optional class for tile placement.
 * @returns the decorative glyph SVG.
 */
export function IssueGlyph<Msg>(h: Html.H<Msg>, props: TileGlyphProps): Html.SvgElement<Msg, unknown, SVGSVGElement, 'svg'> {
  return Glyph(h, props,
    h.circle.attrs({ 'data-fill': '', cx: '10', cy: '10', r: '7' }),
    h.circle.attrs({ cx: '10', cy: '10', r: '1.75', fill: 'currentColor', stroke: 'none' }),
  )
}

/**
 * Puzzle piece with a check: plugins that still fit.
 * @param h - the owning component's native HTML helper.
 * @param props - optional class for tile placement.
 * @returns the decorative glyph SVG.
 */
export function PluginCheckGlyph<Msg>(h: Html.H<Msg>, props: TileGlyphProps): Html.SvgElement<Msg, unknown, SVGSVGElement, 'svg'> {
  return Glyph(h, props,
    h.path.attrs({ 'data-fill': '', d: 'M4.5 6.5H7A2 2 0 1 1 11 6.5H13.5A1 1 0 0 1 14.5 7.5V10A2 2 0 1 1 14.5 14V16.5A1 1 0 0 1 13.5 17.5H4.5A1 1 0 0 1 3.5 16.5V7.5A1 1 0 0 1 4.5 6.5Z' }),
    h.path.attr('d', 'M6.5 12.25L8.25 14L11.5 10.5'),
  )
}

/**
 * Newspaper page: an image block, short headlines and a body line.
 * @param h - the owning component's native HTML helper.
 * @param props - optional class for tile placement.
 * @returns the decorative glyph SVG.
 */
export function NewspaperGlyph<Msg>(h: Html.H<Msg>, props: TileGlyphProps): Html.SvgElement<Msg, unknown, SVGSVGElement, 'svg'> {
  return Glyph(h, props,
    h.path.attrs({ 'data-fill': '', d: 'M4.5 3.5H15.5A2 2 0 0 1 17.5 5.5V14.5A2 2 0 0 1 15.5 16.5H4.5A2 2 0 0 1 2.5 14.5V5.5A2 2 0 0 1 4.5 3.5Z' }),
    h.path.attrs({ 'data-fill': '', d: 'M5.5 6.75H9.25V10.25H5.5Z' }),
    h.path.attr('d', 'M11.75 7H14.5'),
    h.path.attr('d', 'M11.75 10H14.5'),
    h.path.attr('d', 'M5.5 13.25H14.5'),
  )
}

/**
 * Branch: a trunk with a side branch joining it.
 * @param h - the owning component's native HTML helper.
 * @param props - optional class for tile placement.
 * @returns the decorative glyph SVG.
 */
export function BranchGlyph<Msg>(h: Html.H<Msg>, props: TileGlyphProps): Html.SvgElement<Msg, unknown, SVGSVGElement, 'svg'> {
  return Glyph(h, props,
    h.circle.attrs({ 'data-fill': '', cx: '6', cy: '4.5', r: '2' }),
    h.circle.attrs({ 'data-fill': '', cx: '6', cy: '15.5', r: '2' }),
    h.circle.attrs({ 'data-fill': '', cx: '14', cy: '6.5', r: '2' }),
    h.path.attr('d', 'M6 6.5V13.5'),
    h.path.attr('d', 'M14 8.5V9A4.5 4.5 0 0 1 9.5 13.5H6'),
  )
}

/**
 * Sun partly behind a cloud: weather.
 * @param h - the owning component's native HTML helper.
 * @param props - optional class for tile placement.
 * @returns the decorative glyph SVG.
 */
export function CloudSunGlyph<Msg>(h: Html.H<Msg>, props: TileGlyphProps): Html.SvgElement<Msg, unknown, SVGSVGElement, 'svg'> {
  return Glyph(h, props,
    h.path.attr('d', 'M10.43 8.12A3 3 0 1 0 6.62 10.37'),
    h.path.attr('d', 'M7.5 1.9V3.1'),
    h.path.attr('d', 'M1.9 7.5H3.1'),
    h.path.attr('d', 'M3.54 3.54L4.39 4.39'),
    h.path.attr('d', 'M11.46 3.54L10.61 4.39'),
    h.path.attr('d', 'M3.54 11.46L4.39 10.61'),
    h.path.attrs({ 'data-fill': '', d: 'M7 16.5H14.5A3 3 0 0 0 14.5 10.5A4.5 4.5 0 0 0 6.2 12.4A2.1 2.1 0 0 0 7 16.5Z' }),
  )
}

/**
 * Dumbbell: a bar between two plates and two collars.
 * @param h - the owning component's native HTML helper.
 * @param props - optional class for tile placement.
 * @returns the decorative glyph SVG.
 */
export function DumbbellGlyph<Msg>(h: Html.H<Msg>, props: TileGlyphProps): Html.SvgElement<Msg, unknown, SVGSVGElement, 'svg'> {
  return Glyph(h, props,
    h.path.attr('d', 'M7.5 10H12.5'),
    h.path.attrs({ 'data-fill': '', d: 'M6 4.5H7.5V15.5H6A1.5 1.5 0 0 1 4.5 14V6A1.5 1.5 0 0 1 6 4.5Z' }),
    h.path.attrs({ 'data-fill': '', d: 'M14 4.5H12.5V15.5H14A1.5 1.5 0 0 0 15.5 14V6A1.5 1.5 0 0 0 14 4.5Z' }),
    h.path.attr('d', 'M4.5 7H3A1 1 0 0 0 2 8V12A1 1 0 0 0 3 13H4.5'),
    h.path.attr('d', 'M15.5 7H17A1 1 0 0 1 18 8V12A1 1 0 0 1 17 13H15.5'),
  )
}
