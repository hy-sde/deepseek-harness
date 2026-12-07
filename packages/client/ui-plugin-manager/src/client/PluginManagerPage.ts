/**
 * Global plugin management: grouped cards for official configuration and
 * optional bundles, the Installed group's cards for the profile's bundles,
 * their row switches, the install dialog with its guide and folded pnpm
 * output, the uninstall confirmation, and the toasts an action's outcome
 * becomes. A bundle's page lists the rows it contributes as the Host runs
 * them; a plugin's configuration renders on its own page through the slots
 * the page declares.
 */

import { Component, Mount, Subscription } from '@effect/ui'
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import type { PluginInstallFailureKind, Registry } from '@deepseek-ai/dsh-api-remotes/client'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import type { ClientEntryState } from '@deepseek-ai/dsh-client-modules/client'
import type { LocaleSnapshot } from '@deepseek-ai/dsh-client-locale/client'
import type { SettingsMirrorSnapshot } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { ComposedProps, HostObservable } from '@deepseek-ai/dsh-client-ui-slots'
import {
  Button, componentProps, IconCheckCircleFillRegular, IconChevronDownOutlineRegular, IconChevronLeftOutlineMedium,
  IconChevronRightOutlineRegular, IconCloseOutlineMedium, IconDownloadOutlineRegular, IconInfoOutlineRegular,
  IconPlusOutlineRegular, IconRefreshOutlineRegular, IconTrashOutlineRegular, IconWarningOutlineRegular, Input,
  listenForOutsidePointer, Menu, MenuPopup, Modal, pointerModality, PluginArtworkDefault,
  PluginArtworkLoop, PluginArtworkSearch, PluginArtworkSubagent, PluginArtworkTerminal, SegmentedTabs, StateDot,
  Switch, Tag, TerminalBlock, Toast, Tooltip,
  type StateDotState, type TerminalBlockLabels,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { EXTENSION_BUNDLES, HIDDEN_BUNDLES, MORE_BUNDLES } from '@deepseek-ai/dsh-official-bundles'
import { localizedValues, TextSearchIndex } from '@deepseek-ai/dsh-util-text-search'
import type { PluginNavigationState, PluginNavigationStore } from './navigation-store.ts'
import type { PluginHeaderLayoutFace } from './header-scroll.ts'
import { rowConfigKey, type ConfigLedger, type OfficialItem, type SettingsSectionItem } from './config-ledger.ts'
import { INSTALL_GIT_EXAMPLE, INSTALL_PATH_EXAMPLE, type PluginManagerLocaleKey } from './locales.ts'
import {
  asksMirror, bundleBusy, githubRecoveryRegistry, isInstallPending, offeredRegistries, rowKey, updateCandidate,
  type InstallInputError, type InstallState, type InstallSubject, type PackageRow, type PackageView,
  type PluginManagerFace, type PluginManagerState, type RegistryChoice, type VersionCheck,
} from './manager-store.ts'
import { managementText, noticeText, packageText, registryText, restartText, rowText, type Translate } from './presentation.ts'
import type { PluginPackageRef, PluginRowRef, PluginsSubject } from './slot-contract.ts'
import type { ConfigPageForm } from './slot-contract.ts'
import { UpdateDialog, VersionSection } from './versions.ts'
import { BundleDetailSection } from './BundleDetailSection.ts'
import { ClientSyncNotice } from './ClientSyncNotice.ts'
import type { BundleDetailsState } from './detail-store.ts'
import type { PluginTab } from './tab-ledger.ts'
import css from './PluginManagerPage.module.css'

/** This page's client plugin synchronization, read from the page's module system. */
export interface ClientSyncFace {
  /** Shared module-system state the page reports beside the Host's bundle list. */
  readonly sources: {
    /** Latest client entry synchronization snapshot. */
    readonly clientSync: HostObservable<ClientEntryState>
  }
  /** Retry the latest client graph without changing the Host composition. */
  readonly retryClient: () => void
}

type Children =
  | 'plugins.item' | 'plugins.bundle.config' | 'plugins.row.config' | 'plugins.bundle.activation'
  | 'plugins.add.actions' | 'plugins.tab'
  | 'plugins.detail.actions' | 'plugins.detail.badge' | 'plugins.detail.section'

/** Full component props assembled by the main slot renderer. */
export type PluginManagerPageProps = ComposedProps<
  'main',
  string,
  Children,
  PluginNavigationStore,
  PluginManagerFace & PluginHeaderLayoutFace & ClientSyncFace,
  never,
  'pluginManager'
>

/** The page's slot renderer, narrowed to its own children. */
type RenderConfig = PluginManagerPageProps['renderSlot']
type RenderFactory = PluginManagerPageProps['renderFactorySlot']
type ResolveText = PluginManagerFace['resolveText']

type RowPhase = NonNullable<PackageRow['phase']>

/** How long the list marks a package an install just enabled. */
const HIGHLIGHT_MS = 2_400

/** Rows beyond this count get a filter box above the list. */
const ROW_FILTER_THRESHOLD = 10

/** The size the 36-viewBox plugin artwork renders at inside a card's 48px frame. */
const CARD_ARTWORK_SIZE = 36

/** The size the artwork renders at inside a row's 40px frame. */
const ROW_ARTWORK_SIZE = 30

/** Output lines an install run's terminal shows before its middle folds: the first and last six of a long pnpm log. */
const INSTALL_TERMINAL_LINES = 12

/** The navigation value of the page's own tab; contributed tabs use their registration ids. */
const INSTALLED_TAB = 'installed'

/** An install field's composition tracking, including Safari's 10ms post-composition Enter window. */
interface CompositionState {
  active: boolean
  until: number
}

/** Elements the registry popover's focus trap and dismissal observe. */
interface RegistryDom {
  toggle: HTMLButtonElement | null
  panel: HTMLFieldSetElement | null
  custom: HTMLInputElement | null
}

/** The page view state that belongs to this component rather than a store. */
interface PageModel {
  activation: string | null
  addMenuOpen: boolean
  guideOpen: boolean
  customRegistryDraft: string
  filters: Record<string, string>
  failedArtwork: readonly string[]
  composition: { spec: CompositionState; registry: CompositionState }
  dom: RegistryDom
  bus: PageBus
}

const PageMessage = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal('SetActivation'), name: Schema.NullOr(Schema.String) }),
  Schema.Struct({ _tag: Schema.Literal('ToggleAddMenu') }),
  Schema.Struct({ _tag: Schema.Literal('CloseAddMenu') }),
  Schema.Struct({ _tag: Schema.Literal('ToggleGuide') }),
  Schema.Struct({ _tag: Schema.Literal('SetCustomRegistry'), url: Schema.String }),
  Schema.Struct({ _tag: Schema.Literal('SetFilter'), name: Schema.String, value: Schema.String }),
  Schema.Struct({ _tag: Schema.Literal('ArtworkFailed'), src: Schema.String }),
  Schema.Struct({ _tag: Schema.Literal('DismissNotice') }),
  Schema.Struct({ _tag: Schema.Literal('Noop') }),
])

type PageMessage = typeof PageMessage.Type

/** Deliver messages from owner callbacks that run outside an event handler's return path. */
class PageBus {
  private readonly target = new EventTarget()

  send(message: PageMessage): void {
    this.target.dispatchEvent(new CustomEvent('message', { detail: message }))
  }

  stream(): Stream.Stream<PageMessage> {
    return Stream.callback<PageMessage>(queue => Effect.sync(() => {
      const listener = (event: Event): void => { Queue.offerUnsafe(queue, (event as CustomEvent<PageMessage>).detail) }
      this.target.addEventListener('message', listener)
      return () => { this.target.removeEventListener('message', listener) }
    }))
  }
}

const ManagerRead = atomRead('PluginManagerPage.manager', (value: PluginManagerState) => value)
const LedgerRead = atomRead('PluginManagerPage.ledger', (value: ConfigLedger) => value)
const TabsRead = atomRead('PluginManagerPage.tabs', (value: readonly PluginTab[]) => value)
const DetailsRead = atomRead('PluginManagerPage.details', (value: BundleDetailsState) => value)
const ConfigurationsRead = atomRead('PluginManagerPage.configurations', (value: SettingsMirrorSnapshot) => value)
const LocaleRead = atomRead('PluginManagerPage.locale', (value: LocaleSnapshot) => value)
const ClientSyncRead = atomRead('PluginManagerPage.clientSync', (value: ClientEntryState) => value)
const NavigationRead = atomRead('PluginManagerPage.navigation', (value: PluginNavigationState) => value)

/** Load once, keep the selected tab valid, and mark an install-enabled package for its brief highlight. */
const PageLifecycle = Mount.makeStream('PluginManagerPage.lifecycle', {
  args: {
    ensure: componentProps<() => void>(),
    highlight: Schema.NullOr(Schema.String),
    clearHighlight: componentProps<() => void>(),
    selected: Schema.String,
    available: Schema.String,
    fallback: Schema.String,
    setTab: componentProps<(tab: string) => void>(),
  },
}, (_node, initial, changes) => Stream.callback<typeof Component.noop>(() => Effect.scoped(Effect.gen(function*() {
  let current = initial
  let timer: ReturnType<typeof setTimeout> | undefined
  const stop = (): void => { clearTimeout(timer); timer = undefined }
  const checkTab = (): void => {
    if (current.selected === current.fallback) return
    const ids = current.available === '' ? [] : current.available.split('\u0000')
    if (!ids.includes(current.selected)) current.setTab(current.fallback)
  }
  const mark = (): void => {
    stop()
    if (current.highlight === null) return
    const card = document.querySelector(`[data-plugin-package="${current.highlight}"]`)
    if (card !== null && typeof card.scrollIntoView === 'function') card.scrollIntoView({ block: 'center', behavior: 'smooth' })
    timer = setTimeout(() => { timer = undefined; current.clearHighlight() }, HIGHLIGHT_MS)
  }
  current.ensure()
  yield* Effect.acquireRelease(Effect.sync(() => { checkTab(); mark() }), () => Effect.sync(stop))
  yield* Stream.runForEach(changes, next => Effect.sync(() => { current = next; checkTab(); mark() }))
}))))

const HeaderRef = Mount.make('PluginManagerPage.headerRef', {
  args: { create: componentProps<PluginHeaderLayoutFace['createHeaderRef']>() },
}, (node, args) => Effect.scoped(Effect.acquireRelease(
  Effect.sync(() => {
    const ref = args.create()
    ref(node as HTMLDivElement)
    return ref
  }),
  ref => Effect.sync(() => { ref(null) }),
).pipe(Effect.as(Component.noop))))

/** Own the registry toggle's element, outside dismissal, and Escape escape from the dialog. */
const RegistryToggleLifecycle = Mount.makeStream('PluginManagerPage.registryToggle', {
  args: { shown: Schema.Boolean, close: componentProps<() => void>(), dom: componentProps<RegistryDom>() },
}, (node, initial, changes) => Stream.callback<typeof Component.noop>(() => Effect.scoped(Effect.gen(function*() {
  let current = initial
  let cleanup = (): void => {}
  const apply = (next: typeof initial): void => {
    cleanup()
    current.dom.toggle = node as HTMLButtonElement
    cleanup = () => { if (current.dom.toggle === node) current.dom.toggle = null }
    if (!next.shown) return
    const off = listenForOutsidePointer(node as HTMLElement, next.close, () => next.dom.panel)
    const escape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      next.close()
    }
    document.addEventListener('keydown', escape, true)
    const previous = cleanup
    cleanup = () => { previous(); off(); document.removeEventListener('keydown', escape, true) }
  }
  yield* Effect.acquireRelease(Effect.sync(() =>{  apply(initial) }), () => Effect.sync(() =>{  cleanup() }))
  yield* Stream.runForEach(changes, next => Effect.sync(() => { current = next; apply(next) }))
}))))

/** Own the registry panel's element and its Tab cycle. */
const RegistryPanelLifecycle = Mount.make('PluginManagerPage.registryPanel', {
  args: { dom: componentProps<RegistryDom>() },
}, (node, args) => Effect.scoped(Effect.acquireRelease(
  Effect.sync(() => {
    const panel = node as HTMLFieldSetElement
    args.dom.panel = panel
    const trap = (event: KeyboardEvent): void => {
      if (event.key !== 'Tab' || event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return
      event.preventDefault()
      event.stopPropagation()
      const radio = panel.querySelector<HTMLInputElement>('input[type="radio"]:checked')
      const field = args.dom.custom
      if (event.shiftKey && event.target === field) radio?.focus()
      else if (!event.shiftKey && event.target !== field) field?.focus()
      else args.dom.toggle?.focus()
    }
    panel.addEventListener('keydown', trap)
    return () => {
      panel.removeEventListener('keydown', trap)
      if (args.dom.panel === panel) args.dom.panel = null
    }
  }),
  release => Effect.sync(release),
).pipe(Effect.as(Component.noop))))

/** Track composition on one field, focus an invalid custom address, and own that field's element. */
const RegistryInputLifecycle = Mount.makeStream('PluginManagerPage.registryInput', {
  args: {
    state: componentProps<CompositionState>(),
    active: Schema.Boolean,
    shown: Schema.Boolean,
    invalid: Schema.Boolean,
    dom: componentProps<RegistryDom>(),
  },
}, (node, initial, changes) => Stream.callback<typeof Component.noop>(() => Effect.scoped(Effect.gen(function*() {
  let current = initial
  let active = initial.active
  const element = node as HTMLInputElement
  current.dom.custom = element
  const start = (): void => { current.state.active = true }
  const end = (): void => { current.state.active = false; current.state.until = Date.now() + 10 }
  const blur = (): void => { current.state.active = false; current.state.until = 0 }
  const focus = (): void => { if (current.shown && current.invalid) element.focus() }
  element.addEventListener('compositionstart', start)
  element.addEventListener('compositionend', end)
  element.addEventListener('blur', blur)
  yield* Effect.acquireRelease(Effect.sync(focus), () => Effect.sync(() => {
    element.removeEventListener('compositionstart', start)
    element.removeEventListener('compositionend', end)
    element.removeEventListener('blur', blur)
    if (current.dom.custom === element) current.dom.custom = null
  }))
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    current = next
    if (next.active !== active) {
      active = next.active
      next.state.active = false
      next.state.until = 0
    }
    focus()
  }))
}))))

