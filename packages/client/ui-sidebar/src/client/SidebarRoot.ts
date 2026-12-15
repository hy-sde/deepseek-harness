/**
 * Sidebar shell: column geometry and global panel navigation. The shell owns the
 * brand row, New Session, the panel strip, and the seats inside them.
 */
import { Command, Component, Mount, Subscription } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { FishLogo, IconAppsAddOutlineRegular, IconNewChatOutlineRegular, IconPanelLeftOutlineRegular, Menu, MenuPopup, Toast, Tooltip, componentProps, writeClipboard } from '@deepseek-ai/dsh-client-ui-primitives'
import type { SidebarPanelMetadata, SidebarRootComponentProps } from './contract/slots.ts'
import type { PanelInfo } from '@deepseek-ai/dsh-client-ui-layout/client'
import type { ShortcutCatalogEntry } from '@deepseek-ai/dsh-client-shortcuts/client'
import { FIXED_PANEL_ID } from './panel-pins.ts'
import { createScrollHandoff } from './scroll-handoff.ts'
import css from './SidebarRoot.module.css'

/** Format complete-build metadata for the local brand badge. */
function localBuildVersion(): string | undefined {
  const version = process.env.DSH_CLIENT_VERSION
  if (version === undefined) return undefined
  const commit = process.env.DSH_CLIENT_COMMIT_HASH
  return version + (commit === undefined ? '' : `-${commit}`) + (process.env.DSH_CLIENT_GIT_DIRTY === 'true' ? '-dirty' : '')
}

/** Analytics category of an official panel; other panels are never reported. */
function officialEntry(id: string): 'plugin' | 'cron' | 'wiki' | undefined {
  if (id === 'plugins') return 'plugin'
  if (id === 'wiki') return 'wiki'
  return id === 'schedules' ? 'cron' : undefined
}

const panelsRead = atomRead('SidebarRoot.panels', (value: readonly SidebarPanelMetadata[]) => value)
const shortcutsRead = atomRead('SidebarRoot.shortcuts', (value: readonly ShortcutCatalogEntry[]) => value)
const pinsRead = atomRead('SidebarRoot.pins', (value: readonly string[]) => value)
const actionsRead = atomRead('SidebarRoot.actions', (value: boolean) => value)
const panelInfoRead = atomRead('SidebarRoot.panelInfo', (value: PanelInfo) => value)
const accessRead = atomRead('SidebarRoot.canStartSession', (value: boolean) => value)

interface SidebarModel {
  readonly copied: number | null
  readonly menuOpen: boolean
  /** Whether the wide content has finished fading and the rail layout may render. */
  readonly settled: boolean
  /** Whether the current collapse is live, so the rail content enters instead of appearing static. */
  readonly railIn: boolean
  /** One wheel/drag hand-off between the sidebar viewport and its section scroller. */
  readonly scrollHandoff: ReturnType<typeof createScrollHandoff>
}

const SidebarMessage = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal('Toggle') }),
  Schema.Struct({ _tag: Schema.Literal('NewSession'), position: Schema.String }),
  Schema.Struct({ _tag: Schema.Literal('SelectPanel'), id: Schema.String, position: Schema.String }),
  Schema.Struct({ _tag: Schema.Literal('OpenMore') }),
  Schema.Struct({ _tag: Schema.Literal('CloseMore') }),
  Schema.Struct({ _tag: Schema.Literal('CopyVersion'), version: Schema.String }),
  Schema.Struct({ _tag: Schema.Literal('Copied') }),
  Schema.Struct({ _tag: Schema.Literal('ToastDone') }),
  Schema.Struct({ _tag: Schema.Literal('Settle'), settled: Schema.Boolean }),
])

/** Runs a void owner callback as a silent side-effect Command. */
const forwardVoid = (name: string, run: () => void) =>
  Command.make(name, { args: {} }, () => Effect.as(Effect.sync(run), Component.noop)).make({})

/** Escape closes an open drawer. */
const DrawerKeys = Mount.make('SidebarDrawerKeys', { args: { active: Schema.Boolean, toggleSidebar: Schema.Unknown } },
  (node: HTMLElement, initial: unknown) => Effect.scoped(Effect.gen(function*() {
    const args = initial as { readonly active: boolean; readonly toggleSidebar: () => void }
    const key = (event: KeyboardEvent): void => {
      if (!args.active || event.defaultPrevented || event.key !== 'Escape' || event.ctrlKey || event.altKey || event.metaKey) return
      event.preventDefault()
      args.toggleSidebar()
    }
    node.ownerDocument.addEventListener('keydown', key, true)
    yield* Effect.addFinalizer(() => Effect.sync(() => { node.ownerDocument.removeEventListener('keydown', key, true) }))
    yield* Effect.never
    return Component.noop
  })))

