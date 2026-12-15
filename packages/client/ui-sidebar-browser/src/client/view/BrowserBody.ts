/** Common browser chrome; a scoped mount attaches the authoritative page presentation. */
import { Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { Atom } from 'effect/reactivity'
import { atomRead, propsFamily } from '@deepseek-ai/dsh-client-store'
import { Button, componentProps, IconChevronLeftOutlineRegular, IconChevronRightOutlineRegular, IconLinkOutlineRegular, IconRefreshOutlineRegular, Tooltip, IconRightUpOutlineRegular, SHIELD_OUTLINE_PATH, ICON_REGULAR_STROKE } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import type { BrowserInjected } from '../BrowserController.ts'
import type { BrowserControllerState } from '../BrowserController.ts'
import { emptyBrowserFrame } from '../BrowserFrame.ts'
import { currentBrowserTarget } from '../BrowserPersistence.ts'
import type { BrowserStore } from '../store.ts'
import type { BrowserTabState } from '../BrowserPersistence.ts'
import type { TabId } from '@deepseek-ai/dsh-client-ui-dockkit'
import type { SidebarRightTabInfo } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import css from './Browser.module.css'

const EMPTY_FRAME = emptyBrowserFrame()
/** Runtime props of the Browser tab body. */
export type BrowserBodyProps = PropsRuntime<'sidebar.right.pane.tab'> & PropsStore<BrowserStore> & PropsLocale<'sidebarBrowser'> & InjectFace<BrowserInjected>
type ContentProps = BrowserBodyProps & { readonly tab: SidebarRightTabInfo['tab'] }
const TabRead = atomRead('Browser.Tab', (info: SidebarRightTabInfo | undefined) => info?.tab)
const BrowserRead = atomRead('Browser.State', (state: BrowserControllerState | undefined) => state)
const SavedAtoms = propsFamily((store: BrowserBodyProps['store']) => Atom.family((id: string) => Atom.map(store, state => state.byTab[id as TabId])))
const SavedRead = atomRead('Browser.Saved', (state: BrowserTabState | undefined) => state)
const Message = UiSchema.TaggedEnum({ Mounted: {}, Draft: { value: Schema.String, revision: Schema.Number } })

const AttachBrowser = Mount.make('Browser.Attach', { args: { props: componentProps<ContentProps>(), viewportId: Schema.String, initial: Schema.NullOr(componentProps<BrowserTabState>()) } }, (_node: HTMLDivElement, { props, viewportId, initial }) => Effect.gen(function* () {
  const { tab } = props
  yield* Effect.acquireRelease(Effect.sync(() => {
    const unbind = tab.actions.bindCommands({ refresh: () => { props.reload(tab.id) } })
    const hide = props.mount({ tabId: tab.id, signal: tab.signal, viewportId, applicationOrigin: window.location.origin,
      initial: initial ?? undefined, initialUrl: tab.navigation.params?.url,
      openTab: (url) => { tab.actions.openTab('browser', { params: { url }, revealIfOpened: false }) } })
    return () => { hide(); unbind() }
  }), release => Effect.sync(release))
  return Message.Mounted()
}))

/** Browser tab body hosting the browser chrome and its persisted page mount. */
export const BrowserBody = Html.component({ name: 'BrowserBody', props: componentProps<BrowserBodyProps>(), model: Schema.Void, message: Schema.Never,
  reads: { tab: { owner: TabRead, select: (_model, props) => props.sources.tabInfo } },
}).make({ init: () => undefined, update: $ => $.model,
  view: (h) => {
    const tab = h.reads.tab
    return tab === undefined ? h.text('') : BrowserContent(h, { key: String(tab.id), props: { ...h.props, tab } })
  },
})

const BrowserContent = Html.component({ name: 'BrowserContent', props: componentProps<ContentProps>(),
  model: componentProps<{ readonly mounted: boolean; readonly edit?: { readonly revision: number; readonly value: string } }>(),
  message: Message,
  reads: {
    state: { owner: BrowserRead, select: (_model, props) => props.keyedSources.browserState(props.tab.id) },
    saved: { owner: SavedRead, select: (_model, props) => SavedAtoms(props.store)(props.tab.id) },
  },
}).make({ init: () => ({ mounted: false }), update: ($, message) => message._tag === 'Mounted'
  ? $.evolve({ mounted: true })
  : $.evolve({ edit: { value: message.value, revision: message.revision } }),
view: (h, model) => {
  const props = h.props
  const { tab, t } = props
  const state = h.reads.state
  const frame = state?.frame ?? EMPTY_FRAME
  const restoreTarget = state === undefined ? currentBrowserTarget(h.reads.saved ?? undefined) : state.restoreTarget
  const target = frame.target ?? restoreTarget
  const revision = state?.addressRevision ?? 0
  const draft = model.edit?.revision === revision ? model.edit.value : target?.url ?? tab.navigation.params?.url ?? ''
  const unknown = frame.address === 'unknown'
  const externalUrl = unknown ? undefined : target?.url
  const sandboxed = frame.sandboxEnabled
  const viewportId = h.id('viewport')
  const tool = (label: string) => h.button.attr('type', 'button').class(css.tool).attr('aria-label', label).attr('title', label)
  const frameErrorMessage = frame.error !== undefined && frame.error.code !== undefined && frame.error.description !== undefined
    ? t('load.failed.detail', { code: String(frame.error.code), description: frame.error.description })
    : t('load.failed')
  const placeholderKey: 'start' | 'loading' = target === undefined ? 'start' : 'loading'
  const placeholder = restoreTarget === undefined && (target === undefined || frame.loading) && frame.error === undefined
    ? h.div.class(css.placeholder).children(h.div.class(css.start).children(t(placeholderKey)))
    : undefined
  return h.div.class(css.root).children(
    h.form.class(css.toolbar).on('submit', () => { props.loadUrl(tab.id, draft) }).children(
      tool(t('back')).prop('disabled', !frame.canGoBack).on('click', () => { props.goBack(tab.id) }).children(IconChevronLeftOutlineRegular(h, { props: {} })),
      tool(t('forward')).prop('disabled', !frame.canGoForward).on('click', () => { props.goForward(tab.id) }).children(IconChevronRightOutlineRegular(h, { props: {} })),
      Tooltip(h, { props: { label: t('reload'), side: 'bottom', delayMs: 500, ...(tab.refreshShortcut?.keys === undefined ? {} : { shortcutKeys: tab.refreshShortcut.keys }) }, view: tip => h.span.style({ display: 'contents' }).children(
        tip.trigger(h.button.attr('type', 'button').class(css.tool).attr('aria-label', t('reload')).attr('aria-keyshortcuts', tab.refreshShortcut?.aria)
          .prop('disabled', target === undefined || !model.mounted).on('click', () => { props.reload(tab.id) }).children(IconRefreshOutlineRegular(h, { props: {} }))),
        tip.open ? tip.popup(h.span) : undefined,
      ) }),
      h.div.class(css.addressBox).children(
        h.input.class(css.address, unknown && css.addressUnknown).value(draft).attr('aria-label', t('address.placeholder')).attr('placeholder', t('address.placeholder')).prop('spellcheck', false)
          .on('input', ({ value }) => Message.Draft({ value, revision })),
        unknown ? h.span.class(css.addressChanged).children(t('address.changed')) : undefined,
        h.button.attr('type', 'submit').class(css.tool, css.addressGo).attr('aria-label', t('go')).attr('title', t('go')).children(IconLinkOutlineRegular(h, { props: {} })),
      ),
      tool(t('external')).prop('disabled', externalUrl === undefined).on('click', () => { if (externalUrl !== undefined) window.open(externalUrl, '_blank', 'noopener,noreferrer') }).children(IconRightUpOutlineRegular(h, { props: { size: 14 } })),
      (() => {
        if (sandboxed === undefined) return undefined
        const sandboxLabel = sandboxed ? t('sandbox.disable') : t('sandbox.enable')
        const pressedAttr = !sandboxed ? 'true' : 'false'
        const iconPath = sandboxed
          ? h.path.attr('d', 'M12.1654 5.7552L8.9447 9.41475C8.73044 9.65816 8.53628 9.8804 8.35774 10.0423C8.1713 10.2114 7.94235 10.3717 7.64016 10.4254C7.48207 10.4535 7.32 10.4552 7.16151 10.4294C6.85843 10.3801 6.62728 10.2223 6.43836 10.0559C6.25752 9.89653 6.06037 9.67732 5.84264 9.43705L4.72925 8.20897L5.63557 7.38707L6.74897 8.61594C6.98603 8.87755 7.12974 9.03533 7.24673 9.13839C7.31033 9.19443 7.34485 9.21476 7.35823 9.22122C7.38068 9.22484 7.40352 9.22515 7.42593 9.22122C7.40522 9.22502 7.42893 9.23294 7.53583 9.136C7.65132 9.03126 7.79316 8.87139 8.02643 8.60638L11.2479 4.94763L12.1654 5.7552Z').attr('fill', 'currentColor')
          : h.path.attr('d', 'M10.6074 4.40278L8.00975 6.99973L10.6074 9.59739L9.59736 10.6074L6.9997 8.00978L4.40274 10.6074L3.3927 9.59739L5.98966 6.99973L3.3927 4.40278L4.40274 3.39273L6.9997 5.98969L9.59736 3.39273L10.6074 4.40278Z').attr('fill', 'currentColor').attr('transform', 'translate(1.2 0.8)')
        return tool(sandboxLabel).class(!sandboxed && css.sandboxOff).attr('aria-pressed', pressedAttr)
          .on('click', () => { props.setSandbox(tab.id, !sandboxed) }).children(
            h.svg.attr('width', '15').attr('height', '15').attr('viewBox', '0 0 16 16').attr('fill', 'none').attr('aria-hidden', 'true').children(
              h.path.attr('d', SHIELD_OUTLINE_PATH).attr('stroke', 'currentColor').attr('stroke-width', String(ICON_REGULAR_STROKE)).attr('stroke-linejoin', 'round'),
              iconPath,
            ))
      })(),
    ),
    sandboxed === false ? h.div.class(css.sandboxWarning).attr('role', 'status').children(t('sandbox.warning')) : undefined,
    frame.error === undefined ? undefined : h.div.class(css.failure).attr('role', 'status').children(frameErrorMessage),
    state?.addressFailure === undefined ? undefined : h.div.class(css.failure).attr('role', 'alert').children(t(`error.${state.addressFailure}`)),
    // The mounted page keeps its node: an unkeyed element matches by position, so the
    // notices above it would re-create it and reload the page.
    h.div.class(css.content).key('content').attr('aria-busy', frame.loading ? 'true' : 'false').children(
      h.div.attr('id', viewportId).class(css.viewport).attr('aria-label', t('type.label')).onMount(AttachBrowser({ props, viewportId, initial: h.reads.saved ?? null })),
      restoreTarget === undefined ? undefined : h.section.class(css.restore).attr('aria-label', t('restore.previous')).children(
        h.p.class(css.restoreLabel).children(t('restore.previous')), h.p.class(css.restoreTitle).children(restoreTarget.title), h.p.class(css.restoreUrl).children(restoreTarget.url),
        Button(h, { variant: 'primary', size: 'sm' }).prop('disabled', !model.mounted).on('click', () => { props.restore(tab.id) }).children(t('restore.action')),
      ),
      placeholder,
    ),
    unknown ? h.p.class(css.limit).children(t('address.unknown')) : undefined,
  )
},
})
