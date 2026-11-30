import { describe, expect, it } from 'vitest'

import { diagnoseWedge, wedgeDecisionKey, WEDGE_DECISION_STATUS, wedgeDecisionSummary } from '@deepseek-ai/dsh-subagent'
import type { SupervisionConfig, WedgeProbe } from '@deepseek-ai/dsh-subagent'

const CONFIG: SupervisionConfig = {
  wedgeStaleMs: 15 * 60_000,
  wedgeCoolDownMs: 60 * 60_000,
  staleDecisionReNotifyMs: 30 * 60_000,
}

function probe(overrides: Partial<WedgeProbe> = {}): WedgeProbe {
  return {
    childId: 'child-1',
    parentSession: 'parent-1',
    label: 'researcher',
    lastProgress: 1_000,
    activeStream: false,
    running: true,
    wedgeOutstanding: false,
    ...overrides,
  }
}

describe('wedge supervision', () => {
  it('flags a running child with no stream quiet past the threshold as stale', () => {
    const verdict = diagnoseWedge(probe(), 1_000 + CONFIG.wedgeStaleMs, CONFIG)
    expect(verdict).toEqual({ kind: 'stale', idleForMs: CONFIG.wedgeStaleMs })
  })

  it('keeps a child inside a live model stream clean regardless of idle time', () => {
    const verdict = diagnoseWedge(probe({ activeStream: true }), 1_000 + 10 * 60 * 60_000, CONFIG)
    expect(verdict).toEqual({ kind: 'clean' })
  })

  it('keeps a child with no work in flight clean', () => {
    const verdict = diagnoseWedge(probe({ running: false }), 1_000 + CONFIG.wedgeStaleMs, CONFIG)
    expect(verdict).toEqual({ kind: 'clean' })
  })

  it('judges a child never observed as idle since epoch', () => {
    const verdict = diagnoseWedge(probe({ lastProgress: 0 }), CONFIG.wedgeStaleMs, CONFIG)
    expect(verdict).toEqual({ kind: 'stale', idleForMs: CONFIG.wedgeStaleMs })
  })

  it('keys wedge decisions per child', () => {
    expect(wedgeDecisionKey('child-1')).toBe('wedge:child-1')
  })

  it('records wedge decisions as blocked', () => {
    expect(WEDGE_DECISION_STATUS).toBe('blocked')
  })

  it('summarizes the wedge with idle time, label, and optional slots', () => {
    const text = wedgeDecisionSummary(probe(), 90_000, { running: 2, waiting: 1, capacity: 8 })
    expect(text).toContain('child-1')
    expect(text).toContain('researcher')
    expect(text).toContain('90s')
    expect(text).toContain('Host model slots: 2/8 running, 1 waiting.')
    const plain = wedgeDecisionSummary(probe(), 90_000)
    expect(plain).not.toContain('Host model slots')
    expect(plain).toContain('Answer this decision to acknowledge it, or interrupt the child to stop it.')
  })
})
