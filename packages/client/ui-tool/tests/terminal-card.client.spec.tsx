// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { StartedToolCall, ToolResultNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import {
  makeTranslate, mountComponent, settle, type ComponentMount,
} from '@deepseek-ai/dsh-client-test-runtime'
import { en as commonEn } from '@deepseek-ai/dsh-client-locale/src/locales/en.ts'
import { zh as commonZh } from '@deepseek-ai/dsh-client-locale/src/locales/zh.ts'
import {
  localizeTerminalCardModel, terminalCardModel, terminalFailed, terminalExitLabel,
} from '../src/client/tool/models/terminal-card-model.ts'
import { GenericToolCard, type GenericToolCardProps } from '../src/client/tool/toolviews/GenericToolCard.ts'
import { BashRow, type BashRowProps } from '../src/client/tool/toolviews/bash-sample.ts'
import { en, zh } from '@deepseek-ai/dsh-client-ui-conversation/src/client/locales.ts'
import { PartialArguments } from '@deepseek-ai/dsh-util-values'
import { button, click, findRaw, findText, keydown, mountView, noFileGesture } from './native.ts'

const t: GenericToolCardProps['t'] = makeTranslate(zh, commonZh)
const enT: GenericToolCardProps['t'] = makeTranslate(en, commonEn)

const mounts: ComponentMount[] = []
afterEach(async () => {
  for (const mount of mounts.splice(0).reverse()) await mount.dispose()
})

/** The rendered card's run-state dot state, so a render site cannot silently drop it. */
function runStateOf(container: HTMLElement): string | null {
  return container.querySelector('[data-terminal] [data-state]')?.getAttribute('data-state') ?? null
}

const SID = 's1' as SessionId

const ARGS = '{"command":"ls -la","description":"List files"}'

const shellArgs = (over: Record<string, unknown> = {}): string => JSON.stringify({
  command: 'ls -la', description: 'List files', ...over,
})

const running = (over?: Partial<StartedToolCall>): StartedToolCall => {
  const argsRaw = over?.argsRaw ?? ARGS
  return {
    phase: 'start' as const, args: PartialArguments.fromText(argsRaw), callId: 'c1', name: 'bash', argsRaw,
    turn: 1, step: 1, time: 1_000, subCalls: [], ...over,
  }
}

const settled = (over?: Partial<ToolResultNode>): ToolResultNode => {
  const call = over?.call === undefined ? { name: 'bash', argsRaw: ARGS } : over.call
  return {
    kind: 'tool-result', seq: 10, time: 2_000, callId: 'c1',
    name: call?.name ?? '', args: call === null ? PartialArguments.EMPTY : PartialArguments.fromText(call.argsRaw),
    call,
    callTime: 1_000,
    content: [{ type: 'text', text: 'a.ts  b.ts\nc.ts  d.ts\n' }], isError: false,
    subCalls: [], ...over,
  }
}

