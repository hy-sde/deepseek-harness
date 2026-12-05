/**
 * Effect UI port of the sidebar shell: column geometry and global panel
 * navigation. Same DOM shape as the React {@link ./SidebarRoot.tsx | SidebarRoot}
 * class-for-class so both engines render identically.
 *
 * An Effect component holds no React hooks, so this twin receives every
 * derived fact as a plain prop (the owner-side wiring reads the same sources
 * the React hooks subscribe to): the panel metadata list, unpinned panel ids,
 * the active panel id, whether the panel More menu has rows, the shortcut
 * entries the toggle and New Session controls announce, the access answer for
 * `session/create`, the collapse animation `wide` output (including the
 * drawer/windows-titlebar fold), and the build version string. Owner
 * callbacks and the locale reader arrive as opaque props, mirroring how the
 * AppFrame twin carries its owner faces.
 *
 * Interop contract: the React shell stays registered on the `sidebar` slot
 * for the dual-runtime period; Effect trees (M6 close-out wiring) mount this
 * component with the same face. The React shell's Tooltip wrappers, More
 * menu, copy-version toasts, quiet-bars pointer tracking, and focus handoff
 * stay React-side behaviors; this twin renders the identical structure the
 * tests assert (aria labels, classes, slot anchors) without them.
 *
 * Factory slot anchors. The React shell elects and renders these child slots
 * through the scoped-slots machinery; this twin emits only the same anchor
 * elements, so closeout wiring must re-render the live entries into them via
 * the Effect outlets instead of re-reading the React component:
 *
 * - `sidebar.brand.mark` (single, root): anchor span keeps the fish-mark
 *   fallback (or the build-version copy affordance) as its tests-only
 *   content; closeout replaces the span's content with the live entry.
 * - `sidebar.brand.name` (single, root): anchor span keeps the brand-name
 *   fallback with the build version copy affordance; closeout replaces the
 *   span's content with the live entry.
 * - `sidebar.toggle.badge` (single, root): collapsed-rail badge, only when
 *   `!wide`.
 * - `sidebar.panellist` (list, root, `{ size, active }`, keyed by panel id):
 *   empty per-row glyph anchor; the twin ships no fallback icon because the
 *   React shell renders per-panel slot entries there.
 * - `sidebar.panellist.trailing` (list, root, inline, `{ wide, active }`,
 *   keyed by panel id).
 * - `sidebar.panellist.actions` (list, root, More-menu payload with
 *   `entries`/`onOpen`/`onPinnedChange`/`onDismiss`).
 * - `sidebar.workspaces` (single, root, `SIDEBAR_SECTION_INJECT`-scoped
 *   workspace section).
 * - `sidebar.settings` (single, root, `{ wide }`).
 * - `sidebar.footer.action` (list, root, `{ wide }`).
 * - `sidebar.session.action` (hoc, root): declared but never rendered by the
 *   React shell — owner-electable only, so the twin emits no anchor.
 *
 * @module
 */
import { Effect, Schema } from 'effect'
import { Command, Component } from '@effect/ui'
import { Html } from '@effect/ui/html'
import css from './SidebarRoot.module.css'
import { FIXED_PANEL_ID } from './panel-pins.ts'

/** Locale reader over the sidebar dictionary keys. */
export type SidebarRead = (key: string, params?: Record<string, string>) => string

