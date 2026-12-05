/** Scoped capped process-group scrolling, independent of the outer transcript. */
import { scrollMetrics, ScrollFollow } from './use-scroll-follow.ts'

export interface ScrollEdges { readonly canScrollUp: boolean; readonly canScrollDown: boolean }
const AT_REST: ScrollEdges = { canScrollUp: false, canScrollDown: false }
const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '])

export class ProcessScroll {
  private body: HTMLDivElement | null = null
  private content: HTMLDivElement | null = null
  private mounted = false
  private open = false
  private grouped = true
  private observer: ResizeObserver | null = null
  private unbind: (() => void) | null = null
  private initialPosition: 'top' | 'bottom' | null = null
  private edges: ScrollEdges = AT_REST
  private readonly follow = new ScrollFollow(false, 1)

  constructor(private readonly onEdges: (edges: ScrollEdges) => void) {}
  get snapshot(): ScrollEdges { return this.edges }
  readonly bodyRef = (element: HTMLDivElement | null): void => {
    if (this.body === element) return
    this.disconnect()
    this.body = element
    this.connect()
  }
  readonly contentRef = (element: HTMLDivElement | null): void => {
    if (this.content === element) return
    this.disconnect()
    this.content = element
    this.connect()
  }
  readonly initialize = (position: 'top' | 'bottom'): void => { this.initialPosition = position }

  mount(): () => void {
    this.mounted = true
    this.connect()
    return () => { this.dispose() }
  }

  commit(open: boolean, grouped: boolean): void {
    if (this.open === open && this.grouped === grouped) return
    this.interrupt()
    this.follow.reset()
    if (!grouped || !open) this.initialPosition = null
    const changed = this.open !== open
    this.open = open
    this.grouped = grouped
    if (changed) { this.disconnect(); this.connect() }
  }

  dispose(): void {
    this.mounted = false
    this.disconnect()
    this.interrupt()
    this.follow.reset()
  }

  private connect(): void {
    const body = this.body
    if (!this.mounted || !this.open || body === null) return
    this.unbind = this.follow.bind(body)
    body.addEventListener('scroll', this.onScroll)
    body.addEventListener('scrollend', this.onScrollEnd)
    body.addEventListener('wheel', this.interrupt, { passive: true })
    body.addEventListener('touchstart', this.interrupt, { passive: true })
    body.addEventListener('pointerdown', this.interrupt, { passive: true })
    body.addEventListener('keydown', this.onKeyDown)
    if (typeof ResizeObserver !== 'undefined') {
      this.observer = new ResizeObserver(() => { this.sync('resize') })
      this.observer.observe(body)
      if (this.content !== null) this.observer.observe(this.content)
    }
  }

  private disconnect(): void {
    this.unbind?.()
    this.unbind = null
    this.observer?.disconnect()
    this.observer = null
    this.body?.removeEventListener('scroll', this.onScroll)
    this.body?.removeEventListener('scrollend', this.onScrollEnd)
    this.body?.removeEventListener('wheel', this.interrupt)
    this.body?.removeEventListener('touchstart', this.interrupt)
    this.body?.removeEventListener('pointerdown', this.interrupt)
    this.body?.removeEventListener('keydown', this.onKeyDown)
  }

  private readonly onScroll = (): void => { this.sync('scroll') }
  private readonly onScrollEnd = (event: Event): void => { if (event.target === this.body) this.sync('scrollend') }
  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (!event.defaultPrevented && SCROLL_KEYS.has(event.key)) this.interrupt()
  }
  private readonly interrupt = (): void => {
    if (this.body !== null && this.follow.animating) this.follow.interrupt(this.body, scrollMetrics(this.body))
  }

  private sync(cause: 'resize' | 'scroll' | 'scrollend'): void {
    const body = this.body
    let next = AT_REST
    if (body !== null && body.closest('[hidden], [data-group-expanded-mode]') === null) {
      let metrics = scrollMetrics(body)
      const initial = cause === 'resize' ? this.initialPosition : null
      if (initial !== null) {
        metrics = this.follow.jump(body, metrics, initial === 'bottom' ? metrics.floor : 0)
        if (initial === 'top') this.follow.setFollowing(false)
        this.initialPosition = null
      } else {
        const wasAnimating = this.follow.animating
        if (cause === 'scrollend') this.follow.settle(metrics)
        else this.follow.sample(metrics)
        if (this.follow.active && (cause === 'resize' || (cause === 'scrollend' && wasAnimating))) {
          metrics = this.follow.toBottom(body, metrics, 'smooth')
        }
      }
      next = { canScrollUp: metrics.top > 1, canScrollDown: metrics.top < metrics.floor - 1 }
    } else this.follow.reset()
    if (this.edges.canScrollUp === next.canScrollUp && this.edges.canScrollDown === next.canScrollDown) return
    this.edges = next
    this.onEdges(next)
  }
}
