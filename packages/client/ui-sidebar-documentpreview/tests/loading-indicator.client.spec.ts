// @vitest-environment jsdom
/** Document loading text and compact additional-page feedback. */
import { describe, expect, it } from 'vitest'
import { LoadingIndicator } from '@deepseek-ai/dsh-client-ui-primitives'
import { mountView } from './native.ts'

describe('LoadingIndicator', () => {
  it('shows the localized document status with a larger spinner', async () => {
    const view = await mountView(h => LoadingIndicator(h, { label: '文档渲染中...' }))
    const status = view.container.querySelector<HTMLElement>('[role="status"]')!
    expect(status.getAttribute('aria-label')).toBe('文档渲染中...')
    expect(status.textContent).toBe('文档渲染中...')
    expect(status.querySelector('svg')?.getAttribute('width')).toBe('28')
  })

  it('keeps additional-page loading compact and accessible', async () => {
    const view = await mountView(h => LoadingIndicator(h, { label: 'Reading…', inline: true }))
    const status = view.container.querySelector<HTMLElement>('[role="status"]')!
    expect(status.textContent).toBe('')
    expect(status.getAttribute('aria-label')).toBe('Reading…')
    expect(status.querySelector('[data-state="ongoing"]')).not.toBeNull()
  })
})
