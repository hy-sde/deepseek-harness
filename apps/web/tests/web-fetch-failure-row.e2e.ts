// Web e2e scenario: a web_fetch transport failure leads its collapsed row with the
// localized failure summary and keeps the recorded code and detail in the expanded
// output. The settled Session is synthetic, so no model call or recorded fixture is needed.
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import {
  type ToolCallId, createAssistantMessage, createToolResultMessage, createUserMessage,
} from '@deepseek-ai/dsh-llm'
import { SESSION_FORMAT_VERSION } from '@deepseek-ai/dsh-session'
import { openSyntheticSession } from './synthetic-session.ts'
import {
  assertFixtureInventory, captureStableAria, compareOrRefreshGolden,
  launchWebScaffold, seedSession, watchConsole, webSnapshotMode, type WebScaffold,
} from './scaffold.ts'
import { expandTurnProcesses, newEnglishPage, saveFailureShot, WEB_FIXTURE_TIME } from './support.ts'

const SNAPSHOT_DIR = fileURLToPath(new URL('./expected/web-fetch-failure-row', import.meta.url))
const UI_EXPECTED = join(SNAPSHOT_DIR, 'ui.expected.md')
const MODE = webSnapshotMode()
const SEED_ID = 'web-fetch-failure-row-web-e2e'
const PROMPT = 'Use the web_fetch tool exactly once to fetch http://public.test:43117/menu.html, then reply with exactly DONE. Do not describe the content.'
const SUMMARY = 'Connection interrupted. Try again later.'
const DETAIL = 'Error: web fetch failed: the connection was interrupted (UND_ERR_SOCKET): other side closed'

async function failureFixture(): Promise<string> {
  await using fixture = await openSyntheticSession('web-fetch-failure-row-source')
  const { session } = fixture
  const callId = brandString<ToolCallId>('web-fetch-transport-failure')
  const args = JSON.stringify({ url: 'http://public.test:43117/menu.html' })
  const source = { provider: 'deepseek-official', model: 'deepseek-v4-flash' }
  session.append('turn/start', { turn: 1 })
  session.append('user/message', createUserMessage({
    content: [{ type: 'text', text: PROMPT }],
    source: { kind: 'user' },
  }), { surfaceOp: 'append' })
  session.append('step/start', { turn: 1, step: 1 })
  session.append('assistant/message', {
    stream: [],
    turn: 1,
    step: 1,
    message: createAssistantMessage({
      content: [
        {
          type: 'reasoning',
          text: 'The user wants me to use the web_fetch tool exactly once to fetch http://public.test:43117/menu.html, then reply with exactly "DONE". Let me do that.',
        },
        { type: 'tool-call', id: callId, name: 'web_fetch', arguments: args },
      ],
      source,
    }),
  }, { surfaceOp: 'append' })
  const call = session.append('tool/call', { turn: 1, step: 1, callId, name: 'web_fetch', arguments: args })
  session.append('tool/result', {
    turn: 1,
    step: 1,
    message: createToolResultMessage({ callId, content: [{ type: 'text', text: DETAIL }], isError: true }),
    error: { name: 'WebError', code: 'WEB_FETCH_CONNECTION_INTERRUPTED' },
  }, { surfaceOp: 'append', sourceEventSeqs: [call.seq] })
  session.append('step/end', { turn: 1, step: 1 })
  session.append('step/start', { turn: 1, step: 2 })
  session.append('assistant/message', {
    stream: [],
    turn: 1,
    step: 2,
    message: createAssistantMessage({
      content: [
        {
          type: 'reasoning',
          text: 'The user asked me to fetch the URL, then reply with exactly "DONE". I\'ve fetched it. Now I just reply with "DONE".',
        },
        { type: 'text', text: 'DONE' },
      ],
      source,
    }),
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

describe.skipIf(MODE === 'record')('web e2e: web_fetch transport failure row', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let tripwire: ReturnType<typeof watchConsole>

  beforeAll(async () => {
    scaffold = await launchWebScaffold({})
    await seedSession(scaffold, await failureFixture(), SEED_ID, undefined, { createdAt: WEB_FIXTURE_TIME })
    browser = await chromium.launch()
    page = await newEnglishPage(browser)
    await page.clock.setFixedTime(WEB_FIXTURE_TIME)
    tripwire = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })

    const groupRow = page.locator('[role="treeitem"]').first()
    await groupRow.waitFor({ timeout: 15_000 })
    await groupRow.click()
    const sessionRow = page.locator('[role="treeitem"]').nth(1)
    await sessionRow.waitFor({ timeout: 10_000 })
    await sessionRow.click()
    await expandTurnProcesses(page)
    await page.getByText(SUMMARY, { exact: true }).waitFor({ timeout: 15_000 })
  }, 120_000)

  afterAll(async () => {
    await browser?.close()
    await scaffold?.close()
  })

  it('leads with the localized summary and expands to the recorded detail', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-web-fetch-failure-row'))
    const summary = page.getByText(SUMMARY, { exact: true })
    expect(await page.getByText(DETAIL, { exact: true }).count()).toBe(0)
    await summary.click()
    await page.getByText(DETAIL, { exact: true }).waitFor()

    const snapshot = (await captureStableAria(page, '[class*="centerCol"]', scaffold.workspaceCwd))
      .split(SEED_ID).join('{{seededId}}')
    await compareOrRefreshGolden(UI_EXPECTED, snapshot, MODE)
    expect(tripwire.pageErrors).toEqual([])
    expect(tripwire.warnings).toEqual([])
  }, 60_000)

  it('keeps its snapshot inventory closed', async () => {
    await assertFixtureInventory(SNAPSHOT_DIR, ['ui.expected.md'])
  })
})
