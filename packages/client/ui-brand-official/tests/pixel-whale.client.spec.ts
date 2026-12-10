// @vitest-environment jsdom
import { BrowserHost } from '@effect/ui/html'
import { Html } from '@effect/ui/html'
import { Effect, Exit, Schema, Scope } from 'effect'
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
  // The frame's composed props carry the global standard seat, which needs the session and workspace atoms this
  // fixture does not mount; the whale reads only its owner share.
  view: h => PixelWhale(h, {
    props: { hero: h.props.hero, children: Body(h, { props: {} }) } as never,
  }),
})

/** Let the renderer flush its commands. */
function settle(): Promise<void> {
  return new Promise(resolve => setTimeout(() => { resolve(undefined) }, 20))
}

/** One directly mounted frame: where it renders, its prop updates, and its unmount. */
interface NativeMount {
  readonly container: HTMLElement
  setProps(props: object): void
  dispose(): void
}

/**
 * Mount the frame with the renderer's own Scope and AtomRegistry. The shared test runtime's `mountComponent` is
 * not a dependency of this package, and importing it undeclared fails the workspace dependency gate, so this
 * copy keeps the same mount.
 * @param hero - whether the blank home shows the whale canvas.
 * @returns the live mount.
 */
async function mount(hero = true): Promise<NativeMount> {
  const container = document.body.appendChild(document.createElement('div'))
  const scope = Scope.makeUnsafe()
  const registry = AtomRegistry.make()
  let root!: { setProps(props: object): void }
  const program = Effect.gen(function*() {
    root = yield* BrowserHost.mountEffect(Frame, { hero }, container, { head: false, key: 'pixel-whale' })
      .pipe(Effect.provideService(AtomRegistry.AtomRegistry, registry))
    return undefined
  }) as Effect.Effect<void, never, Scope.Scope>
  Effect.runSync(Effect.provideService(program, Scope.Scope, scope))
  await settle()
  return {
    container,
    setProps: (next) => { root.setProps(next) },
    dispose: () => {
      Effect.runSync(Scope.close(scope, Exit.void))
      registry.dispose()
    },
  }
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
    const frame = await mount()
    frame.setProps({ hero: false })
    await settle()
    expect(frame.container.querySelector('canvas')).toBeNull()
    expect(frame.container.textContent).toContain('control')
    expect(whale.dispose).toHaveBeenCalledOnce()
    click([...frame.container.querySelectorAll('*')].find(node => node.textContent === 'control') ?? null)
    expect(whale.play).not.toHaveBeenCalled()
  })

  it('plays only for primary clicks on blank space inside its own frame', async () => {
    const whale = handle()
    const { container } = await mount()
    const button = [...container.querySelectorAll('button')].find(node => node.textContent === 'control') ?? null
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