describe('terminalCardModel', () => {
  it.each([1, -1])('preserves signed exit code %s in the localized capsule', (code) => {
    const card = terminalCardModel(settled({ content: [{ type: 'text', text: `failed\n[exit code: ${code}]` }] }))
    expect(card?.card).toMatchObject({ output: 'failed', exitCode: code })
    expect(terminalExitLabel(card, enT)).toBe(`exit code ${code}`)
    expect(terminalExitLabel(card, t)).toBe(`退出码 ${code}`)
  })

  it('omits exit capsules without a settled foreground failure', () => {
    expect(terminalExitLabel(null, enT)).toBeNull()
    expect(terminalExitLabel(undefined, enT)).toBeNull()
    expect(terminalExitLabel(terminalCardModel(running()), enT)).toBeNull()
    expect(terminalExitLabel(terminalCardModel(settled()), enT)).toBeNull()
    expect(terminalExitLabel(terminalCardModel(settled({
      call: { name: 'terminal_send', argsRaw: JSON.stringify({ sessionId: 'term-1', text: 'hello' }) },
    })), enT)).toBeNull()
    expect(terminalExitLabel(terminalCardModel(settled({ call: { name: 'bash', argsRaw: shellArgs({ run_in_background: true }) } })), enT)).toBeNull()
  })

  it('names a recorded signal without substituting an exit code', () => {
    const model = terminalCardModel(settled({ content: [{ type: 'text', text: 'gone\n[killed by signal: SIGTERM]' }] }))
    expect(terminalExitLabel(model, enT)).toBe('signal SIGTERM')
  })

  it.each(['bash', 'pwsh'])('preserves a %s timeout without an exit code', (name) => {
    const model = terminalCardModel(settled({
      call: { name, argsRaw: ARGS },
      content: [{ type: 'text', text: '(no output)\n[timed out after 100ms]\n[exit code: null]' }],
    }))!
    expect(model.card).toMatchObject({ output: '(no output)\n[timed out after 100ms]', exitCode: null })
    expect(terminalFailed(model)).toBe(true)
    expect(terminalExitLabel(model, enT)).toBe('no exit code')
    expect(terminalExitLabel(model, t)).toBe('未正常退出')
  })

  it('derives a running standard-shell card from raw arguments', () => {
    expect(terminalCardModel(running({ argsRaw: shellArgs({ workdir: '/projects/app' }) }))).toEqual({
      copy: { kind: 'shell', command: 'ls -la', description: 'List files' },
      card: {
        cwd: '/projects/app', output: undefined,
        exitCode: undefined, signal: undefined, running: true,
      },
    })
  })

  it('derives a settled standard-shell card and removes its final exit marker', () => {
    expect(terminalCardModel(settled({
      call: { name: 'bash', argsRaw: shellArgs({ workdir: '/projects/app' }) },
      content: [{ type: 'text', text: 'boom\n[exit code: 2]' }],
    }))).toEqual({
      copy: { kind: 'shell', command: 'ls -la', description: 'List files' },
      card: {
        cwd: '/projects/app', output: 'boom',
        exitCode: 2, signal: undefined, running: false,
      },
    })
    expect(terminalCardModel(settled({
      content: [{ type: 'text', text: 'gone\n[killed by signal: SIGTERM]' }],
    }))?.card).toMatchObject({ output: 'gone', signal: 'SIGTERM' })
  })

  it('flags a failing exit as terminalFailed; clean exits and running cards are not', () => {
    // isError stays false on a failing command (the exit status is result
    // data), so this predicate is the row's only failure signal.
    expect(terminalFailed(terminalCardModel(settled({
      content: [{ type: 'text', text: 'boom\n[exit code: 2]' }],
    }))!)).toBe(true)
    expect(terminalFailed(terminalCardModel(settled({
      content: [{ type: 'text', text: 'gone\n[killed by signal: SIGTERM]' }],
    }))!)).toBe(true)
    expect(terminalFailed(terminalCardModel(settled())!)).toBe(false)
    expect(terminalFailed(terminalCardModel(running())!)).toBe(false)
  })

  it('keeps status text that has no terminal pill and requires a leading newline', () => {
    expect(terminalCardModel(settled({
      content: [{ type: 'text', text: 'timed out\n[timed out after 1000ms]\n[exit code: 2]' }],
    }))?.card).toMatchObject({ output: 'timed out\n[timed out after 1000ms]', exitCode: 2 })
    expect(terminalCardModel(settled({
      content: [{ type: 'text', text: '[exit code: 5]' }],
    }))?.card).toMatchObject({ output: '[exit code: 5]', exitCode: 0 })
  })

  it('resolves the raw workdir against the session workspace', () => {
    // Omitted workdir — the common bash call — IS the session workspace.
    expect(terminalCardModel(settled(), '/w/app')?.card.cwd).toBe('/w/app')
    // A relative workdir joins under it.
    expect(terminalCardModel(settled({
      call: { name: 'bash', argsRaw: shellArgs({ workdir: 'packages/ui' }) },
    }), '/w/app')?.card.cwd).toBe('/w/app/packages/ui')
    // An absolute one is used as-is.
    expect(terminalCardModel(settled({
      call: { name: 'bash', argsRaw: shellArgs({ workdir: '/srv/other' }) },
    }), '/w/app')?.card.cwd).toBe('/srv/other')
    // With no session cwd there is nothing to resolve against: a relative path
    // stays as authored and an omitted one stays absent (a bare `$` prompt).
    expect(terminalCardModel(settled({
      call: { name: 'bash', argsRaw: shellArgs({ workdir: 'packages/ui' }) },
    }))?.card.cwd).toBe('packages/ui')
    expect(terminalCardModel(settled())?.card.cwd).toBeUndefined()
    // An omitted running workdir has no recorded operation-time directory yet.
    expect(terminalCardModel(running(), '/w/app')?.card.cwd).toBeUndefined()
  })

  it('normalizes a relative workdir so the label names the directory actually used', () => {
    // The bash executor resolves the workdir before running, so `..` against
    // /w/app runs in /w — the card must say `w`, not `..`.
    expect(terminalCardModel(settled({ call: { name: 'bash', argsRaw: shellArgs({ workdir: '..' }) } }), '/w/app')?.card.cwd).toBe('/w')
    expect(terminalCardModel(settled({ call: { name: 'bash', argsRaw: shellArgs({ workdir: '.' }) } }), '/w/app')?.card.cwd).toBe('/w/app')
    expect(terminalCardModel(settled({ call: { name: 'bash', argsRaw: shellArgs({ workdir: '../sibling' }) } }), '/w/app')?.card.cwd).toBe('/w/sibling')
    expect(terminalCardModel(settled({ call: { name: 'bash', argsRaw: shellArgs({ workdir: './nested/../other' }) } }), '/w/app')?.card.cwd).toBe('/w/app/other')
    // A `..` that would climb past the root is dropped, as a filesystem does.
    expect(terminalCardModel(settled({ call: { name: 'bash', argsRaw: shellArgs({ workdir: '../../..' }) } }), '/w')?.card.cwd).toBe('/')
    // An absolute path carrying segments normalizes too.
    expect(terminalCardModel(settled({ call: { name: 'bash', argsRaw: shellArgs({ workdir: '/srv/./app/../other' }) } }), '/w/app')?.card.cwd).toBe('/srv/other')
    // A Windows path keeps its separators.
    expect(terminalCardModel(settled({ call: { name: 'bash', argsRaw: shellArgs({ workdir: 'C:\\ws\\app\\..' }) } }), '/w')?.card.cwd).toBe('C:\\ws')
    // Without a session cwd a relative `..` has nothing to resolve against, so
    // it survives as authored rather than being silently dropped.
    expect(terminalCardModel(settled({ call: { name: 'bash', argsRaw: shellArgs({ workdir: '../elsewhere' }) } }))?.card.cwd).toBe('../elsewhere')
  })

  it('uses the recorded command directory after the Session changes again', () => {
    for (const name of ['bash', 'pwsh']) {
      const block = settled({ call: { name, argsRaw: shellArgs({ workdir: 'nested' }) }, meta: { cwd: '/b/nested' } })
      expect(terminalCardModel(block, '/a')?.card.cwd).toBe('/b/nested')
      expect(terminalCardModel(block, '/c')?.card.cwd).toBe('/b/nested')
      expect(terminalCardModel({ ...block, parentCallId: 'outer' }, '/a')?.card.cwd).toBe('/b/nested')
      expect(terminalCardModel({ ...block, parentCallId: 'outer' }, '/c')?.card.cwd).toBe('/b/nested')
      expect(terminalCardModel(settled({ ...block, meta: { cwd: 'relative' } }), '/a')?.card.cwd).toBe('/a/nested')
      expect(terminalCardModel(settled({ ...block, meta: { cwd: 'C:\\b\\nested' } }), '/a')?.card.cwd).toBe('C:\\b\\nested')
    }
    expect(terminalCardModel(running({ argsRaw: shellArgs({ workdir: 'nested' }) }), '/a')?.card.cwd).toBeUndefined()
    expect(terminalCardModel(settled({ parentCallId: 'outer' }), '/a')?.card.cwd).toBeUndefined()
    expect(terminalCardModel(running({ argsRaw: shellArgs({ workdir: '/absolute' }) }), '/a')?.card.cwd).toBe('/absolute')
  })

  it('keeps a UNC server and share as an unpoppable root', () => {
    // Windows cannot climb above a share, so `..` from the share root stays put.
    expect(terminalCardModel(settled({ call: { name: 'bash', argsRaw: shellArgs({ workdir: '..' }) } }), '\\\\server\\share')?.card.cwd).toBe('\\\\server\\share')
    // Below the share it pops normally, keeping the UNC separators.
    expect(terminalCardModel(settled({ call: { name: 'bash', argsRaw: shellArgs({ workdir: '..' }) } }), '\\\\server\\share\\app')?.card.cwd).toBe('\\\\server\\share')
    // Several `..` cannot escape the root either.
    expect(terminalCardModel(settled({ call: { name: 'bash', argsRaw: shellArgs({ workdir: '../../..' }) } }), '\\\\server\\share\\app')?.card.cwd).toBe('\\\\server\\share')
  })

  it('supports terminal_send without giving background or failed sends a terminal card', () => {
    const argsRaw = JSON.stringify({ sessionId: 'pty-3', text: 'make' })
    const run = running({ name: 'terminal_send', argsRaw })
    expect(terminalCardModel(run, '/w/app')).toMatchObject({
      copy: { kind: 'terminal-send', text: 'make', sessionId: 'pty-3' },
      card: { cwd: undefined, running: true },
    })
    const done = settled({ call: { name: 'terminal_send', argsRaw }, content: [{ type: 'text', text: 'ok' }] })
    expect(localizeTerminalCardModel(terminalCardModel(done)!, enT)).toMatchObject({
      description: 'Terminal pty-3', card: { command: 'make', output: 'ok', running: false },
    })
    expect(terminalCardModel(settled({
      call: { name: 'terminal_send', argsRaw: JSON.stringify({ sessionId: 'pty-3', text: 'make', run_in_background: true }) },
    }))).toBeNull()
    expect(terminalCardModel(settled({ ...done, isError: true }))).toBeNull()
  })

  it('preserves persistent-shell running cards and settled generic output', () => {
    const persistent = JSON.stringify({ command: 'pwd' })
    expect(terminalCardModel(running({ argsRaw: persistent }))).toMatchObject({
      copy: { kind: 'shell', command: 'pwd', description: undefined }, card: { running: true },
    })
    expect(terminalCardModel(running({ name: 'pwsh', argsRaw: persistent }))).toMatchObject({
      copy: { kind: 'shell', command: 'pwd', description: undefined }, card: { running: true },
    })
    expect(terminalCardModel(settled({ call: { name: 'bash', argsRaw: persistent } }))).toBeNull()
    expect(terminalCardModel(settled({ call: { name: 'pwsh', argsRaw: persistent } }))).toBeNull()
  })

  it('derives the standard pwsh card from the same raw status markers', () => {
    expect(terminalCardModel(settled({
      call: { name: 'pwsh', argsRaw: ARGS },
      content: [{ type: 'text', text: 'failed\n[exit code: 3]' }],
    }))).toMatchObject({
      copy: { kind: 'shell', command: 'ls -la', description: 'List files' },
      card: { output: 'failed', exitCode: 3, running: false },
    })
  })

  it('keeps terminal_send copy semantic until the render locale is known', () => {
    const model = terminalCardModel(running({
      name: 'terminal_send',
      argsRaw: JSON.stringify({ sessionId: 'pty-3', text: '' }),
    }))!
    expect(model.copy).toEqual({ kind: 'terminal-send', text: '', sessionId: 'pty-3' })
    expect(localizeTerminalCardModel(model, t)).toMatchObject({
      description: '终端 pty-3', card: { command: '（发送输入）' },
    })
    expect(localizeTerminalCardModel(model, enT)).toMatchObject({
      description: 'Terminal pty-3', card: { command: '(send input)' },
    })
  })

  it('returns null without a paired call', () => {
    expect(terminalCardModel(settled({ call: null }))).toBeNull()
  })

  it('derives the same terminal card for root calls and PTC dispatch children', () => {
    expect(terminalCardModel(settled({ parentCallId: 'parent' }))).toEqual(terminalCardModel(settled()))
    expect(terminalCardModel(running({ parentCallId: 'parent' }))).toEqual(terminalCardModel(running()))
  })

  it.each(['bash', 'pwsh'])('keeps nested persistent %s running cards and settled generic results', (name) => {
    const argsRaw = JSON.stringify({ command: 'pwd' })
    expect(terminalCardModel(running({ name, argsRaw, parentCallId: 'parent' })))
      .toEqual(terminalCardModel(running({ name, argsRaw })))
    expect(terminalCardModel(settled({ call: { name, argsRaw }, parentCallId: 'parent' }))).toBeNull()
  })

  it.each(['bash', 'pwsh'])('does not infer %s exit status from a spilled preview', (name) => {
    const notice = '(Omitted 50000 bytes. Full formatted result stored at: /spill/output.txt. Read the file.)'
    for (const parentCallId of [undefined, 'parent']) {
      for (const preview of ['failed\n[exit code: 7]', 'killed\n[killed by signal: SIGTERM]', 'partial', '']) {
        expect(terminalCardModel(settled({
          ...parentCallId === undefined ? {} : { parentCallId },
          call: { name, argsRaw: ARGS },
          content: [{ type: 'text', text: preview === '' ? notice : `${preview}\n\n${notice}` }],
        }))).toBeNull()
      }
    }
    expect(terminalCardModel(settled({
      call: { name, argsRaw: ARGS },
      content: [{ type: 'text', text: `${notice}\nordinary output` }],
    }))).not.toBeNull()
  })

  it.each(['bash', 'pwsh'])('derives %s background launch commands without treating acknowledgement as output', (name) => {
    const argsRaw = shellArgs({ run_in_background: true, workdir: '/requested' })
    for (const parentCallId of [undefined, 'parent']) {
      const parent = parentCallId === undefined ? {} : { parentCallId }
      expect(terminalCardModel(running({ name, argsRaw, ...parent }))).toEqual({
        copy: { kind: 'shell', command: 'ls -la', description: 'List files' },
        card: { cwd: '/requested', running: true, background: true, output: undefined, exitCode: undefined, signal: undefined },
      })
      for (const content of [[], [{ type: 'text' as const, text: 'started background job bash-1\n[exit code: 7]' }]]) {
        const block = settled({ call: { name, argsRaw }, ...parent, meta: { cwd: '/recorded' }, content })
        const model = terminalCardModel(block)!
        expect(model).toEqual({
          copy: { kind: 'shell', command: 'ls -la', description: 'List files' },
          card: { cwd: '/recorded', running: false, background: true },
        })
        expect(terminalFailed(model)).toBe(false)
        expect(localizeTerminalCardModel(model, t).card).toEqual({
          command: 'ls -la', cwd: '/recorded', running: false, background: true,
        })
        expect(terminalCardModel({ ...block, isError: true })).toBeNull()
        expect(block.content).toBe(content)
      }
    }
  })

  it('returns null for background terminal sends, errors, malformed args, unsupported tools, and non-text results', () => {
    expect(terminalCardModel(running({ name: 'terminal_send', argsRaw: JSON.stringify({
      sessionId: 'pty-3', text: 'make', run_in_background: true,
    }) }))).toBeNull()
    expect(terminalCardModel(settled({ isError: true }))).toBeNull()
    expect(terminalCardModel(running({ argsRaw: '{' }))).toBeNull()
    expect(terminalCardModel(running({ name: 'read' }))).toBeNull()
    expect(terminalCardModel(settled({ content: [] }))).toBeNull()
    expect(terminalCardModel(settled({ content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] }))).toBeNull()
  })

  it.each([
    ['timeout type', { timeoutMs: '1000' }],
    ['timeout value', { timeoutMs: 0 }],
    ['workdir type', { workdir: 7 }],
    ['background type', { run_in_background: 'yes' }],
  ])('keeps malformed standard-shell optional fields generic: %s', (_label, fields) => {
    expect(terminalCardModel(running({ argsRaw: shellArgs(fields) }))).toBeNull()
  })

  // Escalation validity depends on the Session's sandbox mode, which only the
  // Host knows; a rejected call settles as an error result instead.
  it.each([
    ['permission equal to the current mode with blank justification', { sandbox_permissions: 'danger-full-access', justification: '' }],
    ['blank justification alone', { justification: '' }],
  ])('keeps the terminal card for escalation fields the Host accepts: %s', (_label, fields) => {
    expect(terminalCardModel(settled({ call: { name: 'bash', argsRaw: shellArgs(fields) } }))).not.toBeNull()
  })

  it('accepts valid optional and unknown standard-shell fields on the open parameter root', () => {
    expect(terminalCardModel(running({ argsRaw: shellArgs({
      timeoutMs: 1_000,
      sandbox_permissions: 'workspace-write',
      justification: 'Write generated output',
      extension: { version: 1 },
    }) }))).not.toBeNull()
  })

  it('validates terminal_send optional fields while retaining open-root extensions', () => {
    const send = (over: Record<string, unknown>) => running({
      name: 'terminal_send',
      argsRaw: JSON.stringify({ sessionId: 'pty-1', text: 'make', ...over }),
    })
    expect(terminalCardModel(send({ submit: 'yes' }))).toBeNull()
    expect(terminalCardModel(send({ run_in_background: 'yes' }))).toBeNull()
    expect(terminalCardModel(send({ submit: false, run_in_background: false }))).not.toBeNull()
    expect(terminalCardModel(send({ extension: { version: 1 } }))).not.toBeNull()
  })

  it('keeps persistent shells with open-root extension fields on the running-card path', () => {
    const argsRaw = JSON.stringify({ command: 'pwd', extension: { version: 1 } })
    expect(terminalCardModel(running({ argsRaw }))).not.toBeNull()
    expect(terminalCardModel(running({ name: 'pwsh', argsRaw }))).not.toBeNull()
  })
})

