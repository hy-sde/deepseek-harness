// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { StartedToolCall, ToolResultNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import type { ToolCallOwnerProps } from '@deepseek-ai/dsh-client-ui-tool/client'
import { contextMenuHook, makeTranslate, mountComponent, settle, type ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import { zh as commonZh } from '@deepseek-ai/dsh-client-locale/src/locales/zh.ts'
import { zh } from '@deepseek-ai/dsh-client-ui-conversation/src/client/locales.ts'
import { PartialArguments } from '@deepseek-ai/dsh-util-values'
import { webCardModel, webFetchHref } from '../src/client/tool/models/web-card-model.ts'
import { GenericToolCard } from '../src/client/tool/toolviews/GenericToolCard.ts'
import { WebRow, webToolview } from '../src/client/tool/toolviews/web-row.ts'
import { click, disclosure, findText, keydown, mountView } from './native.ts'

const mounts: ComponentMount[] = []
afterEach(async () => {
  for (const mount of mounts.splice(0).reverse()) await mount.dispose()
})

const t = makeTranslate(zh, commonZh)

const SEARCH_ARGS = '{"queries":["deepseek harness"]}'
const FETCH_ARGS = '{"url":"https://example.com/page"}'

interface SearchMeta {
  sources: { url: string; title?: string; snippet?: string; publishedAt?: string }[]
  truncated: boolean
  answer?: string
}

interface FetchMeta {
  url: string
  statusCode: number
  truncated: boolean
}

/** Persisted web_search result metadata. */
const searchMeta = (over?: Partial<SearchMeta>): SearchMeta => ({
  truncated: false,
  answer: 'A short answer.',
  sources: [
    { url: 'https://example.com/a', title: 'Titled', snippet: 'excerpt', publishedAt: '2026-07-01' },
    { url: 'https://plain.example.org/b' },
  ],
  ...over,
})

/** Persisted web_fetch result metadata. */
const fetchMeta = (over?: Partial<FetchMeta>): FetchMeta => ({
  url: 'https://example.com/page', statusCode: 200, truncated: false, ...over,
})

const runningSearch = (over?: Partial<StartedToolCall>): StartedToolCall => {
  const argsRaw = over?.argsRaw ?? SEARCH_ARGS
  return {
    phase: 'start' as const, args: PartialArguments.fromText(argsRaw), callId: 'c1', name: 'web_search', argsRaw,
    turn: 1, step: 1, time: 1_000, subCalls: [], ...over,
  }
}

const settledSearch = (over?: Partial<ToolResultNode>): ToolResultNode => {
  const call = over?.call === undefined ? { name: 'web_search', argsRaw: SEARCH_ARGS } : over.call
  return {
    kind: 'tool-result', seq: 10, time: 2_000, callId: 'c1',
    name: call?.name ?? '', args: call === null ? PartialArguments.EMPTY : PartialArguments.fromText(call.argsRaw),
    call,
    callTime: 1_000,
    content: [{ type: 'text', text: 'search text' }], isError: false,
    meta: searchMeta(), subCalls: [], ...over,
  }
}

const settledFetch = (over?: Partial<ToolResultNode>): ToolResultNode => {
  const call = over?.call === undefined ? { name: 'web_fetch', argsRaw: FETCH_ARGS } : over.call
  return {
    kind: 'tool-result', seq: 11, time: 2_000, callId: 'c2',
    name: call?.name ?? '', args: call === null ? PartialArguments.EMPTY : PartialArguments.fromText(call.argsRaw),
    call,
    callTime: 1_000,
    content: [{ type: 'text', text: 'fetch body' }], isError: false,
    meta: fetchMeta(), subCalls: [], ...over,
  }
}

describe('webCardModel', () => {
  it('derives a search card from result metadata, projecting every source field', () => {
    expect(webCardModel(settledSearch())).toEqual({
      kind: 'search',
      answer: 'A short answer.',
      truncated: false,
      sources: [
        { url: 'https://example.com/a', title: 'Titled', snippet: 'excerpt', publishedAt: '2026-07-01' },
        { url: 'https://plain.example.org/b' },
      ],
    })
  })

  it('carries the search truncation flag and an absent answer', () => {
    const model = webCardModel(settledSearch({ meta: { truncated: true, sources: [] } }))
    expect(model).toEqual({ kind: 'search', answer: undefined, truncated: true, sources: [] })
  })

  it('derives a fetch card from result metadata', () => {
    expect(webCardModel(settledFetch())).toEqual({
      kind: 'fetch', url: 'https://example.com/page', statusCode: 200, truncated: false,
    })
    expect(webCardModel(settledFetch({ meta: fetchMeta({ statusCode: 404, truncated: true }) })))
      .toEqual({ kind: 'fetch', url: 'https://example.com/page', statusCode: 404, truncated: true })
  })

  it('returns null for a running call, since the web card is result-only', () => {
    expect(webCardModel(runningSearch())).toBeNull()
  })

  it('returns null for missing calls, errors, malformed args/meta, unrelated tools, and children', () => {
    expect(webCardModel(settledSearch({ call: null }))).toBeNull()
    expect(webCardModel(settledSearch({ isError: true }))).toBeNull()
    expect(webCardModel(settledSearch({ call: { name: 'web_search', argsRaw: '{' } }))).toBeNull()
    expect(webCardModel(settledSearch({ meta: undefined }))).toBeNull()
    expect(webCardModel(settledSearch({ meta: { sources: [], truncated: 'yes' } }))).toBeNull()
    expect(webCardModel(settledSearch({ call: { name: 'echo', argsRaw: '{}' } }))).toBeNull()
    expect(webCardModel(settledSearch({ parentCallId: 'parent' }))).toBeNull()
  })

  it('accepts open-root extensions while validating declared web arguments', () => {
    expect(webCardModel(settledSearch({
      call: { name: 'web_search', argsRaw: '{"queries":["deepseek"],"extension":1}' },
    }))).not.toBeNull()
    expect(webCardModel(settledSearch({
      call: { name: 'web_search', argsRaw: '{"queries":[7]}' },
    }))).toBeNull()
    expect(webCardModel(settledFetch({
      call: { name: 'web_fetch', argsRaw: '{"url":" "}' },
    }))).toBeNull()
  })
})

describe('webFetchHref', () => {
  it('returns only an http(s) web_fetch URL', () => {
    expect(webFetchHref(settledFetch())).toBe('https://example.com/page')
    expect(webFetchHref(settledFetch({ call: { name: 'web_fetch', argsRaw: '{"url":"http://a.test/"}' } })))
      .toBe('http://a.test/')
    expect(webFetchHref(settledFetch({ call: { name: 'web_fetch', argsRaw: '{"url":"javascript:alert(1)"}' } })))
      .toBeUndefined()
    expect(webFetchHref(settledFetch({ call: { name: 'web_fetch', argsRaw: '{"url":"not a url"}' } }))).toBeUndefined()
    expect(webFetchHref(settledFetch({ call: { name: 'web_fetch', argsRaw: '{"url":1}' } }))).toBeUndefined()
    expect(webFetchHref(settledFetch({ call: null }))).toBeUndefined()
    expect(webFetchHref(settledSearch())).toBeUndefined()
  })
})

describe('chat row web body', () => {
  const ownerProps = (block: StartedToolCall | ToolResultNode, toolName: string): ToolCallOwnerProps => ({
    callId: block.callId, toolName,
    ...('kind' in block ? { phase: 'result' as const, block } : { phase: block.phase, block }),
    openFile: vi.fn(), loadImage: vi.fn(() => Promise.reject(new Error('not used'))),
  })
  // WebRow reads only toolName/block off the full runtime share plus the locale
  // seat; the standard kit is unused, so the cast supplies the owner slice and
  // `t` alone (as BashRow's tests do for the terminal card).
  const rowProps = (block: StartedToolCall | ToolResultNode, toolName: string): Parameters<typeof WebRow>[0] =>
    ({
      ...ownerProps(block, toolName), t,
      contextMenuPart: contextMenuHook(), sessionId: 's1',
    } as unknown as Parameters<typeof WebRow>[0])

  async function mountRow(block: StartedToolCall | ToolResultNode, toolName: string) {
    const mount = await mountComponent(WebRow as never, rowProps(block, toolName) as never)
    mounts.push(mount)
    return mount
  }

  /** The whole summary row is the expand toggle (ToolRow's unified interaction). */
  const toggleRow = async (view: ComponentMount) => {
    click(view.container.querySelector('[data-expandable]'))
    await settle()
  }

  it('the WebRow collapses to the summary row, expanding to the full search card', async () => {
    const view = await mountRow(settledSearch(), 'web_search')
    // Collapsed: the summary row alone, no card in the DOM.
    expect(findText(view.container, '网页搜索')).toBeTruthy()
    expect(view.container.querySelector('svg')?.getAttribute('data-icon')).toBe('dsw-icon-globe-outline-regular')
    expect(findText(view.container, 'Titled')).toBeUndefined()
    expect(view.container.querySelector('[data-web]')).toBeNull()
    await toggleRow(view)
    // Expanded: the resident search card with every source field.
    expect(findText(view.container, 'Titled')).toBeTruthy()
    expect(findText(view.container, 'excerpt')).toBeTruthy()
    // hostname fallback for the source with no title
    expect(findText(view.container, 'plain.example.org')).toBeTruthy()
  })

  it('the WebRow expands to the fetch card, titled Fetch', async () => {
    const view = await mountRow(settledFetch(), 'web_fetch')
    expect(findText(view.container, '网页获取')).toBeTruthy()
    expect(view.container.querySelector('[data-web]')).toBeNull()
    await toggleRow(view)
    // The url shows as the card's link; scope to the card.
    const card = view.container.querySelector('[data-web="fetch"]')
    expect(card?.querySelector('a')?.getAttribute('href')).toBe('https://example.com/page')
    expect(findText(view.container, 'HTTP 200')).toBeTruthy()
  })

  it('the collapsed WebRow summary opens the fetch URL in a new tab without expanding', async () => {
    const view = await mountRow(settledFetch(), 'web_fetch')
    const link = view.container.querySelector('a[href="https://example.com/page"]')
    expect(link).not.toBeNull()
    expect(link?.getAttribute('target')).toBe('_blank')
    expect(link?.getAttribute('rel')).toBe('noopener noreferrer')
    // jsdom does not implement navigation; cancel it after the row's handlers run.
    link?.addEventListener('click', (event) => { event.preventDefault() })
    click(link)
    keydown(link, 'Enter')
    await settle()
    expect(view.container.querySelector('[data-web]')).toBeNull()
  })

  it('a failed web fetch keeps its plain error summary', async () => {
    const view = await mountRow(settledFetch({ isError: true }), 'web_fetch')
    expect(view.container.querySelector('a')).toBeNull()
    expect(view.container.querySelector('[data-state="error"]')).not.toBeNull()
  })

  /** A settled web_fetch transport failure as the provider records it. */
  const transportFailure = (code: string, text: string, toolName = 'web_fetch') => settledFetch({
    call: { name: toolName, argsRaw: FETCH_ARGS },
    isError: true,
    content: [{ type: 'text', text }],
    meta: undefined,
    error: { name: 'WebError', code },
  })

  it.each([
    ['WEB_FETCH_DNS_FAILED', 'could not resolve the host name (ENOTFOUND): getaddrinfo ENOTFOUND example.com', '无法解析域名，请检查网络、代理或 DNS 设置'],
    ['WEB_FETCH_CONNECTION_REFUSED', 'the server refused the connection (ECONNREFUSED): connect ECONNREFUSED 127.0.0.1:8080', '连接被拒绝，请检查地址、端口或代理'],
    ['WEB_FETCH_CONNECTION_TIMEOUT', 'the connection timed out (UND_ERR_CONNECT_TIMEOUT): Connect Timeout Error', '连接超时，请检查网络或代理后重试'],
    ['WEB_FETCH_CERTIFICATE_INVALID', 'the server certificate could not be verified (CERT_HAS_EXPIRED): certificate has expired', '安全证书校验失败，请检查系统时间、代理或证书配置'],
    ['WEB_FETCH_CONNECTION_INTERRUPTED', 'the connection was interrupted (UND_ERR_SOCKET): other side closed', '连接中断，请稍后重试'],
    ['WEB_FETCH_NETWORK_UNREACHABLE', 'the network or host is unreachable (ENETUNREACH): connect ENETUNREACH 10.0.0.1:443', '网络或主机不可达，请检查网络连接或代理'],
    ['WEB_FETCH_NETWORK_ERROR', 'the network request failed (EPROTO): write EPROTO', '网络请求失败，详情见输出'],
  ])('a %s web fetch leads with its localized summary and keeps the detail in the output', async (code, detail, summary) => {
    const text = `Error: web fetch failed: ${detail}`
    const view = await mountRow(transportFailure(code, text), 'web_fetch')
    expect(findText(view.container, summary)).toBeTruthy()
    expect(findText(view.container, text)).toBeUndefined()
    await toggleRow(view)
    expect(findText(view.container, text)).toBeTruthy()
  })

  it('a failure without a transport failure code keeps the recorded first line', async () => {
    const text = 'Error: unsupported content type "image/png"'
    const view = await mountRow(transportFailure('WEB_UNSUPPORTED_CONTENT_TYPE', text), 'web_fetch')
    expect(findText(view.container, text)).toBeTruthy()
  })

  it('a web search failure keeps the recorded first line even with a fetch failure code', async () => {
    const text = 'Error: web search failed'
    const view = await mountRow(transportFailure('WEB_FETCH_NETWORK_ERROR', text, 'web_search'), 'web_search')
    expect(findText(view.container, text)).toBeTruthy()
  })

  it('a running web call is the summary row alone, with nothing to expand', async () => {
    const view = await mountRow(runningSearch(), 'web_search')
    expect(findText(view.container, '网页搜索')).toBeTruthy()
    expect(findText(view.container, 'Titled')).toBeUndefined()
    // No card material and no expandable body: clicking the row reveals nothing.
    expect(view.container.querySelector('[data-expandable]')).toBeNull()
    expect(view.container.querySelector('[data-web]')).toBeNull()
  })

  it('a failed web call keeps the summary row without the card', async () => {
    const view = await mountRow(settledSearch({ isError: true }), 'web_search')
    expect(findText(view.container, '网页搜索')).toBeTruthy()
    expect(view.container.querySelector('[data-web]')).toBeNull()
    // The row reflects the error state so the summary line still reads as failed.
    expect(view.container.querySelector('[data-state="error"]')).not.toBeNull()
    expect(view.container.querySelector('[data-state="error"] svg')).not.toBeNull()
  })

  async function mountGeneric(block: StartedToolCall | ToolResultNode, toolName: string) {
    const props = {
      ...ownerProps(block, toolName), t,
      getFileTriggerProps: () => (builder: unknown) => builder,
    }
    const mount = await mountView('GenericToolCardHarness', (h, p: typeof props) => GenericToolCard(h, p as never), props)
    mounts.push(mount)
    return mount
  }

  it('the GenericToolCard fallback does not promote an unknown tool from metadata alone', async () => {
    const view = await mountGeneric(settledSearch({ call: { name: 'fx-web', argsRaw: SEARCH_ARGS } }), 'fx-web')
    await toggleRow(view)
    expect(view.container.querySelector('[data-web]')).toBeNull()
    expect(findText(view.container, 'search text')).toBeTruthy()
    expect(disclosure(view.container, true)).toBeTruthy()
  })

  it('the GenericToolCard fallback keeps the plain row for a non-web call', async () => {
    const view = await mountGeneric(settledSearch({
      call: { name: 'echo', argsRaw: '{}' },
      meta: undefined,
    }), 'echo')
    expect(view.container.querySelector('[data-web]')).toBeNull()
  })
})

describe('web toolview registration', () => {
  it('registers one WebRow under both web_search and web_fetch', () => {
    const registered: { key: string; locale: unknown; component: unknown }[] = []
    const ctx = {
      slots: {
        inject: (_name: string, callback: () => Iterable<() => void>) => {
          for (const _dispose of callback()) { /* exhaust transactional setup */ }
          return () => undefined
        },
        register: (options: { name: string; key: string; locale?: string }, component: unknown) => {
          registered.push({ key: options.key, locale: options.locale, component })
          return () => {}
        },
      },
    } as unknown as Context
    webToolview.apply(ctx)
    expect(registered.map(r => r.key)).toEqual(['web_search', 'web_fetch'])
    // Both keys claim the conversation locale seat ToolRow's body copy needs.
    expect(registered.map(r => r.locale)).toEqual(['conversation', 'conversation'])
    // One component under both keys, not two thin rows.
    expect(registered[0]?.component).toBe(WebRow)
    expect(registered[1]?.component).toBe(WebRow)
    expect(webToolview.inject).toEqual(['slots'])
  })
})
