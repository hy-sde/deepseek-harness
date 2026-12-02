// @vitest-environment jsdom
/**
 * Render-equivalence and behavior specs for the M6 ui-chat leaf twins:
 * RunningWhaleTailEffect, AgentGraphItemEffect, CommandStatusRowEffect,
 * CompactionItemEffect, GenericCommandCardEffect, CompactionCommandCardEffect,
 * CommandNodeViewEffect, TurnProcessNodeViewEffect, MessageIconActionsEffect,
 * TurnUsagePanelEffect, and ReasoningRowEffect must produce the same DOM
 * shapes as their React twins and dispatch the same owner faces.
 */
import { cleanup } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EffectRenderer, type EffectHostFace } from '@deepseek-ai/dsh-client-ui-renderer/src/client/effect-renderer.ts'
import cssWhale from '../src/client/chat/ChatView.module.css'
import cssMia from '../src/client/chat/MessageItem.module.css'
import cssStatus from '../src/client/chat/CommandStatusRow.module.css'
import cssProcess from '../src/client/chat/TurnProcessNodeView.module.css'
import cssTail from '../src/client/chat/TurnTailNodeView.module.css'
import cssUsage from '../src/client/chat/TurnUsagePanel.module.css'
import cssReasoning from '../src/client/chat/ReasoningRow.module.css'
import { RunningWhaleTailEffect } from '../src/client/chat/RunningWhaleTail.component.ts'
import { AgentGraphItemEffect } from '../src/client/chat/AgentGraphItem.component.ts'
import { CommandStatusRowEffect } from '../src/client/chat/CommandStatusRow.component.ts'
import { CompactionItemEffect } from '../src/client/chat/CompactionItem.component.ts'
import { GenericCommandCardEffect } from '../src/client/chat/GenericCommandCard.component.ts'
import { CompactionCommandCardEffect } from '../src/client/chat/CompactionCommandCard.component.ts'
import { CommandNodeViewEffect } from '../src/client/chat/CommandNodeView.component.ts'
import { TurnProcessNodeViewEffect } from '../src/client/chat/TurnProcessNodeView.component.ts'
import { MessageIconActionsEffect } from '../src/client/chat/MessageIconActions.component.ts'
import { TurnUsagePanelEffect } from '../src/client/chat/TurnUsagePanel.component.ts'
import { TurnTailNodeViewEffect } from '../src/client/chat/TurnTailNodeView.component.ts'
import { ReasoningRowEffect } from '../src/client/chat/ReasoningRow.component.ts'

afterEach(cleanup)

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
    'message.turnProcess.worked': 'Worked',
    'number.thousand': '{value}K',
    'number.million': '{value}M',
    'message.turnUsage.input': 'Input',
    'message.turnUsage.output': 'Output',
    'message.turnUsage.cacheRead': 'Cache read',
    'message.turnUsage.cacheWrite': 'Cache write',
    'message.turnUsage.model': 'Model',
    'message.turnUsage.cacheHit': 'Cache hit',
    'message.turnUsage.reasoning': '{tokens} reasoning',
  }
  return (table[key] ?? key).replace(/\{(\w+)\}/g, (_, name: string) => String(values?.[name] ?? `{${name}}`))
}

function stubHost(component: unknown, props: Record<string, unknown>): EffectHostFace {
  const entry: { component: unknown; options: Record<string, never> } = { component, options: {} }
  return {
    entries: () => [entry],
    rootBinding: () => ({ key: undefined, hooks: {}, keyedHooks: {}, props }),
    localeSeat: () => undefined,
    storeSnapshotOf: () => undefined,
  }
}

async function mountEffect(container: HTMLElement, component: unknown, props: Record<string, unknown>) {
  const renderer = new EffectRenderer(stubHost(component, props))
  const mount = renderer.mount('chat.effect.twins', container)
  await new Promise(resolve => setTimeout(resolve, 50))
  return mount
}

afterEach(async () => {
  await new Promise(resolve => setTimeout(resolve, 20))
  document.body.replaceChildren()
})

function click(element: Element | null | undefined): void {
  element?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
}

const compactionNode = {
  seq: 7,
  kind: 'compaction-summary',
  summaryEventSeq: 9,
  shadowedItemCount: 4,
  shadowedTokenCount: 1200,
} as const

