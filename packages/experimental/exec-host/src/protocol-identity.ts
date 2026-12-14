/**
 * The identity a daemon carries: the protocol version, the capabilities this release adds, and the ones it requires.
 *
 * It sits apart from {@link module:./protocol} because the bundle configuration imports it to stamp the daemon banner,
 * and the protocol module imports the zod schema library, whose runtime bundle a clean tree does not have yet.
 * @module @deepseek-ai/dsh-exec-host/src/protocol-identity
 */

/**
 * Identity of the execution protocol, which changes independently of the package version. `major` changes when an
 * existing message's meaning or mechanism changes or is removed, and both ends must share it; `minor` adds capabilities.
 */
export interface ExecHostProtocolVersion {
  /** Protocol generation; the two ends of one connection require an equal major, and refuse each other otherwise. */
  readonly major: number
  /** Capability generation; a release with a higher minor adds names without changing existing behavior. */
  readonly minor: number
}

/**
 * Protocol this release speaks, and the version its `auth` request names. In protocol 1.0 a peer sends a message larger
 * than `maxFrameBytes` as `part` frames, a run names by hash a definition its connection already holds, a daemon
 * applies the sandbox policy a run carries, and a daemon answers a run, including a cancelled one, only after every
 * process the run started through `exec` has ended, and reports its canonical `home` directory in its `auth` reply.
 */
export const EXEC_HOST_PROTOCOL_VERSION: ExecHostProtocolVersion = { major: 1, minor: 0 }

/**
 * Names of the behavior the daemon of this release implements beyond protocol `major.0`, which its `auth` reply and its
 * artifact banner list. A later minor appends names and never reuses one, and a peer ignores a name it does not know.
 * Protocol 1.0 defines none.
 */
export const EXEC_HOST_CAPABILITIES: readonly string[] = []

/** Capability names this host requires of every daemon; either end refuses a handshake with a daemon that lacks one. */
export const EXEC_HOST_REQUIRED_CAPABILITIES: readonly string[] = []
