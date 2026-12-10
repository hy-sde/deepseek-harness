// @vitest-environment jsdom
/** Chat fence layers: math fallback while streaming and diff rows when settled. */
import { afterEach, describe, expect, it } from 'vitest'
import { DiffFenceLayer, MathFenceLayer } from '../src/client/fence/FenceLayers.ts'
import { mountNative, settle, text } from './native.ts'
import type { NativeMount } from './native.ts'

const t = (key: string) => key === 'code.copy' ? 'Copy' : key

let mounted: NativeMount | undefined
afterEach(async () => {
  await mounted?.dispose()
  mounted = undefined
  document.body.replaceChildren()
})

describe('fence layers', () => {
  it('keeps the inner content while a math fence streams', async () => {
    mounted = await mountNative(MathFenceLayer, { code: '\\frac{1}{2}', streaming: true, children: undefined, t })
    await settle()
    expect(mounted.container.querySelector('.katex')).toBeNull()
    expect(text(mounted.container)).toBe('')
  })

  it('renders settled math through KaTeX', async () => {
    mounted = await mountNative(MathFenceLayer, { code: '\\frac{1}{2}', streaming: false, children: undefined, t })
    await settle()
    expect(mounted.container.querySelector('.katex')).not.toBeNull()
  })

  it('renders unified-diff rows for a diff fence', async () => {
    mounted = await mountNative(DiffFenceLayer, {
      lang: 'diff',
      code: '--- a\n+++ b\n@@ -1 +1 @@\n-old\n+new',
      streaming: false,
      t,
    })
    await settle()
    expect(text(mounted.container)).toContain('new')
    expect(mounted.container.querySelector('span.line')).not.toBeNull()
  })
})