/** Track one install field's composition, including Safari's 10ms post-composition Enter window. */
const TrackComposition = Mount.makeStream('PluginManagerPage.composition', {
  args: { state: componentProps<CompositionState>(), active: Schema.Boolean },
}, (node, initial, changes) => Stream.callback<typeof Component.noop>(() => Effect.scoped(Effect.gen(function*() {
  let active = initial.active
  const element = node as HTMLElement
  const start = (): void => { initial.state.active = true }
  const end = (): void => { initial.state.active = false; initial.state.until = Date.now() + 10 }
  const blur = (): void => { initial.state.active = false; initial.state.until = 0 }
  yield* Effect.acquireRelease(
    Effect.sync(() => {
      element.addEventListener('compositionstart', start)
      element.addEventListener('compositionend', end)
      element.addEventListener('blur', blur)
      return () => {
        element.removeEventListener('compositionstart', start)
        element.removeEventListener('compositionend', end)
        element.removeEventListener('blur', blur)
      }
    }),
    release => Effect.sync(release),
  )
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    if (next.active === active) return
    active = next.active
    initial.state.active = false
    initial.state.until = 0
  }))
}))))

const PHASE_KEYS = {
  pending: 'rowPhasePending',
  loading: 'rowPhaseLoading',
  active: 'rowPhaseActive',
  failed: 'rowPhaseFailed',
  unloading: 'rowPhaseUnloading',
} satisfies Record<RowPhase, PluginManagerLocaleKey>

/** Status dot naming a root-fiber phase; loading and unloading are live transitions. */
const PHASE_STATES = {
  pending: 'idle',
  loading: 'ongoing',
  active: 'done',
  failed: 'error',
  unloading: 'ongoing',
} satisfies Record<RowPhase, StateDotState>

/** A row's switch: locked, saying why, when the Host refuses to address the row through the profile patch. */
function RowSwitch<Msg>(h: Html.H<Msg>, { row, title, t, busy, onChange }: {
  readonly row: PackageRow
  readonly title: string
  readonly t: Translate
  readonly busy: boolean
  readonly onChange: (enabled: boolean) => Msg | undefined
}) {
  const locked = row.readOnlyReason !== undefined || row.entryId === undefined
  return Switch(h, {
    checked: row.enabled,
    label: t('partToggle', { name: title }),
    disabled: busy || locked,
    ...row.readOnlyReason === undefined ? {} : { title: managementText({ code: row.readOnlyReason }, t) },
  }).on('click', () => onChange(!row.enabled))
}

/** What a row's state line says: off, or the phase its fiber is in. */
function rowStateText(row: PackageRow, t: Translate): string {
  if (!row.enabled) return t('partOff')
  return row.phase === null ? t('rowStateIdle') : t(PHASE_KEYS[row.phase])
}

/** The dot beside a row: its fiber phase, or idle. */
function rowDotState(row: PackageRow): StateDotState {
  if (!row.enabled || row.phase === null) return 'idle'
  return PHASE_STATES[row.phase]
}

/** A Host metadata diagnostic does not change the package's management permissions. */
function MetadataError<Msg>(h: Html.H<Msg>, { error, t }: { readonly error: string | undefined; readonly t: Translate }) {
  return error === undefined ? null : h.p.class(css.reason ?? false).attr('role', 'status').attr('data-package-meta-error', '')
    .children(t('metadataError', { error }))
}

/** A failed component keeps its current Host diagnostic beside its controls. */
function RuntimeError<Msg>(h: Html.H<Msg>, { error, t }: { readonly error: string | undefined; readonly t: Translate }) {
  return error === undefined ? null : h.p.class(css.reason ?? false).attr('role', 'status').attr('data-plugin-runtime-error', '')
    .children(t('reasonLabel'), ': ', error)
}

/** The count line over a pack's components: the total, then only the states that occur. */
function partsSummary(rows: readonly PackageRow[], t: Translate): string {
  const failed = rows.filter(row => row.phase === 'failed').length
  const off = rows.filter(row => !row.enabled).length
  const running = rows.filter(row => row.enabled && row.phase === 'active').length
  return [
    t('partsCountTotal', { count: String(rows.length) }),
    ...running > 0 ? [t('partsCountRunning', { count: String(running) })] : [],
    ...off > 0 ? [t('partsCountOff', { count: String(off) })] : [],
    ...failed > 0 ? [t('partsCountFailed', { count: String(failed) })] : [],
  ].join(' · ')
}

/** Switching for a pack's rows: which rows have a write in flight, and the write. */
interface RowToggles<Msg> {
  readonly busy: (row: PackageRow) => boolean
  readonly onSetEnabled: (row: PackageRow, enabled: boolean) => Msg | undefined
}

/** Configuration for a pack's rows: which rows registered a page of their own, and opening it. */
interface RowConfigure<Msg> {
  readonly has: (row: PackageRow) => boolean
  readonly open: (row: PackageRow) => Msg | undefined
}

/** The artwork of the official plugins that registered their configuration, by registration id. */
function itemArtwork<Msg>(h: Html.H<Msg>, id: string) {
  const props = { size: CARD_ARTWORK_SIZE }
  const key = `artwork:${id}`
  switch (id) {
    case 'shell': return PluginArtworkTerminal(h, { key, props })
    case 'agent-loop': return PluginArtworkLoop(h, { key, props })
    case 'subagent': return PluginArtworkSubagent(h, { key, props })
    case 'web-search': return PluginArtworkSearch(h, { key, props })
    default: return PluginArtworkDefault(h, { key, props })
  }
}

/** Manifest images remain isolated from the page DOM; a failed decode keeps the position's default artwork. */
function PackageArtwork<Msg>(h: Html.H<Msg>, { src, identity, failed, row = false, size = row ? ROW_ARTWORK_SIZE : CARD_ARTWORK_SIZE,
  onError }: {
  readonly src: string | undefined
  readonly identity: string
  readonly failed: boolean
  readonly row?: boolean
  readonly size?: number
  readonly onError: (src: string) => Msg | undefined
}) {
  if (src === undefined || failed) {
    return row
      ? PluginArtworkSubagent(h, { key: `row-artwork:${identity}`, props: { size } })
      : PluginArtworkDefault(h, { key: `card-artwork:${identity}`, props: { size } })
  }
  return h.img.key(`package-image:${identity}`).class(css.packageImage ?? false).attr('src', src).attr('width', String(size)).attr('height', String(size))
    .attr('alt', '').on('error', () => onError(src))
}

/**
 * A pack's rows as a list in the order the pack declares them: a state dot,
 * the row id, one line saying its state, a configure control for a row that
 * registered a page, and, when the pack is on, a switch.
 */
function RowsSection<Msg>(h: Html.H<Msg>, { rows, t, resolveText, filter, failedArtwork, onFilter, onArtworkError, toggle, configure }: {
  readonly rows: readonly PackageRow[]
  readonly t: Translate
  readonly resolveText: ResolveText
  readonly filter: string
  readonly failedArtwork: readonly string[]
  readonly onFilter: (value: string) => Msg | undefined
  readonly onArtworkError: (src: string) => Msg | undefined
  readonly toggle?: RowToggles<Msg> | undefined
  readonly configure?: RowConfigure<Msg> | undefined
}) {
  const rowIndex = new TextSearchIndex(rows, row => ({
    fuzzy: [row.rowId, row.moduleName, ...localizedValues(row.meta?.title)],
    substring: localizedValues(row.meta?.description),
  }))
  const shown = rowIndex.search(filter).map(row => ({ row, ...rowText(row, resolveText) }))
  return h.section.class(css.detailSection ?? false).attr('data-plugin-rows', '').children(
    h.div.class(css.sectionHead ?? false).children(
      h.h4.class(css.sectionTitle ?? false).children(t('partsLabel')),
      rows.length === 0 ? null : h.span.class(css.sectionCount ?? false).children(partsSummary(rows, t)),
    ),
    rows.length === 0 ? h.p.class(css.status ?? false).children(t('partsEmpty')) : null,
    rows.length > ROW_FILTER_THRESHOLD
      ? Input(h, { className: css.partsFilter }).attr('type', 'search').attr('placeholder', t('partsFilter'))
        .attr('aria-label', t('partsFilter')).value(filter).on('input', ({ value }) => onFilter(value))
      : null,
    rows.length > 0 && shown.length === 0 ? h.p.class(css.status ?? false).children(t('partsFilterEmpty')) : null,
    shown.length === 0
      ? null
      : h.ul.class(css.rows ?? false).children(shown.map(({ row, title, description }) => h.li
        .key(row.rowId)
        .class(css.row ?? false)
        .attr('data-plugin-row', row.entryId ?? row.rowId)
        .attr('data-state', row.phase === 'failed' ? 'failed' : row.enabled ? undefined : 'off')
        .children(
          h.div.class(css.rowLine ?? false).children(
            h.span.class(css.rowIcon ?? false).attr('aria-hidden', 'true').children(
              PackageArtwork(h, {
                src: row.meta?.icon,
                identity: row.rowId,
                failed: row.meta?.icon !== undefined && failedArtwork.includes(row.meta.icon),
                row: true,
                onError: onArtworkError,
              }),
            ),
            h.div.class(css.rowMain ?? false).children(
              configure?.has(row) === true
                ? h.button.attr('type', 'button').class(css.rowOpen ?? false)
                  .attr('aria-label', t('configureRow', { name: title }))
                  .on('click', () => configure.open(row))
                  .children(
                    h.span.class(css.rowId ?? false).children(title),
                    IconChevronRightOutlineRegular(h, { key: 'open-row', props: { className: css.rowOpenIcon ?? '', size: 12 } }),
                  )
                : h.span.class(css.rowId ?? false).children(title),
              description === undefined ? null : h.span.class(css.rowModule ?? false).children(description),
              title === row.rowId ? null : h.code.class(css.rowModule ?? false).children(row.rowId),
              title === row.moduleName ? null : h.code.class(css.rowModule ?? false).children(row.moduleName),
            ),
            h.span.class(css.rowState ?? false).children(
              StateDot(h, { key: `row-state:${row.rowId}`, props: { state: rowDotState(row) } }),
              rowStateText(row, t),
            ),
            toggle === undefined
              ? null
              : RowSwitch(h, {
                row, title, t, busy: toggle.busy(row),
                onChange: enabled => toggle.onSetEnabled(row, enabled),
              }),
          ),
          MetadataError(h, { error: row.meta?.error, t }),
          RuntimeError(h, { error: row.diagnostic, t }),
        ))),
  )
}

/** Declared install source and versions; unavailable files retain their recorded dependency spec. */
function SourceSection<Msg>(h: Html.H<Msg>, { pkg, t }: { readonly pkg: PackageView; readonly t: Translate }) {
  if (pkg.source === undefined && !pkg.installed && pkg.availability === 'installation' && !pkg.optional) return null
  return h.section.class(css.detailSection ?? false).attr('data-plugin-source', '').children(
    h.h4.class(css.sectionTitle ?? false).children(t('sourceTitle')),
    h.dl.class(css.facts ?? false).children(
      h.div.children(
        h.dt.children(t('sourceSpec')),
        h.dd.children(pkg.source !== undefined
          ? h.code.children(pkg.source)
          : pkg.availability === 'missing'
            ? t(pkg.installed ? 'statusMissingFiles' : 'sourceNotInstalled')
            : t('sourceBuiltIn')),
      ),
      pkg.version === undefined ? null : h.div.children(h.dt.children(t('sourceVersion')), h.dd.children(pkg.version)),
      pkg.installTarget === undefined ? null : [
        h.div.children(h.dt.children(t('sourceTargetSpec')), h.dd.children(h.code.children(pkg.installTarget.spec))),
        h.div.children(h.dt.children(t('sourceTargetVersion')), h.dd.children(pkg.installTarget.version)),
      ],
    ),
  )
}

/**
 * A bundle's enable switch on its card and its page: locked, saying why, for
 * one the Host protects; off and locked for one it cannot read.
 */
function EnableSwitch<Msg>(h: Html.H<Msg>, { pkg, title, t, busy, onSetEnabled }: {
  readonly pkg: PackageView
  readonly title: string
  readonly t: Translate
  readonly busy: boolean
  readonly onSetEnabled: (enabled: boolean) => Msg | undefined
}) {
  return h.span.class(css.bundleToggle ?? false).children(
    h.span.class(css.toggleProgress ?? false).attr('role', 'status').children(
      h.span.class(css.progressAnnouncement ?? false).children(busy ? t('applyingChange', { name: title }) : ''),
      busy ? StateDot(h, { key: 'toggle-progress', props: { state: 'ongoing' } }) : null,
    ),
    Switch(h, {
      checked: pkg.enabled,
      label: t('enableToggle', { name: title }),
      disabled: busy || pkg.readOnlyReason !== undefined || (!pkg.enabled && pkg.error !== undefined
        && (pkg.error.code === 'unsupported-platform' || !(pkg.availability === 'missing' && pkg.installTarget !== undefined))),
      ...pkg.readOnlyReason === undefined ? {} : { title: managementText({ code: pkg.readOnlyReason }, t) },
    }).on('click', () => onSetEnabled(!pkg.enabled)),
  )
}

