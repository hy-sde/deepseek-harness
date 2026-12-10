// @vitest-environment jsdom
/**
 * The overview timeline on the native renderer. Its track element takes one
 * mount, which both publishes the host node for hit testing and listens for
 * wheel zoom; a second mount on the same element is rejected before the
 * timeline appears.
 */
import { afterEach, expect, it, vi } from 'vitest'
import { mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import type { TrajectoryTurnModel } from '../src/client/layout.ts'
import { TrajectoryTimeline } from '../src/client/TrajectoryTimeline.ts'
import { t } from './locale.client.ts'

const TRACK_WIDTH = 100
const TRACK_RECT = {
  x: 0, y: 0, left: 0, top: 0, right: TRACK_WIDTH, bottom: 40, width: TRACK_WIDTH, height: 40,
  toJSON: () => ({}),
} as DOMRect

const turns = [{
  turn: 1,
  groups: [{
    title: 'Step 1',
    cells: Array.from({ length: 10 }, (_, index) => ({ index, kind: 'message' as const, text: `record ${index}`, timeSeconds: 1 })),
  }],
}] satisfies readonly TrajectoryTurnModel[]

afterEach(() => {
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

/** Mount the overview timeline and return its track element, measured as {@link TRACK_RECT}. */
async function mountTimeline() {
  const view = await mountComponent(TrajectoryTimeline as never, { t, turns, mode: 'sequence', range: null } as never)
  const track = view.container.querySelector<HTMLElement>(`[aria-label="${t('timeline.overviewAria')}"]`)
  if (track === null) throw new Error('the timeline rendered no track element')
  vi.spyOn(track, 'getBoundingClientRect').mockReturnValue(TRACK_RECT)
  return { view, track }
}

it('renders the overview track and binds it as the hit-testing node', async () => {
  const { view, track } = await mountTimeline()

  expect(view.container.querySelectorAll('[data-timeline-span]')).toHaveLength(10)
  expect((view.model() as { track: { element: HTMLElement | null } }).track.element).toBe(track)
})

it('zooms the viewport from a wheel over the track without scrolling the page', async () => {
  const { view, track } = await mountTimeline()

  const scrolled = track.dispatchEvent(new WheelEvent('wheel', { clientX: 50, deltaY: -100, bubbles: true, cancelable: true }))
  await settle()

  expect(scrolled).toBe(false)
  const viewport = (view.model() as { viewport: { start: number; end: number } | null }).viewport
  expect(viewport?.start).toBeCloseTo(0.6965, 3)
  expect(viewport?.end).toBeCloseTo(9.3035, 3)
  const lanes = view.container.querySelector<HTMLElement>('[data-timeline-domain]')
  expect(Number.parseFloat(lanes?.style.getPropertyValue('--trajectory-domain-width') ?? '0')).toBeCloseTo(116.183, 2)
})
