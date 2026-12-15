/** Shell launch menu owned by the terminal provider's guide entry. */
import { Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import type { HostObservable } from '@deepseek-ai/dsh-client-ui-slots'
import {
  Button, IconChevronDownOutlineRegular, Menu, MenuPopup, PluginArtworkTerminal, ShortcutKeys, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ShortcutCatalogEntry } from '@deepseek-ai/dsh-client-shortcuts/client'
import type { TerminalLaunchShells } from '@deepseek-ai/dsh-api-terminal-controller/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { SidebarRightTabInfo, SidebarRightTabInjected } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type {} from './locales.ts'
import css from './TerminalGuide.module.css'

/** Provider-owned discovery and browser preference writes. */
export interface TerminalGuideInjected {
  readonly sources: { readonly shortcuts: HostObservable<readonly ShortcutCatalogEntry[]> }
  readonly loadShells: (signal: AbortSignal) => Promise<TerminalLaunchShells>
  readonly selectShell: (path: string) => void
}

/** Session guide owner props, framework sources and terminal actions. */
export type TerminalGuideProps =
  PropsRuntime<'sidebar.right.tab.guide.entry'>
  & PropsLocale<'sidebarTerminal'>
  & InjectFace<TerminalGuideInjected>
  & InjectFace<SidebarRightTabInjected>

type MenuState = { phase: 'loading' } | { phase: 'ready'; choices: TerminalLaunchShells } | { phase: 'failed'; message: string }

const shortcutsRead = atomRead('TerminalGuide.shortcuts', (value: readonly ShortcutCatalogEntry[]) => value)
const infoRead = atomRead('TerminalGuide.info', (value: SidebarRightTabInfo | undefined) => value)

const GuideMessage = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal('Open') }),
  Schema.Struct({ _tag: Schema.Literal('Close') }),
  Schema.Struct({ _tag: Schema.Literal('Loaded'), choices: Schema.Unknown }),
  Schema.Struct({ _tag: Schema.Literal('Failed'), message: Schema.String }),
  Schema.Struct({ _tag: Schema.Literal('Select'), path: Schema.String }),
])

/** Load shell choices while the menu is open. */
const LoadShells = Mount.makeStream('TerminalGuideLoadShells', { args: { open: Schema.Boolean, load: Schema.Unknown, attempt: Schema.Number } },
  (node: HTMLElement, raw: { readonly open: unknown; readonly load: unknown; readonly attempt: unknown },
    changes: Stream.Stream<{ readonly open: unknown; readonly load: unknown; readonly attempt: unknown }>) =>
    Stream.callback<typeof GuideMessage.Type>(queue => Effect.scoped(Effect.gen(function*() {
      void node
      let current = raw as {
        readonly open: boolean
        readonly load: (signal: AbortSignal) => Promise<TerminalLaunchShells>
        readonly attempt: number
      }
      let lifetime: AbortController | undefined
      const start = (): void => {
        lifetime?.abort()
        if (!current.open) return
        lifetime = new AbortController()
        const signal = lifetime.signal
        void current.load(signal).then(
          (choices) => { if (!signal.aborted) Queue.offerUnsafe(queue, { _tag: 'Loaded' as const, choices }) },
          (error: unknown) => { if (!signal.aborted) Queue.offerUnsafe(queue, { _tag: 'Failed' as const, message: error instanceof Error ? error.message : String(error) }) },
        )
      }
      start()
      yield* Effect.addFinalizer(() => Effect.sync(() => { lifetime?.abort() }))
      yield* Stream.runForEach(changes, args => Effect.sync(() => {
        const next = args as typeof current
        const opened = !current.open && next.open
        const retried = next.attempt !== current.attempt
        const closed = current.open && !next.open
        current = next
        if (closed) lifetime?.abort()
        else if (opened || retried) start()
      }))
    }))))

