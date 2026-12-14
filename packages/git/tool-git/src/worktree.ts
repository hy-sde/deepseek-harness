/**
 * The `worktree` tool: a model-facing pool of isolated git worktrees with
 * durable leases (firstmate port, milestone M2 of firstmate-worktree-scope.md).
 * Its acquire/release/list/prune/destroy lifecycle follows treehouse; the
 * additional `compact` action ports git-twig's explicitly offline APFS
 * maintenance operation for clean parked slots.
 *
 * `compact` previews unless `yes` is set. Execution additionally requires
 * `offline` after every agent, editor, build, shell, and server accessing the
 * selected slots has been closed. Leased slots are always refused.
 *
 * `acquire` also auto-sweeps the pool first unless
 * `ctx.git.worktrees.autoPrune` is false: parked slots idle past the
 * configured TTL (default 7 days) are evicted after re-probing clean+merged,
 * and their merged pool-owned cut-branches are deleted (`git branch -d`); a
 * non-empty outcome rides back on the lease as `sweep` and is rendered under
 * it.
 *
 * New slots are CoW-cut by default: on clone-capable filesystems a persistent
 * template checkout (kept under `<poolRoot>/.template/`) is cloned into the
 * slot via APFS clonefile / Linux reflink, so identical files share disk
 * blocks until first write. Git-service worktree settings control CoW,
 * template sharing, and warm intervals.
 *
 * The engine — `@deepseek-ai/dsh-git/worktree` — holds every safety
 * invariant; this module is the thin model-facing surface: argument mapping,
 * render, and typed error surfacing (`[CODE]` prefixes on `WorktreeError`).
 * @module @deepseek-ai/dsh-tool-git/worktree
 */

import { defineTool } from '@deepseek-ai/dsh-tools'
import type { Context } from '@deepseek-ai/cordis'
import type { ToolExecution } from '@deepseek-ai/dsh-tools'
import { WorktreeError } from '@deepseek-ai/dsh-git/worktree'
import type {
  WorktreeCompactResult,
  WorktreeLease,
  WorktreeStatus,
  WorktreePruneResult,
  WorktreeReleaseResult,
  WorktreeDestroyResult,

} from '@deepseek-ai/dsh-git/worktree'
import { resolveCwd } from './commit.ts'


type WorktreeAction = 'acquire' | 'release' | 'list' | 'prune' | 'destroy' | 'compact'

/** Tool arguments. Only the fields relevant to the chosen action are used. */
interface WorktreeArgs {
  /** Which pool action to run. */
  action: WorktreeAction
  cwd?: string
  /** acquire: cut HEAD at a new named branch (supports commit_apply --push on the branch). */
  branch?: string
  /** acquire: cut from this branch instead of the configured/inferred default. */
  base?: string
  /** acquire: lease holder label (default `dsh`). */
  holder?: string
  /** acquire: skip the origin fetch. */
  noFetch?: boolean
  /** release: the leased worktree path (from the acquire result). */
  path?: string
  /** release: the exact lease id from the acquire result. */
  leaseId?: string
  /** release: discard uncommitted changes instead of refusing. */
  force?: boolean
  /** destroy/compact: pool-relative slot name (or `path`). */
  name?: string
  /** prune/destroy/compact: execute instead of previewing. */
  yes?: boolean
  /** compact execution: assert that every process accessing the slot has been closed. */
  offline?: boolean
  /** destroy: permit destroying a slot that is still leased. */
  includeLeased?: boolean
  /** destroy: permit discarding dirty/unmerged work (irreversible). */
  includeUnlanded?: boolean
  /** prune: sweep every pool under the configured root, not just this repo's. */
  all?: boolean
}

export interface WorktreeToolValue {
  action: WorktreeAction
  cwd: string
  lease?: WorktreeLease
  released?: WorktreeReleaseResult
  worktrees?: WorktreeStatus[]
  prune?: WorktreePruneResult
  destroyed?: WorktreeDestroyResult
  compact?: WorktreeCompactResult
  warnings: string[]
}

const ACTIONS: readonly WorktreeAction[] = ['acquire', 'release', 'list', 'prune', 'destroy', 'compact']