describe('RunningWhaleTailEffect', () => {
  it('renders the static whale indicator', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, RunningWhaleTailEffect, {})
    const root = container.querySelector(`.${cssWhale.runningIcon}`)
    expect(root?.getAttribute('aria-hidden')).toBe('true')
    expect(container.querySelector(`.${cssWhale.runningWhaleAnimated}`)).not.toBeNull()
    const still = container.querySelector(`.${cssWhale.runningWhaleStill}`)
    expect(still?.getAttribute('viewBox')).toBe('0 0 16 16')
  })
})

describe('AgentGraphItemEffect', () => {
  it('renders the disabled graph marker for an active projection', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, AgentGraphItemEffect, {
      graph: { status: 'active', work: [{}, {}] },
      t,
    })
    const button = container.querySelector(`.${cssMia.compactionButton}[data-agent-graph-item]`)
    expect(button?.getAttribute('data-agent-graph-status')).toBe('active')
    expect(button?.getAttribute('disabled')).toBe('true')
    expect(container.textContent).toContain('2 runs')
    expect(container.textContent).toContain('active')
  })

  it('renders nothing when no graph item resolves', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, AgentGraphItemEffect, { graph: undefined, t })
    expect(container.querySelector('[data-agent-graph-item]')).toBeNull()
  })
})

describe('CommandStatusRowEffect', () => {
  it('renders the settled row and toggles the body open', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, CommandStatusRowEffect, {
      title: 'Compact context',
      state: 'ok',
      summary: 'Compacted 4 inputs',
      body: 'Full command output',
      t,
    })
    const row = container.querySelector('[data-disclosure-row]')
    expect(row).not.toBeNull()
    expect(row?.getAttribute('aria-expanded')).toBe('false')
    expect(container.textContent).toContain('Compacted 4 inputs')
    click(row)
    await new Promise(resolve => setTimeout(resolve, 20))
    const row2 = container.querySelector('[data-disclosure-row]')
    expect(row2?.getAttribute('aria-expanded')).toBe('true')
    expect(row2?.getAttribute('data-error')).toBeNull()
    expect(container.textContent).toContain('Full command output')
  })

  it('keeps the running row non-expandable', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, CommandStatusRowEffect, {
      title: 'Compact context',
      state: 'running',
      summary: 'Working',
      t,
    })
    const row = container.querySelector('[data-disclosure-row]')
    expect(row?.getAttribute('data-expandable')).not.toBe('true')
    expect(row?.getAttribute('aria-expanded')).toBeNull()
    expect(container.querySelector(`.${cssStatus.body}`)).toBeNull()
  })
})

describe('CompactionItemEffect', () => {
  it('dispatches Open with the checkpoint seq and reflects owner state', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    // The update invokes the injected openCompaction face with the summary
    // checkpoint seq; the owner feeds the settled opening state back as props.
    const openCompaction = vi.fn(async () => null)
    await mountEffect(container, CompactionItemEffect, {
      node: compactionNode,
      openCompaction,
      t,
    })
    const button = container.querySelector(`.${cssMia.compactionButton}`)
    expect(button?.getAttribute('data-compaction-seq')).toBe('7')
    expect(button?.getAttribute('disabled')).toBeNull()
    click(button)
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(openCompaction).toHaveBeenCalledWith(9, expect.any(AbortSignal))
    expect(button?.getAttribute('aria-busy')).toBeNull()
  })

  it('renders the failure paragraph after the face rejects', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const openCompaction = vi.fn(async () => { throw new Error('Sidebar unavailable') })
    await mountEffect(container, CompactionItemEffect, { node: compactionNode, openCompaction, t })
    const button = container.querySelector(`.${cssMia.compactionButton}`)
    click(button)
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(openCompaction).toHaveBeenCalledTimes(1)
    expect(container.querySelector('[role=alert]')?.textContent).toBe('Sidebar unavailable')
    expect(button?.getAttribute('aria-busy')).toBeNull()
  })

  it('shows the completed summary when counts exist', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, CompactionItemEffect, {
      node: compactionNode,
      openCompaction: async () => null,
      t,
    })
    expect(container.textContent).toContain('Compacted 4 inputs / 1200 tokens')
  })
})

