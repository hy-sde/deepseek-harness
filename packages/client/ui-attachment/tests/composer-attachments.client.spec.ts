// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  ComposerAttachment, ComposerAttachmentsOwnerProps, ComposerAttachmentsProps,
} from '@deepseek-ai/dsh-client-ui-conversation/client'
import { settle } from '@deepseek-ai/dsh-client-test-runtime'
import { mountNative, type NativeMount } from './native.ts'
import { ComposerAttachments } from '../src/client/ComposerAttachments.ts'

const mounts: NativeMount[] = []

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  })
})

afterEach(() => {
  for (const mount of mounts.splice(0).reverse()) mount.dispose()
  document.body.replaceChildren()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const t = ((key: string, params?: Readonly<Record<string, unknown>>): string => {
  const messages: Record<string, string> = {
    'attachment.pending': '待发送附件',
    'attachment.scrollLeft': '向左滚动附件',
    'attachment.scrollRight': '向右滚动附件',
    'file.pending': '待发送文件',
    'file.uploading': '上传中…',
    'file.uploadFailed': '上传失败，点击重试',
    'file.label': '文件',
    'image.pending': '待发送图片',
    'image.original': '原图',
    'image.preview': '原图预览',
    'image.closePreview': '关闭原图预览',
    'image.openOriginal': '查看原图',
    'attachment.dropBlocked': '当前无法添加文件或图片',
    'attachment.dropTitle': '文件或图片拖动到此处即可添加',
  }
  if (key === 'file.remove') {
    const name = params?.name
    return `移除文件 ${typeof name === 'string' ? name : ''}`
  }
  if (key === 'file.retry') {
    const name = params?.name
    return `重试上传 ${typeof name === 'string' ? name : ''}`
  }
  if (key === 'image.remove') {
    const name = params?.name
    return `移除图片 ${typeof name === 'string' ? name : ''}`
  }
  if (key === 'attachment.dropDesc') {
    const count = params?.count
    const size = params?.size
    return `图片限制：最多 ${typeof count === 'number' ? String(count) : ''} 张，每张 ${typeof size === 'string' ? size : ''}`
  }
  return messages[key] ?? key
}) as ComposerAttachmentsProps['t']

function attachment(id: string, name = `${id}.png`): ComposerAttachment {
  return {
    kind: 'image',
    id: id as ComposerAttachment['id'],
    file: new File([Uint8Array.of(1)], name, { type: 'image/png' }),
    previewUrl: `blob:${id}`,
  }
}

function fileDraft(id: string, name = `${id}.pdf`): ComposerAttachment {
  return {
    kind: 'file',
    id: id as ComposerAttachment['id'],
    file: new File([Uint8Array.of(1, 2, 3)], name, { type: 'application/pdf' }),
  }
}

function props(overrides: Partial<ComposerAttachmentsOwnerProps> = {}): Record<string, unknown> {
  return {
    attachments: [],
    canAcceptDrop: true,
    onAddFiles: () => {},
    onRemoveAttachment: () => {},
    uploads: {},
    onRetryFile: () => {},
    uploadFailureText: (reason: string) => `refused:${reason}`,
    t,
    ...overrides,
    readFileDrag: () => undefined,
  }
}

function mountComposer(overrides: Partial<ComposerAttachmentsOwnerProps> = {}): NativeMount {
  const mount = mountNative(ComposerAttachments as never, props(overrides))
  mounts.push(mount)
  return mount
}

function drag(target: EventTarget, type: string, dataTransfer: unknown, init: Record<string, unknown> = {}): Event {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperties(event, {
    dataTransfer: { value: dataTransfer },
    ...Object.fromEntries(Object.entries(init).map(([key, value]) => [key, { value }])),
  })
  target.dispatchEvent(event)
  return event
}

function pointer(target: EventTarget, type: string, pointerType = 'mouse'): void {
  const event = new Event(type, { bubbles: true })
  Object.defineProperty(event, 'pointerType', { value: pointerType })
  target.dispatchEvent(event)
}

function click(target: Element | null | undefined): void {
  target?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
}

function buttonByName(container: HTMLElement, name: string): HTMLButtonElement | undefined {
  return [...container.querySelectorAll<HTMLButtonElement>('button')]
    .find(button => button.getAttribute('aria-label') === name)
}

function buttonByTitle(container: HTMLElement, title: string): HTMLButtonElement | undefined {
  return [...container.querySelectorAll<HTMLButtonElement>('button')]
    .find(button => button.getAttribute('title') === title)
}

function overlay(): HTMLElement | undefined {
  return document.querySelector<HTMLElement>('[role="status"]') ?? undefined
}

function dialog(): HTMLElement | undefined {
  return document.querySelector<HTMLElement>('[role="dialog"]') ?? undefined
}

function bubble(): HTMLElement | undefined {
  return document.querySelector<HTMLElement>('[role="tooltip"]') ?? undefined
}

describe('ComposerAttachments', () => {
  it('accepts file drops anywhere on the document and keeps non-file drags native', async () => {
    const onAddFiles = vi.fn()
    const view = mountComposer({ onAddFiles, dropLimits: { count: 20, size: '5MB' } })

    expect(drag(document.body, 'dragenter', null).defaultPrevented).toBe(false)
    const textTransfer = { types: ['text/plain'], files: [], dropEffect: 'none' }
    expect(drag(document.body, 'dragenter', textTransfer).defaultPrevented).toBe(false)
    expect(drag(document.body, 'dragover', textTransfer).defaultPrevented).toBe(false)
    expect(drag(document.body, 'drop', textTransfer).defaultPrevented).toBe(false)
    expect(overlay()).toBeUndefined()

    const image = attachment('dropped').file
    const dataTransfer = { types: ['Files'], files: [image], items: [], dropEffect: 'none' }
    expect(drag(document.body, 'dragenter', dataTransfer).defaultPrevented).toBe(true)
    await settle()
    expect(overlay()?.textContent).toContain('文件或图片拖动到此处即可添加')
    expect(overlay()?.textContent).toContain('图片限制：最多 20 张，每张 5MB')
    expect(drag(document.body, 'dragover', dataTransfer).defaultPrevented).toBe(true)
    expect(dataTransfer.dropEffect).toBe('copy')
    expect(drag(document.body, 'drop', dataTransfer).defaultPrevented).toBe(true)
    await settle()
    expect(onAddFiles).toHaveBeenCalledWith([image], new Set())
    expect(overlay()).toBeUndefined()
    expect(view.container.isConnected).toBe(true)
  })

  it('reports dropped directories from the entry API beside the dropped files', async () => {
    const onAddFiles = vi.fn()
    mountComposer({ onAddFiles })
    const folder = new File([], 'project')
    const note = new File([Uint8Array.of(1)], 'notes.md', { type: 'text/markdown' })
    const entry = (isDirectory: boolean | null, file: File) => ({
      kind: 'file', getAsFile: () => new File([], file.name), webkitGetAsEntry: () => (isDirectory === null ? null : { isDirectory }),
    })
    drag(document.body, 'drop', {
      types: ['Files'],
      files: [folder, note],
      items: [entry(true, folder), entry(false, note), { kind: 'string', getAsFile: () => null }],
      dropEffect: 'none',
    })
    expect(onAddFiles).toHaveBeenCalledWith([folder, note], new Set([folder]))
    // An entry API that answers nothing, or a browser without it, reports no directories.
    drag(document.body, 'drop', {
      types: ['Files'],
      files: [note],
      items: [entry(null, note), { kind: 'file', getAsFile: () => note }, entry(true, folder)],
      dropEffect: 'none',
    })
    expect(onAddFiles).toHaveBeenLastCalledWith([note], new Set())
  })

  it('tracks nested file drags and clears an aborted drag', async () => {
    mountComposer()
    const dataTransfer = { types: ['Files'], files: [], items: [], dropEffect: 'none' }
    drag(document.body, 'dragleave', { types: ['text/plain'], files: [], dropEffect: 'none' })
    drag(document.body, 'dragenter', dataTransfer)
    drag(document.body, 'dragenter', dataTransfer)
    drag(document.body, 'dragleave', dataTransfer, { clientX: 5, clientY: 5 })
    await settle()
    expect(overlay()).toBeTruthy()
    drag(document.body, 'dragleave', dataTransfer, { clientX: 5, clientY: 5 })
    await settle()
    expect(overlay()).toBeUndefined()
    drag(document.documentElement, 'dragenter', dataTransfer)
    await settle()
    drag(document.documentElement, 'dragleave', dataTransfer, { clientX: -1, clientY: 5 })
    await settle()
    expect(overlay()).toBeUndefined()
    drag(document.body, 'dragenter', dataTransfer)
    await settle()
    drag(window, 'dragend', dataTransfer)
    await settle()
    expect(overlay()).toBeUndefined()
  })

  it('shows a blocked drop without forwarding its files', async () => {
    const onAddFiles = vi.fn()
    mountComposer({ canAcceptDrop: false, onAddFiles })
    const image = attachment('blocked').file
    const dataTransfer = { types: ['Files'], files: [image], items: [], dropEffect: 'copy' }
    drag(document.body, 'dragenter', dataTransfer)
    await settle()
    expect(overlay()?.textContent).toBe('当前无法添加文件或图片')
    drag(document.body, 'dragover', dataTransfer)
    expect(dataTransfer.dropEffect).toBe('none')
    drag(document.body, 'drop', dataTransfer)
    await settle()
    expect(onAddFiles).not.toHaveBeenCalled()
    expect(overlay()).toBeUndefined()
  })

  it('routes rail removal and closes previews on Escape or attachment removal', async () => {
    const onRemoveAttachment = vi.fn()
    const image = attachment('draft-1', 'pixel.png')
    const view = mountComposer({ attachments: [image], onRemoveAttachment })

    click(buttonByName(view.container, '移除图片 pixel.png'))
    expect(onRemoveAttachment).toHaveBeenCalledWith(image.id)
    click(buttonByTitle(view.container, '查看原图'))
    await settle()
    expect(dialog()?.getAttribute('aria-label')).toBe('原图预览')
    view.setProps(props({ attachments: [], onRemoveAttachment }))
    await settle()
    expect(dialog()).toBeUndefined()

    view.setProps(props({ attachments: [image], onRemoveAttachment }))
    await settle()
    click(buttonByTitle(view.container, '查看原图'))
    await settle()
    await settle()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await settle()
    expect(dialog()).toBeUndefined()
  })

  it('keeps images and files in pick order inside one attachment rail', async () => {
    const view = mountComposer({
      attachments: [attachment('first'), fileDraft('middle'), attachment('last')],
      uploads: {
        middle: {
          status: 'ready', receiptId: 'receipt-middle' as never,
          file: { attachmentId: 'file-middle' as never, name: 'middle.pdf', bytes: 3 },
        },
      },
    })
    const rail = view.container.querySelector<HTMLElement>('[role="group"]')!
    expect(rail.getAttribute('aria-label')).toBe('待发送附件')
    expect([...rail.children].map((child) => {
      const image = child.querySelector('img')
      return image?.getAttribute('alt') ?? child.querySelector('[title]')?.getAttribute('title')
    })).toEqual(['first.png', 'middle.pdf', 'last.png'])
    expect(buttonByName(view.container, '待发送文件')).toBeUndefined()
  })

  it('labels an unnamed attachment and its original-image preview', async () => {
    const image = attachment('unnamed', '')
    const view = mountComposer({ attachments: [image] })
    expect([...view.container.querySelectorAll('img')].some(image => image.getAttribute('alt') === '待发送图片')).toBe(true)
    click(buttonByTitle(view.container, '查看原图'))
    await settle()
    expect(dialog()?.querySelector('img')?.getAttribute('alt')).toBe('原图')
  })
})

describe('ComposerAttachments image uploads', () => {
  it('shows image upload progress, retries a failed image, and explains one the Host refused', async () => {
    const onRetryFile = vi.fn()
    const view = mountComposer({
      attachments: [
        attachment('measured'), attachment('streaming'), attachment('failed'), attachment('refused'), attachment('ready'),
      ],
      uploads: {
        measured: { status: 'uploading', loaded: 1, total: 2 },
        streaming: { status: 'uploading', loaded: 3 },
        failed: { status: 'error', message: 'boom' },
        refused: { status: 'error', message: 'too wide', reason: 'IMAGE_DIMENSION_TOO_LARGE' },
        ready: { status: 'ready', receiptId: 'receipt-ready' as never },
      },
      onRetryFile,
    })
    expect([...view.container.querySelectorAll<HTMLElement>('span')].some(element => element.style.width === '50%')).toBe(true)
    expect([...view.container.querySelectorAll<HTMLElement>('[title="查看原图"]')].map(button => button.getAttribute('aria-busy')))
      .toEqual(['true', 'true', 'false'])
    click(buttonByName(view.container, '重试上传 failed.png'))
    expect(onRetryFile).toHaveBeenCalledWith('failed')
    // A refusal names its reason and offers neither retry nor preview; removal stays available.
    click(buttonByName(view.container, 'refused:IMAGE_DIMENSION_TOO_LARGE'))
    expect(onRetryFile).toHaveBeenCalledTimes(1)
    expect(buttonByName(view.container, '重试上传 refused.png')).toBeUndefined()
    expect(buttonByName(view.container, '移除图片 refused.png')).toBeTruthy()
    expect(dialog()).toBeUndefined()
  })

  it('explains a failed image on hover and pins a refusal on tap', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true }) as MediaQueryList))
    vi.stubGlobal('CSS', { escape: (value: string) => value.replace(/[^a-zA-Z0-9_-]/g, character => `\\${character}`) })
    const view = mountComposer({
      attachments: [attachment('failed'), attachment('refused')],
      uploads: {
        failed: { status: 'error', message: 'boom' },
        refused: { status: 'error', message: 'too wide', reason: 'IMAGE_DIMENSION_TOO_LARGE' },
      },
    })
    // The stubbed ResizeObserver never measures, so the bubble mounts unplaced and hidden.
    const retry = buttonByName(view.container, '重试上传 failed.png')!
    pointer(retry, 'pointerenter')
    expect(bubble()).toBeUndefined()
    vi.advanceTimersByTime(300)
    await settle()
    expect(bubble()?.textContent).toBe('上传失败，点击重试')
    pointer(retry, 'pointerleave')
    await settle()
    expect(bubble()).toBeUndefined()

    const refused = buttonByName(view.container, 'refused:IMAGE_DIMENSION_TOO_LARGE')!
    click(refused)
    await settle()
    expect(bubble()?.textContent).toBe('refused:IMAGE_DIMENSION_TOO_LARGE')
    expect(refused.getAttribute('aria-describedby')).toBe(bubble()?.id)
    pointer(refused, 'pointerleave')
    await settle()
    expect(bubble()?.textContent).toBe('refused:IMAGE_DIMENSION_TOO_LARGE')
  })

  it('names an image without a file name in its preview, retry, and remove controls', async () => {
    const view = mountComposer({
      attachments: [attachment('pasted', ''), attachment('shown', '')],
      uploads: { pasted: { status: 'error', message: 'boom' } },
    })
    expect(buttonByName(view.container, '重试上传 待发送图片')).toBeTruthy()
    expect([...view.container.querySelectorAll('button')]
      .filter(button => button.getAttribute('aria-label') === '移除图片 待发送图片')).toHaveLength(2)
    expect([...view.container.querySelectorAll('img')].some(image => image.getAttribute('alt') === '待发送图片')).toBe(true)
  })
})