/** The guide card with a shell menu. */
export const TerminalGuide = Html.component({
  name: 'TerminalGuide',
  props: componentProps<TerminalGuideProps>(),
  model: componentProps<{ open: boolean; state: MenuState; attempt: number }>(),
  message: GuideMessage,
  reads: {
    shortcuts: { owner: shortcutsRead, select: (_model, props) => props.sources.shortcuts },
    info: { owner: infoRead, select: (_model, props) => props.sources.tabInfo },
  },
}).make({
  init: () => ({ open: false, state: { phase: 'loading' }, attempt: 0 }),
  update: ($, message) => {
    switch (message._tag) {
      case 'Open': {
        if ($.model.state.phase === 'failed') {
          return { open: true, state: { phase: 'loading' }, attempt: $.model.attempt + 1 }
        }
        return { open: !$.model.open, state: $.model.open ? $.model.state : { phase: 'loading' }, attempt: $.model.attempt }
      }
      case 'Close': return { ...$.model, open: false }
      case 'Loaded': return { open: true, state: { phase: 'ready', choices: message.choices as TerminalLaunchShells }, attempt: $.model.attempt }
      case 'Failed': return { open: true, state: { phase: 'failed', message: message.message }, attempt: $.model.attempt }
      case 'Select': return { ...$.model, open: false }
    }
  },
  view: (h, model) => {
    const shortcut = h.reads.shortcuts.find(entry => entry.id === 'terminal.new')
    const info = h.reads.info
    if (info === undefined) return h.text('')
    const t = h.props.t
    const title = h.props.title
    const description = h.props.description
    const state = model.state
    const items = (() => {
      if (state.phase === 'ready') return state.choices.shells.map(shell => ({ id: shell.path, label: shell.name }))
      if (state.phase === 'loading') return [{ id: 'loading', label: t('shellLoading'), disabled: true }]
      return [{ id: 'error', label: t('failed', { message: state.message }), disabled: true }, { id: 'retry', label: t('retry') }]
    })()
    return h.div.class(css.entry).attr('data-sidebar-right-guide-entry', h.props.kind).children(
      Button(h, { variant: 'ghost', className: css.main })
        .attr('aria-label', description === undefined ? title : `${title} ${description}`)
        .attr('aria-keyshortcuts', shortcut?.aria)
        .on('click', () => { info.tab.actions.openTab('terminal', { replaceTab: true }); return undefined }),
      h.span.class(css.icon).attr('aria-hidden', 'true').children(PluginArtworkTerminal(h, { props: { size: description === undefined ? 22 : 26 } })),
      h.span.class(css.text).children(
        h.span.class(css.titleRow).children(
          h.span.class(css.title).attr('aria-hidden', 'true').children(title),
          Menu(h, {
            props: {
              open: model.open, portal: true, autoFocus: true, align: 'end',
              items: items.length === 0 ? [{ id: 'empty', label: t('shellEmpty'), disabled: true }] : items,
              selectedId: state.phase === 'ready' ? state.choices.selectedShell : undefined,
              anchor: () => document.querySelector<HTMLElement>('[data-terminal-shell-trigger]'),
            },
            onEmit: {
              RequestedClose: () => ({ _tag: 'Close' as const }),
              Selected: ({ id }) => {
                if (state.phase === 'failed') return { _tag: 'Open' as const }
                h.props.selectShell(id)
                if (info !== undefined) info.tab.actions.openTab('terminal', { replaceTab: true, params: { shellPath: id } })
                return { _tag: 'Select' as const, path: id }
              },
              SearchChanged: () => undefined,
            },
            view: parts => h.span.style({ display: 'contents' }).children(
              parts.trigger(h.button.attr('type', 'button').class(css.trigger).attr('aria-label', t('shell'))
                .attr('aria-haspopup', 'menu').attr('aria-expanded', model.open ? 'true' : 'false')
                .attr('data-terminal-shell-trigger', '').on('click', () => ({ _tag: 'Open' as const }))
                .children(IconChevronDownOutlineRegular(h, { props: {} }))),
              MenuPopup(h, parts),
            ),
          }),
          h.div.style({ display: 'contents' }).onMount(LoadShells({ open: model.open, load: h.props.loadShells, attempt: model.attempt })),
        ),
        description === undefined ? null : h.span.class(css.description).attr('aria-hidden', 'true').children(description),
      ),
      shortcut !== undefined && shortcut.keys.length > 0 ? ShortcutKeys(h, { keys: shortcut.keys, className: css.shortcut }) : null,
    )
  },
})