/** The FISH_LOGO_PATH from ui-primitives, copied for the brand-mark fallback. */
const FISH_LOGO_PATH = 'M22.9168 1.43018C22.6713 1.31018 22.5658 1.53918 22.4223 1.65519C22.3733 1.69269 22.3318 1.74169 22.2903 1.78669C21.9317 2.1697 21.5127 2.42121 20.9657 2.39121C20.1657 2.34621 19.4827 2.59771 18.8787 3.20973C18.7502 2.45521 18.3236 2.0047 17.6746 1.71569C17.3351 1.56568 16.9916 1.41518 16.7536 1.08867C16.5876 0.856163 16.5421 0.597155 16.4591 0.341647C16.4061 0.187643 16.3536 0.0301382 16.1761 0.00363739C15.9836 -0.0263635 15.9081 0.135141 15.8326 0.270145C15.5306 0.822162 15.4136 1.43018 15.4251 2.0462C15.4516 3.43174 16.0366 4.53527 17.1991 5.3203C17.3311 5.4103 17.3651 5.5003 17.3236 5.63181C17.2441 5.90231 17.1501 6.16482 17.0671 6.43533C17.0141 6.60784 16.9351 6.64584 16.7501 6.57033C16.1121 6.30383 15.5611 5.90931 15.074 5.4328C14.2475 4.63328 13.5 3.75075 12.568 3.05973C12.349 2.89822 12.13 2.74822 11.9034 2.60522C10.9524 1.68169 12.028 0.923165 12.277 0.833162C12.5375 0.739159 12.3675 0.41615 11.5259 0.42015C10.6844 0.42365 9.91439 0.705658 8.93286 1.08117C8.78935 1.13767 8.63835 1.17867 8.48384 1.21267C7.59332 1.04367 6.66829 1.00617 5.70226 1.11517C3.88321 1.31768 2.43016 2.1777 1.36213 3.64575C0.0790928 5.4103 -0.222916 7.41536 0.146595 9.50642C0.535106 11.7105 1.66014 13.535 3.38869 14.9616C5.18125 16.4406 7.24581 17.1657 9.60138 17.0266C11.0319 16.9441 12.6245 16.7526 14.421 15.2321C14.874 15.4576 15.3496 15.5476 16.1381 15.6151C16.7456 15.6716 17.3306 15.5851 17.7836 15.4911C18.4931 15.3411 18.4441 14.6841 18.1876 14.5636C16.1081 13.595 16.5646 13.9891 16.1496 13.67C17.2061 12.42 18.8202 10.1979 19.3182 7.17235C19.3672 6.83834 19.4297 6.36783 19.4222 6.09732C19.4182 5.93231 19.4562 5.86831 19.6447 5.84931C20.1657 5.78931 20.6712 5.64681 21.1357 5.3913C22.4833 4.65528 23.0268 3.44624 23.1548 1.9972C23.1738 1.77569 23.1508 1.54668 22.9168 1.43018ZM11.1749 14.4736C9.15936 12.889 8.18184 12.3675 7.77832 12.39C7.40081 12.4125 7.46881 12.8445 7.55182 13.126C7.63882 13.404 7.75182 13.5955 7.91033 13.8396C8.01983 14.0011 8.09533 14.2411 7.80083 14.4216C7.15181 14.8231 6.02327 14.2866 5.97027 14.2601C4.65673 13.4865 3.5587 12.4655 2.78467 11.069C2.03715 9.72493 1.60314 8.28289 1.53164 6.74384C1.51264 6.37233 1.62214 6.24082 1.99215 6.17332C2.47916 6.08332 2.98118 6.06432 3.46769 6.13582C5.52476 6.43633 7.27581 7.35586 8.74385 8.8129C9.58188 9.64243 10.2159 10.634 10.8689 11.6025C11.5634 12.631 12.3105 13.611 13.262 14.4146C13.598 14.6961 13.866 14.9101 14.1225 15.0681C13.349 15.1546 12.058 15.1731 11.1749 14.4746L11.1749 14.4736ZM12.141 8.25988C12.141 8.09488 12.273 7.96338 12.439 7.96338C12.4765 7.96338 12.5105 7.97088 12.541 7.98188C12.5825 7.99688 12.6205 8.01938 12.6505 8.05338C12.7035 8.10588 12.7335 8.18088 12.7335 8.25988C12.7335 8.42489 12.6015 8.55639 12.4355 8.55639C12.2695 8.55639 12.141 8.42489 12.141 8.25988ZM15.1415 9.79893C14.949 9.87793 14.7565 9.94544 14.5715 9.95294C14.2845 9.96794 13.9715 9.85143 13.8015 9.70893C13.5375 9.48742 13.3485 9.36342 13.2695 8.97691C13.2355 8.8119 13.2545 8.55639 13.2845 8.40989C13.3525 8.09438 13.277 7.89187 13.0545 7.70787C12.8735 7.55786 12.643 7.51636 12.39 7.51636C12.2955 7.51636 12.209 7.47486 12.1445 7.44136C12.039 7.38886 11.9519 7.25735 12.035 7.09585C12.0615 7.04335 12.19 6.91584 12.22 6.89334C12.5635 6.69784 12.9595 6.76184 13.326 6.90834C13.6655 7.04735 13.9225 7.30236 14.292 7.66287C14.6695 8.09838 14.7375 8.21838 14.9525 8.54539C15.1225 8.8009 15.277 9.06341 15.3831 9.36392C15.4471 9.55142 15.3641 9.70493 15.1415 9.79893Z'

/** Panel metadata the owner projects from the panels store. */
export interface SidebarPanelRow {
  readonly id: string
  readonly order: number
  readonly label: string
}

/** Shortcut row slice the owner projects from the shortcut catalog. */
export interface SidebarShortcutRow {
  readonly id: string
  readonly keys?: string
  readonly aria?: string
}