describe('ComposerAttachments file drafts', () => {
  it('renders uploading, ready, and failed cards with remove and retry affordances', async () => {
    const onRemoveAttachment = vi.fn()
    const onRetryFile = vi.fn()
    const view = mountComposer({
      attachments: [fileDraft('up'), fileDraft('ok'), fileDraft('bad')],
      uploads: {
        up: { status: 'uploading', loaded: 1, total: 4 },
        ok: {
          status: 'ready', receiptId: 'receipt-ok' as never,
          file: { attachmentId: 'file-ok' as never, name: 'ok.pdf', bytes: 3 },
        },
        bad: { status: 'error', message: 'boom' },
      },
      onRemoveAttachment,
      onRetryFile,
    })
    const group = view.container.querySelector<HTMLElement>('[role="group"]')!
    expect(group.textContent).toContain('上传中…')
    expect([...view.container.querySelectorAll<HTMLElement>('span')].some(element => element.style.width === '25%')).toBe(true)
    expect(group.textContent).toContain('ok.pdf')
    expect(group.textContent).toContain('PDF 3B')
    expect(group.textContent).toContain('上传失败，点击重试')
    click(buttonByName(view.container, '重试上传 bad.pdf'))
    expect(onRetryFile).toHaveBeenCalledWith('bad')
    click(buttonByName(view.container, '移除文件 ok.pdf'))
    expect(onRemoveAttachment).toHaveBeenCalledWith('ok')
  })

  it('treats a draft without upload state as uploading and keeps retry separate from remove', async () => {
    const onRetryFile = vi.fn()
    const onRemoveAttachment = vi.fn()
    const view = mountComposer({
      attachments: [fileDraft('pending'), fileDraft('bad')],
      uploads: { bad: { status: 'error', message: 'boom' } },
      onRetryFile,
      onRemoveAttachment,
    })
    expect(view.container.querySelector('[role="group"]')!.textContent).toContain('上传中…')
    const retry = buttonByName(view.container, '重试上传 bad.pdf')!
    const remove = buttonByName(view.container, '移除文件 bad.pdf')!
    expect(retry.contains(remove)).toBe(false)
    click(remove)
    expect(onRemoveAttachment).toHaveBeenCalledWith('bad')
    expect(onRetryFile).not.toHaveBeenCalled()
    click(retry)
    expect(onRetryFile).toHaveBeenCalledWith('bad')
  })

  it('uses the localized file label when the browser supplies no name', async () => {
    const view = mountComposer({
      attachments: [fileDraft('unnamed', '')],
      uploads: {
        unnamed: {
          status: 'ready', receiptId: 'receipt-unnamed' as never,
          file: { attachmentId: 'file-unnamed' as never, name: 'file', bytes: 3 },
        },
      },
    })
    const group = view.container.querySelector('[role="group"]')!
    expect(group.textContent).toContain('文件')
    expect(group.textContent).toContain('3B')
  })

  it('uses the shared leading-dot suffix in ready-file metadata', async () => {
    const view = mountComposer({
      attachments: [fileDraft('env', '.env')],
      uploads: {
        env: {
          status: 'ready', receiptId: 'receipt-env' as never,
          file: { attachmentId: 'file-env' as never, name: '.env', bytes: 3 },
        },
      },
    })
    expect(view.container.querySelector('[title=".env"]')?.textContent).toContain('ENV 3B')
  })
})

