// @vitest-environment jsdom
import { BrowserHost } from '@effect/ui/html'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { AtomRegistry } from 'effect/reactivity'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { WHALE_ARTWORK } from '../src/client/home-whale/artwork.ts'
import { PixelWhale } from '../src/client/home-whale/PixelWhale.ts'
import { attachPixelWhale } from '../src/client/home-whale/renderer.ts'

vi.mock('../src/client/home-whale/renderer.ts', () => ({ attachPixelWhale: vi.fn() }))

const attach = vi.mocked(attachPixelWhale)

function handle() {
  const whale = { play: vi.fn(), dispose: vi.fn() }
  attach.mockReturnValueOnce(whale)
  return whale
}

afterEach(() => {
  vi.restoreAllMocks()
  document.body.replaceChildren()
  attach.mockReset()
})

/** Content fixture: blank space with a control and a composer card. */
const Body = Html.component({
  name: 'PixelWhaleTestBody', props: Schema.Struct({}), model: Schema.Void, message: Schema.Never,
}).make({
  init: () => undefined,
  update: $ => $.model,
  view: h => h.section.attr('data-testid', 'blank').children(
    h.button.attr('type', 'button').children('control'),
    h.div.attr('data-composer-card', '').children(h.span.children('card')),
    h.p.attr('data-testid', 'text').children('selectable headline'),
  ),
})

/** Host wrapper supplying the frame's owner props and native content. */
const Frame = Html.component({
  name: 'PixelWhaleTestFrame', props: componentProps<{ hero: boolean }>(),
  model: Schema.Void, message: Schema.Never,
}).make({
  init: () => undefined,
  update: $ => $.model,
  view: h => PixelWhale(h, { props: { hero: h.props.hero, children: Body(h, { props: {} }) } }),
})

const settle = Effect.promise(() => {
  const { promise, resolve } = Promise.withResolvers<undefined>()
  setTimeout(() => { resolve(undefined) }, 20)
  return promise
})

async function mount(hero = true) {
  const container = document.body.appendChild(document.createElement('div'))
  const root = await Effect.runPromise(BrowserHost.mountEffect(Frame, { hero }, container).pipe(Effect.provide(AtomRegistry.layer)))
  return { container, root }
}

function click(target: Element | null, button = 0) {
  target?.dispatchEvent(new MouseEvent('click', { bubbles: true, button }))
}

describe('pixel whale frame layer', () => {
  it('attaches the artwork to a canvas before its content and releases it on unmount', async () => {
    const whale = handle()
    const { container } = await mount()
    const canvas = container.querySelector('canvas')
    expect(canvas?.getAttribute('aria-hidden')).toBe('true')
    expect(canvas?.nextElementSibling?.textContent).toContain('control')
    expect(attach).toHaveBeenCalledExactlyOnceWith(canvas, WHALE_ARTWORK, expect.stringContaining('breach-atlas'))
    container.dispatchEvent(new Event('x'))
    whale.dispose()
    expect(whale.dispose).toHaveBeenCalled()
  })

  it('wraps its content without decoration outside the blank home', async () => {
    const whale = handle()
    const { container, root } = await mount()
    root.setProps({ hero: false })
    await Effect.runPromise(settle)
    expect(container.querySelector('canvas')).toBeNull()
    expect(container.textContent).toContain('control')
    expect(whale.dispose).toHaveBeenCalledOnce()
    click([...container.querySelectorAll('*')].find(node => node.textContent === 'control') ?? null)
    expect(whale.play).not.toHaveBeenCalled()
  })

  it('plays only for primary clicks on blank space inside its own frame', async () => {
    const whale = handle()
    const { container } = await mount()
    const button = [...container.querySelectorAll('button')].find(node => node.textContent === 'control')
    click(button)
    click(container.querySelector('[data-composer-card] span'))
    click(container.querySelector('[data-testid="text"]'), 2)
    // A click outside the frame never reaches its gesture.
    const outside = document.body.appendChild(document.createElement('p'))
    click(outside)
    expect(whale.play).not.toHaveBeenCalled()
    click(container.querySelector('[data-testid="text"]'))
    expect(whale.play).toHaveBeenCalledOnce()
  })

  it('does not play when the click ends a text selection made inside its frame', async () => {
    const whale = handle()
    const { container } = await mount()
    const text = container.querySelector('[data-testid="text"]')!
    const selection = window.getSelection()!
    selection.selectAllChildren(text)
    click(text)
    expect(whale.play).not.toHaveBeenCalled()
    // A selection left elsewhere in the document does not block playback.
    const outside = document.body.appendChild(document.createElement('p'))
    outside.textContent = 'elsewhere'
    selection.selectAllChildren(outside)
    click(text)
    expect(whale.play).toHaveBeenCalledOnce()
    selection.removeAllRanges()
    click(text)
    expect(whale.play).toHaveBeenCalledTimes(2)
  })

  it('plays when the document exposes no selection', async () => {
    const whale = handle()
    vi.spyOn(window, 'getSelection').mockReturnValue(null)
    const { container } = await mount()
    click(container.querySelector('[data-testid="text"]'))
    expect(whale.play).toHaveBeenCalledOnce()
  })
})
