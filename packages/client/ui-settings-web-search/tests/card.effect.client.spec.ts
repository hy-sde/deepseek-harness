// @vitest-environment jsdom
/**
 * The web-search Effect page: its API switch, key control, two fields, and
 * their resets, driven through the same props face as the React peer.
 */

import { describe, expect, it, vi } from 'vitest'
import { EffectRenderer, type EffectHostFace } from '@deepseek-ai/dsh-client-ui-renderer/src/client/effect-renderer.ts'
import type { SettingsFieldState, SettingsFormShell } from '@deepseek-ai/dsh-client-ui-primitives'
import { WebSearchCardEffect, type WebSearchCardEffectProps, type WebSearchCardRead } from '../src/client/WebSearchCard.component.ts'
import type { WebSearchCardState } from '../src/client/web-search-card-controller.ts'
import { en, zh } from '../src/client/locales.ts'

const settle = () => new Promise(resolve => setTimeout(resolve, 50))

const t = ((key: keyof typeof en) => en[key]) as WebSearchCardRead

const settled: SettingsFormShell = { available: true, writable: true, dirty: false, invalid: false, saving: false, failed: false }

function field(text: string, rest: Partial<SettingsFieldState> = {}): SettingsFieldState {
  return { text, overridden: false, invalid: false, ...rest }
}

const endpoints = {
  messages: field(''),
  api: field('https://api.deepseek.com/v1/tools'),
}

function cardActions() {
  return { edit: vi.fn(), resetField: vi.fn(), setSearchApi: vi.fn(), save: vi.fn(), discard: vi.fn() }
}

let containers: Array<HTMLElement> = []

async function mountWebSearch(state: Partial<WebSearchCardState> = {}) {
  const full: WebSearchCardState = {
    ...settled,
    apiSwitchAvailable: true,
    apiSwitchBlocked: state.invalid === true || state.failed === true,
    baseURL: state.useSearchApi === true ? endpoints.api : endpoints.messages,
    useSearchApi: false,
    maxUses: field('5'),
    count: field('10'),
    apiKey: field(''),
    apiKeyConfigured: false,
    apiKeyWritable: true,
    ...state,
  }
  const actions = cardActions()
  const props: WebSearchCardEffectProps = { view: 'page', state: full, actions, t }
  const container = document.body.appendChild(document.createElement('div'))
  containers.push(container)
  const host: EffectHostFace = {
    entries: () => [{ component: WebSearchCardEffect, options: {} }],
    rootBinding: () => ({ key: undefined, hooks: {}, keyedHooks: {}, props: props as unknown as Record<string, unknown> }),
    localeSeat: () => undefined,
    storeSnapshotOf: () => undefined,
  }
  const mount = new EffectRenderer(host).mount('webSearchCard.effect', container)
  await settle()
  return { mount, container, actions }
}

const input = (container: HTMLElement, label: string) =>
  [...container.querySelectorAll('input')].find(el =>
    [...document.querySelectorAll(`label[for="${el.id}"]`)].some(l => l.textContent?.includes(label)),
  )!

const button = (container: HTMLElement, name: string) =>
  [...container.querySelectorAll('button')].find(el => el.textContent?.includes(name))!

const text = (container: HTMLElement, copy: string) =>
  [...container.querySelectorAll('p, span')].find(el => el.textContent === copy)


