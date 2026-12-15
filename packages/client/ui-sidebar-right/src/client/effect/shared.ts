/**
 * Shared twin helpers: the CSS module classes the React twins consume, plus
 * the glyph view builders the twins render inline (the React twins import
 * glyph components from sibling files; the Effect twins draw the same paths
 * through these builders so the DOM shape matches).
 */
import css from '../shell/SidebarRight.module.css'
import expandCss from '../shell/ExpandButton.module.css'
import guideCss from '../tabs/guide/GuideBody.module.css'

export { css, expandCss, guideCss }
import type { Html } from '@effect/ui/html'

/**
 * The left panel outline glyph (regular weight) from
 * {@link ../shell/SidebarRight.tsx | SidebarRight}: each path carries its own
 * `vector-effect`, matching {@link IconPanelLeftOutlineRegular}'s artwork —
 * the attribute is not inherited, so a root-level one leaves the strokes
 * thinner than the React icon's. `className` carries the per-site mirror
 * class (`expandCss.icon` in the header corner, `css.collapseGlyph` in the
 * panel chrome) — the divider moves to the mirrored side.
 * @param h - the owning view's HTML helper.
 * @param className - optional mirror and color class.
 * @returns the left-panel outline SVG.
 */
export const panelLeftGlyph = <M>(h: Html.H<M>, className?: string): unknown =>
  h.svg.class(className).attrs({
    width: '16',
    height: '16',
    viewBox: '0 0 16 16',
    fill: 'none',
    'aria-hidden': 'true',
    stroke: 'currentColor',
    'stroke-width': '1',
  }).children(
    h.path.attrs({
      'vector-effect': 'non-scaling-stroke',
      d: 'M13.5 1.5H2.5C1.94772 1.5 1.5 1.94772 1.5 2.5V13.5C1.5 14.0523 1.94772 14.5 2.5 14.5H13.5C14.0523 14.5 14.5 14.0523 14.5 13.5V2.5C14.5 1.94772 14.0523 1.5 13.5 1.5Z',
      stroke: 'currentColor',
    }),
    h.path.attrs({
      'vector-effect': 'non-scaling-stroke',
      d: 'M5.5 1.5V14.5',
      stroke: 'currentColor',
    }),
  )

/**
 * The fullscreen glyph pair from {@link ../shell/SidebarRight.tsx | SidebarRight}:
 * solid corner brackets while fullscreen is available, two stroke arrows to
 * exit it.
 * @param h - the owning view's HTML helper.
 * @param exit - whether the glyph offers exiting fullscreen.
 * @returns the fullscreen or exit-fullscreen SVG.
 */
export const fullscreenGlyph = <M>(h: Html.H<M>, exit: boolean): unknown =>
  exit
    ? h.svg.attrs({
      width: '16',
      height: '16',
      viewBox: '0 0 16 16',
      fill: 'none',
      'aria-hidden': 'true',
    }).children(
      h.path.attrs({ d: 'M9 2.5V6C9 6.26522 9.10536 6.51957 9.29289 6.70711C9.48043 6.89464 9.73478 7 10 7H13.5', stroke: 'currentColor' }),
      h.path.attrs({ d: 'M7 13.5V10C7 9.73478 6.89464 9.48043 6.70711 9.29289C6.51957 9.10536 6.26522 9 6 9H2.5', stroke: 'currentColor' }),
    )
    : h.svg.attrs({
      width: '16',
      height: '16',
      viewBox: '0 0 16 16',
      fill: 'none',
      'aria-hidden': 'true',
    }).children(
      h.path.attrs({ d: 'M2.33203 10.4054V13.1681C2.33229 13.444 2.55605 13.6681 2.83203 13.6681H5.49512V14.6681H2.83203C2.00376 14.6681 1.33229 13.9963 1.33203 13.1681V10.4054H2.33203ZM14.6689 13.1681C14.6687 13.996 13.9968 14.6676 13.1689 14.6681H10.4951V13.6681H13.1689C13.4445 13.6676 13.6687 13.4437 13.6689 13.1681V10.4054H14.6689V13.1681ZM13.1689 1.33118C13.9969 1.33163 14.6688 2.00315 14.6689 2.83118V5.4054H13.6689V2.83118C13.6688 2.55544 13.4446 2.33162 13.1689 2.33118H10.4951V1.33118H13.1689ZM5.49512 2.33118H2.83203C2.55598 2.33118 2.33218 2.55516 2.33203 2.83118V5.4054H1.33203V2.83118C1.33218 2.00288 2.00369 1.33118 2.83203 1.33118H5.49512V2.33118Z', fill: 'currentColor' }),
    )

