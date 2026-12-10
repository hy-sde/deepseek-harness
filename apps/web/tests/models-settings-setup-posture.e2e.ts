// Keyless browser e2e: the Models section is safe to work in while the page
// joins the provider facts. A first-run setup card holds an open
// 自定义设置 disclosure and its model rows when the credential behind it lands
// late, and a configured row's editor opens its disclosure with no wait
// between the two clicks. Both are the same requirement: the card a person is
// typing into stays on the page.
import { randomBytes } from 'node:crypto'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import type { Browser, Page } from 'playwright'
import { chromium } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest'
import { launchWebScaffold, watchConsole, WELCOME_NOTICE_COPY, type WebScaffold } from './scaffold.ts'
import { openSettings, ZH_BROWSER_LOCALE, saveFailureShot } from './support.ts'

describe('web e2e: the Models cards outlive the facts that brought them', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let tripwire: ReturnType<typeof watchConsole>
  const secret = `dsh_posture_${randomBytes(12).toString('hex')}_test`

  beforeAll(async () => {
    scaffold = await launchWebScaffold({ deepSeekMissingCredential: true, welcomeNoticePending: true })
    browser = await chromium.launch()
    // The scenario asserts the shipped Chinese copy, so the browser asks for it.
    page = await browser.newPage({ viewport: { width: 1440, height: 960 }, locale: ZH_BROWSER_LOCALE })
    tripwire = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
  }, 120_000)

  afterAll(async () => {
    await browser?.close()
    await scaffold?.close()
  })

  it('keeps a first-run setup card and its disclosure when the credential lands', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-models-setup-posture'))
    const welcome = page.getByRole('dialog', { name: WELCOME_NOTICE_COPY.zh.title })
    await welcome.waitFor({ timeout: 15_000 })
    await welcome.getByRole('button', { name: WELCOME_NOTICE_COPY.zh.continueLabel }).click()
    await welcome.waitFor({ state: 'detached', timeout: 15_000 })
    // First run continues straight to the API-key step. Dismiss it: this
    // scenario stores the credential below, from outside the page.
    const takeover = page.getByRole('dialog', { name: '添加一个 API Key 开始使用' })
    await takeover.waitFor({ timeout: 15_000 })
    await takeover.getByRole('button', { name: '稍后配置', exact: true }).click()
    await takeover.waitFor({ state: 'detached', timeout: 15_000 })

    await openSettings(page, 'zh')
    const settings = page.getByRole('dialog', { name: '设置' })
    await settings.waitFor({ timeout: 10_000 })
    await settings.getByRole('button', { name: '模型', exact: true }).click()
    // No provider can serve yet, so the official route is its open setup card.
    const keyInput = settings.getByLabel('API 密钥', { exact: true })
    await keyInput.waitFor({ timeout: 10_000 })
    await settings.getByText('自定义设置', { exact: true }).click()
    const modelId = settings.getByLabel('模型 ID 1')
    await modelId.waitFor({ timeout: 10_000 })
    // An edit the person has not saved yet: it must still be here afterwards.
    await modelId.fill('deepseek-flash-local')
    expect(await modelId.inputValue()).toBe('deepseek-flash-local')

    // The credential arrives from outside this card while it is being edited.
    await scaffold.ctx.credentials.set(credentialRef('DEEPSEEK_API_KEY'), secret)
    // The masked key in the field is the page's own confirmation that the
    // credential is now one of its facts; the mask's exact spelling belongs to
    // the credential owner, so only its marker is asserted here.
    await page.waitForFunction(() => {
      const field = document.querySelector('input[aria-label="API 密钥"]')
      return field instanceof HTMLInputElement && field.placeholder.includes('•')
    }, undefined, { timeout: 10_000 })

    expect(await settings.getByText('自定义设置', { exact: true }).count()).toBe(1)
    expect(await modelId.isVisible()).toBe(true)
    expect(await modelId.inputValue()).toBe('deepseek-flash-local')
    expect(tripwire.pageErrors).toEqual([])
  }, 60_000)

  it('opens a configured row editor and its disclosure without waiting between them', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-models-configured-disclosure'))
    const settings = page.getByRole('dialog', { name: '设置' })
    // Closing the setup card is what turns the row back into an ordinary one.
    await settings.getByRole('button', { name: '取消', exact: true }).click()
    const edit = settings.getByRole('button', { name: '编辑 DeepSeek API (deepseek-official)', exact: true })
    await edit.waitFor({ timeout: 10_000 })
    await edit.click()
    await settings.getByText('自定义设置', { exact: true }).click()
    // The card and the catalog it edits are on screen without any wait for the
    // editor's fields to settle between the two clicks.
    await settings.getByLabel('模型 ID 1').waitFor({ timeout: 10_000 })
    expect(await settings.getByText('自定义设置', { exact: true }).count()).toBe(1)
    expect(await settings.getByRole('button', { name: '保存', exact: true }).count()).toBe(1)
    expect(tripwire.pageErrors).toEqual([])
  }, 60_000)
})