/** Face the view needs, resolved owner-side (mirrors SidebarRootComponentProps). */
export interface SidebarRootEffectProps {
  readonly collapsed: boolean
  /** True while a live collapse settles, driving the rail entrance animation (owner mirrors the React animateRail ref). */
  readonly railIn?: boolean
  readonly width: number
  readonly drawer: boolean
  readonly windowsTitlebar: boolean
  readonly darwin: boolean
  /** Collapse animation output: whether wide content mounts. */
  readonly wide: boolean
  /** Live panels store snapshot. */
  readonly panels: readonly SidebarPanelRow[]
  /** Live entry-pins snapshot (ids of unpinned launchers). */
  readonly unpinned: readonly string[]
  /** Live layout panel snapshot. */
  readonly activePanelId: string | null
  /** Whether the panel More menu has action rows. */
  readonly hasEntryActions: boolean
  readonly canStartSession: boolean
  readonly buildVersion: string | undefined
  readonly shortcut: SidebarShortcutRow | undefined
  readonly newShortcut: SidebarShortcutRow | undefined
  readonly startSession: () => void
  readonly toggleSidebar: () => void
  readonly selectPanel: (id: string) => void
  readonly trackEntryClick: (attributes: { readonly menu_name: string; readonly position: string }) => void
  readonly t: SidebarRead
}

export type SidebarRootEffectMessage =
  | { readonly _tag: 'OpenNewSession'; readonly position: string }
  | { readonly _tag: 'ToggleSidebar' }
  | { readonly _tag: 'SelectPanel'; readonly id: string }
  | { readonly _tag: 'OpenMoreMenu' }
  | { readonly _tag: 'CopyBuildVersion' }

/** Runs a void owner callback as a silent side-effect Command. */
const forwardVoid = (name: string, run: () => void) =>
  Command.make(name, { args: {} }, () => Effect.as(Effect.sync(run), Component.noop)).make({})

/** Analytics category of an official panel; other panels are never reported. */
function officialEntry(id: string): 'plugin' | 'cron' | 'wiki' | undefined {
  if (id === 'plugins') return 'plugin'
  if (id === 'wiki') return 'wiki'
  return id === 'schedules' ? 'cron' : undefined
}

