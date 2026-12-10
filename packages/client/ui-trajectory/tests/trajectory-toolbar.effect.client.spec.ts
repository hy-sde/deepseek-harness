// @vitest-environment jsdom
import { Effect, Exit, Schema, Scope } from 'effect'
import { afterEach, describe, expect, it } from 'vitest'
import { BrowserHost } from '@effect/ui/html'
import { TrajectoryToolbar, TrajectoryToolbarEvents } from '../src/client/TrajectoryToolbar.ts'
import type { NS } from '../src/client/locales.ts'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'

const labels = {
  'toolbar.aria': 'Timeline controls',
  'toolbar.useActualDuration': 'Use actual duration',
  'toolbar.useEqualWidth': 'Use equal widths',
  'toolbar.duration': 'Duration',
  'toolbar.actualTime': 'Actual time',
  'toolbar.expandTurns': 'Expand turns',
  'toolbar.collapseTurns': 'Collapse turns',
  'toolbar.turns': 'Turns',
  'toolbar.expandCalls': 'Expand calls',
  'toolbar.collapseCalls': 'Collapse calls',
  'toolbar.calls': 'Calls',
  'toolbar.expandSubCalls': 'Expand subcalls',
  'toolbar.collapseSubCalls': 'Collapse subcalls',
  'toolbar.subCalls': 'Subcalls',
  'toolbar.search': 'Search ledger',
  'toolbar.searchPlaceholder': 'Search the ledger',
} as const

const t = (key: keyof typeof labels) => labels[key]

type ToolbarEvent = Schema.Schema.Type<typeof TrajectoryToolbarEvents>

interface Harness {
  root: HTMLElement
  /** The interactions the toolbar reported to its owner, in emission order. */
  emitted: ToolbarEvent[]
}

async function mountToolbar(overrides: Partial<Record<string, unknown>> = {}): Promise<Harness> {
  const container = document.createElement('div')
  document.body.append(container)
  const scope = Scope.makeUnsafe()
  scopes.push(scope)
  const emitted: ToolbarEvent[] = []
  const props = {
    actualDuration: false,
    actualTime: false,
    allTurnsCollapsed: false,
    allAssistantsCollapsed: false,
    allSubCallsCollapsed: false,
    searchQuery: '',
    t: t as TranslateNS<typeof NS>,
    ...overrides,
  }
  Effect.runFork(
    Effect.provideService(
      Effect.gen(function* () {
        yield* BrowserHost.mountEffect(TrajectoryToolbar, props, container, {
          head: false,
          key: `test-toolbar-${scopes.length}`,
          onEmit: (event) => { emitted.push(event) },
        })
        yield* Effect.never
      }),
      Scope.Scope,
      scope,
    ),
  )
  await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 80))
  const root = container.firstElementChild as HTMLElement
  expect(root).not.toBeNull()
  return { root, emitted }
}

const scopes: Array<Scope.Closeable> = []

afterEach(() => {
  for (const scope of scopes.splice(0)) {
    Effect.runSync(Scope.close(scope, Exit.void))
  }
  document.body.innerHTML = ''
})

describe('TrajectoryToolbar', () => {
  it('renders the toolbar role, labels, and fold buttons', async () => {
    const { root } = await mountToolbar()
    expect(root.getAttribute('role')).toBe('toolbar')
    expect(root.getAttribute('aria-label')).toBe(labels['toolbar.aria'])
    const buttons = [...root.querySelectorAll('button')] as HTMLButtonElement[]
    // [duration toggle, hidden actual-time switch, turns fold, calls fold, subcalls fold]
    expect(buttons).toHaveLength(5)
    const toggle = buttons[0]!
    expect(toggle.getAttribute('aria-label')).toBe(labels['toolbar.useActualDuration'])
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
    expect(toggle.getAttribute('title')).toBe(labels['toolbar.useActualDuration'])
    expect(toggle.textContent).toContain(labels['toolbar.duration'])
    const switchButton = buttons[1]!
    expect(switchButton.getAttribute('role')).toBe('switch')
    expect(switchButton.getAttribute('aria-checked')).toBe('false')
    expect(switchButton.hasAttribute('hidden')).toBe(true)
    const actionLabels = buttons.slice(2).map(button => button.getAttribute('aria-label'))
    expect(actionLabels).toEqual([
      labels['toolbar.collapseTurns'],
      labels['toolbar.collapseCalls'],
      labels['toolbar.collapseSubCalls'],
    ])
    for (const button of buttons.slice(2)) {
      expect(button.getAttribute('aria-pressed')).toBe('false')
    }
  })

  it('clicks emit the declared interactions', async () => {
    const { root, emitted } = await mountToolbar()
    const buttons = [...root.querySelectorAll('button')] as HTMLButtonElement[]
    buttons[0]!.click()
    buttons[2]!.click()
    buttons[3]!.click()
    buttons[4]!.click()
    expect(emitted).toEqual([
      { _tag: 'ActualDuration', value: true },
      { _tag: 'ToggleTurns' },
      { _tag: 'ToggleAssistants' },
      { _tag: 'ToggleSubCalls' },
    ])
  })

  it('reflects collapsed and actual-duration state', async () => {
    const { root } = await mountToolbar({ actualDuration: true, allTurnsCollapsed: true })
    const buttons = [...root.querySelectorAll('button')] as HTMLButtonElement[]
    const toggle = buttons[0]!
    expect(toggle.getAttribute('aria-pressed')).toBe('true')
    expect(toggle.getAttribute('title')).toBe(labels['toolbar.useEqualWidth'])
    expect(buttons[2]!.getAttribute('aria-label')).toBe(labels['toolbar.expandTurns'])
    expect(buttons[2]!.getAttribute('aria-pressed')).toBe('true')
    expect(buttons[3]!.getAttribute('aria-label')).toBe(labels['toolbar.collapseCalls'])
  })

  it('search input renders the query and reports input values', async () => {
    const { root, emitted } = await mountToolbar({ searchQuery: 'deploy' })
    const input = root.querySelector('input') as HTMLInputElement
    expect(input.getAttribute('type')).toBe('search')
    expect(input.getAttribute('aria-label')).toBe(labels['toolbar.search'])
    expect(input.getAttribute('placeholder')).toBe(labels['toolbar.searchPlaceholder'])
    expect(input.value).toBe('deploy')
    input.value = 'plan'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    expect(emitted).toEqual([{ _tag: 'Search', query: 'plan' }])
  })
})