/** The status one card carries: running, off, not running because the Host skipped a selected bundle's layer, or another problem. */
type PackageStatus = 'running' | 'disabled' | 'not-running' | 'problem'

const STATUS_TAG_KEYS = {
  'running': undefined,
  'disabled': undefined,
  'not-running': 'statusNotRunning',
  'problem': 'statusProblem',
} satisfies Record<PackageStatus, PluginManagerLocaleKey | undefined>

/** A selected bundle the Host reports an error for is not running when none of its rows has a live entry. */
function packageStatus(pkg: PackageView): PackageStatus {
  if (pkg.enabled && pkg.error !== undefined && pkg.rows.every(row => row.entryId === undefined)) return 'not-running'
  if (pkg.error !== undefined || (pkg.enabled && pkg.rows.some(row => row.phase === 'failed'))) return 'problem'
  return pkg.enabled ? 'running' : 'disabled'
}

/** The danger tag a status carries. */
function StatusTag<Msg>(h: Html.H<Msg>, { status, t }: { readonly status: PackageStatus; readonly t: Translate }) {
  const key = STATUS_TAG_KEYS[status]
  return key === undefined ? null : Tag(h, { className: css.statusTag, tone: 'danger' }).children(t(key))
}

/** The head every card shares: artwork, the name that opens the page beside its tags, its one-liner, and what sits at the end. */
function CardHead<Msg>(h: Html.H<Msg>, { title, t, onOpen, icon, tags, description, end }: {
  readonly title: string
  readonly t: Translate
  readonly onOpen: () => Msg | undefined
  readonly icon: View.Input<Msg, never>
  readonly tags?: View.Children<Msg> | undefined
  readonly description?: View.Input<Msg, never> | undefined
  readonly end?: View.Input<Msg, never> | undefined
}) {
  const descriptionId = h.id('plugin-card')
  return h.div.class(css.cardHead ?? false).children(
    h.span.class(css.cardIcon ?? false).attr('aria-hidden', 'true').children(icon),
    h.div.class(css.cardMain ?? false).children(
      h.div.class(css.titleRow ?? false).children(
        h.button.attr('type', 'button').class(css.cardTitle ?? false, css.cardOpen ?? false)
          .attr('aria-label', t('openDetail', { name: title }))
          .attr('aria-describedby', description === undefined ? undefined : descriptionId)
          .on('click', onOpen).children(title),
        ...(tags ?? []),
      ),
      description === undefined ? null : h.span.id(descriptionId).class(css.cardDesc ?? false).children(description),
    ),
    end === undefined ? null : h.div.class(css.cardEnd ?? false).children(end),
  )
}

/** First-read placeholders share the core configuration group's card and text-line layout. */
function ListSkeleton<Msg>(h: Html.H<Msg>, { label }: { readonly label: string }) {
  return h.section.class(css.group ?? false).attr('role', 'status').attr('aria-label', label).attr('data-plugin-loading', '').children(
    h.div.class(css.groupHead ?? false).attr('aria-hidden', 'true').children(
      h.span.class(css.groupTitle ?? false, css.skeletonText ?? false, css.skeletonHeading ?? false).children(
        h.span.class(css.skeletonFill ?? false, css.skeletonBar ?? false),
      ),
    ),
    h.ul.class(css.cards ?? false).attr('aria-hidden', 'true').children([0, 1, 2, 3].map(index => h.li.key(String(index)).class(css.card ?? false).children(
      h.div.class(css.cardHead ?? false).children(
        h.span.class(css.cardIcon ?? false, css.skeletonFill ?? false, css.skeletonIcon ?? false),
        h.div.class(css.cardMain ?? false).children(
          h.div.class(css.titleRow ?? false).children(
            h.span.class(css.cardTitle ?? false, css.skeletonText ?? false, css.skeletonTitle ?? false).children(
              h.span.class(css.skeletonFill ?? false, css.skeletonBar ?? false),
            ),
          ),
          h.span.class(css.cardDesc ?? false, css.skeletonText ?? false, css.skeletonDescription ?? false).children(
            h.span.class(css.skeletonFill ?? false, css.skeletonBar ?? false),
          ),
        ),
        h.div.class(css.cardEnd ?? false, css.skeletonActions ?? false),
      ),
    ))),
  )
}

/** The top every page shares: the crumb that leads back, then the icon with the page's actions at its right. */
function DetailTop<Msg>(h: Html.H<Msg>, { crumbLabel, crumbText, onBack, icon, actions }: {
  readonly crumbLabel: string
  readonly crumbText: string
  readonly onBack: () => Msg | undefined
  readonly icon: View.Input<Msg, never>
  readonly actions?: View.Input<Msg, never> | undefined
}) {
  return h.div.class(css.detailTop ?? false).attr('data-window-drag', '').children(
    h.button.attr('type', 'button').class(css.crumb ?? false).attr('aria-label', crumbLabel).on('click', onBack).children(
      IconChevronDownOutlineRegular(h, { key: 'crumb', props: { className: css.crumbIcon ?? '' } }),
      h.span.children(crumbText),
    ),
    h.div.class(css.detailHead ?? false).children(
      h.span.class(css.cardIcon ?? false).attr('aria-hidden', 'true').children(icon),
      actions,
    ),
  )
}

/** The registry version a finished version check offers for a package, when it offers one. */
function versionUpdate(check: VersionCheck | undefined): string | undefined {
  return check?.phase === 'done' ? updateCandidate(check.list)?.version : undefined
}

/** The list toolbar's sentence about the last update check of every registry package. */
function updatesNote(packages: readonly PackageView[], versions: PluginManagerState['versions'], t: Translate): { text: string; tone?: 'info' | 'error' } | undefined {
  const checks = packages.filter(pkg => pkg.update === 'registry').map(pkg => versions[pkg.name])
  if (checks.length === 0 || checks.some(check => check === undefined || check.phase === 'checking')) return undefined
  const available = checks.filter(check => versionUpdate(check) !== undefined).length
  if (available > 0) return { text: t('updatesAvailable', { count: String(available) }), tone: 'info' }
  if (checks.some(check => check?.phase === 'done' && check.list.status === 'refused')) return { text: t('updatesFailed'), tone: 'error' }
  return { text: t('updatesNone') }
}

function updateAvailable(pkg: PackageView): boolean {
  const target = pkg.installTarget
  if (!pkg.installed || !pkg.removable || pkg.availability === 'installation' || target === undefined) return false
  return pkg.version !== target.version
    || ((target.spec.startsWith('link:') || pkg.source?.startsWith('link:') === true) && pkg.source !== target.spec)
}

/**
 * One package as a card that opens its page: its name, its one-liner, its tags, its bundle switch, and why the Host
 * skipped it or does not support its platform.
 */
function PackageCard<Msg>(h: Html.H<Msg>, { pkg, t, resolveText, busy, highlighted, newer, failedArtwork, onArtworkError, onOpen,
  onSetEnabled }: {
  readonly pkg: PackageView
  readonly newer: string | undefined
  readonly t: Translate
  readonly resolveText: ResolveText
  readonly busy: boolean
  readonly highlighted: boolean
  readonly failedArtwork: readonly string[]
  readonly onArtworkError: (src: string) => Msg | undefined
  readonly onOpen: () => Msg | undefined
  readonly onSetEnabled: (enabled: boolean) => Msg | undefined
}) {
  const { title, description, beta } = packageText(pkg, resolveText)
  const status = packageStatus(pkg)
  const tags = [
    beta ? Tag(h, { className: css.statusTag, tone: 'info' }).children(t('statusBeta')) : null,
    StatusTag(h, { status, t }),
    pkg.availability === 'missing'
      ? Tag(h, { className: css.statusTag }).children(t(pkg.installed ? 'statusMissingFiles' : 'statusNotInstalled'))
      : null,
    updateAvailable(pkg) || newer !== undefined
      ? Tag(h, { className: css.statusTag, tone: 'info' }).children(t('statusUpdateAvailable'))
      : null,
  ]
  return h.li.key(pkg.name).class(css.card ?? false, css.cardLink ?? false)
    .attr('data-plugin-package', pkg.name).attr('data-plugin-status', status)
    .attr('data-plugin-highlight', highlighted ? '' : undefined)
    .children(
      CardHead(h, {
        title, t, onOpen,
        icon: PackageArtwork(h, {
          src: pkg.meta?.icon,
          identity: pkg.name,
          failed: pkg.meta?.icon !== undefined && failedArtwork.includes(pkg.meta.icon),
          onError: onArtworkError,
        }),
        tags,
        ...description === undefined ? {} : { description },
        end: EnableSwitch(h, { pkg, title, t, busy, onSetEnabled }),
      }),
      MetadataError(h, { error: pkg.meta?.error, t }),
      pkg.error !== undefined && (status === 'not-running' || pkg.error.code === 'unsupported-platform')
        ? h.p.class(css.reason ?? false).attr('role', 'status')
          .children(managementText({ ...pkg.error, incompatible: [] }, t))
        : null,
    )
}

/**
 * One official plugin as a card that opens its page: its icon, its title from
 * the registration, and the one-liner the entry renders in its summary view.
 */
function ItemCard<Msg>(h: Html.H<Msg>, { item, t, onOpen, renderSlot }: {
  readonly item: OfficialItem
  readonly t: Translate
  readonly onOpen: () => Msg | undefined
  readonly renderSlot: RenderConfig
}) {
  return h.li.key(item.id).class(css.card ?? false, css.cardLink ?? false).attr('data-plugin-item', item.id).children(
    CardHead(h, {
      title: item.label, t, onOpen,
      icon: itemArtwork(h, item.id),
      description: renderSlot(h, 'plugins.item', { view: 'summary' }, { only: item.id }),
    }),
  )
}

/** One row as the detail slots see it. */
function rowRef(row: PackageRow): PluginRowRef {
  return { rowId: row.rowId, moduleName: row.moduleName, enabled: row.enabled }
}

/** One bundle as the detail slots see it. */
function packageRef(pkg: PackageView): PluginPackageRef {
  return {
    name: pkg.name,
    ...pkg.version === undefined ? {} : { version: pkg.version },
    installed: pkg.installed,
    availability: pkg.availability,
    official: pkg.official,
    enabled: pkg.enabled,
    rows: pkg.rows.map(rowRef),
  }
}

/**
 * An official plugin's page: the crumb back to the cards, its icon with the
 * contributed actions, its title with the contributed badges over its
 * one-liner, the form the entry renders, and the contributed sections.
 */
function ItemDetail<Msg>(h: Html.H<Msg>, { item, t, onBack, renderSlot, form }: {
  readonly item: OfficialItem
  readonly t: Translate
  readonly onBack: () => Msg | undefined
  readonly renderSlot: RenderConfig
  readonly form: ConfigPageForm | undefined
}) {
  const subject: PluginsSubject = { kind: 'item', id: item.id }
  return h.div.class(css.detail ?? false).attr('data-plugin-item-detail', item.id).children(
    DetailTop(h, {
      crumbLabel: t('backToList'), crumbText: t('crumbRoot'), onBack,
      icon: itemArtwork(h, item.id),
      actions: h.div.class(css.detailActions ?? false).children(renderSlot(h, 'plugins.detail.actions', { subject })),
    }),
    h.div.class(css.detailMain ?? false).children(
      h.div.class(css.titleRow ?? false).children(
        h.h3.class(css.detailTitle ?? false).children(item.label),
        renderSlot(h, 'plugins.detail.badge', { subject }),
      ),
      h.p.class(css.detailDesc ?? false).children(renderSlot(h, 'plugins.item', { view: 'summary' }, { only: item.id })),
    ),
    h.div.class(css.detailSections ?? false).children(
      h.section.class(css.detailSection ?? false).attr('data-plugin-config', '').children(
        renderSlot(h, 'plugins.item', { view: 'page', form }, { only: item.id }),
      ),
      renderSlot(h, 'plugins.detail.section', { subject }),
    ),
  )
}

/**
 * A row's configuration page keeps its technical identity beside local package
 * text and the form supplied by its configuration entry.
 */