type ShellBlock = StartedToolCall | ToolResultNode

const listStore = () => createSnapshotStore<SessionListState>({
  ids: [SID],
  byId: { [SID]: { id: SID, displayTitle: 'r', running: false, retainedBy: {}, blank: false, updatedAt: 0 } },
  phase: 'ready',
  projectionsBySession: {},
})

/** The non-stage card fields these fixtures override; the stage comes from the block. */
type CardOverrides = Partial<Pick<GenericToolCardProps, 't' | 'inspect'>>

const genericProps = (block: ShellBlock, toolName = 'bash', over: CardOverrides = {}): GenericToolCardProps => ({
  getFileTriggerProps: () => noFileGesture,
  loadImage: vi.fn(() => Promise.reject(new Error('not used'))),
  callId: 'c1', toolName,
  ...('kind' in block ? { phase: 'result' as const, block } : { phase: block.phase, block }),
  openFile: vi.fn(), t,
  ...over,
})

const bashRowProps = (block: ShellBlock, over: Partial<BashRowProps> = {}): BashRowProps => ({
  callId: 'c1', toolName: 'bash',
  ...('kind' in block ? { phase: 'result' as const, block } : { phase: block.phase, block }),
  openFile: vi.fn(),
  sources: { sessions: listStore() },
  sessionId: SID,
  t,
  ...over,
} as unknown as BashRowProps)

