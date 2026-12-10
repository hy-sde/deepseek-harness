// @vitest-environment jsdom
/** The masked credential renderer: reveal control, accessible names, and reset to masked. */
import { afterEach, describe, expect, it } from 'vitest'
import { makeTranslate, mountComponent, settle, type ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import { SecretText, type SecretTextProps } from '../src/client/SecretText.ts'
import { en, zh } from '../src/client/locales.ts'

/** The seats this spec drives; the renderer supplies the standard kit when a slot renders the component. */
type Props = Pick<SecretTextProps, 'node' | 'raw' | 'interactive' | 't'>

const mounts: ComponentMount<Props>[] = []
afterEach(async () => {
  for (const mount of mounts.splice(0).reverse()) await mount.dispose()
})

// Assembled at run time so the repository holds no literal in a credential format.
const KEY = ['sk', '-', '0123456789abcdef0123456789abcdef'].join('')
const OTHER = ['sk', '-', 'fedcba9876543210fedcba9876543210'].join('')
const masked = (value: string): string => value.slice(0, 8) + '*'.repeat(value.length - 8)

function props(raw: string, interactive: boolean, dictionary: Record<string, string> = zh): Props {
  return {
    node: { id: 'secret', start: 0, end: raw.length, data: { masked: masked(raw) } },
    raw, interactive, t: makeTranslate(dictionary),
  }
}

async function mount(raw: string, interactive: boolean, dictionary: Record<string, string> = zh) {
  const view = await mountComponent(SecretText, props(raw, interactive, dictionary))
  mounts.push(view)
  return view
}

const secret = (view: ComponentMount<Props>): string => view.container.querySelector('[data-secret]')!.textContent ?? ''
const button = (view: ComponentMount<Props>, label: string): HTMLButtonElement | null =>
  view.container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)

describe('SecretText', () => {
  it('draws only the masked form without a control in non-interactive text', async () => {
    const view = await mount(KEY, false)
    expect(secret(view)).toBe(masked(KEY))
    expect(view.container.querySelector('button')).toBeNull()
  })

  it('reveals and hides the value from its own control', async () => {
    const view = await mount(KEY, true)
    expect(secret(view)).toBe(masked(KEY))
    const reveal = button(view, '显示密钥')!
    expect(reveal.getAttribute('aria-pressed')).toBe('false')
    expect(reveal.querySelector('svg')).not.toBeNull()

    reveal.click()
    await settle()
    expect(secret(view)).toBe(KEY)
    const hide = button(view, '隐藏密钥')!
    expect(hide.getAttribute('aria-pressed')).toBe('true')

    hide.click()
    await settle()
    expect(secret(view)).toBe(masked(KEY))
  })

  it('starts masked again when a different credential reuses the same element', async () => {
    const view = await mount(KEY, true, en)
    button(view, 'Show secret')!.click()
    await settle()
    view.setProps(props(OTHER, true, en))
    await settle()
    expect(secret(view)).toBe(masked(OTHER))
    expect(button(view, 'Show secret')!.getAttribute('aria-pressed')).toBe('false')
  })
})