function RowDetail<Msg>(h: Html.H<Msg>, { pkg, row, t, resolveText, failedArtwork, onArtworkError, onBack, renderSlot, renderFactory,
  form, sections }: {
  readonly pkg: PackageView
  readonly row: PackageRow
  readonly t: Translate
  readonly resolveText: ResolveText
  readonly failedArtwork: readonly string[]
  readonly onArtworkError: (src: string) => Msg | undefined
  readonly onBack: () => Msg | undefined
  readonly renderSlot: RenderConfig
  readonly renderFactory: RenderFactory
  readonly form: ConfigPageForm | undefined
  readonly sections: readonly SettingsSectionItem[]
}) {
  const { title } = packageText(pkg, resolveText)
  const { title: rowTitle, description } = rowText(row, resolveText)
  const key = rowConfigKey(pkg.name, row.rowId)
  const subject: PluginsSubject = { kind: 'row', pkg: packageRef(pkg), row: rowRef(row) }
  return h.div.class(css.detail ?? false).attr('data-plugin-row-detail', key).children(
    DetailTop(h, {
      crumbLabel: t('backToPackage', { name: title }), crumbText: title, onBack,
      icon: PackageArtwork(h, {
        src: row.meta?.icon,
        identity: `${pkg.name}:${row.rowId}`,
        failed: row.meta?.icon !== undefined && failedArtwork.includes(row.meta.icon),
        row: true,
        size: CARD_ARTWORK_SIZE,
        onError: onArtworkError,
      }),
      actions: h.div.class(css.detailActions ?? false).children(renderSlot(h, 'plugins.detail.actions', { subject })),
    }),
    h.div.class(css.detailMain ?? false).children(
      h.div.class(css.titleRow ?? false).children(
        h.h3.class(css.detailTitle ?? false).children(rowTitle),
        renderSlot(h, 'plugins.detail.badge', { subject }),
      ),
      rowTitle === row.rowId ? null : h.p.class(css.detailName ?? false).children(h.code.children(row.rowId)),
      h.p.class(css.detailName ?? false).children(h.code.children(row.moduleName)),
      h.p.class(css.detailDesc ?? false).children(
        description ?? renderSlot(h, 'plugins.row.config', { view: 'summary' }, { entryKey: key }),
      ),
    ),
    MetadataError(h, { error: row.meta?.error, t }),
    RuntimeError(h, { error: row.diagnostic, t }),
    h.div.class(css.detailSections ?? false).attr('data-plugin-config', '').children(
      renderSlot(h, 'plugins.row.config', { view: 'page', form }, { entryKey: key }),
      ...sections.map(section => renderFactory(h, 'settings.section.view', { id: section.id, close: onBack })),
      renderSlot(h, 'plugins.detail.section', { subject }),
    ),
  )
}

/**
 * One package's page: the crumb back to the list; its icon with its switch
 * and, for a package the profile installed or a selection the Host can remove,
 * uninstall; its title beside its version tag, its beta tag, and its problem or
 * not-running tag; the package name the title stands for; its one-liner; the
 * Host's problem when it reports one; the configuration the bundle registered
 * for itself; its rows with their switches and configure controls, unless the
 * Host reports an error and no rows; and where it comes from.
 */
function PackageDetail<Msg>(h: Html.H<Msg>, {
  pkg, t, resolveText, busy, rowBusy, configured, configure, sections, renderSlot, renderFactory, inMore, versions, detail,
  failedArtwork, filter, onFilter, onArtworkError, onBack, onSetEnabled, onUninstall, onUpdate, onSetRowEnabled,
  onEnsureVersions, onCheckVersions, onUpdateVersion,
}: {
  readonly pkg: PackageView
  readonly versions: VersionCheck | undefined
  readonly detail: View.Input<Msg, never>
  readonly t: Translate
  readonly resolveText: ResolveText
  readonly busy: boolean
  readonly rowBusy: (row: PackageRow) => boolean
  readonly configured: boolean
  readonly configure: RowConfigure<Msg>
  readonly sections: readonly SettingsSectionItem[]
  readonly renderSlot: RenderConfig
  readonly renderFactory: RenderFactory
  readonly inMore: boolean
  readonly failedArtwork: readonly string[]
  readonly filter: string
  readonly onFilter: (value: string) => Msg | undefined
  readonly onArtworkError: (src: string) => Msg | undefined
  readonly onBack: () => Msg | undefined
  readonly onSetEnabled: (enabled: boolean) => Msg | undefined
  readonly onUninstall: () => Msg | undefined
  readonly onUpdate: () => Msg | undefined
  readonly onSetRowEnabled: (row: PackageRow, enabled: boolean) => Msg | undefined
  readonly onEnsureVersions: (packageName: string) => void
  readonly onCheckVersions: () => void
  readonly onUpdateVersion: (version: string) => void
}) {
  const { title, description, beta } = packageText(pkg, resolveText)
  const newer = versionUpdate(versions)
  const status = packageStatus(pkg)
  const subject: PluginsSubject = { kind: 'bundle', pkg: packageRef(pkg) }
  return h.div.class(css.detail ?? false).attr('data-plugin-detail', pkg.name).children(
    DetailTop(h, {
      crumbLabel: inMore ? t('backToPackage', { name: t('moreTitle') }) : t('backToList'),
      crumbText: t(inMore ? 'moreTitle' : 'crumbRoot'),
      onBack,
      icon: PackageArtwork(h, {
        src: pkg.meta?.icon,
        identity: pkg.name,
        failed: pkg.meta?.icon !== undefined && failedArtwork.includes(pkg.meta.icon),
        onError: onArtworkError,
      }),
      actions: h.div.class(css.detailActions ?? false).children(
        renderSlot(h, 'plugins.detail.actions', { subject }),
        updateAvailable(pkg)
          ? Button(h, { variant: 'outline', size: 'sm' })
            .attr('aria-label', t('updateLabel', { name: title }))
            .prop('disabled', busy).on('click', onUpdate)
            .children(IconRefreshOutlineRegular(h, { props: { size: 13 } }), t('update'))
          : null,
        newer === undefined
          ? null
          : Button(h, { variant: 'primary', size: 'sm' })
            .attr('aria-label', t('versionsUpdateLabel', { version: newer }))
            .prop('disabled', busy).on('click', () => { onUpdateVersion(newer) })
            .children(IconRefreshOutlineRegular(h, { props: { size: 13 } }), t('versionsUpdateLabel', { version: newer })),
        pkg.installed || pkg.removable
          ? Button(h, { variant: 'outline', size: 'sm', className: css.danger })
            .attr('aria-label', t('uninstallLabel', { name: title }))
            .prop('disabled', busy || !pkg.removable || pkg.readOnlyReason !== undefined)
            .on('click', onUninstall)
            .children(IconTrashOutlineRegular(h, { props: { size: 13 } }), t('uninstall'))
          : null,
        EnableSwitch(h, { pkg, title, t, busy, onSetEnabled }),
      ),
    }),
    h.div.class(css.detailMain ?? false).children(
      h.div.class(css.titleRow ?? false).children(
        h.h3.class(css.detailTitle ?? false).children(title),
        pkg.version === undefined
          ? null
          : Tag(h, { className: css.versionTag, tone: 'neutral' }).children(t('versionTag', { version: pkg.version })),
        beta ? Tag(h, { className: css.statusTag, tone: 'info' }).children(t('statusBeta')) : null,
        StatusTag(h, { status, t }),
        pkg.availability === 'missing'
          ? Tag(h, { className: css.statusTag }).children(t(pkg.installed ? 'statusMissingFiles' : 'statusNotInstalled'))
          : null,
        updateAvailable(pkg) || newer !== undefined
          ? Tag(h, { className: css.statusTag, tone: 'info' }).children(t('statusUpdateAvailable'))
          : null,
        renderSlot(h, 'plugins.detail.badge', { subject }),
      ),
      h.p.class(css.detailName ?? false).children(h.code.attr('data-plugin-name', '').children(pkg.name)),
      description === undefined ? null : h.p.class(css.detailDesc ?? false).children(description),
    ),
    MetadataError(h, { error: pkg.meta?.error, t }),
    pkg.error === undefined
      ? null
      : h.p.class(css.reason ?? false).attr('role', 'status').children(t('reasonLabel'), ': ', managementText(pkg.error, t)),
    pkg.readOnlyReason === undefined
      ? null
      : h.p.class(css.reason ?? false).attr('role', 'status').children(managementText({ code: pkg.readOnlyReason }, t)),
    h.div.class(css.detailSections ?? false).children(
      detail,
      configured
        ? h.section.class(css.detailSection ?? false).attr('data-plugin-config', '').children(
          renderSlot(h, 'plugins.bundle.config', { view: 'page' }, { entryKey: pkg.name }),
        )
        : null,
      ...sections.map(section => h.section.key(section.id).class(css.detailSection ?? false).attr('data-plugin-config', '').children(
        renderFactory(h, 'settings.section.view', { id: section.id, close: onBack }),
      )),
      pkg.availability === 'missing' || (pkg.error !== undefined && pkg.rows.length === 0)
        ? null
        : RowsSection(h, {
          rows: pkg.rows,
          t,
          resolveText,
          filter,
          failedArtwork,
          onFilter,
          onArtworkError,
          toggle: pkg.enabled ? { busy: row => busy || rowBusy(row), onSetEnabled: onSetRowEnabled } : undefined,
          configure,
        }),
      pkg.update === 'registry'
        ? VersionSection(h, {
          key: 'versions',
          props: {
            pkg, check: versions, t, busy,
            onEnsure: onEnsureVersions, onCheck: onCheckVersions, onUpdate: onUpdateVersion,
          },
        })
        : null,
      SourceSection(h, { pkg, t }),
      renderSlot(h, 'plugins.detail.section', { subject }),
    ),
  )
}

/** The install terminal's display copy, from the tab's dictionary. */
function terminalLabels(t: Translate): TerminalBlockLabels {
  return {
    commandLine: line => t('terminalCommandLine', { n: String(line) }),
    signal: signal => t('terminalSignal', { signal }),
    exitCode: code => t('terminalExitCode', { code: String(code) }),
    noExitCode: t('terminalNoExitCode'),
    running: t('terminalRunning'),
    failed: t('terminalFailed'),
    done: t('terminalDone'),
    copy: t('terminalCopy'),
    copied: t('terminalCopied'),
    noOutput: t('terminalNoOutput'),
    collapseAria: t('terminalCollapseAria'),
    collapse: t('terminalCollapse'),
    expandAria: hidden => t('terminalExpandAria', { n: String(hidden) }),
    expand: hidden => t('terminalExpand', { n: String(hidden) }),
  }
}

/** The sentence under the field for a spec the check refused. */
const INPUT_PROBLEM_KEYS = {
  'invalid-spec': 'installProblemInvalid',
  'already-installed': 'installProblemInstalled',
  'shipped': 'installProblemShipped',
  'not-found': 'installProblemNotFound',
  'not-a-package': 'installProblemNotPackage',
  'not-a-bundle': 'installProblemNotBundle',
  'network': 'installProblemNetwork',
  'unknown': 'installProblemUnknown',
} satisfies Record<InstallInputError['problem'], PluginManagerLocaleKey>

/** One row of the install guide: a spec form's title, its example, and where the person finds it. */
interface GuideExample {
  readonly key: string
  readonly titleKey: PluginManagerLocaleKey
  readonly exampleKey: PluginManagerLocaleKey
  readonly hintKey: PluginManagerLocaleKey
}

/** The spec form the install guide shows, with an example the person can drop into the field. */
const GUIDE_EXAMPLES = [
  { key: 'id', titleKey: 'installGuideIdTitle', exampleKey: 'installGuideIdExample', hintKey: 'installGuideIdHint' },
] as const satisfies readonly GuideExample[]

/** The one-line reading of a classified pnpm failure. */
const FAILURE_KIND_KEYS = {
  'pnpm-missing': 'installFailurePnpmMissing',
  'timeout': 'installFailureTimeout',
  'not-found': 'installFailureNotFound',
  'no-matching-version': 'installFailureNoMatchingVersion',
  'network': 'installFailureNetwork',
  'disk-full': 'installFailureDiskFull',
  'permission': 'installFailurePermission',
  'build-blocked': 'installFailureBuildBlocked',
  'integrity': 'installFailureIntegrity',
  'unknown': 'installFailureGeneric',
} satisfies Record<PluginInstallFailureKind, PluginManagerLocaleKey>

/** The heading of each screen past the spec. */
const SCREEN_TITLE_KEYS = {
  starting: 'installStarting',
  running: 'installingTitle',
  cancelling: 'installCancelling',
  applying: 'installApplying',
  unconfirmed: 'installUnconfirmedTitle',
  unknown: 'installUnknownTitle',
  done: 'installedTitle',
  failed: 'installFailedTitle',
} satisfies Record<Exclude<InstallState['phase'], 'idle' | 'checking'>, PluginManagerLocaleKey>

/** What the spec's kind reads as when the package carries no description of its own. */
const SUBJECT_KIND_KEYS = {
  registry: undefined,
  path: 'installSubjectPath',
  git: 'installSubjectGit',
  tarball: 'installSubjectTarball',
} satisfies Record<InstallSubject['kind'], PluginManagerLocaleKey | undefined>

/** A check no registry answered names every registry asked; any other refusal reads by its problem. */
function inputProblemSentence(problem: InstallInputError, t: Translate, resolved: string | null): string {
  const asked = problem.registries ?? []
  return problem.problem === 'network' && asked.length > 1
    ? t('installProblemNetworkAll', { registries: registryList(asked, t, resolved) })
    : t(INPUT_PROBLEM_KEYS[problem.problem], { reason: problem.reason })
}

/** The registries asked, by name, in the dictionary's list form. */
function registryList(registries: readonly Registry[], t: Translate, resolved: string | null): string {
  return registries.map(registry => registryText(registry, t, resolved).name).join(t('registryListSeparator'))
}

/** An option's name with its host in tertiary text, unless the host is the name. */
function registryOption<Msg>(h: Html.H<Msg>, registry: Registry, t: Translate, resolved: string | null) {
  const { name, host } = registryText(registry, t, resolved)
  return name === host ? name : [name, ' ', h.span.class(css.registryHint ?? false).children(host)]
}

/**
 * The failed screen's one line: a pnpm failure by its kind, a refusal by its
 * code, any other failure in the Host's words; the run's output stays behind the details.
 */
