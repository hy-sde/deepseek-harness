/** File association reads shared by mounted controls using the same reader and target. */
import { createSnapshotStore, type ObservableSnapshot, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { SessionWorkspacePathApplication } from '@deepseek-ai/dsh-api-session-controller/types'
import { parseNativeFileApplications } from '@deepseek-ai/dsh-native-command/types'

/** Resolve one target's native applications; failures resolve to null. */
export type FileApplicationsQuery = (target: string, signal: AbortSignal) => Promise<readonly SessionWorkspacePathApplication[] | null>

/** Which reader serves a target: a Session workspace path or an authenticated delivery route. */
export type FileApplicationsKind = 'path' | 'route'

/** One shared association read. */
export interface FileApplicationsResult {
  readonly apps: readonly SessionWorkspacePathApplication[]
  readonly loading: boolean
  readonly failed: boolean
}

const EMPTY: FileApplicationsResult = { apps: [], loading: true, failed: false }

/**
 * Resolve an authorized delivery route's associations without bypassing the
 * owning Session's authorization. Unavailable or malformed answers leave file
 * reveal as the fallback.
 * @param url - authenticated document-relative action route.
 * @param signal - aborts the read when the last control releases it.
 * @returns the parsed applications, or null.
 */
export async function queryRoute(url: string, signal: AbortSignal): Promise<readonly SessionWorkspacePathApplication[] | null> {
  try {
    const response = await fetch(url, { signal })
    if (!response.ok) return null
    return parseNativeFileApplications(await response.json())
  } catch (_error) {
    // Unavailable routes and malformed responses leave file reveal as the fallback.
    return null
  }
}

interface Entry {
  readonly state: SnapshotStore<FileApplicationsResult>
  users: number
  controller: AbortController | null
  refresh: () => void
}

/**
 * Ref-counted association reads for the plugin's two query kinds. One live
 * control holds a read open; the last release cancels it and drops the entry,
 * so a remount asks the Host again.
 */
export class FileApplications {
  private readonly readers = new Map<FileApplicationsKind, Map<string, Entry>>()

  /**
   * @param queries - stable readers, one per target kind.
   */
  constructor(private readonly queries: Readonly<Record<FileApplicationsKind, FileApplicationsQuery>>) { }

  /**
   * Read one target's associations, opening the query on first subscription.
   * @param kind - reader serving this target.
   * @param target - path or authenticated route identifying the file.
   * @returns a stable source for the target's current answer.
   */
  source(kind: FileApplicationsKind, target: string): ObservableSnapshot<FileApplicationsResult> {
    return {
      getSnapshot: () => this.targets(kind).get(target)?.state.getSnapshot() ?? EMPTY,
      subscribe: listener => this.retain(kind, target, listener),
    }
  }

  /**
   * Ask for the target's associations again while any control holds it.
   * @param kind - reader serving this target.
   * @param target - path or authenticated route identifying the file.
   */
  refresh(kind: FileApplicationsKind, target: string): void {
    this.targets(kind).get(target)?.refresh()
  }

  private targets(kind: FileApplicationsKind): Map<string, Entry> {
    let targets = this.readers.get(kind)
    if (targets === undefined) { targets = new Map(); this.readers.set(kind, targets) }
    return targets
  }

  private retain(kind: FileApplicationsKind, target: string, listener: () => void): () => void {
    const targets = this.targets(kind)
    const initial = targets.get(target) === undefined
    let entry = targets.get(target)
    if (entry === undefined) {
      const created: Entry = {
        state: createSnapshotStore<FileApplicationsResult>(EMPTY),
        users: 0,
        controller: null,
        refresh: () => {
          created.controller?.abort()
          const controller = new AbortController()
          created.controller = controller
          void this.queries[kind](target, controller.signal).then((apps) => {
            if (!controller.signal.aborted) created.state.set({ apps: apps ?? [], loading: false, failed: apps === null })
          })
        },
      }
      entry = created
      targets.set(target, entry)
    }
    const retained = entry
    retained.users += 1
    const release = retained.state.subscribe(listener)
    if (initial) retained.refresh()
    return () => {
      release()
      retained.users -= 1
      if (retained.users === 0) {
        retained.controller?.abort()
        targets.delete(target)
      }
    }
  }
}