async function mountShell(
  name: 'bash' | 'pwsh',
  block: ShellBlock,
  over: CardOverrides = {},
): Promise<ComponentMount> {
  const mount = name === 'bash'
    ? await mountComponent(BashRow as never, { ...bashRowProps(block), ...over } as never)
    : await mountView('GenericToolCardHarness', (h, p: GenericToolCardProps) => GenericToolCard(h, p), genericProps(block, name, over))
  mounts.push(mount)
  return mount
}

async function setShellBlock(
  mount: ComponentMount,
  name: 'bash' | 'pwsh',
  block: ShellBlock,
  over: { inspect?: () => void } = {},
): Promise<void> {
  mount.setProps((name === 'bash'
    ? { ...bashRowProps(block), ...over }
    : genericProps(block, name, over)) as never)
  await settle()
}

const toggleShell = async (view: ComponentMount): Promise<void> => {
  click(view.container.querySelector('[data-expandable]'))
  await settle()
}

const shellRowElement = (view: ComponentMount, name: 'bash' | 'pwsh'): HTMLElement | null =>
  name === 'bash'
    ? view.container.querySelector('[data-sample="bash"]')
    : view.container.querySelector('[data-disclosure-row][role="button"]')

const flushPromises = async (): Promise<void> => {
  for (let turn = 0; turn < 8; turn += 1) await Promise.resolve()
}

