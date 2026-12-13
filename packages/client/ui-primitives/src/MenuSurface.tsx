/** Shared native menu material and scoped macOS window backing. */
import { Component, Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import { componentProps } from './props.ts'
import css from './MenuSurface.module.css'

export const MENU_TRANSITION_MS = Object.freeze({ enter: 40, dismiss: 80, replace: 10, prepare: 20 })
export interface MenuSurfaceProps {
  readonly compact?: boolean | undefined
  readonly phase?: 'enter' | 'dismiss' | 'replace' | undefined
  readonly className?: string | undefined
  readonly id?: string | undefined
  readonly role?: string | undefined
  readonly style?: Readonly<Record<string, string | number | undefined>> | undefined
}

let materialSeq = 0

/** The backing follows the actual surface, never a separately measured rectangle. */
export const MenuMaterial = Mount.make('MenuMaterial', {
  args: { compact: Schema.Boolean, phase: Schema.optional(Schema.String) },
}, (node: HTMLElement, initial, changes) => Effect.scoped(Effect.gen(function* () {
  const backing = node.ownerDocument.createElement('div')
  materialSeq += 1
  const name = `--dsh-menu-${node.id || `material-${materialSeq}`}`
  const paint = (args: typeof initial): void => {
    backing.className = [css.backing, args.compact ? css.compact : ''].join(' ')
    if (args.phase === undefined) backing.removeAttribute('data-menu-phase')
    else backing.setAttribute('data-menu-phase', args.phase)
    backing.style.visibility = node.style.visibility
  }
  for (const target of [node, backing]) {
    target.style.setProperty('--dsh-menu-anchor', name)
    target.style.setProperty('--dsh-menu-enter', `${MENU_TRANSITION_MS.enter}ms`)
    target.style.setProperty('--dsh-menu-dismiss', `${MENU_TRANSITION_MS.dismiss}ms`)
    target.style.setProperty('--dsh-menu-replace', `${MENU_TRANSITION_MS.replace}ms`)
  }
  backing.setAttribute('aria-hidden', 'true')
  backing.setAttribute('data-menu-backing', '')
  paint(initial)
  node.ownerDocument.body.appendChild(backing)
  const observer = new MutationObserver(() => { backing.style.visibility = node.style.visibility })
  observer.observe(node, { attributes: true, attributeFilter: ['style'] })
  yield* Effect.addFinalizer(() => Effect.sync(() => { observer.disconnect(); backing.remove() }))
  yield* Stream.runForEach(changes, args => Effect.sync(() =>{  paint(args) }))
  return Component.noop
})))

/** Normal fixed composition uses the content slot; builders may use menuSurface directly. */
export const MenuSurface = Html.component({
  name: 'MenuSurface', props: componentProps<MenuSurfaceProps>(), model: Schema.Struct({}),
  message: Schema.Never, slots: ['content'],
}).make({
  init: () => ({}), update: $ => $.model,
  view: h => menuSurface(h, h.props).children(h.slots.content),
})

export function menuSurface<Msg>(h: Html.H<Msg>, props: MenuSurfaceProps) {
  return h.div.class(css.surface, props.compact === true && css.compact, props.className ?? false)
    .attr('id', props.id).attr('role', props.role as Html.AriaRole | undefined)
    .attr('data-menu-material', 'translucent').attr('data-menu-phase', props.phase)
    .style((props.style ?? {}) as Html.Style)
    .onMount(MenuMaterial({ compact: props.compact === true, phase: props.phase }))
    .children(h.div.attr('aria-hidden', 'true').class(css.material))
}
