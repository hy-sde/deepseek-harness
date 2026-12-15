/**
 * Trigger candidate menu: renders the InputTriggerService menu store into the
 * conversation.input.overlay anchor.
 */
import { Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import {
  componentProps, IconChevronRightOutlineRegular, menuSurface, ReferenceIconRegular,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import type { MenuState } from '../core/contract.ts'
import type { InputTriggerCrumb } from '../types.ts'
import css from './MenuView.module.css'
import type { MenuViewInjected } from './slots.ts'
import type { MenuKey } from './locales.ts'

/** Full menu props: injected face + the locale seat. */
export type MenuViewProps = ComposedProps<
  'conversation.input.overlay', string, never, undefined, MenuViewInjected, never, 'slash.menu'
>

/** Height cap that fits the two headings and eight built-in command rows. */
const MAX_HEIGHT = 400

/**
 * Viewport top margin: the conversation header's 76px block (title row plus
 * view tabs, ui-conversation) plus 8px of air, so a tall list stops below the
 * header instead of sliding under it.
 */
const TOP_MARGIN = 84

/** DOM id of one option row (the aria-activedescendant target). */
function optionId(source: string, index: number): string {
  return `dsh-slash-option-${source}-${index}`
}

const MenuRead = atomRead('InputTriggerMenu.state', (state: MenuState) => state)
const HeadersRead = atomRead('InputTriggerMenu.headers', (headers: ReadonlyMap<string, readonly InputTriggerCrumb[]>) => headers)

/** Dismiss when a pointer lands outside the menu and outside the composer card. */
const OutsideDismiss = Mount.make('InputTriggerMenu.outside', {
  args: { open: Schema.Boolean, dismiss: componentProps<() => void>() },
}, (element: HTMLElement, initial: { open: boolean; dismiss: () => void },
  changes: Stream.Stream<{ open: boolean; dismiss: () => void }>) => Effect.gen(function*() {
  let current = initial
  const shell = element.closest<HTMLElement>('[data-trigger-menu]')
  const viewport = element.querySelector<HTMLElement>('[role="listbox"]')
  // The list is bottom-anchored above the composer; clamp the design cap to
  // the space above it and re-measure whenever the store moves.
  const fit = (): void => {
    if (shell === null) return
    shell.style.maxHeight = `${Math.min(MAX_HEIGHT, Math.max(0, shell.getBoundingClientRect().bottom - TOP_MARGIN))}px`
  }
  // The hint covers content while rows remain below the viewport's bottom edge.
  const syncOverflow = (): void => {
    if (shell === null || viewport === null) return
    if (viewport.scrollTop + viewport.clientHeight < viewport.scrollHeight - 1) shell.setAttribute('data-overflow-below', '')
    else shell.removeAttribute('data-overflow-below')
  }
  viewport?.addEventListener('scroll', syncOverflow)
  const listener = (event: PointerEvent): void => {
    if (!(event.target instanceof Node)) return
    const surface = element.closest<HTMLElement>('[data-menu-surface], [data-trigger-menu]')
    if (surface?.contains(event.target) === true) return
    const composer = element.closest<HTMLElement>('[data-composer-card]')
    if (composer?.contains(event.target) === true) return
    current.dismiss()
  }
  const attach = (): void => { element.ownerDocument.addEventListener('pointerdown', listener, true) }
  const detach = (): void => { element.ownerDocument.removeEventListener('pointerdown', listener, true) }
  if (current.open) { attach(); fit(); syncOverflow() }
  const window = element.ownerDocument.defaultView
  window?.addEventListener('resize', fit)
  yield* Effect.addFinalizer(() => Effect.sync(() => {
    detach()
    viewport?.removeEventListener('scroll', syncOverflow)
    window?.removeEventListener('resize', fit)
  }))
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    if (!current.open && next.open) attach()
    if (current.open && !next.open) detach()
    current = next
    if (next.open) { fit(); syncOverflow() }
  }))
  return { name: 'noop' } as never
}))

/** Scroll the highlighted option into view without moving composer focus. */
const ShowHighlight = Mount.make('InputTriggerMenu.highlight', {
  args: { read: Schema.String },
}, (element: HTMLElement, initial: { read: string }, changes: Stream.Stream<{ read: string }>) => Effect.gen(function*() {
  const show = (read: string): void => {
    if (read === '') return
    element.ownerDocument.getElementById(read)?.scrollIntoView({ block: 'nearest' })
  }
  show(initial.read)
  yield* Stream.runForEach(changes, next => Effect.sync(() =>{  show(next.read) }))
  return { name: 'noop' } as never
}))

