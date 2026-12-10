import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { AttachmentId } from '@deepseek-ai/dsh-attachment'
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { StartedToolCall, ToolResultNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import {
  contextMenuHook, makeTranslate, settle, type ComponentMount,
} from '@deepseek-ai/dsh-client-test-runtime'
import { zh as commonZh } from '@deepseek-ai/dsh-client-locale/src/locales/zh.ts'
import { localizeAutoReviewDenial, normalizeAutoReviewReason } from '../src/client/tool/models/auto-review-denial.ts'
import {
  classifyTool, formatToolBody, resultText, toolRowModel,
} from '../src/client/tool/models/tool-call-model.ts'
import { ToolRow, type ToolRowProps } from '../src/client/tool/components/ToolRow.ts'
import { GenericToolCard, type GenericToolCardProps } from '../src/client/tool/toolviews/GenericToolCard.ts'
import { en, zh } from '@deepseek-ai/dsh-client-ui-conversation/src/client/locales.ts'
import { PartialArguments } from '@deepseek-ai/dsh-util-values'
import { brandString } from '@deepseek-ai/dsh-brand'
import { allText, button, click, disclosure, findText, keydown, mountView, noFileGesture, type MountHandle } from './native.ts'

const mounts: MountHandle[] = []
afterEach(async () => {
  for (const mount of mounts.splice(0).reverse()) await mount.dispose()
  vi.restoreAllMocks()
})

const t: GenericToolCardProps['t'] = makeTranslate(zh, commonZh)

const running = (over?: Partial<StartedToolCall>): StartedToolCall => {
  const argsRaw = over?.argsRaw ?? '{"command":"ls -la","description":"List files"}'
  return {
    phase: 'start' as const, args: PartialArguments.fromText(argsRaw), callId: 'c1', name: 'bash', argsRaw,
    turn: 1, step: 1, time: 1_000, subCalls: [], ...over,
  }
}

const result = (over?: Partial<ToolResultNode>): ToolResultNode => {
  const call = over?.call === undefined ? { name: 'bash', argsRaw: '{"command":"ls -la","description":"List files"}' } : over.call
  return {
    kind: 'tool-result', seq: 10, time: 2_000, callId: 'c1',
    name: call?.name ?? '', args: call === null ? PartialArguments.EMPTY : PartialArguments.fromText(call.argsRaw),
    call,
    callTime: 1_000,
    content: [], isError: false, subCalls: [], ...over,
  }
}

describe('tool-call-model', () => {
  it('classifies known tools and falls back to others', () => {
    expect(classifyTool('bash')).toBe('bash')
    expect(classifyTool('pwsh')).toBe('bash')
    expect(classifyTool('read')).toBe('read')
    expect(classifyTool('web_fetch')).toBe('read')
    expect(classifyTool('web_search')).toBe('search')
    expect(classifyTool('grep')).toBe('search')
    expect(classifyTool('write')).toBe('write')
    expect(classifyTool('edit')).toBe('edit')
    expect(classifyTool('run_code')).toBe('code')
    expect(classifyTool('cua_run_code')).toBe('code')
    expect(classifyTool('cua_run_code_extra')).toBe('others')
    expect(classifyTool('cordis_runtime_inspect')).toBe('read')
    // The v3 run-control verbs: `others` is the decided intent, not an
    // unclassified default (there is no program to show and no file to open).
    expect(classifyTool('cordis_run')).toBe('others')
    expect(classifyTool('cordis_stop')).toBe('others')
    expect(classifyTool('cordis_undefine')).toBe('others')
    expect(classifyTool('todo_write')).toBe('others')
  })

  it('names each cordis verb instead of leaving it a bare tool call', () => {
    // Every define/run pair the model makes puts a row in the flow, so the
    // generic "Tool call · cordis_run · dyn-1" fallback is user-visible slop.
    const titleOf = (name: string) => toolRowModel(name, running({ name, argsRaw: '{"id":"dyn-1"}' }))
    expect(t(titleOf('cordis_run').titleKey)).toBe('运行 Cordis 插件')
    expect(t(titleOf('cordis_stop').titleKey)).toBe('停止 Cordis 插件')
    expect(t(titleOf('cordis_undefine').titleKey)).toBe('移除 Cordis 插件')
    // An owned title takes the tool name out of the summary slot, leaving the
    // package id as the only mutable text.
    expect(titleOf('cordis_run').summary).toBe('dyn-1')
  })

  it('leaves cordis_define to its own keyed toolview', () => {
    // ui-cordis registers a keyed `tool.call.toolview` entry for cordis_define,
    // and a keyed hit replaces the generic row (this model is only reached
    // through the dispatch fallback). A mapping here would be unreachable, and a
    // title here would be a second answer to what the card already renders.
    const model = toolRowModel('cordis_define', running({ name: 'cordis_define', argsRaw: '{"name":"clock"}' }))
    expect(model.variant).toBe('others')
    expect(t(model.titleKey)).toBe('工具调用')
  })

  it('renders cordis mount verbs no shipped tool implements as generic calls', () => {
    // No shipped tool implements these cordis mount verbs, so a mapping would
    // be unreachable.
    expect(classifyTool('cordis_mount')).toBe('others')
    expect(t(toolRowModel('cordis_mount', running({ name: 'cordis_mount', argsRaw: '{}' })).titleKey)).toBe('工具调用')
    expect(t(toolRowModel('cordis_unmount', running({ name: 'cordis_unmount', argsRaw: '{}' })).titleKey)).toBe('工具调用')
  })

  it('gives the pwsh shell row the bash family treatment and localized command title', () => {
    const m = toolRowModel('pwsh', running())
    expect(m.variant).toBe('bash')
    expect(t(m.titleKey)).toBe('运行命令')
  })

  it('derives state across running/ok/error/interrupted', () => {
    expect(toolRowModel('bash', running()).state).toBe('running')
    expect(toolRowModel('bash', result()).state).toBe('ok')
    expect(toolRowModel('bash', result({ isError: true })).state).toBe('error')
    expect(toolRowModel('bash', result({ isError: true, error: { name: 'E', code: 'interrupted' } })).state).toBe('stopped')
  })

  it('derives the bash summary from description over command', () => {
    const m = toolRowModel('bash', running())
    expect(t(m.titleKey)).toBe('运行命令')
    expect(m.summary).toBe('List files')
    expect(toolRowModel('bash', running({ argsRaw: '{"command":"pwd"}' })).summary).toBe('pwd')
  })

  it.each([
    { name: 'web_search', variant: 'search', prefix: '' },
    { name: 'custom-tool', variant: 'others', prefix: 'custom-tool · ' },
  ])('prefers description for $variant summaries and retains the raw-argument fallback', ({ name, variant, prefix }) => {
    for (const withDescription of [true, false]) {
      const argsRaw = JSON.stringify({
        query: 'First argument',
        ...withDescription ? { description: 'Preferred description\nSecond line' } : {},
      })
      for (const block of [running({ name, argsRaw }), result({ call: { name, argsRaw } })]) {
        expect(toolRowModel(name, block)).toMatchObject({
          variant, summary: prefix + (withDescription ? 'Preferred description' : 'First argument'),
        })
      }
    }
  })

  it('keeps summaries single-line and falls back for opaque args', () => {
    expect(toolRowModel('bash', running({ argsRaw: '{"command":"a\\nb"}' })).summary).toBe('a')
    expect(toolRowModel('read', running({ name: 'read', argsRaw: '{"path":"/tmp/x.ts"}' })).summary).toBe('/tmp/x.ts')
    expect(toolRowModel('write', running({ name: 'write', argsRaw: '{"file_path":"src/x.ts"}' })).summary).toBe('src/x.ts')
    expect(toolRowModel('edit', running({ name: 'edit', argsRaw: '{"file_path":"src/x.ts"}' })).summary).toBe('src/x.ts')
    // Other rows prefix the real tool name into the summary slot (figma
    // flows: static "Tool call" title, the name rides the mutable summary).
    expect(toolRowModel('x', running({ argsRaw: '{"n":1}' })).summary).toBe('x · {"n":1}')
    expect(toolRowModel('x', running({ argsRaw: 'not json' })).summary).toBe('x · not json')
    expect(toolRowModel('x', running({ argsRaw: '' })).summary).toBe('x · c1')
    expect(toolRowModel('', running({ argsRaw: '' })).summary).toBe('c1')
  })

  it('joins multi-query web search arguments in the summary', () => {
    expect(toolRowModel('web_search', running({
      name: 'web_search',
      argsRaw: '{"queries":["first query","second\\nquery"]}',
    })).summary).toBe('first query, second')
  })

  it('exposes filePath for path/file_path args and skips URL-only reads', () => {
    expect(toolRowModel('read', result({ call: { name: 'read', argsRaw: '{"path":"src/a.ts"}' } })).filePath).toBe('src/a.ts')
    expect(toolRowModel('write', result({ call: { name: 'write', argsRaw: '{"file_path":"src/a.ts"}' } })).filePath).toBe('src/a.ts')
    expect(toolRowModel('edit', result({ call: { name: 'edit', argsRaw: '{"file_path":"src/a.ts"}' } })).filePath).toBe('src/a.ts')
    expect(toolRowModel('web_fetch', running({ name: 'web_fetch', argsRaw: '{"url":"https://example.com"}' })).filePath)
      .toBeUndefined()
    expect(toolRowModel('bash', running()).filePath).toBeUndefined()
  })

  it('displays workspace-rooted paths relative to the session cwd', () => {
    const cwd = '/Users/u/ws/'
    expect(toolRowModel('edit', running({ name: 'edit', argsRaw: '{"file_path":"/Users/u/ws/src/x.ts"}' }), cwd).summary).toBe('src/x.ts')
    expect(toolRowModel('read', running({ name: 'read', argsRaw: '{"path":"/Users/u/ws/a.md"}' }), cwd).summary).toBe('a.md')
    // Paths outside the workspace (and non-path summaries) stay verbatim.
    expect(toolRowModel('read', running({ name: 'read', argsRaw: '{"path":"/etc/hosts"}' }), cwd).summary).toBe('/etc/hosts')
    expect(toolRowModel('bash', running({ argsRaw: '{"command":"pwd"}' }), cwd).summary).toBe('pwd')
    expect(toolRowModel('read', running({ name: 'read', argsRaw: '{"path":"/Users/u/ws/a.md"}' }), '').summary).toBe('/Users/u/ws/a.md')
  })

  it.each(['read', 'write', 'edit', 'read_image'].flatMap(name => [false, true].map(nested => ({ name, nested }))))('opens $name nested=$nested at its recorded target after later directory changes without relabeling it', async ({ name, nested }) => {
    const block = result({ ...(nested ? { parentCallId: 'outer' } : {}), call: { name, argsRaw: '{"file_path":"note.txt"}' }, meta: { path: '/workspace/b/note.txt' } })
    for (const cwd of ['/workspace/a', '/workspace/c']) {
      const model = toolRowModel(name, block, cwd)
      expect(model.filePath).toBe('/workspace/b/note.txt')
      expect(model.summary).toBe('note.txt')
      const openFile = vi.fn()
      const view = await mountView('GenericToolCardHarness', (h, p: GenericToolCardProps) => GenericToolCard(h, p), {
        ...genericProps(name, block), cwd, openFile, loadImage: vi.fn(async () => ''),
      })
      mounts.push(view)
      click(findText(view.container, 'note.txt'))
      expect(openFile).toHaveBeenCalledWith('/workspace/b/note.txt')
      await view.dispose()
    }
  })

  it('keeps old root results usable and waits for recorded targets before opening relative pending or nested calls', () => {
    const call = { name: 'read', argsRaw: '{"file_path":"note.txt"}' }
    for (const meta of [undefined, null, [], { path: 7 }, { path: 'relative.txt' }]) {
      expect(toolRowModel('read', result({ call, meta }), '/original').filePath).toBe('note.txt')
    }
    expect(toolRowModel('read', running(call), '/original').filePath).toBeUndefined()
    expect(toolRowModel('read', result({ call, parentCallId: 'outer' }), '/original').filePath).toBeUndefined()
    expect(toolRowModel('read', result({ call, isError: true }), '/original').filePath).toBeUndefined()
    expect(toolRowModel('read', running({ name: 'read', argsRaw: '{"file_path":"/absolute/note.txt"}' })).filePath).toBe('/absolute/note.txt')
  })

  it('abbreviates leftover POSIX home paths after cwd relativization', () => {
    const home = '/Users/u'
    const cwd = '/tmp/ws'
    expect(toolRowModel('read', running({ name: 'read', argsRaw: '{"path":"/Users/u"}' }), cwd, home).summary).toBe('~')
    expect(toolRowModel('read', running({ name: 'read', argsRaw: '{"path":"/Users/u/notes.md"}' }), cwd, home).summary)
      .toBe('~/notes.md')
    // Workspace-relative wins: a home-and-cwd descendant stays short, not `~/…`.
    expect(toolRowModel(
      'read',
      running({ name: 'read', argsRaw: '{"path":"/Users/u/proj/src/a.ts"}' }),
      '/Users/u/proj',
      home,
    ).summary).toBe('src/a.ts')
    // Prefix boundary: `/Users/u2` is not under `/Users/u`.
    expect(toolRowModel('read', running({ name: 'read', argsRaw: '{"path":"/Users/u2/a.ts"}' }), cwd, home).summary)
      .toBe('/Users/u2/a.ts')
    expect(toolRowModel(
      'read',
      running({ name: 'read', argsRaw: '{"path":"C:\\\\Users\\\\u\\\\a.ts"}' }),
      cwd,
      home,
    ).summary).toBe('C:\\Users\\u\\a.ts')
    expect(toolRowModel('read', running({ name: 'read', argsRaw: '{"path":"/Users/u/a.ts"}' }), cwd).summary)
      .toBe('/Users/u/a.ts')
  })

  it('body pretty-prints JSON args, keeps raw non-JSON, null when empty', () => {
    expect(formatToolBody('bash', toolRowModel('bash', running({ argsRaw: '{"a":1}' })).bodyRaw ?? ''))
      .toBe('{\n  "a": 1\n}')
    expect(formatToolBody('bash', toolRowModel('bash', running({ argsRaw: 'raw' })).bodyRaw ?? ''))
      .toBe('raw')
    expect(toolRowModel('bash', running({ argsRaw: '' })).bodyRaw).toBeNull()
    expect(toolRowModel('bash', result({ call: null })).bodyRaw).toBeNull()
  })

  it('a code row with an empty program falls back to the args JSON envelope', () => {
    const model = toolRowModel('run_code', running({ name: 'run_code', argsRaw: '{"code":""}' }))
    expect(formatToolBody(model.variant, model.bodyRaw ?? ''))
      .toBe('{\n  "code": ""\n}')
  })

  it('resultText retains text and image JSON and uses the structured failure when content is empty', () => {
    expect(resultText(result({ content: [{ type: 'text', text: 'a\nb' }] }))).toBe('a\nb')
    const image = { type: 'image' as const, attachment: { attachmentId: brandString<AttachmentId>('sha256:image'), mediaType: 'image/png' as const, width: 8, height: 4, bytes: 64 } }
    expect(resultText(result({ content: [image] }))).toBe(JSON.stringify(image, null, 2))
    const reasoning = { type: 'reasoning' as const, text: 'detail' }
    expect(resultText(result({ content: [reasoning] }))).toBe(JSON.stringify(reasoning, null, 2))
    expect(resultText(result({ content: [], isError: true, error: { name: 'ToolError', code: 'denied' } })))
      .toBe('ToolError: denied')
    expect(resultText(result({ content: [] }))).toBe('')
  })

  it('preserves image JSON when the formatter declines', () => {
    for (const content of ['[{"type":"image"}]', '[{"type":"image","attachment":null}]',
      '[{"type":"image","attachment":{"width":"8"}}]']) {
      const blocks = JSON.parse(content) as ToolResultNode['content']
      expect(resultText(result({ content: blocks }), () => undefined)).toBe(JSON.stringify(blocks[0], null, 2))
    }
  })

  it('separates image references without duplicating an emitted newline', () => {
    const attachment = { attachmentId: brandString<AttachmentId>('sha256:image'), mediaType: 'image/png' as const, width: 8, height: 4, bytes: 64 }
    for (const text of ['a', 'a\n']) {
      expect(resultText(result({ content: [{ type: 'text', text }, { type: 'image', attachment }] }), () => 'sha256:image'))
        .toBe('a\nsha256:image')
    }
    expect(resultText(result({ content: [{ type: 'text', text: 'a\n\n' }, { type: 'image', attachment }] }), () => 'sha256:image'))
      .toBe('a\n\nsha256:image')
  })

  it('derives output from the settled result and null while running or blank', () => {
    expect(toolRowModel('bash', result({ content: [{ type: 'text', text: 'out' }] })).output).toBe('out')
    expect(toolRowModel('bash', running()).output).toBeNull()
    expect(toolRowModel('bash', result({ content: [] })).output).toBeNull()
  })

  it.each([false, true])('shares formatted image output with its error summary, failure=%s', (isError) => {
    const image = { type: 'image' as const, attachment: { attachmentId: brandString<AttachmentId>('sha256:image'), mediaType: 'image/png' as const, width: 8, height: 4, bytes: 64 } }
    const formatImage = vi.fn(() => 'selected image')
    const model = toolRowModel('run_code', result({ content: [image], isError }), undefined, undefined, formatImage)
    expect(model.output).toBe('selected image')
    expect(model.errorSummary).toBe(isError ? 'selected image' : null)
    expect(formatImage).toHaveBeenCalledOnce()
  })

  it('derives errorSummary as the first output line on error rows only', () => {
    const failed = result({ content: [{ type: 'text', text: 'boom\ndetail' }], isError: true })
    expect(toolRowModel('bash', failed).errorSummary).toBe('boom')
    expect(toolRowModel('bash', result({ content: [{ type: 'text', text: 'boom' }] })).errorSummary).toBeNull()
    expect(toolRowModel('bash', result({ content: [], isError: true })).errorSummary).toBeNull()
    expect(toolRowModel('bash', running()).errorSummary).toBeNull()
  })

  it('derives Auto-review denial only from the exact structured error identity', () => {
    const denied = result({
      parentCallId: 'outer:code:1',
      isError: true,
      error: { name: 'AutoReviewDeniedError', code: 'AUTO_REVIEW_DENIED', reason: ' raw\nreason ' },
    })
    expect(toolRowModel('bash', denied).autoReviewDenial).toEqual({ reason: ' raw\nreason ' })
    expect(toolRowModel('bash', result({
      isError: true,
      error: { name: 'AutoReviewDeniedError', code: 'AUTO_REVIEW_DENIED' },
    })).autoReviewDenial).toEqual({ reason: null })
    expect(toolRowModel('bash', result({
      isError: true,
      error: { name: 'AutoReviewDeniedError', code: 'AUTO_REVIEW_DENIED', reason: 42 },
    } as never)).autoReviewDenial).toEqual({ reason: null })
    expect(toolRowModel('bash', result({
      isError: true,
      error: { name: 'AutoReviewDeniedError', code: 'OTHER' },
    })).autoReviewDenial).toBeNull()
    expect(toolRowModel('bash', result({
      isError: true,
      error: { name: 'OtherError', code: 'AUTO_REVIEW_DENIED' },
    })).autoReviewDenial).toBeNull()
    expect(toolRowModel('bash', result({
      isError: false,
      error: { name: 'AutoReviewDeniedError', code: 'AUTO_REVIEW_DENIED' },
    })).autoReviewDenial).toBeNull()
    expect(toolRowModel('bash', running()).autoReviewDenial).toBeNull()
  })

  it('normalizes Auto-review reasons only for localized display and falls back when blank', () => {
    expect(normalizeAutoReviewReason('  first\r\n\nsecond\u2028\u2029third  ')).toBe('first second third')
    expect(normalizeAutoReviewReason(' \r\n\u2028 ')).toBeNull()
    expect(normalizeAutoReviewReason(null)).toBeNull()
    expect(localizeAutoReviewDenial({ reason: null }, t)).toEqual({
      summary: 'Auto review 已拒绝',
      output: '工具未执行。原因：Auto review 未授权此次操作',
    })
  })

  it('gives Cordis lifecycle tools action titles over their generic variants', () => {
    expect(toolRowModel('cordis_runtime_inspect', running({
      name: 'cordis_runtime_inspect',
      argsRaw: '{"what":"api","name":"tools"}',
    }))).toMatchObject({
      variant: 'read',
      titleKey: 'tool.title.inspect',
      summary: 'api',
    })
    expect(toolRowModel('cordis_run', running({
      name: 'cordis_run',
      argsRaw: '{"id":"dyn-2"}',
    }))).toMatchObject({
      variant: 'others',
      titleKey: 'tool.title.runCordis',
      summary: 'dyn-2',
    })
    expect(toolRowModel('cordis_undefine', result({
      call: { name: 'cordis_undefine', argsRaw: '{"id":"dyn-2"}' },
    }))).toMatchObject({
      variant: 'others',
      titleKey: 'tool.title.removeCordis',
      summary: 'dyn-2',
    })
  })
})

type RowData = Omit<ToolRowProps, 'icon'>

const baseRow: RowData = {
  t,
  variant: 'bash',
  title: 'Bash',
  summary: 'List files',
  bodyRaw: '{"a":1}',
  state: 'ok',
}

async function mountRow(over: Partial<RowData> = {}): Promise<ComponentMount<RowData>> {
  const rowProps = Object.assign({}, baseRow, over)
  const mount = await mountView('ToolRowHarness', (h, props: RowData) => ToolRow(h, {
    props: { ...props, icon: h.i.attr('data-testid', 'tool-icon') },
  }), rowProps)
  mounts.push(mount)
  return mount
}

const genericProps = (toolName: string, block: StartedToolCall | ToolResultNode): GenericToolCardProps => ({
  getFileTriggerProps: () => noFileGesture,
  loadImage: vi.fn(() => Promise.reject(new Error('not used'))),
  callId: 'c1', toolName,
  ...('kind' in block ? { phase: 'result' as const, block } : { phase: block.phase, block }),
  openFile: vi.fn(), t,
})

function contextmenu(element: Element | null | undefined, x = 0, y = 0): void {
  element?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y }))
}

