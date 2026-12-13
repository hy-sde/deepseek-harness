/** Fork creation stores the supplied history; a sharing backend persists the parent prefix first. */
import { Context } from '@deepseek-ai/cordis'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished, vi } from 'vitest'
import { SessionId, SessionSeq, SessionLogOffset } from '@deepseek-ai/dsh-session'
import { buildForkSeed } from '@deepseek-ai/dsh-session/fork'
import * as persistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import { createLiveSession, mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'dsh-agent-fork-source-'))
  const ctx = new Context()
  onTestFinished(async () => { try { await ctx.fiber.dispose() } finally { await rm(root, { recursive: true, force: true }) } })
  await mountAgentLoopTestDependencies(ctx)
  await ctx.plugin(persistence, { root, compression: 'none' })
  await mountAgentLoopTestHarness(ctx)
  return { ctx, root }
}

it('stores a prepared open-prefix seed without changing its marker or repair order', async () => {
  const { ctx } = await fixture()
  const parent = await createLiveSession(ctx, { id: SessionId('parent') })
  const writer = await ctx.sessionPersistence.create(parent.header)
  onTestFinished(() => writer.close())
  parent.append('turn/start', { turn: 1 })
  const seed = buildForkSeed(parent.snapshotEvents(), SessionSeq(0))
  const stat = vi.spyOn(ctx.sessionPersistence, 'stat')
  const open = vi.spyOn(ctx.sessionPersistence, 'open')
  onTestFinished(() => { stat.mockRestore(); open.mockRestore() })
  const child = await ctx.agents.create({
    sessionId: SessionId('child'), inheritedEventCount: SessionLogOffset(1),
    meta: { isSeeded: true }, seed, parentSource: { sessionId: parent.id, endSeq: SessionLogOffset(1) },
  })
  expect(stat).not.toHaveBeenCalledWith(parent.id)
  expect(open).not.toHaveBeenCalledWith(parent.id, expect.anything(), expect.anything())
  expect(child.agent.session.snapshotEvents()).toEqual(seed)
  expect(seed).toMatchObject([
    { type: 'turn/start', seq: 0 }, { type: 'session/end-seed', seq: 1, data: { inherited: true } },
    { type: 'turn/end', seq: 2, data: { reason: { kind: 'forked' } } },
  ])
  await child.dispose()
  const reader = await ctx.sessionPersistence.open(child.agent.id, 'read')
  try { expect((await reader.read()).events).toEqual(seed) } finally { await reader.close() }
})

it('continues a JSONL child from its creation history while the parent keeps writing', async () => {
  const { ctx } = await fixture()
  const parent = await createLiveSession(ctx, { id: SessionId('parent') })
  const writer = await ctx.sessionPersistence.create(parent.header)
  onTestFinished(() => writer.close())
  parent.append('turn/start', { turn: 1 })
  parent.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
  const seed = buildForkSeed(parent.snapshotEvents(), SessionSeq(1))
  const child = await ctx.agents.create({
    sessionId: SessionId('child'), inheritedEventCount: SessionLogOffset(2), meta: { isSeeded: true },
    seed, parentSource: { sessionId: parent.id, endSeq: SessionLogOffset(2) },
  })
  parent.append('turn/start', { turn: 2 })
  parent.append('turn/end', { turn: 2, reason: { kind: 'completed' } })
  child.agent.session.append('turn/start', { turn: 2 })
  child.agent.session.append('turn/end', { turn: 2, reason: { kind: 'completed' } })
  await ctx.sessions.flush(parent)
  await ctx.sessions.flush(child.agent.session)
  await child.dispose()
  const reader = await ctx.sessionPersistence.open(child.agent.id, 'read')
  try {
    const events = (await reader.read()).events
    expect(events).toEqual(child.agent.session.snapshotEvents())
    expect(events.slice(0, seed.length)).toEqual(seed)
    expect(events.slice(seed.length)).toMatchObject([
      { type: 'turn/start', seq: 3 }, { type: 'turn/end', seq: 4 },
    ])
    expect(events.map(event => event.seq)).toEqual([0, 1, 2, 3, 4])
  } finally { await reader.close() }
})
