/** Scoped DOM navigation for the native menu; rendering state stays in its component model. */
import { Mount } from '@effect/ui'
import { Dismissal } from '@effect/ui-kit'
import { Effect, Queue, Stream } from 'effect'
import type { MenuEntry, MenuProps } from './Menu.tsx'
import { componentProps } from './props.ts'
import { submenuNeedsPage } from './menu-submenu-position.ts'
import { createPointerGrace } from './pointer-grace.ts'
import { observeComposition } from './keyboard-composition.ts'
import { focusWithoutRing } from './focus.ts'
import { touchModality } from './input-modality.ts'
import { isBehindModal } from './useModalLayer.ts'

/** Where a keyboard walk starts: the focused row, the remembered one, or none while a query narrows the list. */
function walkStart(focusedIndex: number, filtering: boolean, remembered: number | null): number | null {
  if (focusedIndex >= 0) return focusedIndex
  return filtering ? null : remembered
}

/** The row a Home, End or arrow key walks to, wrapping around the list. */
function nextWalkIndex(key: string, from: number | null, length: number): number {
  if (key === 'Home') return 0
  if (key === 'End') return length - 1
  if (from === null) return key === 'ArrowDown' ? 0 : length - 1
  return (from + (key === 'ArrowDown' ? 1 : -1) + length) % length
}

/** The element a mouse event landed on, when it landed on one. */
function eventElement(event: MouseEvent): Element | null {
  if (event.target instanceof Element) return event.target
  return event.target instanceof Node ? event.target.parentElement : null
}

/**
 * Whether pointer hover may open a submenu for this pointer modality.
 * @param event - pointer event carrying `pointerType`.
 * @returns true for non-touch pointers on hover-capable devices.
 */
export function menuHoverAllowed(event: { pointerType: string }): boolean {
  return event.pointerType !== 'touch' && window.matchMedia('(any-hover: hover)').matches
}

/** State of the one menu entry whose submenu is expanded. */
export interface MenuExpanded {
  readonly id: string
  readonly trigger: HTMLButtonElement
  readonly activated: boolean
  readonly needsPage: boolean | null
}

/** Messages the menu component handles for selection, search, expansion, and layout. */
export type MenuMessage =
  | { readonly _tag: 'Close' }
  | { readonly _tag: 'Select'; readonly id: string }
  | { readonly _tag: 'Search'; readonly value: string }
  | { readonly _tag: 'Expand'; readonly expanded: MenuExpanded | null }
  | { readonly _tag: 'Layout'; readonly needsPage: boolean }

/** Mutable DOM handles and message sink the menu trackers write. */
export interface MenuDom {
  trigger: HTMLElement | null
  popup: HTMLElement | null
  child: HTMLElement | null
  original: HTMLElement | null
  send: ((message: MenuMessage) => void) | null
  /** Re-anchor after a trigger mounts or changes; set by the popup owner. */
  sync: (() => void) | null
}

/** Lifetime arguments shared by the menu and submenu trackers. */
export interface MenuLifetimeArgs {
  readonly props: MenuProps
  readonly dom: MenuDom
  readonly expanded: MenuExpanded | null
  readonly menuId: string
}

const buttons = (node: HTMLElement | null): HTMLButtonElement[] =>
  Array.from(node?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])

/**
 * Find the enabled menu entry whose submenu is expanded.
 * @param props - menu entries and footer entries.
 * @param expanded - currently expanded submenu state.
 * @returns the matching entry, or undefined when none carries a submenu.
 */
export const submenuEntry = (props: MenuProps, expanded: MenuExpanded | null): MenuEntry | undefined =>
  [...(props.items ?? []), ...(props.footer ?? [])].find(entry => !('type' in entry) && entry.id === expanded?.id && !entry.disabled && entry.submenu?.length)

/**
 * Whether the expanded submenu renders as its own page.
 * @param expanded - currently expanded submenu state.
 * @returns true when the submenu is activated and needs a page.
 */
export function submenuPage(expanded: MenuExpanded | null): boolean {
  return expanded?.activated === true && expanded.needsPage === true
}

/**
 * Whether the expanded submenu stays hidden pending its page decision.
 * @param expanded - currently expanded submenu state.
 * @returns true while no submenu is expanded, its page need is unknown, or it awaits activation.
 */