describe('ToolRow', () => {
  it('declares file and URL menus without losing line numbers or toggling the row', async () => {
    const open = vi.fn(), openFile = vi.fn()
    const filePart = contextMenuHook(open)({ kind: 'file', value: { sessionId: 'original' as SessionId, path: '/workspace/file.ts', line: 42 } })
    const view = await mountRow({
      variant: 'read', summary: 'file.ts:42', filePath: '/workspace/file.ts', filePathLine: 42, onOpenFile: openFile,
      fileContextMenuPart: filePart,
    })
    const file = button(view.container, 'file.ts:42')
    expect(file).toBeTruthy()
    file!.getBoundingClientRect = () => new DOMRect(10, 20, 100, 20)
    contextmenu(file, 30, 40)
    file!.dispatchEvent(new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, cancelable: true }))
    expect(open.mock.calls).toEqual([
      [{ kind: 'file', value: { sessionId: 'original', path: '/workspace/file.ts', line: 42 } }, { x: 30, y: 40 }],
      [{ kind: 'file', value: { sessionId: 'original', path: '/workspace/file.ts', line: 42 } }, { x: 10, y: 40 }],
    ])
    expect(disclosure(view.container)?.getAttribute('aria-expanded')).toBe('false')
    expect(openFile).not.toHaveBeenCalled()

    const urlPart = contextMenuHook(open)({ kind: 'url', value: { sessionId: 'original' as SessionId, url: 'https://example.com?q=1#part' } })
    view.setProps({
      ...baseRow, summary: 'Website', href: 'https://example.com?q=1#part', urlContextMenuPart: urlPart,
    })
    await settle()
    const link = view.container.querySelector('a')
    expect(link).not.toBeNull()
    contextmenu(link, 40, 50)
    expect(open).toHaveBeenLastCalledWith({ kind: 'url', value: { sessionId: 'original', url: 'https://example.com?q=1#part' } }, { x: 40, y: 50 })
    link!.dispatchEvent(new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, cancelable: true }))
    expect(open).toHaveBeenLastCalledWith({ kind: 'url', value: { sessionId: 'original', url: 'https://example.com?q=1#part' } }, { x: 0, y: 0 })
    expect(disclosure(view.container)?.getAttribute('aria-expanded')).toBe('false')
  })

  it('renders leading icon, title and summary while collapsed', async () => {
    const view = await mountRow()
    expect(view.container.querySelector('[data-testid="tool-icon"]')).not.toBeNull()
    expect(findText(view.container, 'Bash')).toBeTruthy()
    expect(findText(view.container, 'List files')).toBeTruthy()
    expect(disclosure(view.container)?.getAttribute('aria-expanded')).toBe('false')
  })

  it('row click expands: chevron leading, summary kept inline, body in the scrolling card', async () => {
    const view = await mountRow()
    click(disclosure(view.container, false))
    await settle()
    expect(view.container.querySelector('[data-testid="tool-icon"]')).toBeNull()
    expect(view.container.querySelector('svg')).not.toBeNull()
    expect(findText(view.container, 'List files')).toBeTruthy()
    expect(view.container.textContent).toContain('"a": 1')
    expect(view.container.querySelector('[class*="ioCard"]')).not.toBeNull()
    click(disclosure(view.container, true))
    await settle()
    expect(view.container.querySelector('[data-testid="tool-icon"]')).not.toBeNull()
    expect(findText(view.container, 'List files')).toBeTruthy()
  })

  it('shows totals once and shared context once when an edit expands', async () => {
    const view = await mountRow({
      variant: 'edit', title: 'Edit', summary: 'settings.ts',
      diff: {
        card: { diffs: [{
          path: 'settings.ts',
          oldText: 'start\nsecond\nthird\nold\nfourth\nfifth\nend',
          newText: 'start\nsecond\nthird\nnew\nfourth\nfifth\nend',
        }] },
      },
    })
    expect(view.container.querySelector('[data-disclosure-row]')?.textContent).toContain('+1 -1')
    expect(view.container.querySelector('[data-diff]')).toBeNull()
    click(disclosure(view.container, false))
    await settle()
    expect(allText(view.container, '+1')).toHaveLength(1)
    expect(allText(view.container, '-1')).toHaveLength(1)
    expect(allText(view.container, 'start')).toHaveLength(1)
    expect(allText(view.container, 'end')).toHaveLength(1)
    expect(findText(view.container, 'old')).toBeTruthy()
    expect(findText(view.container, 'new')).toBeTruthy()
    expect([...view.container.querySelectorAll('button')].find(el => /展开其余/.test(el.textContent ?? ''))).toBeUndefined()
  })

  it('formats the argument body only while expanding it', async () => {
    const stringify = vi.spyOn(JSON, 'stringify')
    const bodyFormatCalls = () => stringify.mock.calls.filter(
      ([value, replacer, space]) => typeof value === 'object'
        && value !== null
        && 'a' in value
        && value.a === 1
        && replacer === null
        && space === 2,
    ).length
    const view = await mountRow()
    expect(bodyFormatCalls()).toBe(0)

    click(disclosure(view.container, false))
    await settle()
    expect(bodyFormatCalls()).toBe(1)
    expect(view.container.textContent).toContain('"a": 1')

    click(disclosure(view.container, true))
    await settle()
    expect(bodyFormatCalls()).toBe(1)
    expect(view.container.textContent).not.toContain('"a": 1')
  })

  it('keeps the business icon across running and error states', async () => {
    const runningView = await mountRow({ state: 'running' })
    expect(runningView.container.querySelector('[data-testid="tool-icon"]')).not.toBeNull()
    expect(runningView.container.querySelector('[data-state="running"]')).not.toBeNull()
    const errorView = await mountRow({ state: 'error' })
    expect(errorView.container.querySelector('[data-testid="tool-icon"]')).not.toBeNull()
    expect(errorView.container.querySelector('[class*="chevronHover"]')).not.toBeNull()
  })

  it('non-expandable rows render a passive leading slot and no row button', async () => {
    const view = await mountRow({ bodyRaw: null })
    expect(disclosure(view.container)).toBeUndefined()
    expect(view.container.querySelector('[aria-expanded]')).toBeNull()
    expect(view.container.querySelector('[data-testid="tool-icon"]')).not.toBeNull()
  })

  it('the row toggles from Enter and Space, ignoring other keys', async () => {
    const view = await mountRow()
    const row = disclosure(view.container, false)
    keydown(row, 'Tab')
    expect(row?.getAttribute('aria-expanded')).toBe('false')
    keydown(row, 'Enter')
    await settle()
    expect(disclosure(view.container)?.getAttribute('aria-expanded')).toBe('true')
    keydown(disclosure(view.container, true), ' ')
    await settle()
    expect(disclosure(view.container)?.getAttribute('aria-expanded')).toBe('false')
  })

  it('file rows expand from the row while the path link opens without toggling', async () => {
    const open = vi.fn()
    const view = await mountRow({ variant: 'read', title: 'Read', summary: 'src/a.ts', filePath: 'src/a.ts', onOpenFile: open })
    const row = disclosure(view.container, false)
    const path = findText(view.container, 'src/a.ts')
    expect(path).toBeTruthy()
    for (const key of ['Enter', ' ', 'Tab']) {
      keydown(path, key)
      expect(row?.getAttribute('aria-expanded')).toBe('false')
    }
    // Path click opens the file and leaves the row collapsed.
    click(path)
    expect(open).toHaveBeenCalledWith('src/a.ts')
    expect(disclosure(view.container)?.getAttribute('aria-expanded')).toBe('false')
    // Row click (outside the link) expands the args body.
    click(disclosure(view.container, false))
    await settle()
    expect(disclosure(view.container)?.getAttribute('aria-expanded')).toBe('true')
    expect(view.container.textContent).toContain('"a": 1')
  })

  it('a file path without onOpenFile renders a plain summary on an expandable row', async () => {
    const view = await mountRow({ variant: 'write', title: 'Write', summary: '作文.md', filePath: '作文.md' })
    expect(view.container.querySelector('button')).toBeNull()
    click(disclosure(view.container, false))
    await settle()
    expect(disclosure(view.container)?.getAttribute('aria-expanded')).toBe('true')
    expect(view.container.textContent).toContain('"a": 1')
  })

  it('non-file rows do not open anything when the summary is clicked', async () => {
    const open = vi.fn()
    const view = await mountRow({ onOpenFile: open })
    click(findText(view.container, 'List files'))
    expect(open).not.toHaveBeenCalled()
  })

  it('an error row shows the failure first line in the collapsed summary and the full text expanded', async () => {
    const view = await mountRow({ state: 'error', errorSummary: 'boom', output: 'boom\ndetail' })
    expect(findText(view.container, 'boom')).toBeTruthy()
    expect(findText(view.container, 'List files')).toBeUndefined()
    click(disclosure(view.container, false))
    await settle()
    expect(view.container.textContent).toContain('detail')
    expect(view.container.querySelector('[data-error]')).not.toBeNull()
  })

  it('an error row without an error summary keeps the args summary', async () => {
    const view = await mountRow({ state: 'error', errorSummary: null })
    const summary = findText(view.container, 'List files')
    expect(summary?.closest('[class*="_errorSummary_"]')).not.toBeNull()
  })

  it('renders summarySuffix outside the ellipsized summary span, and drops it on a failure line', async () => {
    const view = await mountRow({ summarySuffix: '+2' })
    const summary = findText(view.container, 'List files')
    const suffix = findText(view.container, '+2')
    // Separate spans: .summary truncates, the suffix must not travel inside it.
    expect(summary?.contains(suffix as Node)).toBe(false)
    // The failure line replaces the summary wholesale, so the suffix goes with it.
    view.setProps({ ...baseRow, state: 'error', errorSummary: 'boom', summarySuffix: '+2' })
    await settle()
    expect(findText(view.container, '+2')).toBeUndefined()
  })

  it('places the summary suffix before diff totals without replacing them', async () => {
    const diff = { card: { diffs: [{ path: 'out.txt', oldText: null as string | null, newText: 'one\ntwo\n' }] } }
    const view = await mountRow({ variant: 'write', summary: 'out.txt', summarySuffix: '2KB', diff })
    expect(view.container.querySelector('[data-disclosure-row]')?.textContent).toMatch(/2KB.*\+2 -0/)
    for (const state of ['error', 'stopped'] as const) {
      view.setProps({ ...baseRow, state, summarySuffix: '2KB', diff })
      await settle()
      expect(findText(view.container, '2KB')).toBeUndefined()
      expect(findText(view.container, '+2')).toBeUndefined()
      expect(findText(view.container, '-0')).toBeUndefined()
    }
  })

  it('an error file row drops the open-file link (the summary is failure prose, not the path)', async () => {
    const open = vi.fn()
    const view = await mountRow({
      variant: 'write', title: 'Write', state: 'error', errorSummary: 'cannot overwrite',
      filePath: 'src/a.ts', onOpenFile: open,
    })
    click(findText(view.container, 'cannot overwrite'))
    expect(open).not.toHaveBeenCalled()
    // The failure line renders as plain text, not the underlined link button.
    expect(view.container.querySelector('[class*="fileLink"]')).toBeNull()
  })

  it('the expanded body carries a hover Inspect pill that fires the callback', async () => {
    const inspect = vi.fn()
    const view = await mountRow({ inspect })
    // Collapsed: no pill.
    expect(findText(view.container, '查看')).toBeUndefined()
    click(disclosure(view.container, false))
    await settle()
    click(button(view.container, '查看'))
    expect(inspect).toHaveBeenCalledTimes(1)
    // The pill click must not collapse the row (body is a .row sibling).
    expect(disclosure(view.container)?.getAttribute('aria-expanded')).toBe('true')
  })

  it('no inspect callback, no pill', async () => {
    const view = await mountRow()
    click(disclosure(view.container, false))
    await settle()
    expect(findText(view.container, '查看')).toBeUndefined()
  })

  it('the expanded card gutter-labels each section it carries (IN / OUT)', async () => {
    const both = await mountRow({ output: 'result text' })
    click(disclosure(both.container, false))
    await settle()
    expect(findText(both.container, '输入')).toBeTruthy()
    expect(findText(both.container, '输出')).toBeTruthy()
    expect(findText(both.container, 'result text')).toBeTruthy()
    const inputOnly = await mountRow()
    click(disclosure(inputOnly.container, false))
    await settle()
    expect(findText(inputOnly.container, '输入')).toBeTruthy()
    expect(findText(inputOnly.container, '输出')).toBeUndefined()
    const outputOnly = await mountRow({ bodyRaw: null, output: 'only out' })
    click(disclosure(outputOnly.container, false))
    await settle()
    expect(findText(outputOnly.container, '输入')).toBeUndefined()
    expect(findText(outputOnly.container, '输出')).toBeTruthy()
    expect(findText(outputOnly.container, 'only out')).toBeTruthy()
  })
})