function failureText(failure: InstallState['failure'], t: Translate, install?: Pick<InstallState, 'attempts' | 'subject' | 'registries'>): string {
  if (failure === null) return t('installFailureGeneric')
  if (failure.code === 'incompatible-version') {
    const incompatible = failure.incompatible === undefined ? {} : { incompatible: failure.incompatible }
    return managementText({ code: failure.code, installing: true, ...incompatible }, t)
  }
  if (failure.kind === 'build-blocked' && !failure.pendingBuilds?.length) return t('installFailureBuildBlockedManual')
  const host = install?.subject?.host
  if (failure.failedAt === 'spec-host' && host !== undefined) return t('installFailureNetworkHost', { host })
  const asked = install?.attempts?.registries ?? []
  if (failure.failedAt === 'registry' && (failure.kind === 'network' || failure.kind === 'timeout') && asked.length > 1) {
    return t('installFailureNetworkAll', { registries: registryList(asked, t, install?.registries?.resolved ?? null) })
  }
  if (failure.kind !== undefined) return t(FAILURE_KIND_KEYS[failure.kind])
  if (failure.code !== undefined) return managementText({ code: failure.code, diagnostic: failure.reason }, t)
  if (failure.reason !== '') return failure.reason
  return failure.stage === 'enable' && failure.enabled === true ? t('installFailedEnabling') : t('installFailureGeneric')
}

interface SubjectLines {
  readonly spec: string
  readonly title: string
  readonly description?: string | undefined
  readonly version?: string | undefined
  readonly showSpec: boolean
}

/** The package an install is about: its name, one-liner, version, and, when `showSpec` is set, its spec. */
function SubjectBlock<Msg>(h: Html.H<Msg>, { lines, t }: { readonly lines: SubjectLines; readonly t: Translate }) {
  return h.div.class(css.subject ?? false).attr('data-install-subject', lines.spec).children(
    h.p.class(css.subjectName ?? false).children(lines.title),
    lines.description === undefined ? null : h.p.class(css.subjectDesc ?? false).children(lines.description),
    lines.version === undefined ? null : h.p.class(css.subjectMeta ?? false).children(t('installVersion', { version: lines.version })),
    lines.showSpec ? h.p.class(css.subjectSpec ?? false).children(lines.spec) : null,
  )
}

/** The checked package as the Host read it before installing; a confirmed version keeps its tab's name and version. */
function SubjectCard<Msg>(h: Html.H<Msg>, { subject, confirmed, t }: {
  readonly subject: InstallSubject
  readonly confirmed: InstallState['confirmed']
  readonly t: Translate
}) {
  const kindKey = SUBJECT_KIND_KEYS[subject.kind]
  return SubjectBlock(h, {
    t,
    lines: {
      spec: subject.spec,
      title: confirmed?.title ?? subject.name ?? subject.spec,
      description: subject.description ?? (kindKey === undefined ? undefined : t(kindKey)),
      version: subject.version ?? confirmed?.version,
      showSpec: confirmed !== undefined,
    },
  })
}

/** One field's composition handlers; `composing` includes Safari's post-composition Enter window. */
function compositionField(state: CompositionState) {
  return {
    composing: (event: { readonly composing: boolean }): boolean => event.composing || state.active || Date.now() < state.until,
  }
}

/**
 * The install dialog: the spec and its check, then the installing, installed,
 * and failed screens over the same subject card. A failed run that left
 * install scripts undecided shows them for approval in place of plain retry.
 */