describe('chat row terminal body', () => {
  it('the expanded body is the command output inside the row scroll container', async () => {
    const view = await mountShell('pwsh', settled())
    // Collapsed: the one-line summary row only, no output.
    expect(findText(view.container, 'List files')).toBeTruthy()
    expect(view.container.textContent).not.toMatch(/a\.ts/)
    await toggleShell(view)
    expect(findRaw(view.container, 'a.ts  b.ts')).toBeTruthy()
    expect(findText(view.container, 'ls -la')).toBeTruthy()
    // The args JSON body the generic path would have shown is gone.
    expect(view.container.textContent).not.toContain('"command"')
  })

  it('a long output renders in full — the scroll container replaces the middle collapse', async () => {
    const lines = Array.from({ length: 20 }, (_, i) => `line-${i}`)
    const view = await mountShell('pwsh', settled({
      content: [{ type: 'text', text: `${lines.join('\n')}\n` }],
    }))
    await toggleShell(view)
    expect(findText(view.container, 'line-5')).toBeTruthy()
    expect(findText(view.container, 'line-19')).toBeTruthy()
    expect(view.container.textContent).not.toMatch(/其余/)
  })

  it('renders a multi-line command as one prompt row per line', async () => {
    const view = await mountShell('pwsh', settled({
      call: { name: 'bash', argsRaw: shellArgs({ command: 'ls -la\necho done' }) },
    }))
    await toggleShell(view)
    const rows = view.container.querySelectorAll('[class^="_promptLine_"]')
    expect([...rows].map(row => row.textContent)).toEqual(['$ls -la', '$echo done'])
    // Still one dot for the call, on the first row.
    expect(view.container.querySelectorAll('[data-terminal] [data-state]')).toHaveLength(1)
  })

  it('the fallback row shows the call description', async () => {
    const view = await mountShell('pwsh', settled({
      call: { name: 'bash', argsRaw: shellArgs({ description: 'Terminal 3' }) },
    }))
    expect(findText(view.container, 'Terminal 3')).toBeTruthy()
    expect(findText(view.container, 'List files')).toBeUndefined()
  })

  it('keeps the call description visible once the terminal card is expanded', async () => {
    const view = await mountShell('pwsh', settled({
      call: { name: 'bash', argsRaw: shellArgs({ description: 'Terminal 3' }) },
    }))
    expect(findText(view.container, 'Terminal 3')).toBeTruthy()
    await toggleShell(view)
    expect(view.container.querySelector('[data-terminal]')).not.toBeNull()
    expect(findText(view.container, 'Terminal 3')).toBeTruthy()
  })

  it('a running terminal call expands to the prompt line with no output yet', async () => {
    const view = await mountShell('pwsh', running())
    await toggleShell(view)
    expect(findText(view.container, 'ls -la')).toBeTruthy()
    expect(findText(view.container, '复制')).toBeUndefined()
    // The card states its own run state: a running command reads as running
    // even though it has no output yet to distinguish it from an empty settle.
    expect(runStateOf(view.container)).toBe('ongoing')
  })

  it.each([
    { locale: 'zh', translate: t, description: '终端 pty-3', command: '（发送输入）' },
    { locale: 'en', translate: enT, description: 'Terminal pty-3', command: '(send input)' },
  ])('renders terminal_send copy through the $locale locale', async ({ translate, description, command }) => {
    const block = running({
      name: 'terminal_send',
      argsRaw: JSON.stringify({ sessionId: 'pty-3', text: '' }),
    })
    const view = await mountShell('pwsh', block, {})
    view.setProps(genericProps(block, 'terminal_send', { t: translate }) as never)
    await settle()
    expect(findText(view.container, description)).toBeTruthy()
    await toggleShell(view)
    expect(findText(view.container, command)).toBeTruthy()
  })

  it('a background terminal_send keeps the args-JSON text body', async () => {
    const view = await mountShell('pwsh', settled({
      call: { name: 'terminal_send', argsRaw: JSON.stringify({ sessionId: 'pty-3', text: 'make', run_in_background: true }) },
    }), {})
    view.setProps(genericProps(settled({
      call: { name: 'terminal_send', argsRaw: JSON.stringify({ sessionId: 'pty-3', text: 'make', run_in_background: true }) },
    }), 'terminal_send') as never)
    await settle()
    await toggleShell(view)
    expect(view.container.textContent).toContain('"sessionId"')
    expect(view.container.querySelector('[data-terminal]')).toBeNull()
  })

  it('malformed empty args use the generic output body', async () => {
    const view = await mountShell('pwsh', settled({
      call: { name: 'bash', argsRaw: '' },
    }))
    await toggleShell(view)
    expect(view.container.querySelector('[class*="_ioText_"]')?.textContent).toBe('a.ts  b.ts\nc.ts  d.ts\n')
    expect(view.container.querySelector('[data-terminal]')).toBeNull()
  })

  it('a failing exit status surfaces as the collapsed row\'s error state', async () => {
    const view = await mountShell('pwsh', settled({
      content: [{ type: 'text', text: 'boom\n[exit code: 2]' }],
    }))
    expect(view.container.querySelector('[data-state]')?.getAttribute('data-state')).toBe('error')
    expect(findText(view.container, '退出码 2')).toBeTruthy()
    expect(view.container.querySelector('[data-disclosure-row]')?.textContent).toMatch(/List files.*退出码 2/)
    expect(view.container.querySelector('[class*="_errorSummary_"]')).toBeNull()
  })
})