export const SidebarRootEffect = Html.component({
  name: 'SidebarRoot',
  model: Schema.Struct({}),
  message: Schema.Union([
    Schema.Struct({ _tag: Schema.Literals(['OpenNewSession']), position: Schema.String }),
    Schema.Struct({ _tag: Schema.Literals(['ToggleSidebar']) }),
    Schema.Struct({ _tag: Schema.Literals(['SelectPanel']), id: Schema.String }),
    Schema.Struct({ _tag: Schema.Literals(['OpenMoreMenu']) }),
    Schema.Struct({ _tag: Schema.Literals(['CopyBuildVersion']) }),
  ]),
  props: Schema.Struct({
    collapsed: Schema.Boolean,
    railIn: Schema.optional(Schema.Boolean),
    width: Schema.Number,
    drawer: Schema.Boolean,
    windowsTitlebar: Schema.Boolean,
    darwin: Schema.Boolean,
    wide: Schema.Boolean,
    panels: Schema.Unknown,
    unpinned: Schema.Unknown,
    activePanelId: Schema.NullOr(Schema.String),
    hasEntryActions: Schema.Boolean,
    canStartSession: Schema.Boolean,
    buildVersion: Schema.NullOr(Schema.String),
    shortcut: Schema.Unknown,
    newShortcut: Schema.Unknown,
    startSession: Schema.Unknown,
    toggleSidebar: Schema.Unknown,
    selectPanel: Schema.Unknown,
    trackEntryClick: Schema.Unknown,
    t: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: ($, message) => {
    const startSession = $.props.startSession as (() => void) | undefined
    const toggleSidebar = $.props.toggleSidebar as (() => void) | undefined
    const selectPanel = $.props.selectPanel as ((id: string) => void) | undefined
    const track = $.props.trackEntryClick as
      | ((attributes: { readonly menu_name: string; readonly position: string }) => void)
      | undefined
    if (message._tag === 'OpenNewSession') {
      return $.run(forwardVoid('ForwardNewSession', () => {
        track?.({ menu_name: 'new_session', position: message.position })
        startSession?.()
      }))
    }
    if (message._tag === 'ToggleSidebar') {
      if (toggleSidebar === undefined) return $.model
      return $.run(forwardVoid('ForwardToggleSidebar', toggleSidebar))
    }
    if (message._tag === 'OpenMoreMenu') {
      if (track === undefined) return $.model
      return $.run(forwardVoid('ForwardMoreMenu', () => { track({ menu_name: 'more', position: 'sidebar' }) }))
    }
    if (message._tag === 'CopyBuildVersion') {
      // The copy affordance and its toast stay owner wiring.
      return $.model
    }
    // The union's remaining member is SelectPanel.
    return $.run(forwardVoid('ForwardSelectPanel', () => {
      const entry = officialEntry(message.id)
      if (entry !== undefined) track?.({ menu_name: entry, position: 'sidebar' })
      selectPanel?.(message.id)
    }))
  },
  view: (h) => {
    const props = h.props as unknown as SidebarRootEffectProps
    const t = props.t
    const wide = props.wide
    const windowsTitlebar = props.windowsTitlebar
    const captionTooltipSide = windowsTitlebar ? 'bottom' : 'right'

    const fishLogo = (size: number) =>
      h.svg
        .attr('viewBox', '0 0 23.16 17.04')
        .attr('aria-hidden', 'true')
        .attr('width', String(size))
        .attr('height', String((size * 17.04) / 23.16))
        .children(h.path.attr('d', FISH_LOGO_PATH).attr('fill', 'currentColor'))

    // Rail resting state is the whale mark; hovering swaps in the panel icon
    // (the expand affordance). Expanded it is a plain panel icon.
    const toggle = h
      .button
      .class(`${css.iconButton} ${css.toggle}`)
      .attr('data-sidebar-toggle', '')
      .attr('data-modal-autofocus', props.drawer ? '' : undefined)
      .attr('type', 'button')
      .attr('aria-label', props.collapsed ? t('toggle.open') : t('toggle.collapse'))
      .attr('aria-keyshortcuts', props.shortcut?.aria)
      .attr('title', props.collapsed ? t('toggle.open') : t('toggle.collapse'))
      .on('click', () => ({ _tag: 'ToggleSidebar' }))
      .children(
        !wide && !windowsTitlebar
          ? h.span.class(css.railMark).attr('aria-hidden', 'true').children(fishLogo(24))
          : undefined,
        h.svg
          .class(css.panelIcon)
          .attr('data-icon', 'dsw-icon-panel-left-outline-regular')
          .attr('aria-hidden', 'true')
          .attr('width', String(wide || windowsTitlebar ? 16 : 18))
          .attr('height', String(wide || windowsTitlebar ? 16 : 18))
          .children(h.use.attr('href', '#dsw-icon-panel-left-outline-regular')),
        !wide ? h.span.attr('data-slot', 'sidebar.toggle.badge').children() : undefined,
      )

    // Expanded, the brand doubles as a New Session shortcut while the access
    // snapshot allows `session/create` — except on macOS, where it stays part
    // of the logo row's window-drag surface. Copy-version spans own their
    // clicks (the React shell guards the brand button on the same spans), so
    // a copy click never fires the New Session action.
    const identity = h
      .span
      .class(css.brandIdentity)
      .attr('aria-hidden', 'true')
      .children(
        h.span.class(css.brandMark).attr('data-slot', 'sidebar.brand.mark').children(
          props.buildVersion === undefined
            ? fishLogo(24)
            : h.span.class(css.copyVersion).attr('data-copy-version', '')
              .on('click', () => ({ _tag: 'CopyBuildVersion' })).children(fishLogo(24)),
        ),
        h.span.class(css.brandName).attr('data-slot', 'sidebar.brand.name').children(
          props.buildVersion === undefined
            ? h.span.class(css.fallbackBrandName).children(t('brand.localBuild'))
            : h.span.class(`${css.localBuildBrand} ${css.copyVersion}`).attr('data-copy-version', '')
              .on('click', () => ({ _tag: 'CopyBuildVersion' })).children(
                h.span.class(css.localBuildTitle).children(t('brand.localBuild')),
                h.span.class(css.buildVersion).children(props.buildVersion),
              ),
        ),
      )
    const brand = props.darwin || !props.canStartSession
      ? h.span.class(`${css.brand} ${css.wide}`).children(identity)
      : h.button
        .class(`${css.brand} ${css.wide}`)
        .attr('type', 'button')
        .attr('aria-label', t('session.new.label'))
        .attr('aria-keyshortcuts', props.newShortcut?.aria)
        .on('click', () => ({ _tag: 'OpenNewSession', position: windowsTitlebar && props.collapsed ? 'titlebar' : 'sidebar' }))
        .children(identity)

    const logoRow = h
      .div
      .class(css.logoRow)
      .attr('data-window-drag', '')
      .children(
        wide ? brand : undefined,
        !props.darwin ? toggle : undefined,
      )

    const regionArea = h
      .div
      .class(css.regionArea)
      .attr('data-slot', 'sidebar.workspaces')
      .children()

    // The foot's first row opens with the New Session icon control, then the
    // panel strip and the Settings launcher share it.
    const newSessionControl = props.canStartSession
      ? h.button
        .class(css.newSession)
        .attr('type', 'button')
        .attr('aria-label', t('session.new.label'))
        .attr('aria-keyshortcuts', props.newShortcut?.aria)
        .attr('title', t('session.new.label'))
        .attr('data-tooltip-side', captionTooltipSide)
        .on('click', () => ({ _tag: 'OpenNewSession', position: windowsTitlebar && props.collapsed ? 'titlebar' : 'sidebar' }))
        .children(
          h.span
            .class(css.panelGlyph)
            .attr('aria-hidden', 'true')
            .children(
              h.svg
                .attr('data-icon', 'dsw-icon-new-chat-outline-regular')
                .attr('aria-hidden', 'true')
                .attr('width', String(windowsTitlebar ? 16 : 18))
                .attr('height', String(windowsTitlebar ? 16 : 18))
                .children(h.use.attr('href', '#dsw-icon-new-chat-outline-regular')),
            ),
        )
      : undefined

    const panels = props.panels
    const unpinned = props.unpinned
    const panelStrip = panels.length > 0
      ? h.nav
        .class(css.panelStrip)
        .attr('aria-label', t('panels.label'))
        .children(
          ...panels
            .filter(panel => panel.id === FIXED_PANEL_ID || !unpinned.includes(panel.id))
            .map((panel) => {
              const active = props.activePanelId === panel.id
              return h.button
                .class(active ? `${css.panelRow} ${css.panelActive}` : css.panelRow)
                .attr('type', 'button')
                .attr('aria-label', panel.label)
                .attr('title', panel.label)
                .attr('aria-current', active ? 'page' : undefined)
                .on('click', () => ({ _tag: 'SelectPanel', id: panel.id }))
                .children(
                  h.span.class(css.panelGlyph).attr('aria-hidden', 'true')
                    .attr('data-slot', 'sidebar.panellist').children(),
                  h.span.class(css.panelTrailing).attr('data-slot', 'sidebar.panellist.trailing').children(),
                )
            }),
          props.hasEntryActions
            ? h.button
              .class(css.panelRow)
              .attr('type', 'button')
              .attr('aria-label', t('panels.more'))
              .attr('aria-haspopup', 'menu')
              .attr('aria-expanded', 'false')
              .attr('title', t('panels.more'))
              .attr('data-more-launcher', '')
              .on('click', () => ({ _tag: 'OpenMoreMenu' }))
              .children(
                h.span
                  .class(css.panelGlyph)
                  .attr('aria-hidden', 'true')
                  .children(
                    h.svg
                      .attr('data-icon', 'dsw-icon-apps-add-outline-regular')
                      .attr('aria-hidden', 'true')
                      .attr('width', '18')
                      .attr('height', '18')
                      .children(h.use.attr('href', '#dsw-icon-apps-add-outline-regular')),
                  ),
              )
            : undefined,
        )
      : undefined

    const railIn = !wide && props.railIn === true
    return h
      .div
      .class(
        `${css.root}${!wide ? ` ${css.collapsed}` : ''}${railIn ? ` ${css.railIn}` : ''}${!props.drawer && props.collapsed && wide ? ` ${css.fading}` : ''}`,
      )
      .style(wide ? { width: `${props.width}px` } : {})
      .attr('role', props.drawer ? 'dialog' : undefined)
      .attr('data-shortcut-modal', props.drawer ? 'sidebar' : undefined)
      .attr('aria-modal', props.drawer && !props.collapsed ? 'true' : undefined)
      .attr('aria-label', props.drawer ? t('navigation.label') : undefined)
      .attr('tabindex', props.drawer ? '-1' : undefined)
      .children(
        props.darwin
          ? h.div.class(css.topStrip).attr('data-window-drag', '').children(toggle)
          : undefined,
        logoRow,
        regionArea,
        h.div.class(css.footArea).children(
          h.div.class(css.footRow).children(
            newSessionControl,
            panelStrip,
            h.div.class(css.settingsArea).attr('data-slot', 'sidebar.settings').children(),
          ),
          h.div.class(css.footerActions).attr('data-slot', 'sidebar.footer.action').children(),
        ),
      )
  },
})
