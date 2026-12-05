/**
 * Effect twin of {@link ../SidebarRight.tsx | RightbarSeat}: the right
 * column's occupant, with the docked surface and its chrome.
 *
 * The React twin reads the shared per-session store and inject-face hooks
 * through framework hooks; an Effect component cannot host those, so the
 * resolved facts arrive as props. The docking kit stays React in this
 * milestone: the twin receives `renderDockLayout` and renders its result
 * inside the panel body, beside the chrome the twin draws itself.
 *
 * Presentation reporting runs through the same face as the React twin
 * (`syncPresentation`); the twin reports once at render time (the Effect
 * model has no animation-queue parity), which the service treats the same as
 * the zero-duration report.
 *
 * DOM parity notes (documented deviations): the fullscreen/collapse buttons
 * render bare with their aria labels — the React twins wrap them in Tooltip
 * portals, which stay React-owned until close-out.
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { css, fullscreenGlyph, panelLeftGlyph } from './shared.ts'

/** The chrome callbacks and copy, resolved from the store and inject face. */
export interface RightbarSeatEffectProps {
  readonly sessionId: string
  readonly width: number
  readonly viewportWidth: number
  readonly canShow: boolean
  readonly active: boolean
  readonly expanded: boolean
  /** Viewport-driven auto fullscreen (viewport below the wide breakpoint); the twin adds it to the mode flag. */
  readonly autoFullscreen: boolean
  readonly fullscreen: boolean
  readonly floatsCount: number
  readonly toggleExpanded: () => void
  readonly toggleFullscreen: () => void
  readonly syncPresentation: (presentation: {
    readonly shown: boolean
    readonly track: boolean
    readonly fullscreen: boolean
  }) => void
  /** The React docking kit's renderer; its result mounts inside the panel body. */
  readonly renderDockLayout: () => unknown
  readonly labels: {
    readonly exitFullscreen: string
    readonly toFullscreen: string
    readonly collapse: string
    readonly collapseAria: string
  }
  readonly shortcuts: {
    readonly mode: { readonly aria: string | undefined } | undefined
    readonly toggle: { readonly aria: string | undefined } | undefined
  }
}

/** The panel and its chrome; state lives in the store the owner subscribes, so the model stays empty. */
export const RightbarSeatEffect = Html.component({
  name: 'RightbarSeatEffect',
  props: Schema.Struct({
    sessionId: Schema.String,
    width: Schema.Number,
    viewportWidth: Schema.Number,
    canShow: Schema.Boolean,
    active: Schema.Boolean,
    expanded: Schema.Boolean,
    autoFullscreen: Schema.Boolean,
    floatsCount: Schema.Number,
    toggleExpanded: Schema.Unknown,
    toggleFullscreen: Schema.Unknown,
    syncPresentation: Schema.Unknown,
    renderDockLayout: Schema.Unknown,
    labels: Schema.Unknown,
    shortcuts: Schema.Unknown,
  }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($, _message) => $.model,
  view: (h, _model) => {
    const props = h.props as unknown as RightbarSeatEffectProps
    const toggleExpanded = props.toggleExpanded
    const toggleFullscreen = props.toggleFullscreen
    const syncPresentation = props.syncPresentation
    const labels = props.labels
    const shortcuts = props.shortcuts
    // The React twin's presentation formula: fullscreen is the mode flag plus
    // the viewport's auto fullscreen, and the AppFrame track reserves space
    // only when the panel is shown without auto fullscreen.
    const fullscreen = props.autoFullscreen || props.fullscreen
    syncPresentation({
      shown: props.active && props.expanded,
      track: props.active && props.expanded && !props.autoFullscreen,
      fullscreen,
    })
    const next = fullscreen ? 'push' : 'fullscreen'
    const modeLabel = fullscreen ? labels.exitFullscreen : labels.toFullscreen
    return h.div
      .class(css.panel)
      .style({
        '--dsh-sidebar-right-panel-width': fullscreen ? 'calc(100vw + 1px)' : `${props.width}px`,
      })
      .attr('data-sidebar-right-session', props.sessionId)
      .attr('data-sidebar-right-panel', fullscreen ? 'fullscreen' : 'push')
      .attr('data-sidebar-right-open', props.expanded ? '' : undefined)
      .attr('aria-hidden', !props.expanded && props.floatsCount === 0 ? 'true' : undefined)
      .children(
        h.div.class(css.panelBody).children(props.renderDockLayout() as never),
        h.div.class(css.panelChrome).children(
          h.button
            .attr('type', 'button')
            .class(css.iconButton)
            .attr('aria-label', modeLabel)
            .attr('aria-keyshortcuts', shortcuts.mode?.aria ?? undefined)
            .attr('data-sidebar-right-mode', next)
            .on('click', () => { toggleFullscreen() })
            .children(fullscreenGlyph(h, fullscreen) as never),
          h.button
            .attr('type', 'button')
            .class(css.iconButton)
            .attr('aria-label', labels.collapseAria)
            .attr('aria-keyshortcuts', shortcuts.toggle?.aria ?? undefined)
            .attr('data-sidebar-right-toggle', '')
            .on('click', () => { toggleExpanded() })
            .children(panelLeftGlyph(h, css.collapseGlyph) as never),
        ),
      )
  },
})
