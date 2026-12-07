// @vitest-environment jsdom
/** The chip title: the file type's sheet, then the name the registry captured. */
import { describe, expect, it } from 'vitest'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { SnapshotAtoms } from '@deepseek-ai/dsh-client-store'
import type { SidebarRightTabInfo } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import { TextTitle } from '../src/client/TextTitle.ts'
import type { TextTitleProps } from '../src/client/TextTitle.ts'
import { mountNative, settle } from './native.ts'

function props(title: string): TextTitleProps {
  const source = createSnapshotStore<SidebarRightTabInfo | undefined>({ tab: { title } } as SidebarRightTabInfo)
  const atoms = new SnapshotAtoms()
  return { sources: { tabInfo: atoms.of(source) } } as TextTitleProps
}

describe('TextTitle', () => {
  it('draws the type sheet before the title text, sized to the chip line', async () => {
    const view = await mountNative(TextTitle, props('README.md'))
    await settle()
    const svg = view.container.querySelector('svg')
    expect(svg?.getAttribute('width')).toBe('16')
    expect(svg?.getAttribute('aria-hidden')).toBe('true')
    expect(view.container.textContent).toBe('README.md')
  })

  it('picks the sheet from the title\'s extension', async () => {
    const markdownView = await mountNative(TextTitle, props('notes.md'))
    await settle()
    const pdfView = await mountNative(TextTitle, props('paper.pdf'))
    await settle()
    const markdown = markdownView.container.querySelector('svg')?.innerHTML
    const pdf = pdfView.container.querySelector('svg')?.innerHTML
    expect(markdown).not.toBe(pdf)
  })
})