/**
 * The compass glyph from {@link ../tabs/guide/GuideTitle.tsx | GuideTitle}.
 * @param h - the owning view's HTML helper.
 * @param size - glyph edge length in pixels.
 * @param className - optional color class.
 * @returns the compass glyph SVG.
 */
export const compassGlyph = <M>(h: Html.H<M>, size: number, className?: string): unknown =>
  h.svg.class(className).attrs({
    width: `${size}`,
    height: `${size}`,
    viewBox: '0 0 16 16',
    fill: 'none',
    'aria-hidden': 'true',
  }).children(
    h.path.attrs({ d: 'M8 14C11.3137 14 14 11.3137 14 8C14 4.68629 11.3137 2 8 2C4.68629 2 2 4.68629 2 8C2 11.3137 4.68629 14 8 14Z', stroke: 'currentColor' }),
    h.path.attrs({ d: 'M10.6101 5.39014L8.99014 8.99014L5.39014 10.6101L7.01014 7.01014L10.6101 5.39014Z', fill: 'currentColor' }),
  )

/**
 * The cube glyph from {@link ../tabs/guide/GuideTitle.tsx | GuideTitle}: the
 * guide entries' fallback icon. `className` carries the `placeholderInk`
 * class when the entry ships no glyph of its own.
 * @param h - the owning view's HTML helper.
 * @param size - glyph edge length in pixels.
 * @param className - optional placeholder ink class.
 * @returns the cube glyph SVG.
 */
export const cubeGlyph = <M>(h: Html.H<M>, size: number, className?: string): unknown =>
  h.svg.class(className).attrs({
    width: `${size}`,
    height: `${size}`,
    viewBox: '0 0 16 16',
    fill: 'none',
    'aria-hidden': 'true',
  }).children(
    h.path.attrs({ d: 'M7.99998 2.5L12.9 5.2V10.8L7.99998 13.5L3.09998 10.8V5.2L7.99998 2.5Z', stroke: 'currentColor', 'stroke-linejoin': 'round' }),
    h.path.attrs({ d: 'M3.09998 5.19995L7.99998 7.89995M7.99998 7.89995L12.9 5.19995M7.99998 7.89995V13.5', stroke: 'currentColor', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
  )

/**
 * The guide "more" glyph from {@link ../tabs/guide/GuideMoreIcon.tsx | GuideMoreIcon}.
 * @param h - the owning view's HTML helper.
 * @returns the guide-more glyph SVG.
 */
export const guideMoreGlyph = <M>(h: Html.H<M>): unknown =>
  h.svg.attrs({
    width: '22',
    height: '22',
    viewBox: '0 0 22 22',
    fill: 'none',
    'aria-hidden': 'true',
    stroke: '#A6B2C7',
    'stroke-width': '1.38181',
  }).children(
    h.path.attrs({ d: 'M5.45873 5.04102H7.90157C8.57615 5.04102 9.123 5.58787 9.123 6.26244V8.70528C9.123 9.37986 8.57615 9.92671 7.90157 9.92671H5.45873C4.78415 9.92671 4.2373 9.37986 4.2373 8.70528V6.26244C4.2373 5.58787 4.78415 5.04102 5.45873 5.04102Z' }),
    h.path.attrs({ d: 'M5.45873 12.9805H7.90157C8.57615 12.9805 9.123 13.5273 9.123 14.2019V16.6447C9.123 17.3193 8.57615 17.8662 7.90157 17.8662H5.45873C4.78415 17.8662 4.2373 17.3193 4.2373 16.6447V14.2019C4.2373 13.5273 4.78415 12.9805 5.45873 12.9805Z' }),
    h.path.attrs({ d: 'M13.3992 12.9805H15.8421C16.5167 12.9805 17.0635 13.5273 17.0635 14.2019V16.6447C17.0635 17.3193 16.5167 17.8662 15.8421 17.8662H13.3992C12.7246 17.8662 12.1777 17.3193 12.1777 16.6447V14.2019C12.1777 13.5273 12.7246 12.9805 13.3992 12.9805Z' }),
    h.path.attrs({ d: 'M15.0692 3.86523V6.91879M15.0692 6.91879V9.97235M15.0692 6.91879H12.0156M15.0692 6.91879H18.1227' }),
  )