/**
 * Register the `worktree` tool.
 * @param ctx - agent-plane context (injects `tools`, `git`).
 */
export function applyWorktreeTool(ctx: Context): void {
  ctx.tools.register(defineTool({
    name: 'worktree',
    description:
      'Manage isolated per-task git worktrees in a persistent pool with durable leases (firstmate/treehouse model). '
      + '`acquire` cuts a fresh slot (`--branch` for a named-branch HEAD — the path for commit_apply --push and PRs) '
      + 'or reuses a provably-idle one, returning `path` + `leaseId`; `release` returns the slot (refuses dirty unless `force`) '
      + 'and is conditional on the exact lease id; `list` shows pool status; `prune` removes only idle slots (dry-run '
      + 'without `yes`); `destroy` removes one slot (dry-run without `yes`, refuses leased/dirty unless the explicit flag). '
      + '`compact` replaces matching files in parked slots with verified APFS clones of the pool template; it previews '
      + 'unless `yes`, and execution also requires `offline` after every agent/editor/build/shell/server accessing the '
      + 'selected slots has been closed. Leased slots are refused outright and compaction never runs automatically. '
      + 'Before choosing a slot, `acquire` auto-sweeps parked slots idle past the TTL (default 7 days) and deletes their '
      + 'merged cut-branches (disable with the Git service `worktrees.autoPrune` setting); a non-empty sweep outcome returns on the lease as `sweep`. '
      + 'On clone-capable filesystems (APFS clonefile, Linux reflink) new slots are populated by cloning a persistent template '
      + 'checkout — identical files share disk blocks until first write (the Git service `worktrees.worktreeCoW` setting defaults '
      + 'to `\'auto\'`; `\'off\'` forces plain worktree add, and `worktrees.worktreeCoWShare` warms gitignored dirs like node_modules). '
      + 'Work at `lease.path` — it is a normal git worktree of the same repository; finish with release before shipping. '
      + 'Only ever administer slots you own: prune/destroy are shared-pool administration with live-work risk, so never touch another task\'s slot.',
    parameters: {
      action: {
        type: 'string',
        required: true,
        enum: [...ACTIONS],
        description: 'acquire | release | list | prune | destroy | compact.',
      },
      cwd: { type: 'string', description: 'Working directory; defaults to the session workspace.' },
      branch: { type: 'string', description: 'acquire only: cut HEAD at a new named branch (for commit_apply --push / PR flows).' },
      base: { type: 'string', description: 'acquire only: cut from this branch instead of the configured/inferred default.' },
      holder: { type: 'string', description: 'acquire only: lease holder label (default `dsh`).' },
      noFetch: { type: 'boolean', description: 'acquire only: skip the origin fetch.' },
      path: { type: 'string', description: 'release/destroy/compact: the worktree path from the acquire result.' },
      leaseId: { type: 'string', description: 'release only: the exact lease id from the acquire result.' },
      force: { type: 'boolean', description: 'release only: discard uncommitted changes instead of refusing (git clean -fdqx).' },
      name: { type: 'string', description: 'destroy/compact only: pool-relative slot name (alternative to path).' },
      yes: { type: 'boolean', description: 'prune/destroy/compact only: execute instead of dry-running.' },
      offline: {
        type: 'boolean',
        description: 'compact execution only: assert every agent/editor/build/shell/server accessing the selected slots is closed.',
      },
      includeLeased: { type: 'boolean', description: 'destroy only: allow destroying a slot that is still leased.' },
      includeUnlanded: { type: 'boolean', description: 'destroy only: allow discarding dirty/unmerged work (irreversible).' },
      all: { type: 'boolean', description: 'prune only: sweep every pool under the configured root.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          action: { type: 'string', required: true, enum: [...ACTIONS] },
          cwd: { type: 'string', required: true },
          lease: {
            type: 'object',
            additionalProperties: false,
            properties: {
              path: { type: 'string', required: true },
              leaseId: { type: 'string', required: true },
              leaseHolder: { type: 'string', required: true },
              leasedAt: { type: 'string', required: true },
              baseBranch: { type: 'string', required: true },
              branch: { type: 'string' },
              sweep: {
                type: 'object',
                additionalProperties: false,
                properties: {
                  evicted: {
                    type: 'array',
                    required: true,
                    items: {
                      type: 'object',
                      additionalProperties: false,
                      properties: {
                        name: { type: 'string', required: true },
                        path: { type: 'string', required: true },
                        branch: { type: 'string' },
                      },
                    },
                  },
                  /* jscpd:ignore-start -- the sweep output schema repeats the name/path/reason item shape used by prune. */
                  skipped: {
                    type: 'array',
                    required: true,
                    items: {
                      type: 'object',
                      additionalProperties: false,
                      properties: {
                        name: { type: 'string', required: true },
                        path: { type: 'string', required: true },
                        reason: { type: 'string', required: true },
                      },
                    },
                  },
                  /* jscpd:ignore-end */
                  deletedBranches: { type: 'array', required: true, items: { type: 'string' } },
                  retainedBranches: {
                    type: 'array',
                    required: true,
                    items: {
                      type: 'object',
                      additionalProperties: false,
                      properties: {
                        branch: { type: 'string', required: true },
                        reason: { type: 'string' },
                      },
                    },
                  },
                },
              },
            },
          },
          released: {
            type: 'object',
            additionalProperties: false,
            properties: {
              path: { type: 'string', required: true },
              released: { type: 'boolean', required: true },
            },
          },
          worktrees: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                name: { type: 'string', required: true },
                path: { type: 'string', required: true },
                status: { type: 'string', required: true, enum: ['leased', 'idle', 'damaged'] },
                leased: { type: 'boolean', required: true },
                leaseId: { type: 'string' },
                leaseHolder: { type: 'string' },
                leasedAt: { type: 'string' },
                baseBranch: { type: 'string', required: true },
                branch: { type: 'string' },
                parkedAt: { type: 'string' },
                dirty: { type: 'boolean', required: true },
                merged: { type: 'boolean', required: true },
                exists: { type: 'boolean', required: true },
              },
            },
          },
          prune: {
            type: 'object',
            additionalProperties: false,
            properties: {
              candidates: {
                type: 'array',
                required: true,
                items: {
                  type: 'object',
                  additionalProperties: false,
                  properties: {
                    name: { type: 'string', required: true },
                    path: { type: 'string', required: true },
                    reason: { type: 'string', required: true },
                  },
                },
              },
              /* jscpd:ignore-start -- the prune output schema repeats the name/path/reason item shape for candidates and skipped. */
              skipped: {
                type: 'array',
                required: true,
                items: {
                  type: 'object',
                  additionalProperties: false,
                  properties: {
                    name: { type: 'string', required: true },
                    path: { type: 'string', required: true },
                    reason: { type: 'string', required: true },
                  },
                },
              },
              /* jscpd:ignore-end */
              removed: { type: 'array', required: true, items: { type: 'string' } },
            },
          },
          destroyed: {
            type: 'object',
            additionalProperties: false,
            properties: {
              path: { type: 'string', required: true },
              removed: { type: 'boolean', required: true },
            },
          },
          compact: {
            type: 'object',
            additionalProperties: false,
            properties: {
              dryRun: { type: 'boolean', required: true },
              compacted: {
                type: 'array',
                required: true,
                items: {
                  type: 'object',
                  additionalProperties: false,
                  properties: {
                    name: { type: 'string', required: true },
                    path: { type: 'string', required: true },
                    files: { type: 'number', required: true },
                    bytes: { type: 'number', required: true },
                  },
                },
              },
              /* jscpd:ignore-start -- the compact output schema repeats the name/path/reason item shape used by prune. */
              skipped: {
                type: 'array',
                required: true,
                items: {
                  type: 'object',
                  additionalProperties: false,
                  properties: {
                    name: { type: 'string', required: true },
                    path: { type: 'string', required: true },
                    reason: { type: 'string', required: true },
                  },
                },
              },
              /* jscpd:ignore-end */
            },
          },
          warnings: { type: 'array', required: true, items: { type: 'string' } },
        },
      },
      render: (_args, value: WorktreeToolValue) => [{
        type: 'text',
        text: renderWorktreeValue(value),
      }],
    },
    isConcurrencySafe: () => true,
    async execute(args: WorktreeArgs, exec: ToolExecution) {
      const cwd = resolveCwd(exec, args.cwd)
      const signal = exec.signal
      const warnings: string[] = []
      try {
        switch (args.action) {
          case 'acquire': {
            const lease = await ctx.git.worktrees.acquire(cwd, {
              ...args.branch !== undefined ? { branch: args.branch } : {},
              ...args.base !== undefined ? { base: args.base } : {},
              ...args.holder !== undefined ? { holder: args.holder } : {},
              ...args.noFetch === true ? { noFetch: true } : {},
              signal,
            })
            return { action: 'acquire', cwd, lease, warnings } satisfies WorktreeToolValue
          }
          case 'release': {
            const path = args.path
            const leaseId = args.leaseId
            if (path === undefined || leaseId === undefined) {
              throw new Error('worktree release requires path and leaseId (both from the acquire result)')
            }
            const released = await ctx.git.worktrees.release(cwd, { path, leaseId }, {
              ...args.force === true ? { force: true } : {},
              signal,
            })
            return { action: 'release', cwd, released, warnings } satisfies WorktreeToolValue
          }
          case 'list': {
            const worktrees = await ctx.git.worktrees.list(cwd, { signal })
            return { action: 'list', cwd, worktrees, warnings } satisfies WorktreeToolValue
          }
          case 'prune': {
            // Re-probe unleased slots before trusting the persisted phases:
            // a slot parked earlier but dirtied externally flips to damaged
            // here and is skipped, instead of being force-removed.
            const verified = await ctx.git.worktrees.verify(cwd, { signal })
            const probed = verified.filter(entry => entry.status !== 'leased')
            const damaged = probed.filter(entry => entry.status === 'damaged').length
            if (probed.length > 0) {
              warnings.push(`worktree: re-probed ${probed.length} unleased slot(s) before prune (${damaged} damaged)`)
            }
            const prune = await ctx.git.worktrees.prune(cwd, {
              ...args.yes === true ? { yes: true } : {},
              ...args.all === true ? { all: true } : {},
              signal,
            })
            return { action: 'prune', cwd, prune, warnings } satisfies WorktreeToolValue
          }
          case 'destroy': {
            if (args.path === undefined && args.name === undefined) {
              throw new Error('worktree destroy requires path or name')
            }
            const destroyed = await ctx.git.worktrees.destroy(cwd, {
              ...args.path !== undefined ? { path: args.path } : {},
              ...args.name !== undefined ? { name: args.name } : {},
              ...args.yes === true ? { yes: true } : {},
              ...args.includeLeased === true ? { includeLeased: true } : {},
              ...args.includeUnlanded === true ? { includeUnlanded: true } : {},
              signal,
            })
            return { action: 'destroy', cwd, destroyed, warnings } satisfies WorktreeToolValue
          }
          case 'compact': {
            const compact = await ctx.git.worktrees.compact(cwd, {
              ...args.path !== undefined ? { path: args.path } : {},
              ...args.name !== undefined ? { name: args.name } : {},
              ...args.yes === true ? { yes: true } : {},
              ...args.offline === true ? { offline: true } : {},
              signal,
            })
            return { action: 'compact', cwd, compact, warnings } satisfies WorktreeToolValue
          }
        }
      } catch (error: unknown) {
        if (error instanceof WorktreeError) {
          throw new WorktreeError(
            error.code,
            `worktree ${args.action} failed [${error.code}]: ${error.message}`,
            error.path,
            { cause: error },
          )
        }
        throw error
      }
    },
  }))
}

