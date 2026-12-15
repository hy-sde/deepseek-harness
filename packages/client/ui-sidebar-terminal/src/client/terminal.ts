/** Sidebar terminal screen and connection recovery. */
import { Component, Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { Button, IconPlusOutlineRegular, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { TerminalViewState, TerminalView } from '@deepseek-ai/dsh-api-terminal-controller/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { ThemeSnapshot } from '@deepseek-ai/dsh-client-ui-theme/client'
import type { SidebarRightTabInjected, SidebarRightTabInfo } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type { TerminalBodyInjected } from './face.ts'
import type {} from './locales.ts'
import '@xterm/xterm/css/xterm.css'
import css from './terminal.module.css'
import { TerminalTheme } from './terminal-theme.ts'
import { observeTerminalCursor } from './terminal-cursor.ts'

/** Standard sidebar owner share plus terminal model and localized copy. */
export type TerminalBodyProps =
  PropsRuntime<'sidebar.right.pane.tab'>
  & PropsLocale<'sidebarTerminal'>
  & InjectFace<TerminalBodyInjected>
  & InjectFace<SidebarRightTabInjected>

/**
 * xterm.js reports the person's input and terminal-protocol replies through the same data event, so input that
 * follows a person's gesture within this window counts as typed; IME commits arrive in a later task.
 */
const TYPED_INPUT_WINDOW_MS = 250
const INPUT_GESTURES = ['keydown', 'beforeinput', 'paste', 'compositionend', 'drop', 'mousedown', 'touchstart'] as const
/** Focus-in and focus-out reports (DECSET 1004) that xterm.js sends when a click focuses the screen. */
const FOCUS_REPORTS = new Set(['\x1b[I', '\x1b[O'])
/** Built-in terminal stack placed after the user's normalized list. */
const TERMINAL_FONT_STACK = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'

function terminalFontFamily(list: string): string {
  return list === '' ? TERMINAL_FONT_STACK : `${list}, ${TERMINAL_FONT_STACK}`
}

function fitScreen(xterm: Terminal, fit: FitAddon, state: TerminalViewState, model: TerminalView): void {
  const dimensions = fit.proposeDimensions()
  const environment = state.environment
  if (dimensions === undefined || environment === undefined) return
  const cols = Math.min(dimensions.cols, environment.maxCols)
  const rows = Math.min(dimensions.rows, environment.maxRows)
  if (cols < 2 || rows < 1) return
  xterm.resize(cols, rows)
  model.resize(cols, rows)
}

interface ScreenArgs {
  readonly state: TerminalViewState
  readonly model: TerminalView
  readonly visible: boolean
  readonly label: string
  readonly theme: ThemeSnapshot
}

/** The xterm runtime: created once with its element, then follows every face change. */
const ScreenRuntime = Mount.make('TerminalScreenRuntime', { args: { config: Schema.Unknown } },
  (node: HTMLElement, raw: { readonly config: unknown },
    changes: Stream.Stream<{ readonly config: unknown }>) => Effect.scoped(Effect.gen(function*() {
    let current = raw.config as ScreenArgs
    const fontFamily = terminalFontFamily(current.theme.fontFamilies.terminal)
    const fontSize = current.theme.fontSizes.terminal
    const xterm = new Terminal({
      minimumContrastRatio: 4.5, cursorBlink: true, fontSize, fontFamily,
      scrollback: current.state.environment?.scrollback ?? 0,
    })
    const fit = new FitAddon()
    xterm.loadAddon(fit)
    xterm.open(node)
    const palette = new TerminalTheme(xterm)
    const cursor = observeTerminalCursor(xterm, node, () => palette.cursor)
    xterm.textarea?.setAttribute('aria-label', current.label)
    let lastRevision = 0
    let gestureAt = Number.NEGATIVE_INFINITY
    const gesture = (): void => { gestureAt = performance.now() }
    for (const type of INPUT_GESTURES) node.addEventListener(type, gesture, { capture: true, passive: true })
    const input = xterm.onData((data) => {
      current.model.write(data, performance.now() - gestureAt < TYPED_INPUT_WINDOW_MS && !FOCUS_REPORTS.has(data))
    })
    const measure = (): void => {
      if (!current.visible || !current.state.writable || node.clientWidth === 0 || node.clientHeight === 0) return
      fitScreen(xterm, fit, current.state, current.model)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    const apply = (previous: ScreenArgs | undefined): void => {
      const style = getComputedStyle(node)
      palette.update(style.backgroundColor, style.color)
      const nextFont = terminalFontFamily(current.theme.fontFamilies.terminal)
      const nextSize = current.theme.fontSizes.terminal
      if (xterm.options.fontFamily !== nextFont || xterm.options.fontSize !== nextSize) {
        xterm.options.fontFamily = nextFont
        xterm.options.fontSize = nextSize
        if (current.visible && current.state.writable && node.clientWidth > 0 && node.clientHeight > 0) {
          fitScreen(xterm, fit, current.state, current.model)
        }
      }
      const render = current.state.render
      if (render !== undefined && render.revision > lastRevision) {
        lastRevision = render.revision
        if (render.frame.type === 'snapshot') {
          xterm.reset()
          xterm.resize(render.frame.info.cols, render.frame.info.rows)
        }
        xterm.write(render.frame.type === 'snapshot' ? render.frame.screen : render.frame.data, () => { current.model.acknowledge(render.revision) })
      }
      xterm.options.disableStdin = !current.state.writable
      const wasActive = previous !== undefined && previous.visible && previous.state.writable
      if (current.visible && current.state.writable && node.clientWidth > 0 && node.clientHeight > 0) {
        if (!wasActive) fitScreen(xterm, fit, current.state, current.model)
      } else if (current.state.info !== undefined && !current.state.writable) {
        xterm.resize(current.state.info.cols, current.state.info.rows)
      }
      xterm.textarea?.setAttribute('aria-label', current.label)
      if (current.visible && current.state.writable) xterm.focus()
      void previous
    }
    apply(undefined)
    yield* Effect.addFinalizer(() => Effect.sync(() => {
      observer.disconnect()
      for (const type of INPUT_GESTURES) node.removeEventListener(type, gesture, { capture: true })
      input.dispose()
      cursor.dispose()
      palette.dispose()
      xterm.dispose()
    }))
    yield* Stream.runForEach(changes, args => Effect.sync(() => {
      const previous = current
      current = args.config as ScreenArgs
      apply(previous)
    }))
    return Component.noop
  })))

/** Mount the terminal model's connection work once for its occurrence. */
const MountModel = Mount.make('TerminalModelMount', { args: { model: componentProps<TerminalView>() } },
  (node: HTMLElement, initial: { readonly model: TerminalView }) => Effect.scoped(Effect.gen(function*() {
    void node
    yield* Effect.acquireRelease(
      Effect.sync(() => initial.model.mount()),
      detach => Effect.sync(detach),
    )
    return Component.noop
  })))

const infoRead = atomRead('TerminalBody.info', (value: SidebarRightTabInfo | undefined) => value)
const stateRead = atomRead('TerminalBody.state', (value: TerminalViewState | undefined) => value)
const themeRead = atomRead('TerminalBody.theme', (value: ThemeSnapshot) => value)

interface InnerProps {
  readonly tabId: string
  readonly title: string
  readonly visible: boolean
  readonly actions: SidebarRightTabInfo['tab']['actions']
  readonly model: TerminalView
  readonly terminal: import('effect/reactivity').Atom.Atom<TerminalViewState | undefined>
  readonly theme: import('effect/reactivity').Atom.Atom<ThemeSnapshot>
  readonly refreshShortcut: { readonly keys?: readonly string[] } | undefined
  readonly t: TerminalBodyProps['t']
}

/** The terminal screen and any pending or exceptional state. */
const TerminalBodyInner = Html.component({
  name: 'TerminalBodyInner',
  props: componentProps<InnerProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
  reads: {
    state: { owner: stateRead, select: (_model, props) => props.terminal },
    theme: { owner: themeRead, select: (_model, props) => props.theme },
  },
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const state = h.reads.state
    const theme = h.reads.theme
    const props = h.props
    const t = props.t
    if (state === undefined) return h.text('')
    const newTerminal = Button(h, { variant: 'primary', size: state.issue === 'missingTerminal' ? 'md' : 'sm' })
      .children(h.span.class(css.actionIcon).attr('aria-hidden', 'true').children(IconPlusOutlineRegular(h, { props: {} })))
      .on('click', () => { props.actions.openTab('terminal', { replaceTab: true }); return undefined })
      .children(t('new'))
    if (state.issue === 'missingTerminal') {
      return h.section.class(css.root).attr('data-sidebar-terminal', '').children(
        h.div.class(css.empty).children(
          h.svg.attrs({ width: '36', height: '36', viewBox: '0 0 28 28', fill: 'none', 'aria-hidden': 'true' }).children(
            h.rect.attrs({ x: '3', y: '5', width: '22', height: '19', rx: '3', fill: '#17191d' }),
            h.path.attrs({ d: 'm8 10 4 4-4 4M15 18h5', stroke: '#fff', 'stroke-width': '1.7', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
          ),
          h.p.class(css.emptyMessage).attr('role', 'alert').children(t('missingTerminal')),
          newTerminal,
        ),
      )
    }
    let error: string | undefined
    if (state.phase !== 'disconnected') {
      error = state.issue === undefined ? state.error ?? state.info?.error : t(state.issue)
    }
    let status: string | undefined
    if (state.phase === 'idle' || state.phase === 'loading') status = t('loading')
    else if (state.phase === 'creating' || state.phase === 'connecting' || state.phase === 'disconnected') status = t(state.phase)
    else if (state.info?.state === 'exited') status = t('exited', { code: String(state.info.exitCode ?? '—') })
    else if (state.info?.state === 'failed') status = t('unavailable')
    else if (state.phase === 'closed') status = t('closed')
    const ended = state.info?.state === 'exited' || state.phase === 'closed'
    const retry = !ended && (state.phase === 'failed' || state.phase === 'disconnected')
    const readOnly = state.phase === 'connected' && state.info?.state === 'running' && !state.writable
    const statusContent = (() => {
      if (!(status !== undefined || retry || readOnly)) return null
      const readOnlyPart = readOnly
        ? h.span.style({ display: 'contents' }).children(
          t('readonly'),
          Button(h, { variant: 'outline', size: 'sm' }).on('click', () => { props.model.connect(); return undefined }).children(t('control')),
        )
        : null
      const retryPart = (() => {
        if (!retry) return null
        if (state.info === undefined) {
          return Button(h, { variant: 'outline', size: 'sm' }).on('click', () => { void props.model.refresh(); return undefined })
            .children(t(state.phase === 'disconnected' ? 'reconnect' : 'retry'))
        }
        return Button(h, { variant: 'outline', size: 'sm' }).on('click', () => { props.model.connect(); return undefined }).children(t('reconnect'))
      })()
      return h.div.class(css.status).attr('role', 'status').children(
        status,
        readOnlyPart,
        retryPart,
        ended ? newTerminal : null,
      )
    })()
    return h.section
      .class(css.root)
      .attr('data-sidebar-terminal', '')
      .onMount(MountModel({ model: props.model }))
      .children(
        statusContent,
        state.info !== undefined
          ? h.div.class(css.screen).onMount(ScreenRuntime({ config: { state, model: props.model, visible: props.visible, label: t('title'), theme } }))
          : null,
        error !== undefined ? h.p.class(css.error).attr('role', 'alert').children(t('failed', { message: error })) : null,
      )
  },
})

/** The terminal body's outer resolution over the tab occurrence. */
export const TerminalBody = Html.component({
  name: 'TerminalBody',
  props: componentProps<TerminalBodyProps>(),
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
    const props = h.props
    const tabId = String(info.tab.id)
    return TerminalBodyInner(h, {
      key: tabId,
      props: {
        tabId, title: info.tab.title, visible: info.tab.visible, actions: info.tab.actions,
        model: props.view(tabId), terminal: props.keyedSources.terminal(tabId), theme: props.sources.theme,
        refreshShortcut: info.tab.refreshShortcut, t: props.t,
      },
    })
  },
})