export function submenuHidden(expanded: MenuExpanded | null): boolean {
  return expanded === null || expanded.needsPage === null || (expanded.needsPage && !expanded.activated)
}

/** One stream owns listeners, anchor leases, grace timers, and the shared Escape layer. */
export const TrackMenu = Mount.makeStream('TrackMenu', {
  args: { value: componentProps<MenuLifetimeArgs>() },
}, (node: HTMLElement, initial, changes) => Stream.callback<MenuMessage>(queue => Effect.scoped(Effect.gen(function* () {
  let current = initial.value
  const dom = current.dom
  dom.popup = node
  dom.send = (message) => { Queue.offerUnsafe(queue, message) }
  let walkIndex: number | null = null
  let selectingWithTab = false
  let pendingFocus: HTMLButtonElement | 'child' | null = null
  let anchor: HTMLElement | null = null
  let previousAnchor = ''
  let previousPriority = ''
  let hadAnchor = false
  let previousControls: string | null = null
  let controlTarget: HTMLElement | null = null
  let dismissed = false
  let wasPositioned = false
  const openedByTouch = touchModality()
  const document = node.ownerDocument
  const window = document.defaultView
  if (window === null) throw new Error('menu requires a window')
  const anchorName = `--dsh-menu-trigger-${current.menuId}`
  const resolveAnchor = (): HTMLElement | null => current.props.anchor?.() ?? dom.trigger
  const contains = (target: Node | null): boolean => node.contains(target) || dom.child?.contains(target) === true
  const activeList = (): HTMLElement => submenuPage(current.expanded) || dom.child?.contains(document.activeElement) === true
    ? dom.child ?? node : node.querySelector<HTMLElement>('[data-menu-rows]') ?? node
  const refocus = (navigation = false): void => {
    const remembered = dom.original
    const target = current.props.returnFocus?.() ?? (remembered?.isConnected ? remembered : resolveAnchor())
    const usable = target?.isConnected && !(target instanceof HTMLButtonElement && target.disabled)
      ? target : resolveAnchor()?.querySelector<HTMLButtonElement>('button:not(:disabled)')
    if (usable == null) return
    if (navigation) usable.focus()
    else focusWithoutRing(usable)
  }
  const requestClose = (): void => { current.props.onClose?.(); dom.send?.({ _tag: 'Close' }) }
  const closeGrace = createPointerGrace(requestClose)
  const childGrace = createPointerGrace(() => { if (!submenuPage(current.expanded)) collapse(false) })
  const focusChild = (): void => {
    const first = dom.child?.querySelector<HTMLButtonElement>('button[role="menuitem"]:not(:disabled):not([data-menu-back])')
      ?? buttons(dom.child)[0]
    first?.focus()
  }
  const collapse = (restore: boolean): boolean => {
    if (current.expanded === null) return false
    childGrace.cancel()
    const trigger = current.expanded.trigger
    pendingFocus = restore || dom.child?.contains(document.activeElement) === true ? trigger : null
    dom.send?.({ _tag: 'Expand', expanded: null })
    return true
  }
  const openChild = (id: string, target: HTMLButtonElement, activated: boolean): void => {
    childGrace.cancel()
    if (pendingFocus === target) return
    const expanded = current.expanded
    if (expanded?.id === id && (!activated || expanded.activated)) return
    if (dom.child?.contains(document.activeElement) && expanded?.trigger !== target) {
      pendingFocus = target; target.focus(); pendingFocus = null
    }
    pendingFocus = activated ? 'child' : null
    dom.send?.({ _tag: 'Expand', expanded: { id, trigger: target, activated: activated || (expanded?.id === id && expanded.activated), needsPage: expanded?.id === id ? expanded.needsPage : null } })
  }
  const afterSelection = (): void => {
    const navigation = selectingWithTab
    queueMicrotask(() => {
      if (dom.popup?.isConnected && !dom.popup.hasAttribute('data-menu-exiting')) return
      const active = document.activeElement
      if (active === null || active === document.body || contains(active)) refocus(navigation)
    })
  }
  const releaseAnchor = (): void => {
    if (anchor !== null) {
      if (hadAnchor) anchor.style.setProperty('anchor-name', previousAnchor, previousPriority)
      else anchor.style.removeProperty('anchor-name')
    }
    if (controlTarget !== null) {
      if (previousControls === null) controlTarget.removeAttribute('aria-controls')
      else controlTarget.setAttribute('aria-controls', previousControls)
    }
    anchor = null; controlTarget = null
  }
  const sync = (): void => {
    const next = resolveAnchor()
    if (next !== anchor) {
      releaseAnchor()
      anchor = next
      if (anchor !== null) {
        previousAnchor = anchor.style.getPropertyValue('anchor-name')
        previousPriority = anchor.style.getPropertyPriority('anchor-name')
        hadAnchor = previousAnchor !== ''
        anchor.style.setProperty('anchor-name', [previousAnchor, anchorName].filter(Boolean).join(', '))
        controlTarget = current.props.contextual ? current.props.returnFocus?.() ?? anchor : null
        if (controlTarget !== null) {
          previousControls = controlTarget.getAttribute('aria-controls')
          controlTarget.setAttribute('aria-controls', [previousControls, current.menuId].filter(Boolean).join(' '))
        }
      }
    }
    const positioned = current.props.anchorPoint !== undefined || next !== null || current.props.portal !== true
    node.style.visibility = positioned ? '' : 'hidden'
    if (!positioned) return
    if (!wasPositioned && current.props.exiting === undefined) {
      wasPositioned = true
      const search = node.querySelector<HTMLInputElement>('[role="searchbox"]')
      if (search !== null && !(current.props.search?.skipAutoFocusOnTouch && openedByTouch)
        && !isBehindModal(dom.original ?? next)) search.focus({ preventScroll: true })
      else if (current.props.autoFocus && search === null && !contains(document.activeElement)) {
        const first = buttons(node)[0]
        walkIndex = first ? 0 : null
        if (first) focusWithoutRing(first)
      }
    }
    const watched = current.props.returnFocus?.() ?? next
    if (!dismissed && watched !== null && (!watched.isConnected || watched.closest('[inert],[hidden]') !== null)) {
      dismissed = true; requestClose()
    }
    if (current.expanded !== null && submenuEntry(current.props, current.expanded) === undefined) collapse(true)
    if (pendingFocus instanceof HTMLButtonElement && current.expanded === null) {
      const target = pendingFocus.isConnected && !pendingFocus.disabled ? pendingFocus : buttons(node)[0]
      pendingFocus = target ?? null
      if (target) target.focus(); else refocus()
      pendingFocus = null
    }
    if (!submenuHidden(current.expanded) && (pendingFocus === 'child' || (submenuPage(current.expanded) && node.contains(document.activeElement))
      || (!submenuPage(current.expanded) && document.activeElement?.hasAttribute('data-menu-back')))) {
      focusChild(); pendingFocus = null
    }
    if (current.props.exiting === 'dismiss' && contains(document.activeElement)) refocus()
  }
  dom.sync = sync
  sync()
  const active = document.activeElement
  dom.original = active instanceof HTMLElement && active !== document.body
    && (current.props.anchor !== undefined || current.props.anchorPoint !== undefined || resolveAnchor()?.contains(active)) ? active : null
  const composition = observeComposition(document)
  const onPointer = (event: PointerEvent): void => {
    if (current.props.exiting !== undefined || !(event.target instanceof Node) || (current.props.contextual && event.button === 2)) return
    if (contains(event.target) || resolveAnchor()?.contains(event.target) || current.props.isExternalTrigger?.(event.target)) return
    requestClose()
  }
  const onOtherTrigger = (event: MouseEvent): void => {
    const trigger = event.target instanceof Element ? event.target.closest('[aria-haspopup]') : null
    if (current.props.exiting !== undefined || trigger === null || contains(trigger)
      || resolveAnchor()?.contains(trigger) || current.props.isExternalTrigger?.(trigger)) return
    requestClose()
  }
  const onKey = (event: KeyboardEvent): void => {
    if (current.props.exiting !== undefined || composition.guards(event)
      || isBehindModal(dom.original ?? resolveAnchor()) || event.defaultPrevented
      || event.ctrlKey || event.altKey || event.metaKey) return
    const focused = document.activeElement
    const search = node.querySelector<HTMLInputElement>('[role="searchbox"]')
    const inSearch = focused !== null && focused === search
    const onClear = !inSearch && focused instanceof Element && focused.closest('[data-menu-search]') !== null
    const inside = contains(focused)
    const anchored = inside || focused === current.props.returnFocus?.()
      || resolveAnchor()?.contains(focused) === true || (search !== null && focused === dom.original)
    if (inSearch && event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      if (!event.repeat) buttons(node.querySelector('[data-menu-viewport]')).find(button => button.getAttribute('role') === 'menuitem' && button.getAttribute('aria-disabled') !== 'true')?.click()
      return
    }
    if (event.key === 'ArrowLeft' && anchored && !submenuHidden(current.expanded) && collapse(true)) { event.preventDefault(); return }
    if (event.key === 'ArrowRight' && inside && focused instanceof HTMLButtonElement && focused.getAttribute('aria-haspopup') === 'menu') { event.preventDefault(); focused.click(); return }
    if (event.key === 'Tab' && anchored) {
      if ((!event.shiftKey && inSearch && current.props.search?.clearLabel !== undefined) || (event.shiftKey && onClear)) return
      if (event.shiftKey) { event.preventDefault(); requestClose(); refocus(true); return }
      if (inside && !inSearch && !onClear) {
        if (focused instanceof HTMLElement && focused.getAttribute('role') === 'menuitem') {
          event.preventDefault()
          if (focused.getAttribute('aria-disabled') === 'true') { requestClose(); refocus(true); return }
          selectingWithTab = true
          try { focused.click() } finally { selectingWithTab = false }
        }
        return
      }
      const first = buttons(activeList())[0]
      if (first) { event.preventDefault(); first.focus(); walkIndex = 0 }
      else if (inSearch || onClear) { event.preventDefault(); search?.focus() }
      return
    }
    if (!anchored || !['ArrowDown','ArrowUp','Home','End'].includes(event.key) || (inSearch && ['Home','End'].includes(event.key))) return
    const rows = buttons(activeList())
    if (rows.length === 0) return
    const index = rows.indexOf(focused as HTMLButtonElement)
    const from = walkStart(index, inSearch || onClear, walkIndex)
    const next = nextWalkIndex(event.key, from, rows.length)
    event.preventDefault(); walkIndex = next; rows[next]?.focus()
  }
  const onEscape = (): void => {
    if (current.props.exiting !== undefined) return
    if (!submenuHidden(current.expanded) && collapse(true)) return
    const focused = document.activeElement
    const anchored = contains(focused) || resolveAnchor()?.contains(focused) || focused === current.props.returnFocus?.()
    requestClose()
    if (anchored || current.props.autoFocus) refocus()
  }
  const onBlur = (): void => { if (document.activeElement instanceof HTMLIFrameElement) requestClose() }
  const onClick = (event: MouseEvent): void => {
    const target = eventElement(event)
    const row = target?.closest<HTMLButtonElement>('button[role="menuitem"]')
    if (!row || row.getAttribute('aria-disabled') === 'true' || row.disabled || current.props.exiting !== undefined) return
    event.stopPropagation()
    if (row.hasAttribute('data-menu-back')) { collapse(true); return }
    const id = row.dataset.menuItemId
    if (id === undefined) { afterSelection(); return }
    const entry = [...(current.props.items ?? []), ...(current.props.footer ?? [])].find(item => item.id === id)
    if (row.getAttribute('aria-haspopup') === 'menu') { openChild(id, row, true); return }
    if (entry && 'type' in entry) return
    current.props.onSelect?.(id); dom.send?.({ _tag: 'Select', id }); afterSelection()
  }
  const onRow = (event: Event): void => {
    const target = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('button[role="menuitem"]') : null
    if (!target || !node.contains(target)) return
    if (event instanceof PointerEvent && !menuHoverAllowed(event)) return
    if (target.getAttribute('aria-haspopup') === 'menu' && !target.disabled && target.getAttribute('aria-disabled') !== 'true') {
      const id = target.dataset.menuItemId
      if (id) openChild(id, target, false)
    } else collapse(false)
  }
  const enter = (): void => { closeGrace.cancel(); childGrace.cancel() }
  const leave = (event: PointerEvent): void => {
    if (!menuHoverAllowed(event)) return
    if (event.relatedTarget instanceof Node && (contains(event.relatedTarget) || resolveAnchor()?.contains(event.relatedTarget))) return
    if (current.props.closeOnPointerLeave) closeGrace.arm()
    if (!submenuPage(current.expanded)) childGrace.arm()
  }
  const context = (event: MouseEvent): void => {
    if (current.props.contextual) { event.preventDefault(); event.stopPropagation(); requestClose() }
  }
  const observer = new MutationObserver(sync)
  observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['inert','hidden'] })
  document.addEventListener('pointerdown', onPointer)
  document.addEventListener('click', onOtherTrigger, true)
  document.addEventListener('keydown', onKey)
  document.addEventListener('click', onClick)
  document.addEventListener('pointerover', onRow)
  document.addEventListener('focusin', onRow)
  window.addEventListener('blur', onBlur)
  node.addEventListener('pointerenter', enter); node.addEventListener('pointerleave', leave); node.addEventListener('contextmenu', context)
  const attachTrigger = resolveAnchor()
  attachTrigger?.addEventListener('pointerenter', enter); attachTrigger?.addEventListener('pointerleave', leave)
  const frame = window.requestAnimationFrame(sync)
  sync()
  yield* Effect.addFinalizer(() => Effect.sync(() => {
    observer.disconnect(); composition.dispose(); closeGrace.cancel()
    childGrace.cancel(); releaseAnchor(); window.cancelAnimationFrame(frame)
    document.removeEventListener('pointerdown', onPointer); document.removeEventListener('click', onOtherTrigger, true)
    document.removeEventListener('keydown', onKey); document.removeEventListener('click', onClick)
    document.removeEventListener('pointerover', onRow); document.removeEventListener('focusin', onRow); window.removeEventListener('blur', onBlur)
    node.removeEventListener('pointerenter', enter); node.removeEventListener('pointerleave', leave); node.removeEventListener('contextmenu', context)
    attachTrigger?.removeEventListener('pointerenter', enter); attachTrigger?.removeEventListener('pointerleave', leave)
    if (dom.sync === sync) dom.sync = null
    dom.popup = null; dom.send = null
  }))
  yield* Effect.forkScoped(Stream.runForEach(changes, ({ value }) => Effect.sync(() => { current = value; sync() })))
  yield* Effect.forkScoped(Stream.runForEach(Dismissal.trackDismissal(node, { reasons: ['escape-key'] }), () => Effect.sync(onEscape)))
  yield* Effect.never
}))))