describe('GenericCommandCardEffect', () => {
  it('derives the settled card from the command node', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, GenericCommandCardEffect, {
      node: { seq: 3, name: 'compact-context', outcome: { kind: 'ok', text: 'Compacted 4 inputs' } },
      t,
    })
    expect(container.textContent).toContain('compact-context')
    expect(container.querySelector('[data-state="ok"]')).not.toBeNull()
    expect(container.textContent).toContain('Compacted 4 inputs')
  })

  it('derives the running card when no outcome exists', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, GenericCommandCardEffect, {
      node: { seq: 4, name: null, outcome: null },
      runningSummary: 'Compacting…',
      t,
    })
    expect(container.querySelector('[data-state="running"]')).not.toBeNull()
    expect(container.querySelector('[data-shimmer-text="Compacting…"]')).not.toBeNull()
  })
})

describe('CompactionCommandCardEffect', () => {
  it('mounts the compaction marker row when a summary node is folded in', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, CompactionCommandCardEffect, {
      node: { seq: 5, name: 'compact-context', outcome: { kind: 'ok', text: 'Compacted 4 inputs' } },
      compaction: compactionNode,
      t,
    })
    expect(container.querySelector('[data-compaction-seq="7"]')).not.toBeNull()
    expect(container.textContent).toContain('Compact context')
  })

  it('mounts the generic command card otherwise', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, CompactionCommandCardEffect, {
      node: { seq: 5, name: 'compact-context', outcome: null },
      runningSummary: 'Compacting…',
      t,
    })
    expect(container.querySelector('[data-compaction-seq]')).toBeNull()
    expect(container.querySelector('[data-state="running"]')).not.toBeNull()
    expect(container.querySelector('[data-shimmer-text="Compacting…"]')).not.toBeNull()
  })
})

describe('CommandNodeViewEffect', () => {
  it('falls back to the generic command card without a slot element', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, CommandNodeViewEffect, {
      node: { seq: 6, name: 'review-docs', outcome: { kind: 'ok', text: 'Reviewed' } },
      t,
    })
    expect(container.textContent).toContain('review-docs')
  })

  it('renders the resolved slot element when provided', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, CommandNodeViewEffect, {
      node: { seq: 6, name: 'review-docs', outcome: { kind: 'ok', text: 'Reviewed' } },
      commandView: 'Custom slot element',
      t,
    })
    expect(container.querySelector(`.${cssWhale.callRow}`)?.textContent).toContain('Custom slot element')
    expect(container.textContent).not.toContain('review-docs')
  })
})

describe('TurnProcessNodeViewEffect', () => {
  const baseTurn = {
    status: 'closed',
    start: { time: 1000 },
    end: { time: 91000, data: { reason: { kind: 'complete' } } },
  } as const
  const baseNode = {
    location: { kind: 'step', turn: baseTurn },
    data: { turn: 2, messageCount: 3, toolCallCount: 1, subagentCount: 0 },
  } as const
  const setOpenDefault = () => undefined

  it('renders the took label with duration for a completed turn', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, TurnProcessNodeViewEffect, {
      node: baseNode,
      turnProcess: { foldable: true, open: true, hasContent: true, setOpen: setOpenDefault },
      t,
    })
    const button = container.querySelector(`.${cssProcess.root}`)
    expect(button?.getAttribute('data-turn-process')).toBe('2')
    expect(container.textContent).toContain('Worked for')
  })

  it('reports the stopped label for an interrupted turn', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, TurnProcessNodeViewEffect, {
      node: {
        ...baseNode,
        location: { kind: 'step', turn: { ...baseTurn, end: { time: 91000, data: { reason: { kind: 'aborted' } } } } },
      } as unknown as typeof baseNode,
      turnProcess: { foldable: true, open: true, hasContent: true, setOpen: () => undefined },
      t,
    })
    expect(container.textContent).toContain('Stopped')
  })

  it('dispatches setOpen through the owner face on collapse', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const setOpen = vi.fn()
    await mountEffect(container, TurnProcessNodeViewEffect, {
      node: baseNode,
      turnProcess: { foldable: true, open: true, hasContent: true, setOpen: (next: boolean) => setOpen(next) },
      t,
    })
    click(container.querySelector(`.${cssProcess.root}`))
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(setOpen).toHaveBeenCalledWith(false)
  })
})

describe('MessageIconActionsEffect', () => {
  it('writes copy and reports unavailable branch state', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const writeCopy = vi.fn()
    await mountEffect(container, MessageIconActionsEffect, {
      text: 'Hello world',
      clock: 'end',
      onBranch: () => undefined,
      branchUnavailable: true,
      writeCopy,
      t,
    })
    const copy = container.querySelector('button[aria-label="Copy"]')
    click(copy)
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(writeCopy).toHaveBeenCalledWith('Hello world')
    expect(container.querySelector('button[aria-label="Copied"]')).not.toBeNull()
    const branch = container.querySelector('button[aria-label="Branch"]')
    expect(branch?.getAttribute('aria-disabled')).toBe('true')
    expect(branch?.getAttribute('data-unavailable')).not.toBeNull()
  })
})

