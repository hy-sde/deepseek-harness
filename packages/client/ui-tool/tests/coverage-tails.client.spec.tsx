// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { makeTranslate, mountComponent, type ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import type { StartedToolCall, ToolResultNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { zh as commonZh } from '@deepseek-ai/dsh-client-locale/src/locales/zh.ts'
import { GenericToolCard, type GenericToolCardProps } from '../src/client/tool/toolviews/GenericToolCard.ts'
import { ToolRow } from '../src/client/tool/components/ToolRow.ts'
import { BashRow } from '../src/client/tool/toolviews/bash-sample.ts'
import { zh } from '@deepseek-ai/dsh-client-ui-conversation/src/client/locales.ts'
import { PartialArguments } from '@deepseek-ai/dsh-util-values'
import { allText, findText, mountView } from './native.ts'

type BashRowProps = Parameters<typeof BashRow>[0]

const t: GenericToolCardProps['t'] = makeTranslate(zh, commonZh)

const mounts: ComponentMount[] = []
afterEach(async () => {
  for (const mount of mounts.splice(0).reverse()) await mount.dispose()
})

const SID = 'root-1' as SessionId

function listStore() {
  return createSnapshotStore<SessionListState>({
    ids: [SID],
    byId: {
      [SID]: { id: SID, title: 'r', displayTitle: 'r', running: false, retainedBy: {}, blank: false, updatedAt: 0 },
    },
    phase: 'ready',
    projectionsBySession: {},
  })
}

function bashProps(block: StartedToolCall | ToolResultNode): BashRowProps {
  return {
    callId: 'c1', toolName: 'bash',
    ...('kind' in block ? { phase: 'result' as const, block } : { phase: block.phase, block }),
    openFile: vi.fn(),
    sources: { sessions: listStore() },
    sessionId: SID,
    t,
  } as unknown as BashRowProps
}

async function mountBash(block: StartedToolCall | ToolResultNode) {
  const mount = await mountComponent(BashRow as never, bashProps(block) as never)
  mounts.push(mount)
  return mount
}

async function mountGeneric(props: GenericToolCardProps) {
  const mount = await mountView('GenericToolCardHarness', (h, p: GenericToolCardProps) => GenericToolCard(h, p), props)
  mounts.push(mount as never)
  return mount
}

describe('Tool presentation tails', () => {
  it('ToolRow stopped state retains the business icon and shows a warning summary', async () => {
    const props = {
      t, variant: 'bash' as const, title: 'Bash', summary: 's', state: 'stopped' as const,
    }
    const mount = await mountView('ToolRowHarness', (h, _props: object) => ToolRow(h, {
      props: { ...props, icon: h.i.attr('data-testid', 'icon') },
    }), {})
    mounts.push(mount)
    expect(mount.container.querySelector('[data-testid="icon"]')).not.toBeNull()
    const summary = findText(mount.container, 's')
    expect(summary).toBeTruthy()
    expect(summary?.closest('[class*="_stoppedSummary_"]')).not.toBeNull()
  })

  it('a settled others-variant row renders the sparkle icon in the leading slot', async () => {
    const settled: ToolResultNode = {
      kind: 'tool-result', seq: 2, time: 2_000, callId: 'c5',
      name: 'todo_write', args: PartialArguments.fromText('{"note":"x"}'),
      call: { name: 'todo_write', argsRaw: '{"note":"x"}' },
      callTime: 1_000,
      content: [], isError: false, subCalls: [],
    }
    const mount = await mountGeneric({
      getFileTriggerProps: () => (builder: unknown) => builder,
      loadImage: vi.fn(() => Promise.reject(new Error('not used'))),
      callId: 'c5', toolName: 'todo_write', phase: 'result' as const, block: settled, openFile: vi.fn(), t,
    })
    expect(mount.container.querySelector('[data-variant="others"] svg')).not.toBeNull()
    expect(mount.container.querySelector('[data-state="ok"]')).not.toBeNull()
  })

  it('BashRow summarizes the description without a row click target', async () => {
    const settled: ToolResultNode = {
      kind: 'tool-result', seq: 3, time: 3_000, callId: 'c1',
      name: 'bash', args: PartialArguments.fromText('{"command":"make build","description":"Build"}'),
      call: { name: 'bash', argsRaw: '{"command":"make build","description":"Build"}' },
      callTime: 2_000,
      content: [], isError: false, subCalls: [],
    }
    const mount = await mountBash(settled)
    const row = mount.container.querySelector('[data-sample="bash"]')!
    expect(row.textContent).toContain('运行命令')
    expect(row.textContent).toContain('Build')
    expect(row.getAttribute('data-clickable')).toBeNull()
  })

  it('BashRow retains its business icon for failed and stopped states', async () => {
    const running: StartedToolCall = {
      phase: 'start' as const, args: PartialArguments.fromText('{"command":"ls","description":"List"}'), callId: 'c1', name: 'bash', argsRaw: '{"command":"ls","description":"List"}',
      turn: 1, step: 1, time: 1_000, subCalls: [],
    }
    const errorResult: ToolResultNode = {
      kind: 'tool-result', seq: 1, time: 1_000, callId: 'c1',
      name: 'bash', args: PartialArguments.fromText('{"command":"boom"}'),
      call: { name: 'bash', argsRaw: '{"command":"boom"}' },
      callTime: 500,
      content: [], isError: true, subCalls: [],
    }
    const stoppedResult: ToolResultNode = {
      ...errorResult,
      error: { name: 'E', code: 'interrupted' },
    }

    const runningView = await mountBash(running)
    expect(runningView.container.querySelector('[data-state="running"]')).not.toBeNull()
    expect(findText(runningView.container, '运行命令')).toBeTruthy()
    expect(findText(runningView.container, 'List')).toBeTruthy()
    await runningView.dispose()

    const errorView = await mountBash(errorResult)
    expect(errorView.container.querySelector('[data-sample="bash"]')).not.toBeNull()
    expect(errorView.container.querySelector('[data-state="error"]')).not.toBeNull()
    expect(errorView.container.querySelector('[data-state="error"] svg')).not.toBeNull()
    expect(findText(errorView.container, '运行命令')).toBeTruthy()
    expect(errorView.container.querySelector('[class*="_errorSummary_"]')).not.toBeNull()
    await errorView.dispose()

    const stoppedView = await mountBash(stoppedResult)
    expect(stoppedView.container.querySelector('[data-state="stopped"]')).not.toBeNull()
    expect(stoppedView.container.querySelector('[data-state="stopped"] svg')).not.toBeNull()
    const stoppedSummary = stoppedView.container.querySelector('[role="button"] [class*="_stoppedSummary_"]')
    expect(stoppedSummary?.textContent).toBe('已停止')
    expect(allText(stoppedView.container, '已停止').length).toBe(2)
  })
})