/** Render the candidate menu overlay entry. */
export const MenuView = Html.component({
  name: 'MenuView',
  props: componentProps<MenuViewProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: {
    menu: { owner: MenuRead, select: (_model, props) => props.sources.menu },
    headers: { owner: HeadersRead, select: (_model, props) => props.sources.headers },
  },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const state = h.reads.menu
    if (!state.open) return h.span.attr('hidden', '')
    const highlight = state.highlight
    const activeId = highlight === null ? '' : optionId(highlight.source, highlight.index)
    return h.span.style({ display: 'contents' }).children(
      h.span.style({ display: 'contents' }).children(
        menuSurface(h, { className: css.menu, style: { maxHeight: `${MAX_HEIGHT}px` } })
          .attr('data-trigger-menu', '')
          .children(
            h.div
              .onMount(OutsideDismiss({ open: state.open, dismiss: h.props.onDismiss }))
              .children(
                state.groups.map((group) => {
                  const trail = h.reads.headers.get(group.source)
                  return trail === undefined ? null : h.nav.key(group.source).class(css.crumbs)
                    .attr('aria-label', h.props.t('crumbs.aria'))
                    .children(trail.flatMap((crumb, index) => [
                      index > 0 ? h.span.key(`separator-${String(index)}`).class(css.crumbSeparator).attr('aria-hidden', 'true')
                        .children(IconChevronRightOutlineRegular(h, { key: `crumb-chevron-${String(index)}`, props: {} })) : null,
                      h.button.key(`${String(index)}-${crumb.value}`).attr('type', 'button')
                        .class(css.crumb, crumb.current === true && css.crumbCurrent)
                        .attr('aria-current', crumb.current === true ? 'location' : undefined)
                        .prop('disabled', crumb.current === true)
                        .on('pointerdown', () => {
                          if (crumb.current === true) return undefined
                          h.props.onCrumb(group.source, index)
                          return undefined
                        }, { preventDefault: 'always' })
                        .children(crumb.label),
                    ]))
                }),
                h.div.class(css.viewport).attr('role', 'listbox')
                  .attr('aria-label', h.props.t('suggestions.aria'))
                  .attr('aria-activedescendant', activeId === '' ? undefined : activeId)
                  .onMount(ShowHighlight({ read: activeId }))
                  .children(
                    state.groups.map((group) => {
                      if (group.status === 'ready' && group.items.length === 0) return null
                      return h.span.key(group.source).style({ display: 'contents' }).children(
                        group.showGroupTitle === false || group.items.some(item => item.section !== undefined)
                          ? null
                          : h.div.class(css.groupTitle).attr('role', 'presentation').attr('data-source', group.source)
                            .children(h.props.t(group.source as MenuKey)),
                        group.status === 'pending' && group.items.length === 0
                          ? h.div.attr('role', 'status').attr('aria-label', h.props.t('loading')).attr('data-source', group.source)
                            .children(
                              h.div.class(css.skeletonRow).children(h.span.class(css.skeletonBar).style({ width: '32%' })),
                              h.div.class(css.skeletonRow).children(h.span.class(css.skeletonBar).style({ width: '48%' })),
                            )
                          : group.items.flatMap((item, index) => {
                            const active = highlight !== null && highlight.source === group.source && highlight.index === index
                            return [
                              item.section !== undefined && item.section !== group.items[index - 1]?.section
                                ? h.div.class(css.sectionTitle).attr('role', 'presentation').children(item.section)
                                : null,
                              h.button.key(optionId(group.source, index)).attr('id', optionId(group.source, index))
                                .attr('type', 'button').attr('role', 'option')
                                .attr('aria-selected', active ? 'true' : 'false')
                                .class(css.item, active && css.active)
                                .on('pointerdown', () => { h.props.onPick(group.source, index); return undefined }, { preventDefault: 'always' })
                                .on('pointermove', () => { if (!active) h.props.onHover(group.source, index); return undefined })
                                .children(
                                  (() => {
                                    if (item.icon === undefined) return null
                                    if (typeof item.icon === 'string') {
                                      return h.span.class(css.itemIcon).attr('aria-hidden', 'true').children(
                                        ReferenceIconRegular(h, { props: { kind: item.icon, size: 14 } }),
                                      )
                                    }
                                    return h.span.class(css.itemIcon).attr('aria-hidden', 'true').children(
                                      item.icon(h, { props: { size: 14 } }),
                                    )
                                  })(),
                                  h.span.class(css.itemName).children(item.label ?? item.name),
                                  item.label !== undefined && item.label.toLowerCase() !== item.name.toLowerCase()
                                    ? h.span.class(css.itemAlias).children(item.name) : null,
                                  item.description !== undefined ? h.span.class(css.itemDescription).children(item.description) : null,
                                  item.drill === true
                                    ? h.span.class(css.trailing).children(
                                      h.span.class(css.drillHintText).attr('aria-hidden', 'true').children(h.props.t('drill.hint')),
                                      h.kbd.class(css.drillHint).attr('aria-hidden', 'true').children(h.props.t('drill.key')),
                                      h.span.attr('role', 'button').attr('aria-label', h.props.t('drill.aria')).class(css.drill)
                                        .on('pointerdown', () => { h.props.onPick(group.source, index, 'drill'); return undefined }, { preventDefault: 'always' })
                                        .children(IconChevronRightOutlineRegular(h, { props: { size: 12 } })),
                                    )
                                    : null,
                                ),
                            ]
                          }),
                      )
                    }),
                  ),
              ),
          ),
      ),
    )
  },
})