describe('GenericToolCard', () => {
  const props = (toolName: string, block: StartedToolCall | ToolResultNode): GenericToolCardProps => genericProps(toolName, block)

  /** The non-stage card fields these fixtures override; the stage comes from the block. */
  type CardOverrides = Partial<Pick<GenericToolCardProps, 't' | 'openFile' | 'inspect'>>

  async function mountCard(toolName: string, block: StartedToolCall | ToolResultNode, over: CardOverrides = {}) {
    const mount = await mountView('GenericToolCardHarness', (h, p: GenericToolCardProps) => GenericToolCard(h, p), Object.assign({}, props(toolName, block), over))
    mounts.push(mount)
    return mount
  }

  it.each([
    [t, 'sha256:image (8x4px，64 字节)'],
    [makeTranslate(en), 'sha256:image (8x4px, 64 bytes)'],
  ] as const)('localizes compact image references in the generic card', async (translate, expected) => {
    const attachment = { attachmentId: brandString<AttachmentId>('sha256:image'), mediaType: 'image/png' as const, width: 8, height: 4, bytes: 64 }
    const block = result({ content: [{ type: 'text', text: 'before\n' }, { type: 'image', attachment }] })
    const view = await mountCard('run_code', block, { t: translate })
    click(disclosure(view.container, false))
    await settle()
    expect(view.container.textContent).toContain(expected)
    expect(view.container.textContent).not.toContain('before\n\nsha256:')
  })

  it.each([
    '{"type":"image"}',
    '{"type":"image","attachment":null}',
    '{"type":"image","attachment":[]}',
    '{"type":"image","attachment":{"attachmentId":"image","width":"8","height":4,"bytes":64}}',
    '{"type":"image","attachment":{"attachmentId":"image","width":8,"height":4,"bytes":0}}',
    '{"type":"image","attachment":{"attachmentId":"image","name":12,"width":8,"height":4,"bytes":64}}',
    '{"type":"image","attachment":{"width":8,"height":4,"bytes":64}}',
  ])('renders malformed image references as JSON: %s', async (json) => {
    const content = JSON.parse(`[${json}]`) as ToolResultNode['content']
    const view = await mountCard('run_code', result({ content }))
    click(disclosure(view.container, false))
    await settle()
    expect(view.container.textContent).toContain(JSON.stringify(content[0], null, 2))
  })

  it('renders the classified variant row from the frozen slice', async () => {
    const view = await mountCard('bash', result())
    expect(findText(view.container, '运行命令')).toBeTruthy()
    expect(findText(view.container, 'List files')).toBeTruthy()
    expect(view.container.querySelector('[data-variant="bash"]')).not.toBeNull()
  })

  it.each([
    'bash', 'read', 'grep', 'write', 'run_code', 'unknown_tool',
  ] as const)('keeps the %s business family artwork on failure', async (toolName) => {
    const failed = result({
      call: { name: toolName, argsRaw: '{}' },
      content: [{ type: 'text', text: 'failed' }],
      isError: true,
    })
    const view = await mountCard(toolName, failed)
    const root = view.container.querySelector(`[data-tool="${toolName}"]`)
    expect(root).not.toBeNull()
    expect(root?.querySelector('[data-disclosure-row] > :first-child svg')).not.toBeNull()
    expect(root?.getAttribute('data-state')).toBe('error')
  })

  it('unknown tools land on the others variant titled Tool call', async () => {
    const view = await mountCard('custom_tool', running({ name: 'custom_tool', argsRaw: '{"note":"x"}' }))
    expect(findText(view.container, '工具调用')).toBeTruthy()
    expect(view.container.querySelector('[data-variant="others"]')).not.toBeNull()
    expect(view.container.querySelector('[data-state="running"]')).not.toBeNull()
  })

  it('renders edit with its dedicated title, icon variant, and path summary', async () => {
    const view = await mountCard('edit', running({
      name: 'edit',
      argsRaw: '{"file_path":"src/x.ts","old_string":"before","new_string":"after"}',
    }))
    expect(findText(view.container, '编辑')).toBeTruthy()
    expect(findText(view.container, 'src/x.ts')).toBeTruthy()
    expect(view.container.querySelector('[data-variant="edit"]')).not.toBeNull()
    expect(view.container.querySelector('svg')).not.toBeNull()
  })

  it('renders write with its dedicated title, icon variant, and path summary', async () => {
    const view = await mountCard('write', running({
      name: 'write',
      argsRaw: '{"file_path":"src/x.ts","content":"hello"}',
    }))
    expect(findText(view.container, '写入')).toBeTruthy()
    expect(findText(view.container, 'src/x.ts')).toBeTruthy()
    expect(view.container.querySelector('[data-variant="write"]')).not.toBeNull()
    expect(view.container.querySelector('svg')).not.toBeNull()
  })

  it('passes the owner inspect callback through to the expanded row pill', async () => {
    const inspect = vi.fn()
    const view = await mountCard('bash', result(), { inspect })
    click(disclosure(view.container, false))
    await settle()
    click(button(view.container, '查看'))
    expect(inspect).toHaveBeenCalledTimes(1)
  })

  it('file-path summary click reaches openFile; bash summary does not', async () => {
    const fileBlock = result({ call: { name: 'read', argsRaw: '{"path":"src/x.ts"}' } })
    const file = props('read', fileBlock)
    const fileView = await mountCard('read', fileBlock, { openFile: file.openFile })
    click(findText(fileView.container, 'src/x.ts'))
    expect(file.openFile).toHaveBeenCalledWith('src/x.ts')

    const bashBlock = result()
    const bash = props('bash', bashBlock)
    const bashView = await mountCard('bash', bashBlock, { openFile: bash.openFile })
    click(findText(bashView.container, 'List files'))
    expect(bash.openFile).not.toHaveBeenCalled()
  })

  it('renders a nested Auto denial as one localized OUT line without formatting its input', async () => {
    const stringify = vi.spyOn(JSON, 'stringify')
    const denied = result({
      parentCallId: 'outer',
      call: { name: 'mystery', argsRaw: '{"path":"secret"}' },
      content: [{ type: 'text', text: 'Tool execution rejected by user' }],
      isError: true,
      error: { name: 'AutoReviewDeniedError', code: 'AUTO_REVIEW_DENIED', reason: '  scope\r\nwas not authorized  ' },
    })
    const view = await mountCard('mystery', denied)
    expect(findText(view.container, 'Auto review 已拒绝')).toBeTruthy()
    click(disclosure(view.container, false))
    await settle()
    expect(findText(view.container, '工具未执行。原因：scope was not authorized')).toBeTruthy()
    expect(findText(view.container, '输入')).toBeUndefined()
    expect(allText(view.container, '输出')).toHaveLength(1)
    expect(stringify.mock.calls.some(([value]) => (
      typeof value === 'object' && value !== null && 'path' in value
    ))).toBe(false)
    expect(findText(view.container, 'Tool execution rejected by user')).toBeUndefined()
    expect(view.container.textContent).not.toContain('"path"')
  })
})
