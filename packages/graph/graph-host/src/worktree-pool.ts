/**
 * Worktree pool of the Agent Graph host assembly: atomically adopts or cuts
 * one durable Git-pool lease keyed by the deterministic provision identity.
 * @module
 */

import type {
  GraphOperatorWorktreePool,
  GraphOperatorWorktreeLease,
} from '@deepseek-ai/dsh-graph-executor'
import type { GraphHostWorktrees } from './types.ts'

/**
 * Restart-safe worktree pool. The Git worktree engine persists the owner key
 * and the real random lease id under the same cross-process pool lock used for
 * allocation, so retries and host restarts return the same valid lease without
 * a list-then-acquire race.
 *
 * Release is a no-op on purpose: worktrees of terminal operators survive (a
 * later slice owns graph teardown; the binding row stays authoritative).
 */
export class GraphHostWorktreePool implements GraphOperatorWorktreePool {
  constructor(private readonly worktrees: GraphHostWorktrees) {}

  async acquire(leaseKey: string): Promise<GraphOperatorWorktreeLease> {
    return this.worktrees.acquireOwned(leaseKey)
  }

  release(lease: GraphOperatorWorktreeLease): Promise<void> {
    // No-op: see the class comment. Keep the bound value referenced so the
    // signature stays honest about the dropped ownership.
    void lease
    return Promise.resolve()
  }
}
