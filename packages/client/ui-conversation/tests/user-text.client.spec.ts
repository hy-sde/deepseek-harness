// @vitest-environment jsdom
/** Inline projection of sent user text: no block containers, original text retained, session folding. */
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { createSnapshotStore, SnapshotAtoms } from '@deepseek-ai/dsh-client-store'
import { UserText } from '../src/client/user-text/UserText.ts'
import { PlainUserText, SessionReference } from '../src/client/user-text/UserText.ts'
import { UserTextRegistry } from '../src/client/conversation/user-text-registry.ts'
import { sessionReferenceRule } from '../src/client/user-text/session-reference-rule.ts'
import { collapseWhitespaceRule, trimWhitespaceRule } from '../src/client/user-text/whitespace-rules.ts'
import type { UserTextInput } from '../src/client/contract/slots.ts'
import { mountNative, settle, type NativeMount } from './native-harness.ts'

const mounts: NativeMount[] = []
afterEach(async () => {
  for (const mount of mounts.splice(0)) await mount.dispose()
  document.body.replaceChildren()
})

function fixture(_actions: { fail?: boolean } = {}) {
  const ctx = new Context()
  onTestFinished(() => { ctx.fiber.dispose() })
  const registry = new UserTextRegistry(ctx)
  for (const rule of [sessionReferenceRule, collapseWhitespaceRule, trimWhitespaceRule]) registry.register(rule)
  const revision = createSnapshotStore(registry.getSnapshot())
  const report = vi.fn()
  const renderSlot = (h: never, key: string, owner: never, opts?: { fallback?: unknown }) => {
    if (key !== 'conversation.user.text.node') throw new Error(`unexpected node slot ${key}`)
    const typed = owner as { node: { id: string } }
    if (typed.node.id === 'session') return SessionReference(h, { props: owner })
    if (typed.node.id === 'text') return PlainUserText(h, { props: owner })
    return opts?.fallback
  }
  const mount = async (input: UserTextInput) => {
    const atoms = new SnapshotAtoms()
    const mounted = await mountNative(UserText, {
      ...input,
      sources: { userTextRevision: atoms.of(revision) },
      keyedSources: {},
      createUserTextEvaluator: () => registry.createEvaluator(),
      reportTransformFailure: report,
      renderSlot,
    })
    mounts.push(mounted)
    return mounted
  }
  return { registry, revision, report, mount }
}

describe('UserText projection', () => {
  it('retains original text, reports a matching failure once, and recovers', async () => {
    const ctx = new Context()
    onTestFinished(() => { ctx.fiber.dispose() })
    const registry = new UserTextRegistry(ctx)
    const cause = new Error('matching unavailable')
    registry.register({ id: 'session', order: 0, match: (text, from, context) => {
      if (from > 0) return undefined
      if (context.read('sessionLabels') === undefined) throw cause
      return { id: 'session', start: 0, end: text.length, data: { label: 'ready' } }
    } })
    const revision = createSnapshotStore(registry.getSnapshot())
    const atoms = new SnapshotAtoms()
    const report = vi.fn()
    const text = '  complete /original\n@reference  '
    const renderSlot = () => undefined
    const mount = await mountNative(UserText, {
      text, facts: {}, sources: { userTextRevision: atoms.of(revision) }, keyedSources: {},
      createUserTextEvaluator: () => registry.createEvaluator(), reportTransformFailure: report, renderSlot,
    })
    mounts.push(mount)
    expect(mount.container.textContent).toBe(text)
    expect(report).toHaveBeenCalledOnce()
    mount.root.setProps({
      text, facts: { collapseWhitespace: false }, sources: { userTextRevision: atoms.of(revision) }, keyedSources: {},
      createUserTextEvaluator: () => registry.createEvaluator(), reportTransformFailure: report, renderSlot,
    })
    await settle()
    expect(mount.container.textContent).toBe(text)
    expect(report).toHaveBeenCalledOnce()
  })

  it('decorates session labels inline and folds the wire session form', async () => {
    const f = fixture()
    const mount = await f.mount({ text: '看看 @[查看并分析图片](dsh-session:InNlc3Npb24tNDM0) 的结论', facts: {} })
    const chip = mount.container.querySelector('[data-ref-chip="session"]')!
    expect(chip.textContent).toBe('查看并分析图片')
    expect(chip.getAttribute('title')).toBe('@[查看并分析图片](dsh-session:InNlc3Npb24tNDM0)')
    expect(mount.container.textContent).toBe('看看 查看并分析图片 的结论')
    expect(mount.container.querySelectorAll('div').length).toBe(0)
  })

  it('decorates recall labels and preserves whitespace between references', async () => {
    const f = fixture()
    const mount = await f.mount({ text: '反反复复 @执行几个命令测试 说', facts: { sessionLabels: ['执行几个命令测试'] } })
    expect(mount.container.textContent).toBe('反反复复 执行几个命令测试 说')
    expect([...mount.container.querySelectorAll('[data-ref-chip]')].map(c => c.getAttribute('data-ref-chip')))
      .toEqual(['session'])
    expect(mount.container.textContent).toContain(' ')
  })

  it('repeated recall labels decorate every occurrence once', async () => {
    const f = fixture()
    const mount = await f.mount({ text: '@再看 前情 @再看', facts: { sessionLabels: ['再看', '再看'] } })
    expect(mount.container.querySelectorAll('[data-ref-chip="session"]').length).toBe(2)
  })

  it('prefers the wire fold over the bare-token scan on the same range', async () => {
    const f = fixture()
    const mount = await f.mount({ text: '@[a](dsh-session:x)', facts: {} })
    expect(mount.container.querySelectorAll('[data-ref-chip]').length).toBe(1)
    expect(mount.container.querySelector('[data-ref-chip="session"]')!.textContent).toBe('a')
  })

  it('keeps a punctuation-glued slash token plain', async () => {
    const f = fixture()
    const mount = await f.mount({ text: '/plan。 next', facts: {} })
    expect(mount.container.querySelectorAll('[data-ref-chip]').length).toBe(0)
    expect(mount.container.textContent).toBe('/plan。 next')
  })

  it('collapses and trims display whitespace without changing source text', async () => {
    const f = fixture()
    const mount = await f.mount({ text: '  a   b  ', facts: { collapseWhitespace: true, trimWhitespace: true } })
    expect(mount.container.textContent).toBe('a b')
  })

  it('ellipsis mode keeps a single-line container', async () => {
    const f = fixture()
    const mount = await f.mount({ text: 'long text', facts: {}, ellipsis: true })
    expect(mount.container.querySelector('span')!.className).toContain('ellipsis')
  })
})
