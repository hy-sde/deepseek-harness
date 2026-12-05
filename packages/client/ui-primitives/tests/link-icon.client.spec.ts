// @vitest-environment jsdom
import { renderNativeIcon } from './native-icons.ts'
import { describe, expect, it } from 'vitest'
import { LinkIconMedium, LinkIconRegular, classifyLinkPath, type LinkIconKind } from '../src/LinkIcon.ts'

describe('classifyLinkPath', () => {
  it.each([
    ['src/markdown/render.tsx', 'code'],
    ['styles/site.scss', 'code'],
    ['site/index.html', 'code'],
    ['data/export.CSV', 'document'],
    ['data/export.tsv', 'document'],
    ['shots/hero.png', 'image'],
    ['report.xlsm', 'document'],
    ['report.xlsb', 'document'],
    ['template.xltx', 'document'],
    ['sheet.ods', 'document'],
    ['template.ots', 'document'],
    ['budget.numbers', 'document'],
    ['deck.key', 'document'],
    ['letter.rtf', 'document'],
    ['letter.odt', 'document'],
    ['letter.pages', 'document'],
    ['report.pdf', 'document'],
    ['budget.xlsx', 'document'],
    ['deck.pptx', 'document'],
    ['notes.md', 'other'],
    ['clip.mp4', 'other'],
    ['notes.unknownext', 'other'],
    ['Makefile', 'other'],
    ['README', 'other'],
    ['C:\\work\\summary.docx', 'document'],
    ['archive.tar/.hidden', 'other'],
  ] as [string, LinkIconKind][])('%s → %s', (path, kind) => {
    expect(classifyLinkPath(path)).toBe(kind)
  })
})