function InstallDialog(h: Html.H<PageMessage>, {
  install, t, guideOpen, customRegistryDraft, composition, dom, onClose, onEditSpec, onRun, onCancel, onReconcile,
  onToggleDetails, onEnableNow, onApproveBuilds, onToggleRegistry, onChooseRegistry, onChangeRegistry, onUseGithubMirror,
  onToggleGuide, onSetCustomRegistry,
}: {
  readonly install: InstallState
  readonly t: Translate
  readonly guideOpen: boolean
  readonly customRegistryDraft: string
  readonly composition: { spec: CompositionState; registry: CompositionState }
  readonly dom: RegistryDom
  readonly onClose: () => void
  readonly onEditSpec: (text: string) => void
  readonly onRun: () => void
  readonly onCancel: () => void
  readonly onReconcile: () => void
  readonly onToggleDetails: () => void
  readonly onEnableNow: () => PageMessage | undefined
  readonly onApproveBuilds: () => void
  readonly onToggleRegistry: () => void
  readonly onChooseRegistry: (choice: RegistryChoice) => void
  readonly onChangeRegistry: () => void
  readonly onUseGithubMirror: () => void
  readonly onToggleGuide: () => void
  readonly onSetCustomRegistry: (url: string) => void
}) {
  const errorId = h.id('install-error')
  const templateHintId = h.id('install-template')
  const guideId = h.id('install-guide')
  const approvalId = h.id('install-approval')
  const registryId = h.id('install-registry')
  const registryErrorId = h.id('install-registry-error')
  const { phase } = install
  const registryShown = install.registryOpen && phase === 'idle'
  const specComposition = compositionField(composition.spec)
  const registryComposition = compositionField(composition.registry)
  const registryAnchorName = `--dsh-registry-${registryId.replaceAll(':', '')}`
  if (githubRecoveryRegistry(install) !== undefined) {
    const anotherWay = asksMirror(install)
    const dialog: View.Input<PageMessage, never> = Modal(h, {
      key: 'install-failure',
      props: {
        open: install.open,
        title: t(install.failure?.kind === 'timeout' ? 'installGithubTimeoutTitle' : 'installGithubFailedTitle'),
        closeLabel: t('close'),
        description: t('installGithubFailedDescription'),
      },
      onEmit: { RequestedClose: (): PageMessage => { onClose(); return { _tag: 'Noop' } } },
      slots: {
        footer: [
          Button(h, { variant: 'outline' }).on('click', () => { onClose() }).children(t('cancel')),
          Button(h, { variant: 'primary' }).attr('data-modal-autofocus', '').on('click', () => {
            if (anotherWay) onToggleGuide()
            onUseGithubMirror()
          }).children(t(anotherWay ? 'installTryAnotherWay' : 'installUseGithubMirror')),
        ],
      },
    })
    return dialog
  }
  if ((phase === 'idle' || phase === 'checking') && install.confirmed !== undefined) {
    const checking = phase === 'checking'
    const problem = install.inputError
    const body: ReadonlyArray<View.Content<PageMessage>> = [h.div.class(css.installBody ?? false).attr('data-install-phase', phase).children(
      SubjectBlock(h, { t, lines: { spec: install.spec, ...install.confirmed, showSpec: true } }),
      checking
        ? h.p.class(css.status ?? false, css.statusWithDot ?? false).attr('role', 'status').children(
          StateDot(h, { props: { state: 'ongoing' } }),
          t('installChecking'),
        )
        : problem === null
          ? null
          : h.p.class(css.inputError ?? false).attr('role', 'alert')
            .children(inputProblemSentence(problem, t, install.registries?.resolved ?? null)),
    )]
    const footer: ReadonlyArray<View.Content<PageMessage>> = [
      Button(h, { variant: 'outline' }).on('click', () => { onClose() }).children(t('close')),
      Button(h, { variant: 'primary' }).attr('data-modal-autofocus', '').on('click', () => { onRun() })
        .children(t(problem === null ? 'installRun' : 'retry')),
    ]
    return Modal(h, {
      key: 'install-confirmed',
      props: {
        open: install.open,
        title: t(problem === null ? 'installConfirmedTitle' : 'installConfirmedRefused'),
        closeLabel: t('close'),
        className: css.installDialog as string,
      },
      onEmit: { RequestedClose: (): PageMessage => { onClose(); return { _tag: 'Noop' } } },
      slots: checking ? { body } : { body, footer },
    })
  }
  if (phase === 'idle' || phase === 'checking') {
    const checking = phase === 'checking'
    const empty = install.spec.trim() === ''
    const choice = install.registry
    const resolved = install.registries?.resolved ?? null
    const chosenTitle = choice.kind === 'custom' ? t('registryCustom') : registryText(choice.registry, t, resolved).name
    const inputSentence = install.inputError === null ? null : inputProblemSentence(install.inputError, t, resolved)
    const templateHint = install.spec === INSTALL_GIT_EXAMPLE
      ? t('installGitTemplateHint')
      : install.spec === INSTALL_PATH_EXAMPLE ? t('installPathTemplateHint') : null
    const field = Input(h, {})
      .attr('type', 'text')
      .attr('data-modal-autofocus', install.mirrorRecovery === true ? '' : undefined)
      .value(install.spec)
      .attr('placeholder', t('installSpecPlaceholder'))
      .prop('disabled', checking)
      .attr('aria-label', t(install.mirrorRecovery ? 'installPackageLabel' : 'installSpecLabel'))
      .attr('aria-invalid', install.inputError !== null ? 'true' : 'false')
      .attr('aria-describedby', inputSentence !== null ? errorId : templateHint !== null ? templateHintId : undefined)
      .on('input', ({ value }) => { onEditSpec(value) })
      .onMount(TrackComposition({ state: composition.spec, active: install.open && phase === 'idle' }))
      .on('keydown', ({ key, composing }) => {
        if (specComposition.composing({ composing })) return undefined
        if (key === 'Enter' && !empty && !checking) onRun()
        return undefined
      })
    const registryToggle = h.button.attr('type', 'button').class(css.registryToggle ?? false)
      .style({ anchorName: registryAnchorName })
      .attr('aria-expanded', install.registryOpen ? 'true' : 'false')
      .attr('aria-controls', registryId)
      .attr('aria-haspopup', 'dialog')
      .prop('disabled', checking)
      .on('click', () => { onToggleRegistry() })
      .onMount(RegistryToggleLifecycle({ shown: registryShown, close: onToggleRegistry, dom }))
    return Modal(h, {
      key: 'install-spec',
      props: {
        open: install.open,
        title: t('installTitle'),
        closeLabel: t('close'),
        ...install.mirrorRecovery ? {} : { description: t('installDescription') },
        className: css.installDialog as string,
        contentClassName: css.installContent as string,
      },
      onEmit: { RequestedClose: (): PageMessage => { onClose(); return { _tag: 'Noop' } } },
      slots: {
        body: [h.div.class(css.installBody ?? false).children(
          h.div.class(css.installField ?? false).children(field),
          inputSentence === null ? null : h.p.id(errorId).class(css.inputError ?? false).attr('role', 'alert').children(inputSentence),
          inputSentence === null && templateHint !== null
            ? h.p.id(templateHintId).class(css.templateHint ?? false).attr('role', 'status').children(templateHint)
            : null,
          h.div.class(css.optionsRow ?? false).children(
            h.button.attr('type', 'button').class(css.guideToggle ?? false)
              .attr('aria-expanded', guideOpen ? 'true' : 'false').attr('aria-controls', guideId)
              .on('click', () => { onToggleGuide() }).children(
                IconChevronDownOutlineRegular(h, { key: 'guide-chevron', props: { className: css.guideChevron ?? '' } }),
                h.span.children(t(guideOpen ? 'installGuideHide' : 'installGuideToggle')),
              ),
            registryToggle.children(
              h.span.children(t('registryToggle')),
              ' ',
              h.span.class(css.registryChosen ?? false).children(chosenTitle),
              IconChevronDownOutlineRegular(h, { key: 'registry-chevron', props: { className: css.guideChevron ?? '' } }),
            ),
          ),
          guideOpen
            ? h.div.id(guideId).class(css.guide ?? false).attr('data-install-guide', '').children(
              h.ol.class(css.guideList ?? false).children(GUIDE_EXAMPLES.map(({ key, titleKey, exampleKey,
                hintKey }) => h.li.key(key).class(css.guideItem ?? false).children(
                h.div.class(css.guideMain ?? false).children(
                  h.span.class(css.guideTitle ?? false).children(t(titleKey)),
                  h.span.class(css.guideHint ?? false).children(t(hintKey)),
                  h.span.class(css.guideExample ?? false).children(
                    h.span.class(css.guideExampleLabel ?? false).children(t('installGuideExampleLabel')),
                    h.code.children(t(exampleKey)),
                  ),
                ),
                Button(h, { variant: 'outline', size: 'sm' })
                  .attr('aria-label', t('installGuideFillAria', { example: t(exampleKey) }))
                  .prop('disabled', checking).on('click', () => { onEditSpec(t(exampleKey)) })
                  .children(t('installGuideFill')),
              ))),
            )
            : null,
          registryShown
            ? h.fieldset.attr('id', registryId).class(css.registry ?? false)
              .style({ positionAnchor: registryAnchorName })
              .attr('data-install-registry', '')
              .attr('aria-label', t('registryLegend'))
              .onMount(RegistryPanelLifecycle({ dom }))
              .children(
                offeredRegistries(install.registries).map((registry) => {
                  const checked = choice.kind === 'offered' && choice.registry === registry
                  return h.label.key(registry ?? '').class(css.registryOption ?? false).attr('data-checked', checked ? 'true' : 'false').children(
                    h.input.attr('type', 'radio').attr('name', registryId).checked(checked)
                      .on('change', () => {
                        if (choice.kind === 'custom') onSetCustomRegistry(choice.url)
                        onChooseRegistry({ kind: 'offered', registry })
                        return undefined
                      }),
                    h.span.class(css.registryTitle ?? false).children(registryOption(h, registry, t, resolved)),
                  )
                }),
                h.div.class(css.registryOption ?? false).attr('data-checked', choice.kind === 'custom' ? 'true' : 'false')
                  .on('click', () => { dom.custom?.focus() })
                  .children(
                    h.label.class(css.registryCustomPick ?? false).children(
                      h.input.attr('type', 'radio').attr('name', registryId).checked(choice.kind === 'custom')
                        .on('change', () => {
                          onChooseRegistry({ kind: 'custom', url: customRegistryDraft })
                          dom.custom?.focus()
                          return undefined
                        }),
                      h.span.class(css.registryTitle ?? false).children(h.span.children(t('registryCustom'))),
                    ),
                    h.input.attr('type', 'text').class(css.registryCustomField ?? false)
                      .attr('aria-label', t('registryCustom'))
                      .attr('placeholder', t('registryCustomPlaceholder'))
                      .value(choice.kind === 'custom' ? choice.url : customRegistryDraft)
                      .attr('aria-invalid', install.registryError ? 'true' : 'false')
                      .attr('aria-describedby', install.registryError ? registryErrorId : undefined)
                      .on('focus', () => {
                        if (pointerModality() && choice.kind !== 'custom') onChooseRegistry({ kind: 'custom', url: customRegistryDraft })
                      })
                      .on('input', ({ value }) => { onSetCustomRegistry(value) })
                      .onMount(RegistryInputLifecycle({
                        state: composition.registry,
                        active: install.open && registryShown,
                        shown: registryShown,
                        invalid: install.registryError,
                        dom,
                      }))
                      .on('keydown', ({ key, composing }) => {
                        if (registryComposition.composing({ composing })) return undefined
                        if (key === 'Enter' && !empty) onRun()
                        return undefined
                      }),
                    install.registryError
                      ? h.p.id(registryErrorId).class(css.inputError ?? false).attr('role', 'alert').children(t('registryCustomInvalid'))
                      : null,
                    h.span.class(css.registryHint ?? false).children(t('registryCustomHint')),
                  ),
              )
            : null,
        )],
        footer: [h.div.class(css.installFooter ?? false).children(
          h.p.class(css.installSafety ?? false).attr('role', 'note').children(
            IconWarningOutlineRegular(h, { key: 'safety', props: { size: 14 } }),
            h.span.class(css.installSafetyText ?? false).children(
              h.span.children(t('installGuideSafety')),
              h.span.children(t('installUpgradeNotice')),
            ),
          ),
          Button(h, { variant: 'primary', className: css.wide })
            .prop('disabled', checking || empty)
            .attr('aria-busy', checking ? 'true' : 'false')
            .on('click', () => { onRun() })
            .children(
              checking ? StateDot(h, { key: 'checking', props: { state: 'ongoing' } }) : null,
              t(checking ? 'installChecking' : 'installRun'),
            ),
        )],
      },
    })
  }
  const heading = t(phase === 'done' && install.subject?.bundled ? 'installBundledTitle' : SCREEN_TITLE_KEYS[phase])
  const pending = isInstallPending(phase)
  const settledDetails = phase === 'failed' || phase === 'done' || phase === 'unknown'
  const cancellable = phase === 'starting' || phase === 'running' || phase === 'unconfirmed'
  const stoppable = cancellable || phase === 'failed' || phase === 'unknown'
  const failure = install.failure
  const uncertainty = failure?.uncertainty
  const uncertaintyText = failure?.uncertainty === undefined ? null : t(({
    result: 'installResultUnconfirmed',
    cancellation: phase === 'applying' ? 'installApplyingCancellationError' : 'installCancelUnconfirmed',
    acceptance: 'installAwaitingAcceptance',
  } as const)[failure.uncertainty], { reason: failure.reason })
  const pendingBuilds = phase === 'failed' ? install.failure?.pendingBuilds ?? [] : []
  const approvable = pendingBuilds.length > 0
  const firstRun = install.runs[0]
  const asked = install.attempts !== null && install.attempts.registries.length > 1 ? install.attempts : null
  const current = asked === null ? undefined : asked.registries.at(-1)
  const previous = asked === null ? undefined : asked.registries.at(-2)
  const resolved = install.registries?.resolved ?? null
  const attemptLine = pending && asked !== null && current !== undefined && previous !== undefined
    ? t('installAttempt', {
      previous: registryText(previous, t, resolved).name, registry: registryText(current, t, resolved).name,
      index: String(asked.registries.length), total: String(asked.total),
    })
    : null
  const changeable = phase === 'failed' && !approvable && install.failure?.failedAt === 'registry' && install.confirmed === undefined
  const subject = install.subject
  return Modal(h, {
    key: 'install-wizard',
    props: { open: install.open, title: heading, headless: true, className: css.installDialog as string },
    onEmit: { RequestedClose: (): PageMessage => { onClose(); return { _tag: 'Noop' } } },
    slots: {
      body: [h.div.class(css.wizard ?? false).attr('data-install-phase', phase).children(
        h.div.class(css.wizardHead ?? false).children(
          phase === 'done' || (install.confirmed !== undefined && !pending)
            ? h.span.attr('aria-hidden', 'true')
            : h.button.attr('type', 'button').class(css.wizardBack ?? false)
              .attr('aria-label', t(install.confirmed !== undefined ? 'cancel' : pending ? 'installCancelAndEdit' : 'installEditAria'))
              .prop('disabled', !stoppable).on('click', () => { onCancel() }).children(
                IconChevronLeftOutlineMedium(h, { key: 'back', props: {} }),
                h.span.children(t(install.confirmed !== undefined ? 'cancel' : pending ? 'installCancelAndEdit' : 'installEdit')),
              ),
          h.button.attr('type', 'button').class(css.wizardClose ?? false)
            .attr('aria-label', t(cancellable ? 'installCloseCancels' : 'close'))
            .on('click', () => { onClose() }).children(IconCloseOutlineMedium(h, { key: 'close', props: { size: 14 } })),
        ),
        h.div.class(css.wizardScroll ?? false).children(
          h.div.class(css.wizardHero ?? false).children(
            h.span.class(css.wizardIcon ?? false).attr('data-state', pending ? 'ongoing' : phase === 'done' ? 'done' : 'error')
              .attr('aria-hidden', 'true').children(
                pending
                  ? StateDot(h, { key: 'hero', props: { state: 'ongoing', size: 28 } })
                  : phase === 'done'
                    ? IconCheckCircleFillRegular(h, { key: 'hero', props: { size: 28 } })
                    : IconWarningOutlineRegular(h, { key: 'hero', props: { size: 28 } }),
              ),
            h.h2.class(css.wizardTitle ?? false).attr('role', phase === 'failed' ? 'alert' : 'status').children(heading),
            phase === 'done' && subject?.bundled
              ? h.p.class(css.wizardSub ?? false).children(t('installBundledDescription'))
              : null,
            phase === 'failed' ? h.p.class(css.wizardSub ?? false).children(failureText(install.failure, t, install)) : null,
            phase === 'failed' && failure?.stage === 'enable' && failure.enabled === true
              && (failure.code !== undefined || failure.reason !== '')
              ? h.p.class(css.wizardSub ?? false).children(t('installFailedEnabling'))
              : null,
            attemptLine === null ? null : h.p.class(css.wizardSub ?? false).children(attemptLine),
            uncertaintyText === null ? null : h.p.class(css.wizardSub ?? false).attr('role', 'alert').children(uncertaintyText),
            phase === 'unknown' ? h.p.class(css.wizardSub ?? false).children(t('installUnknownDescription')) : null,
          ),
          subject === null
            ? null
            : SubjectCard(h, {
              subject: phase === 'done' && install.installedVersion !== null ? { ...subject, version: install.installedVersion } : subject,
              confirmed: install.confirmed,
              t,
            }),
          approvable
            ? h.section.class(css.approval ?? false).attr('role', 'group').attr('aria-labelledby', approvalId).attr('data-install-approval', '').children(
              h.h3.id(approvalId).class(css.approvalTitle ?? false).children(t('installApprovalTitle')),
              h.p.class(css.approvalText ?? false).children(t('installApprovalDescription')),
              h.ul.class(css.approvalList ?? false).children(pendingBuilds.map(name => h.li.key(name).children(h.code.children(name)))),
              h.p.class(css.approvalText ?? false).children(t('installApprovalConsequence')),
              h.p.class(css.approvalCaution ?? false).children(t('installApprovalCaution')),
              Button(h, { variant: 'primary', className: css.wide }).on('click', () => { onApproveBuilds() })
                .children(t('installApproveAndRetry')),
            )
            : null,
          phase === 'done' && install.installed === null
            ? h.p.class(css.result ?? false).attr('role', 'status').children(t('installDoneNothing'))
            : null,
          phase === 'done' && install.restartRequired
            ? h.p.class(css.resultWarn ?? false).attr('role', 'status').children(restartText('installDoneRestart', install.restartReason, t))
            : null,
          phase === 'done' && subject?.kind === 'registry' && subject.name !== undefined && subject.version !== undefined
            && install.installedVersion !== null && install.installedVersion !== subject.version
            && (install.attempts?.registries.length ?? 1) === 1
            ? h.p.class(css.resultWarn ?? false).attr('role', 'status').children(t('installDoneOtherVersion', {
              installed: install.installedVersion, version: subject.version, exact: `${subject.name}@${subject.version}`,
            }))
            : null,
          phase === 'done' && install.approvedBuilds.length > 0
            ? h.p.class(css.result ?? false).attr('role', 'status').children(t('installDoneApproved', { names: install.approvedBuilds.join(', ') }))
            : null,
          h.div.class(css.wizardFoot ?? false).children(
            subject?.bundled
              ? null
              : h.button.attr('type', 'button').class(css.detailsToggle ?? false)
                .attr('aria-expanded', install.detailsOpen ? 'true' : 'false').on('click', () => { onToggleDetails() }).children(
                  h.span.children(t(install.detailsOpen ? 'installDetailsHide' : 'installDetailsShow')),
                  IconChevronDownOutlineRegular(h, { key: 'details-chevron', props: { className: css.detailsChevron ?? '' } }),
                ),
            uncertainty === 'result'
              ? Button(h, { variant: 'outline', size: 'sm', className: css.footAction }).on('click', () => { onReconcile() })
                .children(t('installReconcile'))
              : null,
            pending
              ? Button(h, { variant: 'outline', size: 'sm', className: css.footAction })
                .prop('disabled', !cancellable).on('click', () => { onCancel() })
                .children(t(phase === 'cancelling' ? 'installCancelling' : 'installCancel'))
              : null,
            phase === 'failed' && !approvable
              ? h.span.class(css.wizardActions ?? false).children(
                changeable
                  ? Button(h, { variant: 'outline', size: 'sm', className: css.footAction }).on('click', () => { onChangeRegistry() })
                    .children(t('installChangeRegistry'))
                  : null,
                Button(h, { variant: 'primary', size: 'sm', className: css.footAction }).on('click', () => { onRun() })
                  .children(t('installRetry')),
              )
              : null,
          ),
          install.detailsOpen
            ? h.div.class(css.detailsBody ?? false).children(
              firstRun !== undefined
                ? h.p.class(css.installLocation ?? false).children(t('installLocation', { dir: firstRun.cwd }))
                : settledDetails
                  ? h.p.class(css.installLocation ?? false).children(t('installDetailsNoOutput'))
                  : null,
              install.runs.map((run, index) => {
                const registry = asked?.registries[index]
                return h.div.key(run.jobId).class(css.run ?? false).children(
                  registry === undefined
                    ? null
                    : h.p.class(css.attemptBadge ?? false).children(t('installAttemptBadge', {
                      index: String(index + 1), registry: registryText(registry, t, resolved).name,
                    })),
                  TerminalBlock(h, {
                    key: run.jobId,
                    props: {
                      command: run.command,
                      output: run.output,
                      running: run.exitCode === undefined,
                      exitCode: run.exitCode,
                      maxLines: INSTALL_TERMINAL_LINES,
                      labels: { ...terminalLabels(t), ...phase === 'cancelling' ? { failed: t('installCancelledShort') } : {} },
                      className: css.terminal,
                    },
                  }),
                )
              }),
              install.logPath === null
                ? null
                : h.p.class(css.installLocation ?? false).children(t('installLogPath', { path: install.logPath })),
            )
            : null,
          phase !== 'done'
            ? null
            : install.installed !== null && install.subject?.selection === undefined
              ? Button(h, { variant: 'primary', className: css.wide })
                .prop('disabled', install.enabling).attr('aria-busy', install.enabling ? 'true' : 'false')
                .on('click', onEnableNow).children(t('installEnableNow'))
              : Button(h, { variant: 'primary', className: css.wide }).on('click', () => { onClose() })
                .children(t('installClose')),
        ),
      )],
    },
  })
}

/** The confirmation an uninstall waits on. */
function ConfirmDialog(h: Html.H<PageMessage>, { name, t, onConfirm, onCancel }: {
  readonly name: string
  readonly t: Translate
  readonly onConfirm: () => void
  readonly onCancel: () => void
}) {
  return Modal(h, {
    key: 'confirm-uninstall',
    props: {
      open: true,
      title: t('confirmUninstallTitle', { name }),
      closeLabel: t('close'),
      description: t('confirmUninstallDescription'),
    },
    onEmit: { RequestedClose: (): PageMessage => { onCancel(); return { _tag: 'Noop' } } },
    slots: {
      footer: [
        Button(h, { variant: 'outline' }).on('click', () => { onCancel() }).children(t('cancel')),
        Button(h, { variant: 'primary', className: css.dangerButton }).on('click', () => { onConfirm() })
          .children(t('confirmUninstall')),
      ],
    },
  })
}

