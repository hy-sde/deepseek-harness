// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest'
import { mountComponent } from '@deepseek-ai/dsh-client-test-runtime'
import { DropOverlay } from '../src/DropOverlay.ts'

afterEach(() => { document.body.replaceChildren() })

function status(): HTMLElement {
  const overlay = document.querySelector<HTMLElement>('[role="status"]')
  if (overlay === null) throw new Error('drop overlay is not rendered')
  return overlay
}

describe('DropOverlay', () => {
  it('portals the invitation with its title and limits desc to the body', async () => {
    const view = await mountComponent(DropOverlay as never, {
      disabled: false,
      labels: { title: '图片拖动到此处即可添加', desc: '最多 20 张，每张 5MB' },
    })
    const overlay = status()
    expect(overlay.parentElement).toBe(document.body)
    expect(overlay.textContent).toContain('图片拖动到此处即可添加')
    expect(overlay.textContent).toContain('最多 20 张，每张 5MB')
    await view.dispose()
    expect(document.querySelector('[role="status"]')).toBeNull()
  })

  it('omits the desc line when none is resolved', async () => {
    const view = await mountComponent(DropOverlay as never, {
      disabled: false,
      labels: { title: '图片拖动到此处即可添加' },
    })
    expect(status().textContent).toBe('图片拖动到此处即可添加')
    await view.dispose()
  })

  it('drops the desc and switches the illustration while disabled', async () => {
    const enabled = await mountComponent(DropOverlay as never, {
      disabled: false,
      labels: { title: '拖入', desc: '限制' },
    })
    const enabledSvg = status().querySelector('svg')!.innerHTML
    await enabled.dispose()
    const disabled = await mountComponent(DropOverlay as never, {
      disabled: true,
      labels: { title: '当前无法添加图片', desc: '限制' },
    })
    const overlay = status()
    expect(overlay.textContent).toBe('当前无法添加图片')
    expect(overlay.querySelector('svg')!.innerHTML).not.toBe(enabledSvg)
    await disabled.dispose()
  })
})
