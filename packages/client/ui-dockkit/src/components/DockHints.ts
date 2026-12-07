/**
 * The dock drop hints: the scrim, per-zone landing cards, and the zone glyphs
 * a pane body draws while a tab drag is live.
 */
import { Schema } from 'effect'
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import css from './dockkit.module.css'

/** The five drop regions a pane offers a dragged tab (contract/types.ts DockZone). */
export const DockZoneEffect = Schema.Literals(['center', 'top', 'right', 'bottom', 'left'] as const)

/** The drop hint's fill per zone: the half or the whole a release would fill. */
const ZONE_FILL: Record<DockZone, string> = {
  center: 'M4.56 3.48H11.44A1.6 1.6 0 0 1 13.04 5.08V10.92A1.6 1.6 0 0 1 11.44 12.52H4.56A1.6 1.6 0 0 1 2.96 10.92V5.08A1.6 1.6 0 0 1 4.56 3.48Z',
  left: 'M4 0.523H8V15.477H4A4 4 0 0 1 0 11.477V4.523A4 4 0 0 1 4 0.523Z',
  right: 'M8 0.523H12A4 4 0 0 1 16 4.523V11.477A4 4 0 0 1 12 15.477H8Z',
  top: 'M0 8V4.523A4 4 0 0 1 4 0.523H12A4 4 0 0 1 16 4.523V8Z',
  bottom: 'M0 8H16V11.477A4 4 0 0 1 12 15.477H4A4 4 0 0 1 0 11.477Z',
}

type DockZone = (typeof DockZoneEffect.Type)

/** The panel frame the zone fill draws inside. */
const PANEL_FRAME = 'M9.67272 0.522841C10.8339 0.522841 11.76 0.522714 12.4963 0.602493C13.2453 0.683657 13.8789 0.854248 14.4264 1.25197C14.7504 1.48739 15.0355 1.77247 15.2709 2.0965C15.6686 2.64394 15.8392 3.27758 15.9204 4.02655C16.0002 4.7629 16 5.68895 16 6.85014V9.14986C16 10.3111 16.0002 11.2371 15.9204 11.9735C15.8392 12.7224 15.6686 13.3561 15.2709 13.9035C15.0355 14.2275 14.7504 14.5126 14.4264 14.748C13.8789 15.1458 13.2453 15.3163 12.4963 15.3975C11.76 15.4773 10.8339 15.4772 9.67272 15.4772H6.3273C5.16611 15.4772 4.24006 15.4773 3.50371 15.3975C2.75474 15.3163 2.1211 15.1458 1.57366 14.748C1.24963 14.5126 0.964549 14.2275 0.729131 13.9035C0.331407 13.3561 0.160817 12.7224 0.0796529 11.9735C-0.000126137 11.2371 1.25338e-09 10.3111 1.25338e-09 9.14986V6.85014C1.25338e-09 5.68895 -0.000126137 4.7629 0.0796529 4.02655C0.160817 3.27758 0.331407 2.64394 0.729131 2.0965C0.964549 1.77247 1.24963 1.48739 1.57366 1.25197C2.1211 0.854248 2.75474 0.683657 3.50371 0.602493C4.24006 0.522714 5.16611 0.522841 6.3273 0.522841H9.67272Z'

/** One landing card, inset inside the region a release would fill. */
function DockHint<Msg>(h: Html.H<Msg>, zone: DockZone, active: boolean, dropZone: Readonly<Record<string, string>>) {
  return h.div
    .class(css.dockHint)
    .attr('data-dockkit-dock-zone', zone)
    .attr('data-dockkit-drop-active', active ? 'true' : undefined)
    .children(
      h.div.class(css.dockHintCard).children(
        h.svg.attrs({ width: '16', height: '16', viewBox: '-1 -1 18 18', fill: 'none', 'aria-hidden': 'true' }).children(
          h.path.attr('fill-rule', 'evenodd').attr('clip-rule', 'evenodd').attr('d', PANEL_FRAME).attr('fill', 'currentColor'),
          h.path.attr('d', ZONE_FILL[zone]).attr('fill', 'currentColor'),
        ),
        h.span.class(css.dockHintLabel).children(dropZone[zone]),
      ),
    )
}

/**
 * Render the drop hints for the targeted zone.
 * @param h - the owning component's native HTML helper.
 * @param options.zone - the zone under the pointer.
 * @param options.horizontalDrops - whether the surface offers two horizontal landing regions.
 * @param options.dropZone - localized caption per zone.
 * @returns the scrim and landing cards.
 */
export function DockHints<Msg>(h: Html.H<Msg>, options: {
  readonly zone: DockZone
  readonly horizontalDrops?: boolean
  readonly dropZone: Readonly<Record<string, string>>
}): View.Content<Msg> {
  const { zone, horizontalDrops = false, dropZone } = options
  return h.div.style({ display: 'contents' }).children(
    h.div.class(css.dockScrim).attr('data-dockkit-dock-scrim', ''),
    ...(horizontalDrops && zone !== 'center'
      ? [DockHint(h, 'left', zone === 'left', dropZone), DockHint(h, 'right', zone === 'right', dropZone)]
      : [DockHint(h, zone, true, dropZone)]),
  )
}
