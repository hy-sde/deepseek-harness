/** Cold Session rendering covers exact context and bounded whole-fragment replacements. */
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

interface Case {
  readonly name: string
  readonly path: string
  readonly oldText: string
  readonly newText: string
  readonly totals: string
  readonly shared: string
}

const SMALL: Case = {
  name: 'diff-context',
  path: 'config.txt',
  oldText: 'mode=DEBUG\nlevel=info',
  newText: 'mode=RELEASE\nlevel=info',
  totals: '+1 -1',
  shared: 'level=info',
}

const LINE_COUNT = 130

const BOUNDED: Case = {
  name: 'diff-bounded',
  path: 'large.txt',
  oldText: Array.from({ length: LINE_COUNT }, (_, index) => index === 0 ? 'shared heading' : `old setting ${String(index - 1)}`).join('\n'),
  newText: Array.from({ length: LINE_COUNT }, (_, index) => index === 0 ? 'shared heading' : `new setting ${String(index - 1)}`).join('\n'),
  totals: '+130 -130',
  shared: 'shared heading',
}

const CASES = [SMALL, BOUNDED]

async function editFixture(scenario: Case): Promise<string> {
  await using fixture = await openSyntheticSession(`${scenario.name}-source`)
  const { session } = fixture
  const callId = brandString<ToolCallId>(`${scenario.name}-edit`)
  const args = JSON.stringify({
    file_path: scenario.path,
    old_string: scenario.oldText,
    new_string: scenario.newText,
  })
  const source = { provider: 'deepseek-official', model: 'deepseek-v4-flash' }
  session.append('turn/start', { turn: 1 })
  session.append('user/message', createUserMessage({
    content: [{ type: 'text', text: `Replace the text in ${scenario.path}, then reply DONE.` }],
    source: { kind: 'user' },
  }), { surfaceOp: 'append' })
  session.append('step/start', { turn: 1, step: 1 })
  session.append('assistant/message', {
    stream: [],
    turn: 1,
    step: 1,
    message: createAssistantMessage({
      content: [{ type: 'tool-call', id: callId, name: 'edit', arguments: args }],
      source,
    }),
  }, { surfaceOp: 'append' })
  const call = session.append('tool/call', { turn: 1, step: 1, callId, name: 'edit', arguments: args })
  session.append('tool/result', {
    turn: 1,
    step: 1,
    message: createToolResultMessage({
      callId,
      content: [{ type: 'text', text: `The file ${scenario.path} has been updated successfully.` }],
      isError: false,
    }),
    meta: { diffs: [{ path: scenario.path, oldText: scenario.oldText, newText: scenario.newText }] },
  }, { surfaceOp: 'append', sourceEventSeqs: [call.seq] })
  session.append('step/end', { turn: 1, step: 1 })
  session.append('step/start', { turn: 1, step: 2 })
  session.append('assistant/message', {
    stream: [],
    turn: 1,
    step: 2,
    message: createAssistantMessage({
      content: [{ type: 'text', text: 'DONE' }],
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

describe.skipIf(MODE === 'record').each(CASES)('web e2e: $name', (scenario) => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let tripwire: ReturnType<typeof watchConsole>

  beforeAll(async () => {
    scaffold = await launchWebScaffold({})
    await seedSession(scaffold, await editFixture(scenario), scenario.name)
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

  it('keeps collapsed and expanded counts consistent with the displayed diff', async () => {
    onTestFailed(() => saveFailureShot(page, `web-e2e-${scenario.name}`))
    const group = page.locator('[role="treeitem"]').first()
    await group.waitFor({ timeout: 15_000 })
    await group.click()
    await page.locator('[role="treeitem"]').nth(1).click()
    await page.getByText('DONE', { exact: true }).waitFor({ timeout: 15_000 })
    await expandTurnProcesses(page)
    const edit = page.locator('[data-variant="edit"]')
    expect(await edit.textContent()).toContain(scenario.totals)
    expect(await edit.locator('[data-diff]').count()).toBe(0)
    await edit.locator('[data-expandable]').click()
    const card = edit.locator('[data-diff]')
    await card.waitFor()
    expect(await card.getByText(scenario.shared, { exact: true }).count()).toBe(1)
    expect(await edit.getByText(scenario.totals, { exact: true }).count()).toBe(1)
    expect(await card.textContent()).not.toContain(scenario.totals)
    const snapshotDir = join(ROOT, scenario.name)
    await compareOrRefreshGolden(join(snapshotDir, 'ui.expected.md'),
      await captureStableAria(page, '[data-variant="edit"]', scaffold.workspaceCwd), MODE)
    await assertFixtureInventory(snapshotDir, ['ui.expected.md'])
    expect(tripwire.pageErrors).toEqual([])
    expect(tripwire.warnings).toEqual([])
  })
})