describe('LinkIcon', () => {
  const kinds: LinkIconKind[] = ['url', 'folder', 'code', 'image', 'document', 'other']

  it.each(kinds)('%s renders a distinct aria-hidden svg with currentColor artwork only', async (kind) => {
    const { container } = (await renderNativeIcon(LinkIconRegular, { kind: kind }))
    const svg = container.querySelector('svg')!
    expect(svg).not.toBeNull()
    expect(svg.getAttribute('aria-hidden')).toBe('true')
    const markup = container.innerHTML
    expect(markup).not.toMatch(/#[0-9a-fA-F]{3,8}"/)
    expect(markup).toContain('currentColor')
  })

  it('every kind draws its own glyph', async () => {
    const paths = await Promise.all(kinds.map(async (kind) => {
      const { container } = (await renderNativeIcon(LinkIconRegular, { kind: kind }))
      return container.querySelector('path')!.getAttribute('d')
    }))
    expect(new Set(paths).size).toBe(kinds.length)
  })

  it('defaults to the 14px inline link seat; size and className land on the svg', async () => {
    const { container } = (await renderNativeIcon(LinkIconRegular, { kind: "url" }))
    expect(container.querySelector('svg')!.getAttribute('width')).toBe('14')
    const sized = (await renderNativeIcon(LinkIconRegular, { kind: "folder", size: 20, className: "x" }))
    const svg = sized.container.querySelector('svg')!
    expect(svg.getAttribute('width')).toBe('20')
    expect(svg.getAttribute('height')).toBe('20')
    expect(svg.classList.contains('x')).toBe(true)
  })

  it('offers medium artwork with a 1.3px stroke', async () => {
    const { container } = (await renderNativeIcon(LinkIconMedium, { kind: "url" }))
    expect(container.querySelector('svg')?.getAttribute('stroke-width')).toBe('1.3')
  })
})

/** One host per mapped site, plus aliases that must resolve to a mark already listed. */
const SITE_URLS: string[] = [
  'https://github.com/org/repo',
  'https://gist.github.com/abc',
  'https://org.github.io/repo',
  'https://raw.githubusercontent.com/org/repo/main/a.ts',
  'https://gitlab.com/org/repo',
  'https://www.npmjs.com/package/x',
  'https://pypi.org/project/x',
  'https://stackoverflow.com/q/1',
  'https://developer.mozilla.org/en-US/docs/Web',
  'https://en.wikipedia.org/wiki/Harness',
  'https://news.ycombinator.com/item?id=1',
  'https://youtu.be/dQw4w9WgXcQ',
  'https://x.com/x',
  'https://www.bilibili.com/video/BV1',
  'https://zhuanlan.zhihu.com/p/1',
  'https://juejin.cn/post/1',
  'https://blog.csdn.net/post/1',
  'https://www.google.com/search?q=1',
  'https://baike.baidu.com/item/1',
  'https://duckduckgo.com/?q=1',
  'https://www.tiktok.com/@x',
  'https://www.netflix.com/title/1',
  'https://open.spotify.com/track/1',
  'https://www.facebook.com/x',
  'https://www.instagram.com/x',
  'https://www.reddit.com/r/x',
  'https://t.me/x',
  'https://weixin.qq.com/x',
  'https://im.qq.com/x',
  'https://wa.me/1',
  'https://weibo.com/x',
  'https://item.taobao.com/item.htm?id=1',
  'https://www.aliexpress.com/item/1',
  'https://www.ebay.com/itm/1',
  'https://www.quora.com/q/1',
  'https://www.v2ex.com/t/1',
  'https://www.apple.com/mac',
]

/** The single path data of the mark a URL renders. */
async function glyphPath(href: string): Promise<string> {
  const { container } = (await renderNativeIcon(LinkIconMedium, { kind: "url", href: href }))
  return container.querySelector('path')!.getAttribute('d')!
}

describe('LinkIcon site marks', () => {
  it('draws each mapped site its own mark, not the globe', async () => {
    const globe = (await renderNativeIcon(LinkIconMedium, { kind: "url" })).container.querySelector('path')!.getAttribute('d')
    const marks = await Promise.all(SITE_URLS.map(glyphPath))
    expect(marks).not.toContain(globe)
    // Thirty-seven destinations, thirty-four mapped sites: the three extra
    // GitHub hosts share the GitHub mark, and any other number means the site
    // list grew without this expectation moving with it.
    expect(new Set(marks).size).toBe(34)
  })

  it('resolves the aliases of one site to the same mark', async () => {
    const github = (await glyphPath('https://github.com/org/repo'))
    expect((await glyphPath('https://gist.github.com/abc'))).toBe(github)
    expect((await glyphPath('https://org.github.io/repo'))).toBe(github)
    expect((await glyphPath('https://raw.githubusercontent.com/org/repo/main/a.ts'))).toBe(github)
    expect((await glyphPath('https://www.npmjs.com/package/x'))).toBe((await glyphPath('https://npmjs.com/package/x')))
    expect((await glyphPath('https://en.wikipedia.org/wiki/Harness'))).toBe((await glyphPath('https://www.wikipedia.org')))
    expect((await glyphPath('https://youtu.be/dQw4w9WgXcQ'))).toBe((await glyphPath('https://m.youtube.com/watch?v=1')))
    expect((await glyphPath('https://twitter.com/x'))).toBe((await glyphPath('https://x.com/x')))
    expect((await glyphPath('https://telegram.org/x'))).toBe((await glyphPath('https://t.me/x')))
    expect((await glyphPath('https://whatsapp.com/x'))).toBe((await glyphPath('https://wa.me/1')))
  })

  it('keeps the longer suffix mark for a subdomain of a mapped host', async () => {
    // weixin.qq.com ends in qq.com as well, so the longest match has to win.
    expect((await glyphPath('https://weixin.qq.com/x'))).not.toBe((await glyphPath('https://im.qq.com/x')))
  })

  it.each([
    ['no destination', undefined],
    ['an unknown host', 'https://example.com/a'],
    ['a host that only ends in a mapped name', 'https://notgithub.com/a'],
    ['a non-http scheme', 'mailto:owner@example.com'],
    ['a destination that is not a URL', 'src/index.ts'],
    ['a single-label host', 'https:///a'],
  ])('keeps the globe for %s', async (_case, href) => {
    const globe = (await renderNativeIcon(LinkIconMedium, { kind: "url" })).container.querySelector('svg')!.outerHTML
    expect((await renderNativeIcon(LinkIconMedium, { kind: "url", href: href })).container.querySelector('svg')!.outerHTML).toBe(globe)
  })

  it('ignores the destination for file categories', async () => {
    const plain = (await renderNativeIcon(LinkIconMedium, { kind: "code" })).container.querySelector('svg')!.outerHTML
    expect((await renderNativeIcon(LinkIconMedium, { kind: "code", href: "https://github.com/a" })).container.querySelector('svg')!.outerHTML).toBe(plain)
  })

  it('sizes the site mark through the shared seat', async () => {
    const { container } = (await renderNativeIcon(LinkIconMedium, { kind: "url", href: "https://github.com/a", size: 20, className: "x" }))
    const svg = container.querySelector('svg')!
    expect(svg.getAttribute('width')).toBe('20')
    expect(svg.getAttribute('height')).toBe('20')
    expect(svg.classList.contains('x')).toBe(true)
    expect(svg.getAttribute('aria-hidden')).toBe('true')
    expect(container.innerHTML).toContain('currentColor')
    expect(container.innerHTML).not.toMatch(/#[0-9a-fA-F]{3,8}"/)
  })
})
