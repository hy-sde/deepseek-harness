/** Synthetic empty-include searches retain the specialized Web result cards. */
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import { type ToolCallId, createAssistantMessage, createToolResultMessage, createUserMessage } from '@deepseek-ai/dsh-llm'
import { SESSION_FORMAT_VERSION } from '@deepseek-ai/dsh-session'
import { openSyntheticSession } from './synthetic-session.ts'
import {
  assertFixtureInventory, captureStableAria, compareOrRefreshGolden,
  launchWebScaffold, seedSession, watchConsole, webSnapshotMode, type WebScaffold,
} from './scaffold.ts'
import { expandTurnProcesses, newEnglishPage, saveFailureShot } from './support.ts'

const ROOT = fileURLToPath(new URL('./expected', import.meta.url))
const MODE = webSnapshotMode()

async function searchFixture(): Promise<string> {
  await using fixture = await openSyntheticSession('search-empty-include-source')
  const { session } = fixture
  const source = { provider: 'deepseek-official', model: 'deepseek-v4-flash' }
  const searches = [
    {
      callId: brandString<ToolCallId>('call_grep_ts'),
      path: 'seed/example.ts',
      text: "Found 1 match\n\nseed/example.ts\nLine 1: export const marker = 'typescript';",
      line: "export const marker = 'typescript';",
    },
    {
      callId: brandString<ToolCallId>('call_grep_md'),
      path: 'seed/example.md',
      text: 'Found 1 match\n\nseed/example.md\nLine 1: marker in markdown',
      line: 'marker in markdown',
    },
  ]
  session.append('turn/start', { turn: 1 })
  session.append('user/message', createUserMessage({
    content: [{ type: 'text', text: 'Find marker in both seed files, then reply DONE.' }],
    source: { kind: 'user' },
  }), { surfaceOp: 'append' })
  session.append('step/start', { turn: 1, step: 1 })
  session.append('assistant/message', {
    stream: [],
    turn: 1,
    step: 1,
    message: createAssistantMessage({
      content: searches.map(search => ({
        type: 'tool-call' as const,
        id: search.callId,
        name: 'grep',
        arguments: JSON.stringify({ pattern: 'marker', path: search.path, include: '' }),
      })),
      source,
    }),
  }, { surfaceOp: 'append' })
  for (const search of searches) {
    const args = JSON.stringify({ pattern: 'marker', path: search.path, include: '' })
    const call = session.append('tool/call', { turn: 1, step: 1, callId: search.callId, name: 'grep', arguments: args })
    session.append('tool/result', {
      turn: 1,
      step: 1,
      message: createToolResultMessage({
        callId: search.callId,
        content: [{ type: 'text', text: search.text }],
        isError: false,
      }),
      meta: {
        shape: 'matches',
        files: [{ path: search.path, matches: [{ lineNumber: 1, line: search.line }] }],
        truncated: false,
        total: 1,
      },
    }, { surfaceOp: 'append', sourceEventSeqs: [call.seq] })
  }
  session.append('step/end', { turn: 1, step: 1 })
  session.append('step/start', { turn: 1, step: 2 })
  session.append('assistant/message', {
    stream: [],
    turn: 1,
    step: 2,
    message: createAssistantMessage({ content: [{ type: 'text', text: 'DONE' }], source }),
  }, { surfaceOp: 'append' })
  session.append('step/end', { turn: 1, step: 2 })
  session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
  return [
    JSON.stringify({
      type: 'session', version: SESSION_FORMAT_VERSION, id: '{{sessionId}}', createdAt: 0, cwd: '{{cwd}}',
      isSeeded: false, delegationDepth: 0,
    }),
    ...session.snapshotEvents().map(event => JSON.stringify(event)),
    '',
  ].join('\n')
}

describe.skipIf(MODE === 'record')('web e2e: search-empty-include', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let tripwire: ReturnType<typeof watchConsole>

  beforeAll(async () => {
    scaffold = await launchWebScaffold({})
    await seedSession(scaffold, await searchFixture(), 'search-empty-include')
    browser = await chromium.launch()
    page = await newEnglishPage(browser)
    tripwire = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
  })

  afterAll(async () => {
    try {
      await browser?.close()
    } finally {
      await scaffold?.close()
    }
  })

  it('renders both searches as file-grouped matches rather than generic JSON', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-search-empty-include'))
    await page.locator('[role="treeitem"]').first().click()
    await page.locator('[role="treeitem"]').nth(1).click()
    await page.getByText('DONE', { exact: true }).waitFor({ timeout: 15_000 })
    await expandTurnProcesses(page)
    const calls = page.locator('[data-variant="search"]')
    expect(await calls.count()).toBe(2)
    const views: string[] = []
    for (const [index, extension] of ['.ts', '.md'].entries()) {
      const call = calls.nth(index)
      await call.locator('[data-expandable]').click()
      const matches = call.locator('[data-search="matches"]')
      await matches.waitFor()
      expect(await matches.textContent()).toContain(`example${extension}`)
      expect(await matches.textContent()).toContain('marker')
      views.push(await captureStableAria(page, `[data-variant="search"] >> nth=${index}`, scaffold.workspaceCwd))
    }
    const snapshotDir = join(ROOT, 'search-empty-include')
    await compareOrRefreshGolden(join(snapshotDir, 'ui.expected.md'), views.join('\n'), MODE)
    await assertFixtureInventory(snapshotDir, ['ui.expected.md'])
    expect(tripwire.pageErrors).toEqual([])
    expect(tripwire.warnings).toEqual([])
  })
})