describe('WebSearchCard effect', () => {
  function teardown() {
    for (const container of containers) container.remove()
    containers = []
  }

  it('renders its one-liner alone in the summary view', async () => {
    const props: WebSearchCardEffectProps = {
      view: 'summary',
      state: { ...settled, baseURL: endpoints.messages, apiSwitchAvailable: true, apiSwitchBlocked: false, useSearchApi: false, maxUses: field('5'), count: field('10'), apiKey: field(''), apiKeyConfigured: false, apiKeyWritable: true },
      actions: cardActions(),
      t,
    }
    const container = document.body.appendChild(document.createElement('div'))
    containers.push(container)
    const host: EffectHostFace = {
      entries: () => [{ component: WebSearchCardEffect, options: {} }],
      rootBinding: () => ({ key: undefined, hooks: {}, keyedHooks: {}, props: props as unknown as Record<string, unknown> }),
      localeSeat: () => undefined,
      storeSnapshotOf: () => undefined,
    }
    const mount = new EffectRenderer(host).mount('webSearchCard.effect', container)
    await settle()

    expect(container.textContent).toBe(en.description)
    expect(container.querySelector('input')).toBeNull()
    mount.dispose()
    teardown()
  })

  it('reports whether a key is configured without ever showing one', async () => {
    const { container } = await mountWebSearch({ apiKeyConfigured: true })
    const key = input(container, en.apiKey)

    expect(text(container, en.apiKeySet)).toBeTruthy()
    expect(key).toHaveProperty('type', 'password')
    expect(key).toHaveProperty('value', '')
    teardown()
  })

  it('keeps the key control usable while the settings document is read-only', async () => {
    const { container, actions, mount } = await mountWebSearch({ writable: false })
    const key = input(container, en.apiKey)

    expect(key).toHaveProperty('disabled', false)
    expect(input(container, en.baseUrl)).toHaveProperty('disabled', true)
    expect(
      [...container.querySelectorAll('button[role=switch]')].at(-1),
    ).toHaveProperty('disabled', true)

    mount.send({ _tag: 'Edited', field: 'apiKey', text: 'ds-secret' })

    expect(actions.edit).toHaveBeenCalledWith('apiKey', 'ds-secret')
    teardown()
  })

  it('disables the key control when the reference itself is not writable', async () => {
    // A key coming from the process environment: the settings document is
    // writable, the credential is not.
    const { container } = await mountWebSearch({ apiKeyConfigured: true, apiKeyWritable: false })

    expect(input(container, en.apiKey)).toHaveProperty('disabled', true)
    expect(input(container, en.baseUrl)).toHaveProperty('disabled', false)
    teardown()
  })

  it('stages the endpoint, the search budget, and their resets', async () => {
    const { container, actions, mount } = await mountWebSearch({
      baseURL: field('https://search.test/v1', { overridden: true }),
      maxUses: field('3', { overridden: true }),
    })

    mount.send({ _tag: 'Edited', field: 'baseURL', text: 'https://other.test' })
    mount.send({ _tag: 'Edited', field: 'maxUses', text: '4' })
    const resets = [...container.querySelectorAll('button')].filter(el => el.textContent === en.reset)
    expect(resets).toHaveLength(2)
    for (const reset of resets) reset.click()

    expect(actions.edit.mock.calls).toEqual([
      ['baseURL', 'https://other.test'],
      ['maxUses', '4'],
    ])
    expect(actions.resetField.mock.calls).toEqual([['baseURL'], ['maxUses']])
    teardown()
  })

  it.each([
    [false, en.baseUrl, ''],
    [true, en.searchApiBaseUrl, 'https://api.deepseek.com/v1/tools'],
  ])('shows the selected API endpoint with the Search API %s and offers no reset before an override', async (searchApi, label, value) => {
    const { container, actions, mount } = await mountWebSearch({ useSearchApi: searchApi })
    const endpoint = input(container, label)

    expect(endpoint).toHaveProperty('value', value)
    expect([...container.querySelectorAll('span')].some(el => el.textContent === en.overridden)).toBe(false)
    expect([...container.querySelectorAll('button')].some(el => el.textContent === en.reset)).toBe(false)

    mount.send({ _tag: 'Edited', field: 'baseURL', text: 'https://custom.test' })
    expect(actions.edit).toHaveBeenCalledWith('baseURL', 'https://custom.test')
    teardown()
  })

  it('defaults the feature off and stages enabling it', async () => {
    const { container, actions, mount } = await mountWebSearch()
    const toggle = [...container.querySelectorAll('button[role=switch]')].find(el => el.getAttribute('aria-label') === en.useSearchApi)!

    expect(toggle.getAttribute('aria-checked')).toBe('false')
    expect(input(container, en.maxUses)).toBeTruthy()
    expect(text(container, en.baseUrlHint)).toBeTruthy()
    expect(text(container, en.searchApiBaseUrlHint)).toBeUndefined()
    expect(zh.useSearchApi).toBe('启用新版 Web 搜索 API')

    mount.send({ _tag: 'SearchApiSet', enabled: true })
    await settle()
    expect(actions.setSearchApi).toHaveBeenCalledWith(true)
    expect(actions.save).not.toHaveBeenCalled()
    teardown()
  })

  it('links the switch hint to the localized search and fetch guide', async () => {
    const { container } = await mountWebSearch()
    const guide = [...container.querySelectorAll('a')].find(el => el.textContent === en.searchGuide)!

    expect(guide).toHaveProperty('href', en.searchGuideUrl)
    expect(guide.getAttribute('target')).toBe('_blank')
    expect(guide.getAttribute('rel')).toBe('noopener noreferrer')
    expect(guide.parentElement?.textContent).toBe(`${en.useSearchApiHint}${en.searchGuide}`)
    expect(`${zh.useSearchApiHint}${zh.searchGuide}`).toBe('默认关闭，搜索通过 DeepSeek Messages 完成。新版 Web 搜索 API 功能与计费详见网页搜索与抓取指南')
    expect(zh.searchGuideUrl).toBe('https://api-docs.deepseek.com/zh-cn/guides/search')
    teardown()
  })

  it('omits the switch while the Host serves no Search and Fetch API section', async () => {
    const { container } = await mountWebSearch({ apiSwitchAvailable: false })

    expect(container.querySelector('button[role=switch]')).toBeNull()
    expect(container.querySelector('a')).toBeNull()
    expect(input(container, en.maxUses)).toBeTruthy()
    teardown()
  })

  it.each([{ invalid: true }, { failed: true }, { saving: true }])('keeps invalid or unsaved failures visible while the switch is locked: %j', async (state) => {
    const { container } = await mountWebSearch(state)

    expect(
      [...container.querySelectorAll('button[role=switch]')].find(el => el.getAttribute('aria-label') === en.useSearchApi),
    ).toHaveProperty('disabled', true)
    expect(input(container, en.maxUses)).toBeTruthy()
    teardown()
  })

  it('explains the supported result count and blocks saving an invalid draft', async () => {
    const { container } = await mountWebSearch({ useSearchApi: true, count: field('51', { invalid: true }), invalid: true, dirty: true })

    expect(text(container, en.invalidCount)).toBeTruthy()
    expect(input(container, en.count).getAttribute('aria-invalid')).toBe('true')
    expect(button(container, en.save)).toHaveProperty('disabled', true)
    teardown()
  })

  it('edits the Search API endpoint and result count in Search API mode', async () => {
    const { container, actions, mount } = await mountWebSearch({ useSearchApi: true, count: field('20', { overridden: true }) })

    expect(input(container, en.maxUses)).toBeUndefined()
    expect(input(container, en.count)).toHaveProperty('value', '20')
    expect(text(container, en.countHint)).toBeTruthy()
    expect(text(container, en.searchApiBaseUrlHint)).toBeTruthy()
    expect(text(container, en.baseUrlHint)).toBeUndefined()

    mount.send({ _tag: 'Edited', field: 'baseURL', text: 'https://other.test' })
    mount.send({ _tag: 'Edited', field: 'count', text: '30' })
    mount.send({ _tag: 'Reset', field: 'count' })
    mount.send({ _tag: 'SearchApiSet', enabled: false })
    await settle()

    expect(actions.edit.mock.calls).toEqual([['baseURL', 'https://other.test'], ['count', '30']])
    expect(actions.resetField.mock.calls).toEqual([['count']])
    expect(actions.setSearchApi).toHaveBeenCalledWith(false)
    teardown()
  })
})
