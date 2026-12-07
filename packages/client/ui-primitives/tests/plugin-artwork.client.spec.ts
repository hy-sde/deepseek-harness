// @vitest-environment jsdom
import { renderNativeIcon, renderNativeIcons } from './native-icons.ts'
import { describe, expect, it } from 'vitest'
import {
  PluginArtworkDefault, PluginArtworkLoop, PluginArtworkSearch, PluginArtworkSubagent, PluginArtworkTerminal,
} from '../src/plugin-artwork.ts'
import { GuideArtworkBrowser, GuideArtworkFiles } from '../src/guide-artwork.ts'

const artworks = {
  GuideArtworkBrowser,
  GuideArtworkFiles,
  PluginArtworkTerminal,
  PluginArtworkLoop,
  PluginArtworkSubagent,
  PluginArtworkSearch,
  PluginArtworkDefault,
} as const

describe('plugin artwork', () => {
  it.each(Object.entries(artworks))('%s renders its 36-viewBox svg honoring size and className', async (_name, Artwork) => {
    const { container } = (await renderNativeIcon(Artwork, { size: 30, className: 'deco' }))
    const svg = container.querySelector('svg')
    expect(svg?.getAttribute('viewBox')).toBe('0 0 36 36')
    expect(svg?.getAttribute('width')).toBe('30')
    expect(svg?.getAttribute('height')).toBe('30')
    expect(svg?.getAttribute('class')).toBe('deco')
  })

  it('clips the search ring through its per-instance clipPath around the conic-gradient div', async () => {
    const { container } = (await renderNativeIcon(PluginArtworkSearch, {  }))
    const clipId = container.querySelector('clipPath')?.id ?? ''
    expect(clipId).not.toBe('')
    expect(container.querySelector('g[clip-path]')?.getAttribute('clip-path')).toBe(`url(#${clipId})`)
    expect(container.querySelector('foreignObject div')).not.toBeNull()
  })

  it('pairs the search green with the loop upper-right blue-violet in its ring and handle', async () => {
    const { container } = (await renderNativeIcon(PluginArtworkSearch, {  }))
    const ring = container.querySelector<HTMLElement>('foreignObject div')
    expect(ring?.style.background).toBe('conic-gradient(from 90deg, rgb(65, 225, 172) 0deg, rgb(101, 142, 255) 62.0619deg, rgb(65, 225, 172) 360deg)')
    expect(container.querySelector('path[stroke]')?.getAttribute('stroke')).toBe('#658EFF')
  })

  it('uses light blue for both terminal strokes', async () => {
    const { container } = (await renderNativeIcon(PluginArtworkTerminal, {  }))
    const strokes = [...container.querySelectorAll('path')].map(path => path.getAttribute('stroke'))
    expect(strokes).toEqual(['#679EFE', '#679EFE'])
    expect(container.querySelector('linearGradient')).toBeNull()
  })

  it.each(Object.entries(artworks))('%s renders at 36 by default and repeats without document-global ids', async (_name, Artwork) => {
    const { container } = (await renderNativeIcons(h => [Artwork(h, { key: 'instance-0', props: {  } }), Artwork(h, { key: 'instance-1', props: {  } })]))
    for (const svg of container.querySelectorAll('svg')) expect(svg.getAttribute('width')).toBe('36')
    const ids = [...container.querySelectorAll('[id]')].map(node => node.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const reference of container.querySelectorAll('[fill^="url("], [stroke^="url("], [clip-path^="url("]')) {
      const target = (reference.getAttribute('fill') ?? reference.getAttribute('stroke') ?? reference.getAttribute('clip-path') ?? '').slice('url(#'.length, -1)
      expect(ids).toContain(target)
    }
  })
})
