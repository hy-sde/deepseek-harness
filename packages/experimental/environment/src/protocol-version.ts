/**
 * The protocol generation this package speaks. This module imports nothing, so the tsdown config can read the version
 * and capability names before any package is built; `protocol.ts` re-exports both.
 */

/**
 * Identity of the execution protocol, which changes independently of the package version. `major` changes when an
 * existing message's meaning or mechanism changes or is removed, and both ends must share it; `minor` adds capabilities.
 */
export interface EnvironmentProtocolVersion {
  /** Protocol generation; the two ends of one connection require an equal major, and refuse each other otherwise. */
  readonly major: number
  /** Capability generation; a release with a higher minor adds names without changing existing behavior. */
  readonly minor: number
}

/**
 * Protocol this release speaks, and the version its `auth` request names. In protocol 1.0 a peer sends a message larger
 * than `maxFrameBytes` as `part` frames, a run names by hash a definition its connection already holds, a daemon
 * applies the sandbox policy a run carries, and a daemon answers a run, including a cancelled one, only after every
 * process the run started through `exec` has ended.
 */
export const ENVIRONMENT_PROTOCOL_VERSION: EnvironmentProtocolVersion = { major: 1, minor: 0 }

/**
 * Names of the behavior the daemon of this release implements beyond protocol `major.0`, which its `auth` reply and its
 * artifact banner list. A later minor appends names and never reuses one, and a peer ignores a name it does not know.
 * Protocol 1.0 defines none.
 */
export const ENVIRONMENT_CAPABILITIES: readonly string[] = []
