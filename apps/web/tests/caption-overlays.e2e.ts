/** Browser geometry for the settings dialog and its menus under Windows caption markers. */
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { expect, it } from 'vitest'
import { launchWebScaffold, watchConsole } from './scaffold.ts'
import { openSettings, ZH_BROWSER_LOCALE } from './support.ts'

it('keeps the settings dialog and its menus clear of the Windows caption across fullscreen transitions', async () => {
  const scaffold = await launchWebScaffold({
    profile: { packages: [] },
    extraOverlayPath: fileURLToPath(new URL('./pin-browse-picker.overlay.yml', import.meta.url)),
  })
  try {
    const browser = await chromium.launch()
    try {
      const page = await browser.newPage({ viewport: { width: 520, height: 600 }, locale: ZH_BROWSER_LOCALE })
      const console = watchConsole(page)
      await page.goto(scaffold.authenticatedUrl)
      await page.waitForSelector('[class*="frame"]')
      await page.evaluate(() => {
        document.documentElement.setAttribute('data-windows-titlebar', '')
        document.documentElement.style.setProperty('--dsh-windows-titlebar-height', '40px')
      })
      await page.setViewportSize({ width: 521, height: 600 })
      await page.locator('[data-sidebar-drawer]').waitFor({ state: 'detached' })
      await openSettings(page, 'zh')
      const settings = page.getByRole('dialog', { name: '设置', exact: true })
      const settingsMask = settings.locator('..').locator(':scope > [aria-hidden="true"]')
      const permissionText = settings.getByText('会话默认权限', { exact: true }).locator('..')
      expect(await permissionText.evaluate(el => getComputedStyle(el).paddingRight)).toBe('48px')
      const cubes = settings.getByRole('button', { name: /浅色|深色|跟随系统/ })
      const cubeBoxes = await cubes.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect()))
      expect(cubeBoxes.every(box => box.width > 0 && box.height > 0)).toBe(true)
      expect(Math.round(cubeBoxes[0]!.width)).toBe(Math.round(cubeBoxes[2]!.width))
      for (const fullscreen of [false, true, false]) {
        await page.evaluate(value => document.documentElement.toggleAttribute('data-fullscreen', value), fullscreen)
        const margin = fullscreen ? 24 : 60
        await expect.poll(async () => (await settings.boundingBox())?.y).toBe(margin)
        expect((await settings.boundingBox())?.height).toBe(600 - 2 * margin)
        expect((await settingsMask.boundingBox())?.y).toBe(fullscreen ? 0 : 40)
        expect((await settings.locator('..').boundingBox())?.height).toBe(600)
      }
      expect(await page.evaluate(() => document.elementFromPoint(300, 20)?.getAttribute('role'))).toBe('presentation')
      await page.mouse.click(300, 20)
      expect(await settings.isVisible()).toBe(true)
      await settings.getByRole('button', { name: '工作区内修改', exact: true }).click()
      const menu = page.getByRole('menu')
      await menu.waitFor()
      const menuRect = await menu.boundingBox()
      expect(menuRect?.y).toBeGreaterThanOrEqual(60)
      expect(menuRect!.y + menuRect!.height).toBeLessThanOrEqual(588)
      await page.keyboard.press('Escape')
      await menu.waitFor({ state: 'hidden' })
      expect(await settings.isVisible()).toBe(true)
      await settings.getByRole('button', { name: '关闭', exact: true }).click()
      for (const platform of ['darwin', 'browser']) {
        await page.evaluate((value) => {
          document.documentElement.removeAttribute('data-windows-titlebar')
          document.documentElement.removeAttribute('data-fullscreen')
          if (value === 'darwin') document.documentElement.setAttribute('data-platform', value)
          else document.documentElement.removeAttribute('data-platform')
        }, platform)
        // Publish the synthetic platform change through the frame's size observer.
        await page.setViewportSize({ width: platform === 'darwin' ? 520 : 521, height: 600 })
        await page.locator('[data-sidebar-drawer]').waitFor()
        await openSettings(page, 'zh')
        await expect.poll(async () => (await settings.boundingBox())?.y).toBe(platform === 'darwin' ? 68 : 0)
        expect((await settingsMask.boundingBox())?.y).toBe(0)
        expect(await permissionText.evaluate(el => getComputedStyle(el).paddingRight)).toBe(platform === 'darwin' ? '48px' : '16px')
        const cubeWidths = await cubes.evaluateAll(nodes => nodes.map(node => Math.round(node.getBoundingClientRect().width)))
        expect(new Set(cubeWidths).size).toBe(1)
        await page.keyboard.press('Escape')
        await settings.waitFor({ state: 'hidden' })
      }
      expect(console.pageErrors).toEqual([])
      expect(console.warnings).toEqual([])
    } finally { await browser.close() }
  } finally { await scaffold.close() }
})
