// @vitest-environment jsdom
/** Text interaction controller: selection dispatch, placement, and dismissal. */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { TextInteraction } from '../src/client/chat/text-interaction.ts'

beforeAll(() => {
  const proto = Range.prototype as { getClientRects(): DOMRectList; getBoundingClientRect(): DOMRect }
  if (typeof proto.getClientRects !== 'function') {
    proto.getClientRects = () => [] as Partial<DOMRectList> as DOMRectList
  }
  if (typeof proto.getBoundingClientRect !== 'function') {
    proto.getBoundingClientRect = () => new DOMRect(0, 0, 10, 10)
  }
})

function scenario() {
  const root = document.createElement('div')
  root.style.position = 'relative'
  const source = document.createElement('p')
  source.setAttribute('data-text-interaction-source', '')
  source.textContent = 'select me'
  root.append(source)
  const surface = document.createElement('div')
  surface.style.position = 'absolute'
  root.append(surface)
  document.body.append(root)
  root.getBoundingClientRect = () => new DOMRect(0, 0, 300, 200)
  source.getBoundingClientRect = () => new DOMRect(0, 0, 100, 20)
  surface.getBoundingClientRect = () => new DOMRect(0, 0, 80, 30)
  return { root, source, surface }
}

let dispose: (() => void) | undefined
afterEach(() => {
  dispose?.()
  dispose = undefined
  document.body.replaceChildren()
})

describe('TextInteraction', () => {
  it('dispatches the selected text, places the surface, and dismisses', async () => {
    const { root, source, surface } = scenario()
    const dispatchInteraction = vi.fn(() => 'owner')
    const interaction = new TextInteraction()
    interaction.attach(root, surface)
    interaction.commit({ dispatchInteraction, registeredIds: ['owner'] })
    dispose = interaction.mount()
    const selection = document.getSelection()
    const range = document.createRange()
    range.selectNodeContents(source)
    selection?.removeAllRanges()
    selection?.addRange(range)
    document.dispatchEvent(new Event('selectionchange'))
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 20))
    expect(dispatchInteraction).toHaveBeenCalledWith(expect.objectContaining({ trigger: 'selection', hasSelection: true }))
    expect(interaction.snapshot?.id).toBe('owner')
    expect(surface.style.visibility).toBe('visible')
    interaction.dismiss()
    expect(interaction.snapshot).toBeNull()
    expect(surface.style.visibility).toBe('hidden')
  })

  it('dismisses when the owning plugin disappears', () => {
    const { root, surface } = scenario()
    const interaction = new TextInteraction()
    interaction.attach(root, surface)
    interaction.commit({
      dispatchInteraction: () => 'owner',
      registeredIds: ['owner'],
    })
    dispose = interaction.mount()
    interaction.commit({ dispatchInteraction: () => 'owner', registeredIds: [] })
    expect(interaction.snapshot).toBeNull()
  })
})