/** Whether any plugin row this bundle's patch declares is running. */
function rowsRunning(pkg: PackageView): boolean {
  return pkg.rows.some(row => row.enabled)
}

/**
 * Whether the main list shows an official optional bundle: any bundle outside
 * `MORE_BUNDLES`, and any held-back one the profile enabled.
 */
function pinnedToMainList(pkg: PackageView): boolean {
  return !MORE_BUNDLES.includes(pkg.name) || pkg.enabled
}

/**
 * Where an optional bundle sits on both lists: the `EXTENSION_BUNDLES` in their order, then the bundles neither list
 * ranks, then the held-back ones in theirs, so Codex and Claude Code stay last on the More list.
 */
function optionalBundleRank(name: string): number {
  const ranked = EXTENSION_BUNDLES.indexOf(name)
  if (ranked >= 0) return ranked
  const heldBack = MORE_BUNDLES.indexOf(name)
  return heldBack < 0 ? EXTENSION_BUNDLES.length : EXTENSION_BUNDLES.length + 1 + heldBack
}

/** Order the official optional bundles as both lists show them. */
function orderOptionalBundles(packages: readonly PackageView[]): PackageView[] {
  return [...packages].sort((a, b) => optionalBundleRank(a.name) - optionalBundleRank(b.name))
}

/** How long a toast holds: long enough to read a failure that names what broke. */
function toastHoldMs(text: string): number {
  return Math.min(8_000, Math.max(3_000, text.length * 80))
}