it('accepts internal file tokens only inside the composer without the full-page overlay', async () => {
  const file = new File([Uint8Array.of(1, 2)], 'original.pdf', { type: 'application/pdf' })
  const onAddFiles = vi.fn()
  const card = document.createElement('div')
  card.setAttribute('data-composer-card', '')
  document.body.append(card)
  const view = mountNative(ComposerAttachments as never, {
    ...props({ onAddFiles }),
    readFileDrag: (transfer: DataTransfer) => transfer.getData('application/x-dsh-file') === 'token' ? file : undefined,
  }, card)
  mounts.push(view)
  const data = new Map([['application/x-dsh-file', 'token']])
  const transfer = {
    types: ['application/x-dsh-file'], items: [], files: [],
    getData: (key: string) => data.get(key) ?? '',
  }
  drag(document.body, 'dragenter', transfer)
  drag(document.body, 'dragover', transfer)
  drag(document.body, 'drop', transfer)
  await settle()
  expect(onAddFiles).not.toHaveBeenCalled()
  drag(card, 'dragenter', transfer)
  drag(card, 'dragover', transfer)
  await settle()
  expect(document.body.textContent).not.toContain('文件或图片拖动到此处即可添加')
  drag(card, 'drop', transfer)
  expect(onAddFiles).toHaveBeenCalledExactlyOnceWith([file], new Set())
  data.set('application/x-dsh-file', 'foreign')
  drag(card, 'drop', transfer)
  expect(onAddFiles).toHaveBeenCalledOnce()
})