function renderWorktreeValue(value: WorktreeToolValue): string {
  switch (value.action) {
    case 'acquire': {
      const lease = value.lease
      if (lease === undefined) return 'Acquire: no result.'
      const lines = [
        'Worktree lease acquired:',
        `  path: ${lease.path}`,
        `  leaseId: ${lease.leaseId}`,
        `  holder: ${lease.leaseHolder}`,
        `  base: ${lease.baseBranch}`,
        `  head: ${lease.branch ?? 'detached'}`,
      ]
      const sweep = lease.sweep
      if (sweep !== undefined) {
        for (const item of sweep.evicted) lines.push(`auto-swept (idle past TTL): ${item.path}`)
        for (const branch of sweep.deletedBranches) lines.push(`branch deleted (merged): ${branch}`)
        for (const item of sweep.retainedBranches) lines.push(`branch retained (${item.reason ?? 'unmerged'}): ${item.branch}`)
        for (const item of sweep.skipped) lines.push(`sweep skip (${item.reason}): ${item.path}`)
      }
      if (value.warnings.length > 0) lines.push(...value.warnings.map(warning => `warning: ${warning}`))
      return lines.join('\n')
    }
    case 'release': {
      const released = value.released
      if (released === undefined) return 'Release: no result.'
      const lines = [`Released ${released.path} — parked idle for reuse.`]
      if (value.warnings.length > 0) lines.push(...value.warnings.map(warning => `warning: ${warning}`))
      return lines.join('\n')
    }
    case 'list': {
      const items = value.worktrees ?? []
      if (items.length === 0) return 'No worktrees in the pool for this repository.'
      const lines = [`Worktree pool (${items.length}):`]
      for (const item of items) {
        // Leased slots are not probed (the owner mutates them), so their
        // dirty/merged booleans carry no live meaning — only parked/damaged
        // slots reflect recorded state.
        const probed = item.status !== 'leased'
        const mergeState = item.merged ? 'merged' : 'unmerged'
        const detail = [
          `#${item.name}`,
          item.status,
          item.path,
          item.leaseHolder !== undefined ? `holder=${item.leaseHolder}` : undefined,
          item.branch !== undefined ? `branch=${item.branch}` : 'detached',
          probed && item.dirty ? 'DIRTY' : undefined,
          probed ? mergeState : undefined,
        ].filter(part => part !== undefined).join(' ')
        lines.push(`  ${detail}`)
      }
      return lines.join('\n')
    }
    case 'prune': {
      const prune = value.prune
      if (prune === undefined) return 'Nothing to prune.'
      const lines: string[] = []
      for (const item of prune.candidates) {
        lines.push(`prunable: ${item.path}`)
      }
      for (const item of prune.skipped) {
        lines.push(`skip (${item.reason}): ${item.path}`)
      }
      for (const path of prune.removed) {
        lines.push(`removed: ${path}`)
      }
      if (lines.length === 0) lines.push('Nothing to prune.')
      if (prune.candidates.length > 0 && prune.removed.length === 0) {
        lines.push('(dry run — pass yes to remove the prunable slots)')
      }
      return lines.join('\n')
    }
    case 'destroy': {
      const destroyed = value.destroyed
      if (destroyed === undefined) return 'Destroy: no result.'
      if (destroyed.removed) return `Destroyed ${destroyed.path}.`
      return `Dry run: would destroy ${destroyed.path} (pass yes to execute).`
    }
    case 'compact': {
      const compact = value.compact
      if (compact === undefined) return 'Nothing to compact.'
      const lines: string[] = []
      const label = (bytes: number): string => {
        if (bytes >= 1 << 30) return `${(bytes / (1 << 30)).toFixed(1)} GiB`
        if (bytes >= 1 << 20) return `${(bytes / (1 << 20)).toFixed(1)} MiB`
        if (bytes >= 1 << 10) return `${(bytes / (1 << 10)).toFixed(1)} KiB`
        return `${bytes} B`
      }
      for (const item of compact.compacted) {
        lines.push(`${compact.dryRun ? 'matching' : 'compacted'}: ${item.path}`
          + ` (${item.files} files, ~${label(item.bytes)})`)
      }
      for (const item of compact.skipped) {
        lines.push(`skip (${item.reason}): ${item.path}`)
      }
      if (lines.length === 0) lines.push('Nothing to compact.')
      if (compact.dryRun && compact.compacted.length > 0) {
        lines.push('(dry run — pass yes and offline after closing every process accessing these slots)')
      }
      return lines.join('\n')
    }
  }
}