/** Render the plugin manager: the official plugins and installed bundles, their pages, the install dialog, and the confirmation. */
export const PluginManagerPage = Html.component({
  name: 'PluginManagerPage',
  props: componentProps<PluginManagerPageProps>(),
  model: componentProps<PageModel>(),
  message: PageMessage,
  reads: {
    manager: { owner: ManagerRead, select: (_model, props) => props.sources.pluginManager },
    ledger: { owner: LedgerRead, select: (_model, props) => props.sources.configLedger },
    tabs: { owner: TabsRead, select: (_model, props) => props.sources.pluginTabs },
    details: { owner: DetailsRead, select: (_model, props) => props.sources.bundleDetails },
    configurations: { owner: ConfigurationsRead, select: (_model, props) => props.sources.configurations },
    locale: { owner: LocaleRead, select: (_model, props) => props.sources.locale },
    clientSync: { owner: ClientSyncRead, select: (_model, props) => props.sources.clientSync },
    navigation: { owner: NavigationRead, select: (_model, props) => props.store },
  },
}).make({
  init: () => ({
    activation: null,
    addMenuOpen: false,
    guideOpen: false,
    customRegistryDraft: '',
    filters: {},
    failedArtwork: [],
    composition: { spec: { active: false, until: 0 }, registry: { active: false, until: 0 } },
    dom: { toggle: null, panel: null, custom: null },
    bus: new PageBus(),
  }),
  subscriptions: ({ model }) => [Subscription.make('plugin-manager-messages', model.bus.stream())],
  update: ($, message) => {
    switch (message._tag) {
      case 'SetActivation': return $.evolve({ activation: message.name })
      case 'ToggleAddMenu': return $.evolve({ addMenuOpen: !$.model.addMenuOpen })
      case 'CloseAddMenu': return $.evolve({ addMenuOpen: false })
      case 'ToggleGuide': return $.evolve({ guideOpen: !$.model.guideOpen })
      case 'SetCustomRegistry': return $.evolve({ customRegistryDraft: message.url })
      case 'SetFilter': return $.evolve({ filters: { ...$.model.filters, [message.name]: message.value } })
      case 'ArtworkFailed':
        return $.model.failedArtwork.includes(message.src)
          ? $.model
          : $.evolve({ failedArtwork: [...$.model.failedArtwork, message.src] })
      case 'DismissNotice':
        $.props.dismissNotice()
        return $.model
      case 'Noop':
        return $.model
    }
  },
  view: (h, model) => {
    const props = h.props
    const { t, ensure, renderSlot, renderFactorySlot, resolveText } = props
    const actions = props.actions
    const state = h.reads.manager
    const ledger = h.reads.ledger
    const tabs = h.reads.tabs
    const bundleDetails = h.reads.details
    const configurations = h.reads.configurations
    const language = h.reads.locale.active
    const clientSync = h.reads.clientSync
    const selectedTab = h.reads.navigation.tab
    const view = h.reads.navigation.view
    const formFor = (id: string): ConfigPageForm | undefined => {
      if (!configurations.view?.namespaces.some(namespace => namespace.ns === id)) return undefined
      const form = props.configForm<Record<string, unknown>>(id)
      return { state: form.getSnapshot(), mutate: (ops, revision) => form.mutate(ops, revision) }
    }
    const tab = tabs.some(item => item.id === selectedTab) ? selectedTab : INSTALLED_TAB
    const tabsId = h.id('plugin-tabs')
    const notice = state.notice
    const noticeLine = notice === null || notice.kind === 'refresh-failed' ? null : noticeText(notice, t)
    const confirm = state.confirm
    const listed = state.packages.filter(pkg => !HIDDEN_BUNDLES.has(pkg.name)
      && (pkg.listedByDefault !== false || pkg.enabled || pkg.installed || rowsRunning(pkg))
      && (pkg.installed || pkg.official || pkg.error !== undefined))
    const mine = listed.filter(pkg => !pkg.official)
    const official = listed.filter(pkg => pkg.official)
    const ordered = orderOptionalBundles(official)
    const pinned = new Set(official.filter(pinnedToMainList).map(pkg => pkg.name))
    const extensions = ordered.filter(pkg => pinned.has(pkg.name))
    const more = ordered
    const loaded = state.status === 'ready' || state.status === 'error'
    const refreshing = state.refreshStatus === 'refreshing'
    const openPkg = view.kind === 'package' || view.kind === 'row'
      ? listed.find(pkg => pkg.name === view.name)
      : undefined
    const openItem = view.kind === 'item' ? ledger.items.find(item => item.id === view.id) : undefined
    const rowModules = new Set(listed.flatMap(pkg => pkg.rows.map(row => row.moduleName)))
    const sectionsOf = (pkg: PackageView, row: PackageRow): readonly SettingsSectionItem[] =>
      ledger.rows.has(rowConfigKey(pkg.name, row.rowId)) ? [] : ledger.sections.filter(section => section.module === row.moduleName)
    const bundleSections = (pkg: PackageView): readonly SettingsSectionItem[] => ledger.bundles.has(pkg.name) || rowModules.has(pkg.name)
      ? []
      : ledger.sections.filter(section => section.module === pkg.name)
    const openRow = view.kind === 'row' && openPkg !== undefined ? openPkg.rows.find(row => row.rowId === view.rowId) : undefined
    const onInstalled = tab === INSTALLED_TAB
    const showsCards = !onInstalled || (openPkg === undefined && openItem === undefined)
    const detailFromMore = (view.kind === 'package' || view.kind === 'row')
      && (view.from === 'more' || (openPkg !== undefined && MORE_BUNDLES.includes(view.name) && !pinned.has(view.name)))
    const showsMoreList = onInstalled && showsCards && (view.kind === 'more' || detailFromMore)
    const showsMainList = showsCards && !showsMoreList
    const installedCards = onInstalled && showsCards
    const openPkgInMore = openPkg !== undefined && openPkg.official && detailFromMore
    const returnTab = view.kind === 'package' || view.kind === 'row' ? view.returnTab : undefined
    const backToMore = openPkgInMore && returnTab === undefined
    const pkgOrigin = returnTab !== undefined ? { returnTab } : backToMore ? { from: 'more' as const } : {}
    const installedPanel = tabs.length === 0 || showsMoreList
      ? undefined
      : { id: `${tabsId}-${INSTALLED_TAB}-panel`, labelledBy: `${tabsId}-${INSTALLED_TAB}` }
    const activated = listed.find(pkg => pkg.name === model.activation && pkg.enabled && !state.busy.includes(pkg.name))
    const setBundleEnabled = (name: string, enabled: boolean): PageMessage | undefined => {
      props.setEnabled(name, enabled)
      return { _tag: 'SetActivation', name: enabled ? name : null }
    }
    const setRowEnabled = (row: PackageRow, enabled: boolean): undefined => {
      if (row.entryId !== undefined) props.setRowEnabled(row.entryId, enabled)
      return undefined
    }
    const configure = (pkg: PackageView): RowConfigure<PageMessage> => ({
      has: row => ledger.rows.has(rowConfigKey(pkg.name, row.rowId)) || sectionsOf(pkg, row).length > 0,
      open: (row) => {
        actions.setView({ kind: 'row', name: pkg.name, rowId: row.rowId, ...pkgOrigin })
        return undefined
      },
    })
    const updates = updatesNote(mine, state.versions, t)
    const updatePkg = state.update === null ? undefined : state.packages.find(pkg => pkg.name === state.update?.packageName)
    const packageBusy = (pkg: PackageView): boolean => bundleBusy(state, pkg.name)
    const onArtworkError = (src: string): PageMessage => ({ _tag: 'ArtworkFailed', src })
    const packageCard = (pkg: PackageView) => PackageCard(h, {
      pkg,
      t,
      resolveText,
      busy: packageBusy(pkg),
      highlighted: state.highlight === pkg.name,
      newer: versionUpdate(state.versions[pkg.name]),
      failedArtwork: model.failedArtwork,
      onArtworkError,
      onOpen: () => {
        actions.setView({ kind: 'package', name: pkg.name, ...showsMoreList ? { from: 'more' } : {} })
        return { _tag: 'SetActivation', name: null } as const
      },
      onSetEnabled: enabled => setBundleEnabled(pkg.name, enabled),
    })
    const basicCards = ledger.items.map(item => ItemCard(h, {
      item,
      t,
      renderSlot,
      onOpen: () => {
        actions.setView({ kind: 'item', id: item.id })
        return undefined
      },
    }))
    const renderGroup = (id: 'basic' | 'extensions' | 'bundles', heading: string, cards: View.Children<PageMessage>) => {
      const offersMore = id === 'extensions' && more.length > 0
      if (cards.length === 0 && !offersMore) return null
      return h.section.class(css.group ?? false).attr('data-plugin-scope', 'global').attr('data-plugin-group', id).children(
        h.div.class(css.groupHead ?? false).children(
          h.h3.class(css.groupTitle ?? false).children(heading),
          offersMore
            ? Button(h, { size: 'sm', className: css.groupMore })
              .on('click', () => { actions.setView({ kind: 'more' }) })
              .children(t('moreAction'), IconChevronRightOutlineRegular(h, { key: 'more', props: { size: 14 } }))
            : null,
        ),
        cards.length > 0 ? h.ul.class(css.cards ?? false).children(cards) : null,
      )
    }
    const panel = (body: View.Children<PageMessage>) => h.div.class(css.installedPanel ?? false)
      .attr('role', installedPanel === undefined ? undefined : 'tabpanel')
      .attr('id', installedPanel?.id)
      .attr('aria-labelledby', installedPanel?.labelledBy)
      .children(...body)
    const failure = h.div.class(css.failure ?? false).children(
      h.p.class(css.statusWithDot ?? false).attr('role', 'alert').children(
        StateDot(h, { key: 'failure', props: { state: 'error' } }),
        t(state.refreshStatus === 'failed' ? 'refreshError' : 'error'),
      ),
      Button(h, { variant: 'outline', size: 'sm' }).on('click', () => { props.refresh() }).children(t('retry')),
    )
    return h.section.class(css.page ?? false).attr('data-plugin-panel', '')
      .attr('aria-busy', state.status === 'loading' || refreshing ? 'true' : 'false')
      .onMount(PageLifecycle({
        ensure,
        highlight: state.highlight,
        clearHighlight: props.clearHighlight,
        selected: selectedTab,
        available: tabs.map(item => item.id).join('\u0000'),
        fallback: INSTALLED_TAB,
        setTab: (value) => { actions.setTab(value) },
      }))
      .children(
        showsMoreList
          ? h.header.class(css.moreHead ?? false).attr('data-window-drag', '').children(
            Button(h, { size: 'sm', className: css.moreBack }).attr('aria-label', t('backToList'))
              .on('click', () => { actions.setView({ kind: 'list' }) })
              .children(IconChevronLeftOutlineMedium(h, { key: 'more-back', props: { size: 20 } })),
            h.h1.class(css.pageTitle ?? false).children(t('moreTitle')),
          )
          : null,
        h.div.class(css.pageBody ?? false).attr('data-plugin-body', '').children(
          showsMainList
            ? h.div.class(css.pageBar ?? false, tabs.length > 0 && (css.pageBarWithTabs ?? false))
              .attr('data-plugin-bar', '')
              .onMount(HeaderRef({ create: props.createHeaderRef }))
              .children(
                h.header.class(css.pageHead ?? false).attr('data-window-drag', '').children(
                  h.div.class(css.pageHeading ?? false).children(
                    h.h1.class(css.pageTitle ?? false).attr('data-plugin-header-part', 'title').children(t('title')),
                    h.div.class(css.pageIntro ?? false).attr('data-plugin-header-part', 'intro').children(
                      h.span.children(t('intro')),
                      Tooltip(h, {
                        key: 'info',
                        props: { label: t('infoDescription'), side: 'bottom', delayMs: 300, maxWidth: 300, portal: true, openOnClick: true },
                        view: tip => h.span.style({ display: 'contents' }).children(
                          tip.trigger(Button(h, { variant: 'ghost', size: 'sm', className: css.infoButton })
                            .attr('aria-label', t('infoLabel'))
                            .children(IconInfoOutlineRegular(h, { key: 'info', props: { size: 11 } }))),
                          tip.open ? tip.popup(h.span) : null,
                        ),
                      }),
                    ),
                  ),
                  h.div.class(css.toolbar ?? false).attr('data-plugin-toolbar', '').attr('data-plugin-header-part', 'toolbar')
                    .attr('hidden', onInstalled ? undefined : '').children(
                      updates === undefined
                        ? null
                        : h.span.class(css.updatesNote ?? false).attr('data-tone', updates.tone).children(updates.text),
                      Tooltip(h, {
                        key: 'refresh',
                        props: { label: t('refresh'), delayMs: 500, focusDelayMs: 500, side: 'bottom', portal: true, disabled: !loaded || refreshing },
                        view: tip => h.span.style({ display: 'contents' }).children(
                          tip.trigger(Button(h, { variant: 'outline', size: 'sm', className: css.addButton })
                            .attr('aria-label', t('refresh')).attr('aria-busy', refreshing ? 'true' : 'false')
                            .prop('disabled', !loaded || refreshing).on('click', () => { props.refresh() })
                            .children(
                              refreshing
                                ? StateDot(h, { key: 'refresh', props: { state: 'ongoing', size: 13 } })
                                : IconRefreshOutlineRegular(h, { key: 'refresh', props: { size: 13 } }),
                              h.span.class(css.toolbarLabel ?? false).children(t('refresh')),
                            )),
                          tip.open ? tip.popup(h.span) : null,
                        ),
                      }),
                      state.install.requestId === undefined
                        ? h.span.class(css.addGroup ?? false).attr('role', 'group').attr('aria-label', t('addPlugin')).children(
                          Tooltip(h, {
                            key: 'add',
                            props: { label: t('addPlugin'), side: 'bottom', delayMs: 500, focusDelayMs: 500, portal: true, disabled: !loaded },
                            view: tip => h.span.style({ display: 'contents' }).children(
                              tip.trigger(Button(h, { variant: 'primary', size: 'sm', className: css.addPrimary })
                                .attr('aria-label', t('addPlugin')).prop('disabled', !loaded)
                                .on('click', () => { props.openInstall(); return { _tag: 'CloseAddMenu' as const } })
                                .children(
                                  IconPlusOutlineRegular(h, { key: 'add', props: { size: 13 } }),
                                  h.span.class(css.toolbarLabel ?? false).children(t('addPlugin')),
                                )),
                              tip.open ? tip.popup(h.span) : null,
                            ),
                          }),
                          Menu(h, {
                            props: {
                              open: model.addMenuOpen, align: 'end', portal: true, autoFocus: true,
                              listClassName: css.addMenu,
                              items: [{ id: 'install-existing', label: t('installExisting'), icon: true }],
                            },
                            onEmit: {
                              RequestedClose: () => ({ _tag: 'CloseAddMenu' as const }),
                              Selected: ({ id }) => {
                                if (id !== 'install-existing') return undefined
                                props.openInstall()
                                return { _tag: 'CloseAddMenu' as const }
                              },
                              SearchChanged: () => undefined,
                            },
                            view: menu => h.span.style({ display: 'contents' }).children(
                              menu.trigger(Button(h, { variant: 'primary', size: 'sm', className: css.addMore })
                                .attr('aria-label', t('chooseAddMethod')).prop('disabled', !loaded)
                                .on('click', () => ({ _tag: 'ToggleAddMenu' as const }))
                                .on('keydown', ({ key }) => key === 'ArrowDown' && !model.addMenuOpen ? { _tag: 'ToggleAddMenu' as const } : undefined,
                                  { preventDefault: true })
                                .children(IconChevronDownOutlineRegular(h, { key: 'add-more', props: { size: 12 } }))),
                              MenuPopup(h, menu, {
                                icon: (h, item) => item.id === 'install-existing' ? IconDownloadOutlineRegular(h, { key: 'download', props: { size: 14 } }) : h.span.attr('hidden', ''),
                                label: (h, item) => item.id === 'install-existing'
                                  ? h.span.class(css.addMenuItem ?? false).children(
                                    h.span.children(t('installExisting')),
                                    h.span.class(css.addMenuDescription ?? false).children(t('installExistingDescription')),
                                  )
                                  : h.span.children(item.label),
                                rows: renderSlot(h, 'plugins.add.actions', {
                                  onDismiss: () => { model.bus.send({ _tag: 'CloseAddMenu' }) },
                                }),
                              }),
                            ),
                          }),
                        )
                        : Tooltip(h, {
                          key: 'install-task',
                          props: { label: t('installViewTask'), side: 'bottom', delayMs: 500, focusDelayMs: 500, portal: true, disabled: !loaded },
                          view: tip => h.span.style({ display: 'contents' }).children(
                            tip.trigger(Button(h, { variant: 'primary', size: 'sm', className: css.addButton })
                              .attr('aria-label', t('installViewTask')).prop('disabled', !loaded)
                              .on('click', () => { props.openInstall() })
                              .children(
                                IconPlusOutlineRegular(h, { key: 'install-task', props: { size: 13 } }),
                                h.span.class(css.toolbarLabel ?? false).children(t('installViewTask')),
                              )),
                            tip.open ? tip.popup(h.span) : null,
                          ),
                        }),
                    ),
                  tabs.length > 0
                    ? h.div.class(css.pageTabs ?? false).attr('data-plugin-header-part', 'tabs').children(
                      SegmentedTabs(h, {
                        props: {
                          size: 'sm',
                          className: css.pageTabList,
                          label: t('tabsLabel'),
                          value: tab,
                          items: [
                            { value: INSTALLED_TAB, label: t('installedTab'), id: `${tabsId}-${INSTALLED_TAB}`, panelId: `${tabsId}-${INSTALLED_TAB}-panel` },
                            ...tabs.map(item => ({
                              value: item.id, label: item.label, id: `${tabsId}-${item.id}`, panelId: `${tabsId}-${item.id}-panel`,
                            })),
                          ],
                        },
                        onEmit: { Selected: ({ value }) => { actions.setTab(value); return undefined } },
                      }),
                    )
                    : null,
                ),
              )
            : null,
          ClientSyncNotice(h, { sync: clientSync, t, retry: props.retryClient }),
          !onInstalled
            ? h.div.attr('role', 'tabpanel').attr('id', `${tabsId}-${tab}-panel`).attr('aria-labelledby', `${tabsId}-${tab}`)
              .class(css.tabPanel ?? false).children(
                renderSlot(h, 'plugins.tab', {
                  install: props.installFrom,
                  update: props.openGitUpdate,
                  openPackage: (name: string) => {
                    actions.setTab(INSTALLED_TAB)
                    actions.setView({ kind: 'package', name, returnTab: tab })
                  },
                }, { only: tab }),
              )
            : null,
          installedCards && !loaded
            ? panel([
              state.status === 'loading' ? ListSkeleton(h, { label: t('loading') }) : null,
              state.status === 'unavailable'
                ? h.p.class(css.status ?? false, css.statusWithDot ?? false).attr('role', 'status').children(
                  StateDot(h, { key: 'unavailable', props: { state: 'idle' } }),
                  t('unavailable'),
                )
                : null,
            ])
            : null,
          notice !== null && noticeLine !== null
            ? Toast(h, {
              key: String(notice.seq),
              props: { text: noticeLine, holdMs: toastHoldMs(noticeLine) },
              slots: { icon: IconWarningOutlineRegular(h, { key: 'notice' }) },
              onEmit: { Done: () => ({ _tag: 'DismissNotice' as const }) },
            })
            : null,
          !showsCards && state.status === 'error' && !refreshing ? failure : null,
          onInstalled && loaded && openPkg !== undefined && openRow !== undefined
            ? RowDetail(h, {
              pkg: openPkg,
              row: openRow,
              form: formFor(openRow.rowId),
              sections: sectionsOf(openPkg, openRow),
              renderFactory: renderFactorySlot,
              t,
              resolveText,
              renderSlot,
              failedArtwork: model.failedArtwork,
              onArtworkError,
              onBack: () => {
                actions.setView({ kind: 'package', name: openPkg.name, ...pkgOrigin })
                return undefined
              },
            })
            : null,
          onInstalled && loaded && openPkg !== undefined && openRow === undefined
            ? PackageDetail(h, {
              pkg: openPkg,
              t,
              resolveText,
              busy: packageBusy(openPkg),
              rowBusy: row => row.entryId !== undefined && state.busy.includes(rowKey(row.entryId)),
              configured: ledger.bundles.has(openPkg.name),
              configure: configure(openPkg),
              sections: bundleSections(openPkg),
              renderFactory: renderFactorySlot,
              renderSlot,
              inMore: backToMore,
              detail: BundleDetailSection(h, {
                name: openPkg.name,
                version: openPkg.version,
                fromNpm: openPkg.availability === 'missing',
                language,
                details: bundleDetails,
                t,
                load: props.loadDetail,
                retry: props.retryDetail,
                image: props.detailImage,
              }),
              failedArtwork: model.failedArtwork,
              filter: model.filters[openPkg.name] ?? '',
              onFilter: (value) => { model.bus.send({ _tag: 'SetFilter', name: openPkg.name, value }); return undefined },
              onArtworkError,
              onBack: () => {
                if (returnTab !== undefined) actions.setTab(returnTab)
                actions.setView({ kind: backToMore ? 'more' : 'list' })
                return undefined
              },
              onSetEnabled: enabled => setBundleEnabled(openPkg.name, enabled),
              onUninstall: () => { props.uninstall(openPkg.name); return undefined },
              onUpdate: () => { props.update(openPkg.name); return undefined },
              onSetRowEnabled: setRowEnabled,
              versions: state.versions[openPkg.name],
              onEnsureVersions: props.ensureVersions,
              onCheckVersions: () => { props.checkVersions(openPkg.name) },
              onUpdateVersion: (version) => { props.openUpdate(openPkg.name, version) },
            })
            : null,
          onInstalled && loaded && openItem !== undefined
            ? ItemDetail(h, {
              form: formFor(openItem.id),
              item: openItem,
              t,
              renderSlot,
              onBack: () => {
                actions.setView({ kind: 'list' })
                return undefined
              },
            })
            : null,
          loaded && installedCards
            ? basicCards.length === 0 && official.length === 0 && mine.length === 0 && state.status !== 'error'
              ? panel([h.p.class(css.empty ?? false).children(t('empty'))])
              : (() => {
                const groups = showsMoreList
                  ? [h.section.class(css.group ?? false).attr('data-plugin-scope', 'global').attr('data-plugin-group', 'more').children(
                    h.ul.class(css.cards ?? false).children(more.map(packageCard)),
                  )]
                  : [
                    renderGroup('basic', t('basicTitle'), basicCards),
                    renderGroup('extensions', t('extensionsTitle'), extensions.map(packageCard)),
                    renderGroup('bundles', t('bundlesTitle'), mine.map(packageCard)),
                  ].filter((group): group is NonNullable<typeof group> => group !== null)
                return panel([
                  ...groups,
                  ...(state.status === 'error' && !refreshing ? [failure] : []),
                ])
              })()
            : null,
          onInstalled && activated !== undefined && !state.install.open
            ? renderSlot(h, 'plugins.bundle.activation', {
              packageName: activated.name,
              onDismiss: () => { model.bus.send({ _tag: 'SetActivation', name: null }) },
              onOpenDetails: () => {
                actions.setView({ kind: 'package', name: activated.name, ...showsMoreList ? { from: 'more' } : {} })
                model.bus.send({ _tag: 'SetActivation', name: null })
              },
            }, { entryKey: activated.name })
            : null,
        ),
        state.update === null
          ? null
          : UpdateDialog(h, {
            props: {
              update: state.update,
              title: updatePkg === undefined ? state.update.packageName : packageText(updatePkg, resolveText).title,
              t,
              onRun: props.runUpdate,
              onClose: props.closeUpdate,
              onToggleOutput: props.toggleUpdateOutput,
            },
          }),
        InstallDialog(h, {
          install: state.install,
          t,
          guideOpen: model.guideOpen,
          customRegistryDraft: model.customRegistryDraft,
          composition: model.composition,
          dom: model.dom,
          onClose: props.closeInstall,
          onEditSpec: props.editInstallSpec,
          onRun: props.runInstall,
          onCancel: props.cancelInstall,
          onReconcile: props.reconcileInstall,
          onToggleDetails: props.toggleInstallDetails,
          onEnableNow: () => {
            model.bus.send({ _tag: 'SetActivation', name: state.install.installed })
            props.enableInstalled()
            return undefined
          },
          onApproveBuilds: props.approveBuildsAndRetry,
          onToggleRegistry: props.toggleRegistryOptions,
          onChooseRegistry: props.chooseRegistry,
          onChangeRegistry: props.changeRegistry,
          onUseGithubMirror: props.useGithubMirror,
          onToggleGuide: () => { model.bus.send({ _tag: 'ToggleGuide' }) },
          onSetCustomRegistry: (url) => { model.bus.send({ _tag: 'SetCustomRegistry', url }) },
        }),
        confirm === null
          ? null
          : ConfirmDialog(h, {
            name: packageText(
              state.packages.find(pkg => pkg.name === confirm.packageName) ?? { name: confirm.packageName },
              resolveText,
            ).title,
            t,
            onConfirm: props.confirm,
            onCancel: props.cancelConfirm,
          }),
      )
  },
})
