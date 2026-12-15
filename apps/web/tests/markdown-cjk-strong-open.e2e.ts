/** Asterisk strong emphasis in a settled CJK reply opens after CJK text when the span starts with punctuation. */
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest'
import { createMessage, createUserMessage } from '@deepseek-ai/dsh-llm'
import { SESSION_FORMAT_VERSION } from '@deepseek-ai/dsh-session'
import { openSyntheticSession } from './synthetic-session.ts'
import {
  assertFixtureInventory, compareOrRefreshGolden,
  launchWebScaffold, seedSession, watchConsole, webSnapshotMode, type WebScaffold,
} from './scaffold.ts'
import { newEnglishPage, saveFailureShot } from './support.ts'

const SNAPSHOT_DIR = fileURLToPath(new URL('./expected/markdown-cjk-strong-open', import.meta.url))
const REPLY_EXPECTED = join(SNAPSHOT_DIR, 'reply.expected.md')
const MODE = webSnapshotMode()
const SEED_ID = 'markdown-cjk-strong-open'
const PROMPT = '键盘深睡眠后为什么收不到推送？'
const REPLY = '针对**“当键盘已经进入深睡眠（彻底断连）时的重连速度”**，我核对了 `bluetoothd` 的日志：唤醒后第一次扫描没有命中。\n\n'
  + '这导致了**“Wi-Fi 下收不到推送”**的现象，以及包含**（内容）**的列表都刷不出来。\n\n'
  + '换句话说，问题出在**「深睡眠」**阶段，而不是**“配对流程”**本身。'
const STRONG_TEXTS = [
  '“当键盘已经进入深睡眠（彻底断连）时的重连速度”',
  '“Wi-Fi 下收不到推送”',
  '（内容）',
  '「深睡眠」',
  '“配对流程”',
]

async function markdownFixture(): Promise<string> {
  await using fixture = await openSyntheticSession('markdown-cjk-strong-open-source')
  const { session } = fixture
  session.append('turn/start', { turn: 1 })
  const user = session.append('user/message', createUserMessage({
    content: [{ type: 'text', text: PROMPT }],
    source: { kind: 'user' },
  }), { surfaceOp: 'append' })
  session.append('session/title', { title: '键盘深睡眠重连', messageSeqs: [user.seq], source: { kind: 'fallback' } })
  session.append('step/start', { turn: 1, step: 1 })
  session.append('assistant/message', {
    stream: [],
    turn: 1,
    step: 1,
    message: createMessage({
      role: 'assistant',
      content: [{ type: 'text', text: REPLY }],
      source: { kind: 'model', provider: 'deepseek-official', model: 'deepseek-v4-flash' },
    }),
  }, { surfaceOp: 'append' })
  session.append('step/end', { turn: 1, step: 1 })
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

describe('web e2e: strong emphasis opening after CJK text', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let tripwire: ReturnType<typeof watchConsole>

  beforeAll(async () => {
    scaffold = await launchWebScaffold({})
    await seedSession(scaffold, await markdownFixture(), SEED_ID)
    browser = await chromium.launch()
    page = await newEnglishPage(browser)
    tripwire = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await page.locator('[role="treeitem"]').first().click()
    await page.locator('[role="treeitem"]').nth(1).click()
    await page.locator('[class*="markdown"] p', { hasText: '本身。' }).first().waitFor()
  }, 120_000)

  afterAll(async () => {
    await browser?.close()
    await scaffold?.close()
  })

  it('renders each punctuation-led span after CJK text as strong and leaves no bare markers', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-markdown-cjk-strong-open'))
    const reply = page.locator('[class*="markdown"]', { has: page.locator('p', { hasText: '本身。' }) }).first()
    expect(await reply.locator('strong').allTextContents()).toEqual(STRONG_TEXTS)
    expect(await reply.textContent()).not.toContain('**')
    const prose = await reply.ariaSnapshot()
    await compareOrRefreshGolden(REPLY_EXPECTED, prose, MODE)
    expect(tripwire.pageErrors).toEqual([])
    expect(tripwire.warnings).toEqual([])
    await assertFixtureInventory(SNAPSHOT_DIR, ['reply.expected.md'])
  })
})
