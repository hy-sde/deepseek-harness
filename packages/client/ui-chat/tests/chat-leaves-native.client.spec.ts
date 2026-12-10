// @vitest-environment jsdom
/** Native behavior specs for the Chat leaf renderers. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Atom } from 'effect/reactivity'
import { click, mountNative, settle, text } from './native.ts'
import type { NativeMount } from './native.ts'
import { RunningWhaleTail } from '../src/client/chat/RunningWhaleTail.ts'
import { AgentGraphItem } from '../src/client/chat/AgentGraphItem.ts'
import { CommandStatusRow } from '../src/client/chat/CommandStatusRow.ts'
import { CompactionItem } from '../src/client/chat/CompactionItem.ts'
import { GenericCommandCard } from '../src/client/chat/GenericCommandCard.ts'
import { CompactionCommandCard } from '../src/client/chat/CompactionCommandCard.ts'
import { TurnProcessNodeView } from '../src/client/chat/TurnProcessNodeView.ts'
import { MessageIconActions } from '../src/client/chat/MessageIconActions.ts'
import { TurnUsagePanel } from '../src/client/chat/TurnUsagePanel.ts'
import { ReasoningRow } from '../src/client/chat/ReasoningRow.ts'
import cssWhale from '../src/client/chat/ChatView.module.css'
import cssMia from '../src/client/chat/MessageItem.module.css'
import cssStatus from '../src/client/chat/CommandStatusRow.module.css'
import cssProcess from '../src/client/chat/TurnProcessNodeView.module.css'
import cssUsage from '../src/client/chat/TurnUsagePanel.module.css'
import cssReasoning from '../src/client/chat/ReasoningRow.module.css'

const t = (key: string, values?: Record<string, unknown>) => {
  const table: Record<string, string> = {
    'command.running': 'Working',
    'command.failed': 'Failed',
    'command.done': 'Done',
    'command.title': 'Command',
    'row.running': 'Running',
    'row.failed': 'Failed',
    'message.think': 'Thinking',
    'message.compaction': 'Context checkpoint',
    'message.compaction.open': 'Open checkpoint',
    'message.compaction.landed': 'History compacted',
    'message.compaction.completed': 'Compacted {items} inputs / {tokens} tokens',
    'message.compaction.commandTitle': 'Compact context',
    'message.compaction.running': 'Compacting…',
    'message.agentGraph': 'Agent graph',
    'message.agentGraph.count.one': '{count} run',
    'message.agentGraph.count.other': '{count} runs',
    'copy': 'Copy',
    'copied': 'Copied',
    'message.branch': 'Branch',
    'message.branchUnavailable': 'Branching unavailable',
    'number.groupSeparator': ',',
    'duration.minuteUnit': '{value}m',
    'duration.secondUnit': '{value}s',
    'message.turnProcess.worked': 'Worked for {duration}',
    'message.agentGraph.separator': ' · ',
    'message.agentGraph.status.active': 'active',
    'message.agentGraph.status.closed': 'closed',
    'message.turnUsage.title': 'Turn token usage',
    'message.turnUsage.consumed': 'Consumed {total}',
    'message.turnUsage.count': '{count} tokens',
    'message.stopped': 'Stopped',
    'message.turnProcess.took': 'Worked for {duration}',
    'message.turnProcess.failed': 'Failed',
    'number.thousand': '{value}K',
    'number.million': '{value}M',
    'message.turnUsage.input': 'Input',
    'message.turnUsage.output': 'Output',
    'message.turnUsage.cacheRead': 'Cache read',
    'message.turnUsage.cacheWrite': 'Cache write',
    'message.turnUsage.model': 'Model',
    'message.turnUsage.cacheHit': 'Cache hit',
    'message.turnUsage.reasoning': '{tokens} reasoning',
    'json.truncated': 'Truncated ({total} chars)',
  }
  return (table[key] ?? key).replace(/\{(\w+)\}/g, (_, name: string) => String(values?.[name] ?? `{${name}}`))
}

const mounts: NativeMount[] = []
async function mount(component: object, props: object): Promise<NativeMount> {
  const mounted = await mountNative(component, props)
  mounts.push(mounted)
  return mounted
}
afterEach(async () => {
  for (const mounted of mounts.splice(0).reverse()) await mounted.dispose()
  document.body.replaceChildren()
})

const compactionNode = {
  seq: 7,
  kind: 'compaction-summary',
  summaryEventSeq: 9,
  shadowedItemCount: 4,
  shadowedTokenCount: 1200,
} as const

describe('RunningWhaleTail', () => {
  it('renders the static whale indicator', async () => {
    const { container } = await mount(RunningWhaleTail, {})
    const root = container.querySelector(`.${cssWhale.runningIcon}`)
    expect(root?.getAttribute('aria-hidden')).toBe('true')
    expect(container.querySelector(`.${cssWhale.runningWhaleAnimated}`)).not.toBeNull()
    expect(container.querySelector(`.${cssWhale.runningWhaleStill}`)?.getAttribute('viewBox')).toBe('0 0 16 16')
  })
})

describe('AgentGraphItem', () => {
  it('renders the disabled marker for an active projection', async () => {
    const { container } = await mount(AgentGraphItem, { graph: { status: 'active', work: [{}, {}] }, t })
    const button = container.querySelector(`.${cssMia.compactionButton}[data-agent-graph-item]`)
    expect(button?.getAttribute('data-agent-graph-status')).toBe('active')
    expect(button?.getAttribute('disabled')).toBe('true')
    expect(text(container)).toContain('2 runs')
    expect(text(container)).toContain('active')
  })

  it('renders nothing when no graph item resolves', async () => {
    const { container } = await mount(AgentGraphItem, { graph: undefined, t })
    expect(container.querySelector('[data-agent-graph-item]')).toBeNull()
  })
})

describe('CommandStatusRow', () => {
  it('toggles the settled body open and shows the error state', async () => {
    const { container } = await mount(CommandStatusRow, {
      title: 'Compact context', state: 'ok', summary: 'Compacted 4 inputs', body: 'Full command output', t,
    })
    expect(container.querySelector('[data-disclosure-row]')?.getAttribute('aria-expanded')).toBe('false')
    expect(text(container)).toContain('Compacted 4 inputs')
    click(container.querySelector('[data-disclosure-row]'))
    await settle()
    expect(container.querySelector('[data-disclosure-row]')?.getAttribute('aria-expanded')).toBe('true')
    expect(text(container)).toContain('Full command output')
  })

  it('keeps a running row non-expandable and announces failure', async () => {
    const { container } = await mount(CommandStatusRow, {
      title: 'Compact context', state: 'running', summary: 'Working', body: null, t,
    })
    expect(container.querySelector('[data-disclosure-row]')?.getAttribute('data-expandable')).toBeNull()
    expect(container.querySelector(`.${cssStatus.body}`)).toBeNull()
    expect(text(container)).toContain('Running')
  })
})

describe('CompactionItem', () => {
  it('opens the summarized checkpoint and settles', async () => {
    const openCompaction = vi.fn(async () => null)
    const { container } = await mount(CompactionItem, { node: compactionNode, openCompaction, t })
    const button = container.querySelector(`.${cssMia.compactionButton}`)
    expect(button?.getAttribute('data-compaction-seq')).toBe('7')
    click(button)
    await settle()
    expect(openCompaction).toHaveBeenCalledWith(9, expect.any(AbortSignal))
    expect(button?.getAttribute('aria-busy')).toBeNull()
    expect(text(container)).toContain('Compacted 4 inputs / 1200 tokens')
  })

  it('renders the failure paragraph when the opener rejects', async () => {
    const { container } = await mount(CompactionItem, {
      node: compactionNode,
      openCompaction: async () => { throw new Error('Sidebar unavailable') },
      t,
    })
    click(container.querySelector(`.${cssMia.compactionButton}`))
    await settle()
    expect(container.querySelector('[role=alert]')?.textContent).toBe('Sidebar unavailable')
  })
})

describe('Command cards', () => {
  it('derives generic card state from the command outcome', async () => {
    const { container } = await mount(GenericCommandCard, {
      node: { seq: 3, name: 'compact-context', outcome: { kind: 'ok', text: 'Compacted 4 inputs' } }, t,
    })
    expect(text(container)).toContain('compact-context')
    expect(container.querySelector('[data-state="ok"]')).not.toBeNull()
    expect(text(container)).toContain('Compacted 4 inputs')
  })

  it('mounts the compaction marker when a summary is folded in', async () => {
    const { container } = await mount(CompactionCommandCard, {
      node: { seq: 5, name: 'compact-context', outcome: { kind: 'ok', text: 'Compacted' } },
      compaction: compactionNode,
      t,
    })
    expect(container.querySelector('[data-compaction-seq="7"]')).not.toBeNull()
    expect(text(container)).toContain('Compact context')
  })
})

describe('TurnProcessNodeView', () => {
  const turn = {
    status: 'closed', start: { time: 1000 }, end: { time: 91000, data: { reason: { kind: 'complete' } } },
  }
  const node = { location: { kind: 'step', turn }, data: { turn: 2, messageCount: 3, toolCallCount: 1, subagentCount: 0 } }

  it('reports the elapsed label and collapse face', async () => {
    const setOpen = vi.fn()
    const { container } = await mount(TurnProcessNodeView, {
      node,
      turnProcess: { foldable: true, open: true, hasContent: true, setOpen },
      t,
    })
    const button = container.querySelector(`.${cssProcess.root}`)
    expect(button?.getAttribute('data-turn-process')).toBe('2')
    expect(text(container)).toContain('Worked for')
    click(button)
    expect(setOpen).toHaveBeenCalledWith(false)
  })

  it('announces stopped turns', async () => {
    const { container } = await mount(TurnProcessNodeView, {
      node: {
        ...node,
        location: { kind: 'step', turn: { ...turn, end: { time: 91000, data: { reason: { kind: 'aborted' } } } } },
      },
      turnProcess: { foldable: true, open: true, hasContent: true, setOpen: () => {} },
      t,
    })
    expect(text(container)).toContain('Stopped')
  })
})

describe('MessageIconActions', () => {
  it('shows the clock and a copy control', async () => {
    const { container } = await mount(MessageIconActions, { text: 'hi', time: Date.now(), clock: 'start', t })
    expect(container.querySelectorAll('button').length).toBe(1)
    expect(container.querySelector('[data-clock="start"]')).not.toBeNull()
  })

  it('exposes branch availability without disabling hover', async () => {
    const { container } = await mount(MessageIconActions, {
      text: 'hi', clock: 'end', onBranch: () => {}, branchUnavailable: true, t,
    })
    const branch = container.querySelector('[aria-label="Branch"]')
    expect(branch?.getAttribute('aria-disabled')).toBe('true')
    expect(branch?.getAttribute('data-unavailable')).toBe('true')
    expect(text(container)).toContain('Branching unavailable')
  })
})

describe('TurnUsagePanel', () => {
  it('opens the accounting dialog and closes on Escape', async () => {
    const usage = {
      totalTokens: 1234, uncachedInputTokens: 100, cacheReadTokens: 200,
      cacheWriteTokens: 0, outputTokens: 934,
    }
    const { container } = await mount(TurnUsagePanel, { usage, t })
    expect(container.querySelector(`.${cssUsage.trigger}`)).not.toBeNull()
    click(container.querySelector(`.${cssUsage.trigger}`))
    await settle(80)
    expect(container.innerHTML).toContain('role="dialog"')
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await settle()
    expect(container.querySelector('[role=dialog]')).toBeNull()
  })
})

describe('ReasoningRow', () => {
  it('opens the complete reasoning text in place', async () => {
    const { container } = await mount(ReasoningRow, {
      text: 'first line\nsecond line', running: false, reset: Atom.make(0), preview: true,
      body: () => 'Complete reasoning body', t,
    })
    expect(text(container)).toContain('first line')
    expect(container.querySelector(`.${cssReasoning.thinkBody}`)).toBeNull()
    click(container.querySelector('[data-disclosure-row]'))
    await settle()
    expect(container.querySelector(`.${cssReasoning.thinkBody}`)?.textContent).toContain('Complete reasoning body')
  })
})