describe('TurnUsagePanelEffect', () => {
  const usage = {
    totalTokens: 1200,
    uncachedInputTokens: 100,
    outputTokens: 200,
    cacheReadTokens: 900,
  } as const

  it('toggles the usage dialog open and closed', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, TurnUsagePanelEffect, { usage, t })
    const trigger = container.querySelector(`.${cssUsage.trigger}`)
    expect(trigger?.getAttribute('aria-haspopup')).toBe('dialog')
    expect(trigger?.getAttribute('aria-expanded')).toBe('false')
    click(trigger)
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(container.querySelector('[role=dialog]')?.getAttribute('aria-label')).toBe('Turn token usage')
    expect(container.textContent).toContain('1,200 tokens')
    click(trigger)
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(container.querySelector('[role=dialog]')).toBeNull()
  })
})

describe('ReasoningRowEffect', () => {
  it('renders the preview summary when collapsed', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, ReasoningRowEffect, {
      text: 'First line of thought\n\nSecond paragraph',
      running: false,
      expanded: false,
      preview: true,
      renderBody: () => 'Reasoning body content',
      t,
    })
    const root = container.querySelector('[data-variant="think"]')
    expect(root?.getAttribute('data-preview')).toBe('true')
    expect(root?.getAttribute('data-streaming')).toBeNull()
    expect(container.textContent).toContain('First line of thought')
    expect(container.querySelector(`.${cssReasoning.thinkBody}`)).toBeNull()
  })

  it('renders the reasoning body when the owner expands it', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, ReasoningRowEffect, {
      text: 'First line of thought\n\nSecond paragraph',
      running: false,
      expanded: true,
      preview: false,
      renderBody: () => 'Reasoning body content',
      t,
    })
    expect(container.querySelector('[data-variant="think"]')?.getAttribute('data-expanded')).toBe('true')
    expect(container.querySelector(`.${cssReasoning.thinkBody}`)?.textContent).toContain('Reasoning body content')
  })

  it('renders the running announcement for empty streaming reasoning', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, ReasoningRowEffect, {
      text: '',
      running: true,
      expanded: false,
      preview: false,
      renderBody: () => '',
      t,
    })
    const root = container.querySelector('[data-variant="think"]')
    expect(root?.getAttribute('data-state')).toBe('running')
    expect(container.textContent).toContain('Running')
  })

  it('renders nothing when the signature strip leaves no display text', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, ReasoningRowEffect, {
      text: '<signature>hidden</signature>',
      running: false,
      expanded: false,
      preview: false,
      renderBody: () => '',
      t,
    })
    expect(container.querySelector('[data-variant="think"]')).toBeNull()
  })

  it('shows the running state row', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, ReasoningRowEffect, {
      text: 'Streaming along',
      running: true,
      expanded: false,
      preview: true,
      renderBody: () => '',
      t,
    })
    expect(container.querySelector('[data-variant="think"]')?.getAttribute('data-state')).toBe('running')
  })
})

describe('TurnTailNodeViewEffect', () => {
  it('renders the tail slot element with the action chrome', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const closing = {
      turn: 2,
      seq: 42,
      time: 1234567890,
      messageId: 'm1',
      blocks: [{ kind: 'text', text: 'Hello' }],
      branchUnavailable: false,
      tokenUsage: undefined,
    } as const
    await mountEffect(container, TurnTailNodeViewEffect, {
      node: {
        kind: 'turn-tail',
        location: { kind: 'turn', turn: 2 },
        data: { turn: 2, seq: 42, closing },
      },
      detailed: false,
      forkAllowed: true,
      endsWithResponse: true,
      hasLaterChatNode: false,
      tail: 'Feature tail element',
      assistantActions: undefined,
      t,
    })
    const root = container.querySelector(`.${cssTail.root}`)
    expect(root?.getAttribute('data-turn-tail')).toBe('2')
    expect(root?.getAttribute('data-actions-reveal')).toBe('always')
    expect(container.textContent).toContain('Feature tail element')
  })
})

// TurnTailNodeView prop typing casts through the generic mount helper; keep the
// narrow stub honest for the resolved facts the mount path owns.
declare module 'vitest' {}