/** Submenu tracker that measures panel layout and reports when it needs a page. */
export const TrackSubmenu = Mount.makeStream('TrackSubmenu', {
  args: { value: componentProps<MenuLifetimeArgs>() },
}, (panel: HTMLElement, initial, changes) => Stream.callback<MenuMessage>(queue => Effect.scoped(Effect.gen(function* () {
  let current = initial.value
  current.dom.child = panel
  const measure = (): void => {
    const parent = current.dom.popup
    const expanded = current.expanded
    if (!parent || !expanded) return
    const old = panel.getAttribute('data-submenu-layout')
    panel.removeAttribute('data-submenu-layout')
    const width = panel.offsetWidth
    panel.style.setProperty('--dsh-submenu-height', `${panel.offsetHeight}px`)
    if (old) panel.setAttribute('data-submenu-layout', old)
    panel.style.setProperty('--dsh-submenu-row-offset', `${expanded.trigger.getBoundingClientRect().top - parent.getBoundingClientRect().top}px`)
    const needsPage = submenuNeedsPage(parent.getBoundingClientRect(), width, document.documentElement.clientWidth || window.innerWidth)
    if (needsPage !== expanded.needsPage) Queue.offerUnsafe(queue, { _tag: 'Layout', needsPage })
  }
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
  for (const element of [panel, current.dom.popup, current.expanded?.trigger]) if (element) observer?.observe(element)
  window.addEventListener('resize', measure)
  current.dom.popup?.addEventListener('scroll', measure, true)
  measure()
  yield* Effect.addFinalizer(() => Effect.sync(() => {
    observer?.disconnect(); window.removeEventListener('resize', measure)
    current.dom.popup?.removeEventListener('scroll', measure, true); current.dom.child = null
  }))
  yield* Stream.runForEach(changes, ({ value }) => Effect.sync(() => { current = value; measure() }))
}))))
