// @vitest-environment jsdom
/** The chip title: the folder sheet, then the type's label. */
import { afterEach, describe, expect, it } from 'vitest'
import { cleanupMounts, renderNative } from './native-view.client.ts'
import { FilesTitle } from '../src/client/FilesTitle.ts'

afterEach(() => cleanupMounts())

/** The framework seats the title reads: its tab through the standard source, bound to an atom. */
function props(title: string) {
  return {
    sources: { tabInfo: { getSnapshot: () => ({ tab: { title } }), subscribe: () => () => {} } },
    useRemoteAccess: () => true,
  }
}

describe('FilesTitle', () => {
  it('draws the folder sheet before the title text, sized to the chip line', async () => {
    const { container } = await renderNative(FilesTitle, props('文件'))
    const svg = container.querySelector('svg')
    expect(svg?.getAttribute('width')).toBe('16')
    expect(svg?.getAttribute('aria-hidden')).toBe('true')
    expect(container.textContent).toBe('文件')
  })
})