describe('BashRow terminal card', () => {
  it('collapses to the summary row; the whole row toggles the command output', async () => {
    const view = await mountShell('bash', settled())
    expect(findText(view.container, 'List files')).toBeTruthy()
    expect(view.container.textContent).not.toMatch(/a\.ts/)
    await toggleShell(view)
    expect(findRaw(view.container, 'a.ts  b.ts')).toBeTruthy()
    expect(findText(view.container, '复制')).toBeTruthy()
    // Collapse back in place: the summary row returns, the card unmounts.
    await toggleShell(view)
    expect(view.container.textContent).not.toMatch(/a\.ts/)
    expect(findText(view.container, 'List files')).toBeTruthy()
  })

  it('expands a completed command that carries Host-accepted blank escalation fields', async () => {
    const view = await mountShell('bash', settled({
      call: { name: 'bash', argsRaw: shellArgs({ sandbox_permissions: 'danger-full-access', justification: '' }) },
    }))
    click(shellRowElement(view, 'bash'))
    await settle()
    expect(findRaw(view.container, 'a.ts  b.ts')).toBeTruthy()
  })

  // The row's running state and the card's run-state dot describe the same
  // command, so a running row whose card claimed 'done' would contradict itself.
  it('agrees with the summary row about the run state', async () => {
    const runningView = await mountShell('bash', running())
    expect(runningView.container.querySelector('[data-variant="bash"]')?.getAttribute('data-state')).toBe('running')
    await toggleShell(runningView)
    expect(runStateOf(runningView.container)).toBe('ongoing')
    const settledView = await mountShell('bash', settled())
    expect(settledView.container.querySelector('[data-variant="bash"]')?.getAttribute('data-state')).toBe('ok')
    await toggleShell(settledView)
    expect(runStateOf(settledView.container)).toBe('done')
  })

  it('a failing exit status surfaces as the collapsed row\'s error state', async () => {
    const view = await mountShell('bash', settled({
      content: [{ type: 'text', text: 'boom\n[exit code: 2]' }],
    }))
    expect(view.container.querySelector('[data-variant="bash"]')?.getAttribute('data-state')).toBe('error')
    expect(view.container.querySelector('[class*="_errorSummary_"]')).toBeNull()
    expect(findText(view.container, '退出码 2')).toBeTruthy()
    expect(findText(view.container, 'List files')).toBeTruthy()
    keydown(shellRowElement(view, 'bash'), 'Enter')
    await settle()
    expect(view.container.textContent?.match(/退出码 2/g)?.length).toBe(2)
    expect(findRaw(view.container, 'boom')).toBeTruthy()
  })

  it('shows the call description as the terminal summary', async () => {
    const view = await mountShell('bash', settled({
      call: { name: 'bash', argsRaw: shellArgs({ description: 'Terminal 3' }) },
    }))
    expect(findText(view.container, 'Terminal 3')).toBeTruthy()
    expect(findText(view.container, 'List files')).toBeUndefined()
  })

  it('expands a settled persistent shell through the generic input/output card', async () => {
    const view = await mountShell('bash', settled({
      call: { name: 'bash', argsRaw: JSON.stringify({ command: 'ls -la' }) },
    }))
    const row = shellRowElement(view, 'bash')!
    expect(findText(view.container, 'ls -la')).toBeTruthy()
    expect(row.getAttribute('role')).toBe('button')
    expect(row.getAttribute('aria-expanded')).toBe('false')

    click(row)
    await settle()

    expect(row.getAttribute('aria-expanded')).toBe('true')
    expect(findText(view.container, '输入')).toBeTruthy()
    expect(findText(view.container, '输出')).toBeTruthy()
    expect(view.container.textContent).toContain('"command": "ls -la"')
    expect(view.container.querySelector('[class*="_ioText_"][data-error]')).toBeNull()
    expect(view.container.querySelectorAll('[class*="_ioText_"]')[1]?.textContent)
      .toBe('a.ts  b.ts\nc.ts  d.ts\n')
  })

  it('expands a spilled child result without a successful terminal indicator', async () => {
    const output = 'failed\n[exit code: 7]\n\n(Omitted 50000 bytes. Full formatted result stored at: /spill/output.txt. Read the file.)'
    const view = await mountShell('bash', settled({
      parentCallId: 'parent', content: [{ type: 'text', text: output }],
    }))
    const row = shellRowElement(view, 'bash')!
    expect(row.getAttribute('role')).toBe('button')
    click(row)
    await settle()
    expect(view.container.querySelector('[data-terminal]')).toBeNull()
    expect(view.container.querySelectorAll('[class*="_ioText_"]')[1]?.textContent).toBe(output)
  })

  it.each([
    ['bash', undefined], ['bash', 'dispatch-parent'], ['pwsh', undefined], ['pwsh', 'dispatch-parent'],
  ] as const)('keeps the %s background command open after launch without reporting job status (parent: %s)', async (name, parentCallId) => {
    const command = `  node worker.mjs --trace=${'background-worker-'.repeat(24)}\n\tprintf "done"\n`
    const argsRaw = shellArgs({ command, description: 'Wait', workdir: '/workspace/app', run_in_background: true })
    const inspect = vi.fn()
    const parent = parentCallId === undefined ? {} : { parentCallId }
    const view = await mountShell(name, running({ name, argsRaw, ...parent }), { inspect })
    const row = shellRowElement(view, name)!
    expect(findText(view.container, 'Wait')).toBeTruthy()
    expect(row.getAttribute('aria-expanded')).toBe('false')
    if (name === 'bash') keydown(row, 'Enter')
    else click(row)
    await settle()
    const terminal = view.container.querySelector('[data-terminal]')
    const firstCommand = view.container.querySelector('[data-command-text]')
    expect(terminal).not.toBeNull()
    expect(runStateOf(view.container)).toBe('ongoing')
    expect([...view.container.querySelectorAll('[data-command-text]')].map(line => line.textContent))
      .toEqual(command.slice(0, -1).split('\n'))
    expect(findText(view.container, 'app')).toBeTruthy()
    expect(findText(view.container, '无输出')).toBeUndefined()
    expect(button(view.container, '复制')).toBeUndefined()

    const acknowledgement = 'started background job job-1'
    const result = settled({ call: { name, argsRaw }, ...parent, meta: { cwd: '/workspace/app' },
      content: [{ type: 'text', text: acknowledgement }] })
    await setShellBlock(view, name, result, { inspect })
    expect(row.getAttribute('aria-expanded')).toBe('true')
    expect(view.container.querySelector('[data-terminal]')).toBe(terminal)
    expect(view.container.querySelector('[data-command-text]')).toBe(firstCommand)
    expect(view.container.querySelector('[data-terminal] [data-state], [data-running]')).toBeNull()
    expect(findText(view.container, '运行中')).toBeUndefined()
    expect(findText(view.container, '已完成')).toBeUndefined()
    expect(findText(view.container, '无输出')).toBeUndefined()
    expect(view.container.textContent).not.toContain(acknowledgement)
    expect(button(view.container, '复制')).toBeUndefined()
    expect(result.call?.argsRaw).toBe(argsRaw)
    expect(result.content).toEqual([{ type: 'text', text: acknowledgement }])
    click(button(view.container, t('row.inspect')))
    expect(inspect).toHaveBeenCalledOnce()

    click(row)
    await settle()
    expect(row.getAttribute('aria-expanded')).toBe('false')
    if (name === 'bash') keydown(row, ' ')
    else click(row)
    await settle()
    expect(row.getAttribute('aria-expanded')).toBe('true')
    expect(view.container.querySelector('[data-command-text]')?.textContent).toBe(command.split('\n')[0])
    expect(view.container.textContent).not.toContain(acknowledgement)
  })

  it.each([
    ['bash', false], ['bash', true], ['pwsh', false], ['pwsh', true],
  ] as const)('keeps %s launch failures on the original generic body (interrupted: %s)', async (name, interrupted) => {
    const argsRaw = shellArgs({ run_in_background: true })
    const view = await mountShell(name, running({ name, argsRaw }))
    const row = shellRowElement(view, name)!
    click(row)
    await settle()
    await setShellBlock(view, name, settled({ call: { name, argsRaw }, isError: true,
      ...interrupted ? { error: { name: 'Interrupted', code: 'interrupted' } } : {},
      content: [{ type: 'text', text: 'Launch did not finish' }] }))
    expect(row.getAttribute('aria-expanded')).toBe('true')
    expect(view.container.querySelector('[data-terminal]')).toBeNull()
    expect(view.container.textContent).toContain('"run_in_background": true')
    expect(view.container.textContent).toContain('Launch did not finish')
    expect(view.container.querySelector(`[data-state="${interrupted ? 'stopped' : 'error'}"]`)).not.toBeNull()
  })

  it.each(['BashRow', 'GenericToolCard'] as const)('%s preserves authored command lines and copies only raw output', async (renderer) => {
    const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
    const writeText = vi.fn<Clipboard['writeText']>().mockResolvedValue(undefined)
    const lines = [`  node worker.mjs --trace=${'command-token-'.repeat(24)}  `, '', '\tprintf "done"']
    const command = `${lines.join('\n')}\n`
    const output = '  first\tcolumn\n\nlast \n'
    const block = settled({
      call: { name: 'bash', argsRaw: shellArgs({ command }) },
      content: [{ type: 'text', text: `${output}\n[exit code: 0]` }],
    })
    vi.useFakeTimers()
    try {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
      const view = await mountShell(renderer === 'BashRow' ? 'bash' : 'pwsh', block)
      await toggleShell(view)
      expect([...view.container.querySelectorAll('[data-command-text]')].map(line => line.textContent)).toEqual(lines)
      expect(findRaw(view.container, '  first\tcolumn')).toBeTruthy()
      expect(findRaw(view.container, 'last ')).toBeTruthy()
      click(button(view.container, '复制'))
      await flushPromises()
      expect(writeText).toHaveBeenCalledOnce()
      expect(writeText).toHaveBeenCalledWith(output)
      await vi.runOnlyPendingTimersAsync()
    } finally {
      vi.clearAllTimers()
      vi.useRealTimers()
      if (clipboard === undefined) Reflect.deleteProperty(navigator, 'clipboard')
      else Object.defineProperty(navigator, 'clipboard', clipboard)
    }
  })

  it('keeps malformed shell arguments collapsed even when background execution is requested', async () => {
    const view = await mountShell('bash', settled({
      call: { name: 'bash', argsRaw: JSON.stringify({ description: 'Wait', run_in_background: true }) },
      content: [{ type: 'text', text: 'started background job job-1' }],
    }))
    expect(findText(view.container, 'Wait')).toBeTruthy()
    expect(view.container.querySelector('[data-sample="bash"]')?.getAttribute('role')).toBeNull()
    expect(view.container.textContent).not.toContain('started background job job-1')
  })

  it('expands a generic execution error to its original args and full output', async () => {
    const view = await mountShell('bash', settled({
      content: [{ type: 'text', text: 'Error: command aborted' }],
      isError: true,
    }))
    const row = shellRowElement(view, 'bash')!
    expect(row.getAttribute('role')).toBe('button')
    expect(row.getAttribute('aria-expanded')).toBe('false')
    expect(view.container.textContent).not.toContain('"command": "ls -la"')

    click(row)
    await settle()

    expect(row.getAttribute('aria-expanded')).toBe('true')
    expect(findText(view.container, '输入')).toBeTruthy()
    expect(findText(view.container, '输出')).toBeTruthy()
    expect(view.container.textContent).toContain('"command": "ls -la"')
    expect(view.container.querySelector('[data-error]')?.textContent).toBe('Error: command aborted')
  })
})
