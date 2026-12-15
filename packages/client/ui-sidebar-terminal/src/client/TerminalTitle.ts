/** Live terminal names in docked and floating tab chrome. */
import { Component, Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import type { Atom } from 'effect/reactivity'
import { IconApiOutlineRegular, Tag, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { TerminalViewState, TerminalView } from '@deepseek-ai/dsh-api-terminal-controller/client'
import type { SidebarRightTabInjected, SidebarRightTabInfo } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type { TerminalInjected } from './face.ts'
import type {} from './locales.ts'
import css from './TerminalTitle.module.css'

/** The title seat's composed props. */
export type TerminalTitleProps =
  PropsRuntime<'sidebar.right.pane.tab.title'>
  & PropsLocale<'sidebarTerminal'>
  & InjectFace<TerminalInjected>
  & InjectFace<SidebarRightTabInjected>

const infoRead = atomRead('TerminalTitle.info', (value: SidebarRightTabInfo | undefined) => value)
const stateRead = atomRead('TerminalTitle.state', (value: TerminalViewState | undefined) => value)

const TitleMessage = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal('Start') }),
  Schema.Struct({ _tag: Schema.Literal('Text'), value: Schema.String }),
  Schema.Struct({ _tag: Schema.Literal('Commit') }),
  Schema.Struct({ _tag: Schema.Literal('Cancel') }),
])

/** Open the inline editor from a double-click on the chip. */
const RenameGesture = Mount.makeStream('TerminalTitleRename', { args: { active: Schema.Boolean } },
  (node: HTMLElement, raw: { readonly active: boolean }, changes: Stream.Stream<{ readonly active: boolean }>) =>
    Stream.callback<{ readonly _tag: 'Start' }>(queue => Effect.scoped(Effect.gen(function*() {
      let current = raw
      const rename = (event: Event): void => {
        if (!current.active) return
        event.stopPropagation()
        Queue.offerUnsafe(queue, { _tag: 'Start' as const })
      }
      node.closest('[data-dockkit-tab], [data-dockkit-float-grip]')?.addEventListener('dblclick', rename)
      yield* Effect.addFinalizer(() => Effect.sync(() => {
        node.closest('[data-dockkit-tab], [data-dockkit-float-grip]')?.removeEventListener('dblclick', rename)
      }))
      yield* Stream.runForEach(changes, args => Effect.sync(() => { current = args }))
    }))))

const FocusEditor = Mount.make('TerminalTitleFocusEditor', {}, (node: HTMLInputElement) => Effect.sync(() => {
  node.focus()
  node.select()
  return Component.noop
}))

interface InnerProps {
  readonly title: string
  readonly model: TerminalView
  readonly terminal: Atom.Atom<TerminalViewState | undefined>
  readonly t: TerminalTitleProps['t']
  readonly rename: (title: string) => void
}

const TerminalTitleInner = Html.component({
  name: 'TerminalTitleInner',
  props: componentProps<InnerProps>(),
  model: componentProps<{ editing: boolean; text: string; cancelled: boolean }>(),
  message: TitleMessage,
  reads: { state: { owner: stateRead, select: (_model, props) => props.terminal } },
}).make({
  init: () => ({ editing: false, text: '', cancelled: false }),
  update: ($, message) => {
    switch (message._tag) {
      case 'Start': return { editing: true, text: $.props.title, cancelled: false }
      case 'Text': return { ...$.model, text: message.value }
      case 'Commit': {
        const next = $.model.text.trim()
        if (!$.model.cancelled && next !== '' && next !== $.props.title) $.props.rename(next)
        return { ...$.model, editing: false }
      }
      case 'Cancel': return { ...$.model, editing: false, cancelled: true }
    }
  },
  view: (h, model) => {
    const { state, t } = { ...h.props, state: h.reads.state }
    const title = state?.info?.title ?? h.props.title
    const agentControl = state?.info?.origin === 'agent' && state.info.control === 'agent'
    const sandboxMode = state?.info?.origin === 'agent' ? state.info.sandboxMode : undefined
    let sandboxHint: string | undefined
    if (sandboxMode === 'read-only') sandboxHint = t('badge.readOnlyHint')
    else if (sandboxMode === 'workspace-write') sandboxHint = t('badge.workspaceWriteHint')
    let badge
    if (agentControl) {
      const agentHint = sandboxHint === undefined ? t('badge.agentHint') : `${t('badge.agentHint')} ${sandboxHint}`
      badge = h.span.class(css.badge).attr('title', agentHint)
        .children(Tag(h, { tone: 'info' }).children(t('badge.agent')))
    } else if (sandboxHint !== undefined) {
      badge = h.span.class(css.badge).attr('title', sandboxHint).children(Tag(h, { tone: 'neutral' }).children(t('badge.sandbox')))
    } else {
      badge = null
    }
    return h.span.style({ display: 'contents' }).children(
      IconApiOutlineRegular(h, { props: { size: 16 } }),
      badge,
      model.editing
        ? h.input.class(css.name).attr('maxlength', '120').attr('aria-label', t('rename')).value(model.text)
          .on('input', ({ value }) => ({ _tag: 'Text' as const, value }))
          .on('keydown', ({ key, composing }) => {
            if (composing) return undefined
            if (key === 'Escape') return { _tag: 'Cancel' as const }
            if (key === 'Enter') return { _tag: 'Commit' as const }
            return undefined
          })
          .on('blur', () => ({ _tag: 'Commit' as const }))
          .onMount(FocusEditor())
        : h.span.class(css.title).onMount(RenameGesture({ active: !model.editing })).children(h.text(title)),
    )
  },
})

/** Read the tab's live name and render it. */
export const TerminalTitle = Html.component({
  name: 'TerminalTitle',
  props: componentProps<TerminalTitleProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: {
    info: { owner: infoRead, select: (_model, props) => props.sources.tabInfo },
  },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const info = h.reads.info
    if (info === undefined) return h.text('')
    const model = h.props.view(String(info.tab.id))
    return TerminalTitleInner(h, {
      key: String(info.tab.id),
      props: {
        title: info.tab.title,
        model, terminal: h.props.keyedSources.terminal(String(info.tab.id)), t: h.props.t,
        rename: (next: string) => { void model.rename(next) },
      },
    })
  },
})