/** Bind the sidebar's own scroll hand-off to its viewport element. */
const BindViewport = Mount.make('SidebarRoot.bindViewport', {
  args: { bind: componentProps<(element: HTMLElement | null) => void>() },
}, (node: HTMLElement, initial: { readonly bind: (element: HTMLElement | null) => void }) => Effect.acquireRelease(
  Effect.sync(() => { initial.bind(node) }),
  () => Effect.sync(() => { initial.bind(null) }),
).pipe(Effect.as(Component.noop)))

/** The sidebar column. */
export const SidebarRoot = Html.component({
  name: 'SidebarRoot',
  props: componentProps<SidebarRootComponentProps>(),
  model: componentProps<SidebarModel>(),
  message: SidebarMessage,
  reads: {
    panels: { owner: panelsRead, select: (_model, props) => props.sources.panels },
    shortcuts: { owner: shortcutsRead, select: (_model, props) => props.sources.shortcuts },
    pins: { owner: pinsRead, select: (_model, props) => props.sources.entryPins },
    entryActions: { owner: actionsRead, select: (_model, props) => props.sources.entryActions },
    panelInfo: { owner: panelInfoRead, select: (_model, props) => props.sources.panelInfo },
    canStartSession: { owner: accessRead, select: (_model, props) => props.sources.canStartSession },
  },
}).make({
  init: ($): SidebarModel => ({
    copied: null, menuOpen: false, settled: $.props.collapsed, railIn: false,
    scrollHandoff: createScrollHandoff(),
  }),
  update: ($, message) => {
    switch (message._tag) {
      case 'Toggle': return $.run(forwardVoid('Sidebar.toggle', () => { $.props.toggleSidebar() }))
      case 'NewSession': {
        const props = $.props
        return $.run(forwardVoid('Sidebar.newSession', () => {
          props.trackEntryClick({ menu_name: 'new_session', position: message.position as 'sidebar' | 'titlebar' })
          props.startSession()
        }))
      }
      case 'SelectPanel': {
        const props = $.props
        return $.run(forwardVoid('Sidebar.selectPanel', () => {
          const entry = officialEntry(message.id)
          if (entry !== undefined) props.trackEntryClick({ menu_name: entry, position: message.position as 'sidebar' | 'sidebar_more' })
          props.selectPanel(message.id as never)
        }))
      }
      case 'OpenMore': {
        const props = $.props
        return $.evolve({ menuOpen: !$.model.menuOpen }).run(forwardVoid('Sidebar.more', () => { props.trackEntryClick({ menu_name: 'more', position: 'sidebar' }) }))
      }
      case 'CloseMore': return { ...$.model, menuOpen: false }
      case 'CopyVersion': {
        const version = message.version
        return $.run(Command.make('Sidebar.copyVersion', { args: {} }, () => Effect.gen(function*() {
          const ok = yield* Effect.promise(() => writeClipboard(version))
          return ok ? { _tag: 'Copied' as const } : Component.noop
        })).make({}))
      }
      case 'Copied': return { ...$.model, copied: ($.model.copied ?? 0) + 1 }
      case 'ToastDone': return { ...$.model, copied: null }
      case 'Settle': return { ...$.model, settled: message.settled, railIn: message.settled }
    }
  },
  subscriptions: ({ model, props }) => {
    if (props.drawer || model.settled === props.collapsed) return []
    const collapsed = props.collapsed
    return [Subscription.make(
      'sidebar-settle',
      `${collapsed}`,
      () => Stream.fromEffect(Effect.sleep(`${collapsed ? '150' : '0'} millis`).pipe(
        Effect.as({ _tag: 'Settle' as const, settled: collapsed }),
      )),
    )]
  },
  view: (h, model) => {
    const props = h.props
    const { collapsed, width, drawer, t } = props
    const windowsTitlebar = document.documentElement.hasAttribute('data-windows-titlebar')
    const wide = drawer || (windowsTitlebar ? !collapsed : !collapsed || !model.settled)
    const captionTooltipSide = windowsTitlebar ? 'bottom' : 'right'
    const newShortcut = h.reads.shortcuts.find(row => row.id === 'session.new')
    const toggleShortcut = h.reads.shortcuts.find(row => row.id === 'sidebar.left.toggle')
    const buildVersion = localBuildVersion()
    const darwinDesktop = document.documentElement.hasAttribute('data-platform')
    const panels = h.reads.panels.filter(({ id }) => id === FIXED_PANEL_ID || !h.reads.pins.includes(id))
    const activePanelId = h.reads.panelInfo.activePanelId
    const toggleLabel = collapsed ? t('toggle.open') : t('toggle.collapse')

    const toggle = Tooltip(h, {
      key: 'toggle',
      props: { label: toggleLabel, side: captionTooltipSide, delayMs: 500, ...(toggleShortcut?.keys === undefined
        ? {} : { shortcutKeys: toggleShortcut.keys }) },
      view: tip => h.span.style({ display: 'contents' }).children(
        tip.trigger(h.button
          .attr('data-sidebar-toggle', '')
          .attr('data-modal-autofocus', drawer ? '' : undefined)
          .attr('type', 'button')
          .class(css.iconButton, css.toggle)
          .attr('aria-label', toggleLabel)
          .attr('aria-keyshortcuts', toggleShortcut?.aria)
          .on('click', () => ({ _tag: 'Toggle' as const }))
          .children(
            !wide && !windowsTitlebar
              ? h.span.class(css.railMark).attr('aria-hidden', 'true').children(
                props.renderSlot(h, 'sidebar.brand.mark', { size: 24 }, { fallback: FishLogo(h, { props: { size: 24 } }) as never }),
              )
              : null,
            IconPanelLeftOutlineRegular(h, { props: { className: css.panelIcon, size: wide || windowsTitlebar ? 16 : 18 } }),
            !wide ? props.renderSlot(h, 'sidebar.toggle.badge', {}) : null,
          )),
        tip.open ? tip.popup(h.span) : null,
      ),
    })

    const identity = h.span.class(css.brandIdentity).attr('aria-hidden', 'true').children(
      h.span.class(css.brandMark).children(
        props.renderSlot(h, 'sidebar.brand.mark', { size: 24 }, {
          fallback: (buildVersion === undefined
            ? FishLogo(h, { props: { size: 24 } })
            : h.span.class(css.copyVersion).attr('data-copy-version', '')
              .on('click', () => ({ _tag: 'CopyVersion' as const, version: buildVersion }))
              .children(FishLogo(h, { props: { size: 24 } }))) as never,
        }),
      ),
      h.span.class(css.brandName).children(
        props.renderSlot(h, 'sidebar.brand.name', {}, {
          fallback: (buildVersion === undefined
            ? h.span.class(css.fallbackBrandName).children(t('brand.localBuild'))
            : h.span.class(css.localBuildBrand, css.copyVersion).attr('data-copy-version', '')
              .on('click', () => ({ _tag: 'CopyVersion' as const, version: buildVersion }))
              .children(h.span.class(css.localBuildTitle).children(t('brand.localBuild')), h.span.class(css.buildVersion).children(buildVersion))) as never,
        }),
      ),
    )
    const brand = darwinDesktop || !h.reads.canStartSession
      ? h.span.class(css.brand, css.wide).children(identity)
      : h.button
        .class(css.brand, css.wide)
        .attr('type', 'button')
        .attr('aria-label', t('session.new.label'))
        .attr('aria-keyshortcuts', newShortcut?.aria)
        .on('click', () => ({ _tag: 'NewSession' as const, position: windowsTitlebar && collapsed ? 'titlebar' as const : 'sidebar' as const }))
        .children(identity)

    const panelRows = panels.map(({ id, label }) => {
      const active = activePanelId === id
      return Tooltip(h, {
        key: `panel:${id}`,
        props: { label, delayMs: 500 },
        view: tip => h.span.style({ display: 'contents' }).children(
          tip.trigger(h.button
            .attr('type', 'button')
            .class(css.panelRow, active && css.panelActive)
            .attr('aria-label', label)
            .attr('aria-current', active ? 'page' : undefined)
            .on('click', () => ({ _tag: 'SelectPanel' as const, id, position: 'sidebar' as const }))
            .children(
              h.span.class(css.panelGlyph).attr('aria-hidden', 'true').children(
                props.renderSlot(h, 'sidebar.panellist', { size: 18, active }, { only: id }),
              ),
              h.span.class(css.panelTrailing).children(
                props.renderSlot(h, 'sidebar.panellist.trailing', { wide, active }, { only: id }),
              ),
            )),
          tip.open ? tip.popup(h.span) : null,
        ),
      })
    })

    const entries = h.reads.panels
      .filter(({ id }) => id !== FIXED_PANEL_ID)
      .map(({ id, label }) => ({ id, label, pinned: !h.reads.pins.includes(id), active: id === activePanelId }))
    const more = h.reads.entryActions
      ? Menu(h, {
        key: 'panel-more',
        props: {
          open: model.menuOpen, portal: true, autoFocus: true,
          anchor: () => document.querySelector<HTMLElement>('[data-more-launcher]'), items: [],
        },
        onEmit: {
          RequestedClose: () => ({ _tag: 'CloseMore' as const }),
          Selected: () => ({ _tag: 'CloseMore' as const }),
          SearchChanged: () => undefined,
        },
        view: parts => h.span.style({ display: 'contents' }).children(MenuPopup(h, parts, {
          rows: h.div.class(css.moreMenu).children(props.renderSlot(h, 'sidebar.panellist.actions', {
            entries,
            onOpen: (id: string) => {
              const entry = officialEntry(id)
              if (entry !== undefined) props.trackEntryClick({ menu_name: entry, position: 'sidebar_more' })
              props.selectPanel(id as never)
            },
            onPinnedChange: props.setPinned,
            onDismiss: () => { },
          })),
        })),
      })
      : null
    const moreButton = h.button
      .attr('type', 'button').class(css.panelRow).attr('aria-label', t('panels.more'))
      .attr('aria-haspopup', 'menu').attr('aria-expanded', model.menuOpen ? 'true' : 'false')
      .attr('data-more-launcher', '')
      .on('click', () => ({ _tag: 'OpenMore' as const }))
      .children(h.span.class(css.panelGlyph).attr('aria-hidden', 'true').children(IconAppsAddOutlineRegular(h, { props: { size: 18 } })))

    const newShortcutProp = newShortcut?.keys === undefined ? {} : { shortcutKeys: newShortcut.keys }
    const newSession = h.reads.canStartSession
      ? Tooltip(h, {
        key: 'new-session',
        props: { label: t('session.new.label'), side: captionTooltipSide, delayMs: 500, ...newShortcutProp },
        view: tip => h.span.style({ display: 'contents' }).children(
          tip.trigger(h.button
            .attr('type', 'button').class(css.newSession).attr('aria-label', t('session.new.label'))
            .attr('aria-keyshortcuts', newShortcut?.aria)
            .on('click', () => ({ _tag: 'NewSession' as const, position: windowsTitlebar && collapsed ? 'titlebar' as const : 'sidebar' as const }))
            .children(h.span.class(css.panelGlyph).attr('aria-hidden', 'true')
              .children(IconNewChatOutlineRegular(h, { props: { size: windowsTitlebar ? 16 : 18 } })))),
          tip.open ? tip.popup(h.span) : null,
        ),
      })
      : null

    const panelStrip = (() => {
      if (panels.length === 0) return null
      const moreEntry = h.reads.entryActions ? more : null
      const moreButtonEntry = h.reads.entryActions ? moreButton : null
      return h.nav.class(css.panelStrip).attr('aria-label', t('panels.label')).children(
        ...panelRows,
        moreEntry,
        moreButtonEntry,
      )
    })()
    return h.div
      .attr('role', drawer ? 'dialog' : undefined)
      .attr('data-shortcut-modal', drawer ? 'sidebar' : undefined)
      .attr('aria-modal', drawer && !collapsed ? 'true' : undefined)
      .attr('aria-label', drawer ? t('navigation.label') : undefined)
      .attr('tabindex', drawer ? '-1' : undefined)
      .class(css.root, !wide && css.collapsed, !wide && model.railIn && css.railIn, !drawer && collapsed && wide && css.fading)
      .style((wide ? { width } : {}) as Html.Style)
      .onMount(DrawerKeys({ active: drawer && !collapsed, toggleSidebar: props.toggleSidebar }))
      .children(
        darwinDesktop ? h.div.class(css.topStrip).attr('data-window-drag', '').children(toggle) : null,
        h.div.class(css.logoRow).attr('data-window-drag', '').children(wide ? brand : null, !darwinDesktop ? toggle : null),
        h.div.class(css.scrollRegion).children(
          h.div
            .class(css.scrollArea)
            .attr('data-sidebar-scrollport', wide ? '' : undefined)
            .onMount(BindViewport({ bind: model.scrollHandoff.bindViewportRef }) as never)
            .children(
              h.div.class(css.regionArea).children(props.renderSlot(h, 'sidebar.workspaces', {
                wide, expandSidebar: () => { if (collapsed) props.toggleSidebar() },
                sectionScroller: model.scrollHandoff.sectionScroller,
              })),
            ),
        ),
        model.copied === null ? null : Toast(h, {
          key: `sidebar-copy:${model.copied}`,
          props: { text: t('version.copied'), tone: 'success' },
          onEmit: { Done: () => ({ _tag: 'ToastDone' as const }) },
        }),
        h.div.class(css.footArea).children(
          h.div.class(css.footRow).children(
            newSession,
            panelStrip,
            h.div.class(css.settingsArea).children(props.renderSlot(h, 'sidebar.settings', { wide })),
          ),
          h.div.class(css.footerActions).children(props.renderSlot(h, 'sidebar.footer.action', { wide })),
        ),
      )
  },
})
