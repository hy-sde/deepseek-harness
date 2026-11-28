/**
 * Native APFS file replacement for explicit offline worktree compaction.
 *
 * The implementation follows git-twig RFD0026's safety sequence: descriptor-
 * anchored cloning, target-metadata preservation, durable phase records,
 * atomic name exchange, post-exchange verification, and busy-file retirement.
 * It is Darwin-only because Linux requires an in-place dedupe primitive rather
 * than replacement and Node does not expose either primitive directly.
 * @module @deepseek-ai/dsh-git/compact-darwin
 */

import { randomBytes } from 'node:crypto'
import { constants as fsConstants, type BigIntStats } from 'node:fs'
import { mkdir, open, rm, writeFile, type FileHandle } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'

const ACL_TYPE_EXTENDED = 0x100
const AT_NODELETEBUSY = 0x4000
const ATTR_BIT_MAP_COUNT = 5
const ATTR_CMN_CRTIME = 0x0000_0200
const ATTR_CMN_FLAGS = 0x0004_0000
const CLONE_NOFOLLOW_ANY = 0x0008
const COPYFILE_METADATA = 0x0007
const METADATA_LIMIT = 1024 * 1024
const RENAME_SWAP = 0x0000_0002
const UNSUPPORTED_FLAGS = 0x0000_0002 | 0x0000_0004 | 0x0000_0020 | 0x0002_0000 | 0x0004_0000 | 0x4000_0000

interface AttrListValue {
  bitmapcount: number
  reserved: number
  commonattr: number
  volattr: number
  dirattr: number
  fileattr: number
  forkattr: number
}

interface TimespecValue {
  tv_sec: bigint
  tv_nsec: bigint
}

interface DarwinBindings {
  errno: () => number
  attrListSize: number
  aclCopyExt: (buffer: Buffer, acl: unknown, size: number) => number | bigint
  aclFree: (acl: unknown) => number
  aclGetFd: (fd: number, kind: number) => unknown
  aclSize: (acl: unknown) => number | bigint
  fchflags: (fd: number, flags: number) => number
  fchmod: (fd: number, mode: number) => number
  fclonefileat: (source: number, destination: number, name: string, flags: number) => number
  fcopyfile: (source: number, destination: number, state: null, flags: number) => number
  fgetattrlist: (fd: number, attributes: AttrListValue, buffer: Buffer, size: number, options: number) => number
  fgetxattr: (fd: number, name: Buffer, buffer: Buffer | null, size: number, position: number, options: number) => number | bigint
  flistxattr: (fd: number, buffer: Buffer | null, size: number, options: number) => number | bigint
  fsetattrlist: (fd: number, attributes: AttrListValue, value: TimespecValue, size: number, options: number) => number
  renameatx: (fromDirectory: number, from: string, toDirectory: number, to: string, flags: number) => number
  unlinkat: (directory: number, name: string, flags: number) => number
}
const O_CLOEXEC = 0x1000000

let bindingsPromise: Promise<DarwinBindings> | undefined

async function bindings(): Promise<DarwinBindings> {
  if (process.platform !== 'darwin') throw new Error('offline compaction requires macOS APFS')
  bindingsPromise ??= import('koffi').then(({ default: koffi }) => {
    const library = koffi.load('/usr/lib/libSystem.B.dylib')
    const attrList = koffi.struct('DshCompactAttrList', {
      bitmapcount: 'uint16',
      reserved: 'uint16',
      commonattr: 'uint32',
      volattr: 'uint32',
      dirattr: 'uint32',
      fileattr: 'uint32',
      forkattr: 'uint32',
    })
    const timespec = koffi.struct('DshCompactTimespec', {
      tv_sec: 'int64',
      tv_nsec: 'int64',
    })
    return {
      errno: koffi.errno,
      attrListSize: koffi.sizeof(timespec),
      aclCopyExt: library.func('acl_copy_ext', 'intptr', ['void *', 'void *', 'intptr']) as DarwinBindings['aclCopyExt'],
      aclFree: library.func('acl_free', 'int', ['void *']) as DarwinBindings['aclFree'],
      aclGetFd: library.func('acl_get_fd_np', 'void *', ['int', 'int']) as DarwinBindings['aclGetFd'],
      aclSize: library.func('acl_size', 'intptr', ['void *']) as DarwinBindings['aclSize'],
      fchflags: library.func('int fchflags(int fd, uint32_t flags)') as DarwinBindings['fchflags'],
      fchmod: library.func('int fchmod(int fd, uint32_t mode)') as DarwinBindings['fchmod'],
      fclonefileat: library.func('int fclonefileat(int source, int destination, const char *name, uint32_t flags)') as DarwinBindings['fclonefileat'],
      fcopyfile: library.func('int fcopyfile(int source, int destination, void *state, uint32_t flags)') as DarwinBindings['fcopyfile'],
      fgetattrlist: library.func('fgetattrlist', 'int', ['int', koffi.pointer(attrList), 'void *', 'size_t', 'uint32']) as DarwinBindings['fgetattrlist'],
      fgetxattr: library.func('fgetxattr', 'intptr', ['int', 'void *', 'void *', 'size_t', 'uint32', 'int']) as DarwinBindings['fgetxattr'],
      flistxattr: library.func('flistxattr', 'intptr', ['int', 'void *', 'size_t', 'int']) as DarwinBindings['flistxattr'],
      fsetattrlist: library.func('fsetattrlist', 'int', ['int', koffi.pointer(attrList), koffi.pointer(timespec), 'size_t', 'uint32']) as DarwinBindings['fsetattrlist'],
      renameatx: library.func('int renameatx_np(int fromDirectory, const char *from, int toDirectory, const char *to, uint32_t flags)') as DarwinBindings['renameatx'],
      unlinkat: library.func('int unlinkat(int directory, const char *name, int flags)') as DarwinBindings['unlinkat'],
    }
  })
  return bindingsPromise
}

function nativeFailure(native: DarwinBindings, operation: string): Error {
  return new Error(`${operation} failed (errno ${native.errno()})`)
}

function requireZero(native: DarwinBindings, operation: string, result: number): void {
  if (result !== 0) throw nativeFailure(native, operation)
}

interface FileStamp {
  device: bigint
  inode: bigint
  size: bigint
  links: bigint
  mode: bigint
  modified: bigint
  changed: bigint
}

async function stamp(file: FileHandle): Promise<FileStamp> {
  const value = await file.stat({ bigint: true })
  if (!value.isFile() || value.nlink !== 1n || value.size === 0n) {
    throw new CandidateRefusal('not a nonempty single-linked regular file')
  }
  return {
    device: value.dev,
    inode: value.ino,
    size: value.size,
    links: value.nlink,
    mode: value.mode,
    modified: value.mtimeNs,
    changed: value.ctimeNs,
  }
}

function sameInode(left: FileStamp, right: FileStamp): boolean {
  return left.device === right.device && left.inode === right.inode
}

function sameStamp(left: FileStamp, right: FileStamp): boolean {
  return sameInode(left, right)
    && left.size === right.size
    && left.links === right.links
    && left.mode === right.mode
    && left.modified === right.modified
    && left.changed === right.changed
}

interface FileMetadata {
  mode: bigint
  uid: bigint
  gid: bigint
  modified: bigint
  created: bigint
  flags: number
  xattrs: string[]
  acl: string
}

function attrList(commonattr: number): AttrListValue {
  return {
    bitmapcount: ATTR_BIT_MAP_COUNT,
    reserved: 0,
    commonattr,
    volattr: 0,
    dirattr: 0,
    fileattr: 0,
    forkattr: 0,
  }
}

function boundedLength(value: number | bigint, subject: string): number {
  const length = Number(value)
  if (!Number.isSafeInteger(length) || length < 0 || length > METADATA_LIMIT) {
    throw new CandidateRefusal(`unsupported ${subject} size`)
  }
  return length
}

function readFlags(native: DarwinBindings, fd: number): number {
  const output = Buffer.alloc(8)
  requireZero(native, 'fgetattrlist(flags)', native.fgetattrlist(fd, attrList(ATTR_CMN_FLAGS), output, output.length, 0))
  return output.readUInt32LE(4)
}

function readXattrs(native: DarwinBindings, fd: number): string[] {
  const namesLength = boundedLength(native.flistxattr(fd, null, 0, 0), 'xattr names')
  if (namesLength === 0) return []
  const names = Buffer.alloc(namesLength)
  const actualNames = boundedLength(native.flistxattr(fd, names, names.length, 0), 'xattr names')
  if (actualNames !== namesLength) throw new CandidateRefusal('xattr names changed during inspection')
  const result: string[] = []
  let totalLength = namesLength
  let start = 0
  while (start < names.length) {
    const end = names.indexOf(0, start)
    if (end < 0) throw new CandidateRefusal('unterminated xattr name')
    if (end > start) {
      const name = names.subarray(start, end)
      if (name.equals(Buffer.from('com.apple.decmpfs'))) throw new CandidateRefusal('compressed files are not compacted')
      const terminated = Buffer.concat([name, Buffer.of(0)])
      const valueLength = boundedLength(native.fgetxattr(fd, terminated, null, 0, 0, 0), 'xattr value')
      totalLength += valueLength
      if (totalLength > METADATA_LIMIT) throw new CandidateRefusal('target metadata exceeds 1 MiB limit')
      const value = Buffer.alloc(valueLength)
      const actualValue = boundedLength(
        native.fgetxattr(fd, terminated, valueLength === 0 ? null : value, value.length, 0, 0),
        'xattr value',
      )
      if (actualValue !== valueLength) throw new CandidateRefusal('xattr changed during inspection')
      result.push(`${name.toString('base64')}:${value.toString('base64')}`)
    }
    start = end + 1
  }
  return result.sort()
}

function readAcl(native: DarwinBindings, fd: number): string {
  const acl = native.aclGetFd(fd, ACL_TYPE_EXTENDED)
  if (acl === null || acl === 0 || acl === 0n) {
    if (native.errno() === 2) return ''
    throw nativeFailure(native, 'acl_get_fd_np')
  }
  try {
    const length = boundedLength(native.aclSize(acl), 'ACL')
    const output = Buffer.alloc(length)
    const copied = Number(native.aclCopyExt(output, acl, length))
    if (copied !== length) throw new CandidateRefusal('cannot serialize ACL')
    return output.toString('base64')
  } finally {
    native.aclFree(acl)
  }
}

async function metadata(native: DarwinBindings, file: FileHandle): Promise<FileMetadata> {
  const value: BigIntStats = await file.stat({ bigint: true })
  const flags = readFlags(native, file.fd)
  if ((flags & UNSUPPORTED_FLAGS) !== 0) {
    throw new CandidateRefusal('immutable, append-only, compressed, or dataless file')
  }
  return {
    mode: value.mode,
    uid: value.uid,
    gid: value.gid,
    modified: value.mtimeNs,
    created: value.birthtimeNs,
    flags,
    xattrs: readXattrs(native, file.fd),
    acl: readAcl(native, file.fd),
  }
}

function sameMetadata(left: FileMetadata, right: FileMetadata): boolean {
  return left.mode === right.mode
    && left.uid === right.uid
    && left.gid === right.gid
    && left.modified === right.modified
    && left.created === right.created
    && left.flags === right.flags
    && left.acl === right.acl
    && left.xattrs.length === right.xattrs.length
    && left.xattrs.every((value, index) => value === right.xattrs[index])
}

function copyMetadata(
  native: DarwinBindings,
  source: FileHandle,
  destination: FileHandle,
  expected: FileMetadata,
): void {
  requireZero(native, 'fchflags(candidate)', native.fchflags(destination.fd, 0))
  requireZero(native, 'fchmod(candidate)', native.fchmod(destination.fd, 0o600))
  requireZero(native, 'fcopyfile(metadata)', native.fcopyfile(source.fd, destination.fd, null, COPYFILE_METADATA))
  const seconds = expected.created / 1_000_000_000n
  const nanoseconds = expected.created % 1_000_000_000n
  requireZero(
    native,
    'fsetattrlist(creation time)',
    native.fsetattrlist(
      destination.fd,
      attrList(ATTR_CMN_CRTIME),
      { tv_sec: seconds, tv_nsec: nanoseconds },
      native.attrListSize,
      0,
    ),
  )
}

async function equalBytes(
  left: FileHandle,
  right: FileHandle,
  bytes: bigint,
  signal?: AbortSignal,
): Promise<boolean> {
  const chunkSize = 1 << 20
  const leftBuffer = Buffer.allocUnsafe(chunkSize)
  const rightBuffer = Buffer.allocUnsafe(chunkSize)
  let position = 0
  while (BigInt(position) < bytes) {
    signal?.throwIfAborted()
    const remaining = bytes - BigInt(position)
    const length = remaining > BigInt(chunkSize) ? chunkSize : Number(remaining)
    const [leftRead, rightRead] = await Promise.all([
      left.read(leftBuffer, 0, length, position),
      right.read(rightBuffer, 0, length, position),
    ])
    if (leftRead.bytesRead !== rightRead.bytesRead || leftRead.bytesRead === 0) return false
    if (!leftBuffer.subarray(0, leftRead.bytesRead).equals(rightBuffer.subarray(0, rightRead.bytesRead))) return false
    position += leftRead.bytesRead
  }
  return true
}

async function closeQuietly(file: FileHandle | undefined): Promise<void> {
  await file?.close().catch((_error: unknown) => {
    // Cleanup must preserve the primary compaction or recovery outcome.
  })
}

function openRegular(path: string, writable = false): Promise<FileHandle> {
  const access = writable ? fsConstants.O_RDWR : fsConstants.O_RDONLY
  return open(path, access | fsConstants.O_NOFOLLOW | O_CLOEXEC)
}

function openDirectory(path: string): Promise<FileHandle> {
  return open(path, fsConstants.O_RDONLY | fsConstants.O_DIRECTORY | fsConstants.O_NOFOLLOW | O_CLOEXEC)
}

class CandidateRefusal extends Error {}

/** A post-swap failure that retained the displaced original for manual recovery. */
export class DarwinCompactRecoveryError extends Error {
  override readonly name = 'DarwinCompactRecoveryError' as const
  /** Durable journal describing the installed and retained inode identities. */
  readonly journalPath: string

  constructor(message: string, journalPath: string, options?: { cause?: unknown }) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined)
    this.journalPath = journalPath
  }
}

/** One private APFS compaction session shared by every selected pool slot. */
export class DarwinCompactSession {
  private sequence = 0
  private recoveryRequired = false
  private closed = false

  private constructor(
    private readonly native: DarwinBindings,
    readonly path: string,
    readonly journalPath: string,
    private readonly directory: FileHandle,
    private readonly journal: FileHandle,
  ) {}

  /**
   * Create a private recovery directory and certify clone/swap/busy-unlink.
   * @param poolRoot - pool directory on the target APFS volume.
   * @returns a certified compaction session.
   */
  static async create(poolRoot: string): Promise<DarwinCompactSession> {
    const native = await bindings()
    const parent = join(poolRoot, '.compact')
    await mkdir(parent, { recursive: true, mode: 0o700 })
    const path = join(parent, `${process.pid}-${randomBytes(12).toString('hex')}`)
    await mkdir(path, { mode: 0o700 })
    const directory = await openDirectory(path)
    let journal: FileHandle | undefined
    try {
      const directoryStat = await directory.stat({ bigint: true })
      if (!directoryStat.isDirectory() || Number(directoryStat.mode & 0o777n) !== 0o700) {
        throw new Error('compaction recovery directory is not mode 0700')
      }
      if (typeof process.geteuid === 'function' && directoryStat.uid !== BigInt(process.geteuid())) {
        throw new Error('compaction recovery directory is not owned by the current user')
      }
      if (readAcl(native, directory.fd) !== '') {
        throw new Error('compaction recovery directory has an inherited ACL')
      }
      const journalPath = join(path, 'journal.jsonl')
      journal = await open(journalPath, 'wx', 0o600)
      const session = new DarwinCompactSession(native, path, journalPath, directory, journal)
      await session.record({ phase: 'dsh-compact-v1', recovery: path })
      await session.probe()
      return session
    } catch (error) {
      await closeQuietly(journal)
      await closeQuietly(directory)
      await rm(path, { recursive: true, force: true })
      await rm(parent, { recursive: false }).catch((_error: unknown) => {
        // Concurrent sessions may keep the shared parent nonempty.
      })
      throw error
    }
  }

  private async record(value: Readonly<Record<string, string>>): Promise<void> {
    await this.journal.write(`${JSON.stringify(value)}\n`)
    await this.journal.sync()
  }

  private async probe(): Promise<void> {
    const sourceName = 'probe-source'
    const cloneName = 'probe-clone'
    const sourcePath = join(this.path, sourceName)
    await writeFile(sourcePath, 'native compaction probe\n', { flag: 'wx', mode: 0o600 })
    const source = await openRegular(sourcePath)
    try {
      requireZero(
        this.native,
        'fclonefileat(probe)',
        this.native.fclonefileat(source.fd, this.directory.fd, cloneName, CLONE_NOFOLLOW_ANY),
      )
      requireZero(
        this.native,
        'renameatx_np(probe)',
        this.native.renameatx(this.directory.fd, sourceName, this.directory.fd, cloneName, RENAME_SWAP),
      )
      const busy = this.native.unlinkat(this.directory.fd, cloneName, AT_NODELETEBUSY)
      if (busy === 0 || this.native.errno() !== 16) {
        throw new Error('busy-file retirement guard is unavailable')
      }
    } finally {
      await source.close()
    }
    await this.retireClosedProbe(cloneName)
    requireZero(this.native, 'unlinkat(probe clone)', this.native.unlinkat(this.directory.fd, sourceName, 0))
    await this.record({ phase: 'capabilities-verified', recovery: this.path })
  }

  private async retireClosedProbe(name: string): Promise<void> {
    let delayMs = 10
    const deadline = Date.now() + 5_000
    for (;;) {
      const result = this.native.unlinkat(this.directory.fd, name, AT_NODELETEBUSY)
      if (result === 0) return
      if (this.native.errno() !== 16 || Date.now() >= deadline) throw nativeFailure(this.native, 'unlinkat(probe original)')
      const { promise, resolve } = Promise.withResolvers<void>()
      setTimeout(resolve, delayMs)
      await promise
      delayMs = Math.min(delayMs * 2, 500)
    }
  }

  /**
   * Replace one byte-identical target with a metadata-identical clone.
   * Unsupported candidates return `null`; any post-swap failure throws
   * {@link DarwinCompactRecoveryError} and retains the original plus journal.
   * @param donorPath - same-path file in the pool template.
   * @param targetPath - tracked file in the parked slot.
   * @param signal - optional cancellation, observed only before the atomic swap.
   * @returns logical bytes compacted, or `null` when the candidate is refused.
   */
  async replace(donorPath: string, targetPath: string, signal?: AbortSignal): Promise<number | null> {
    signal?.throwIfAborted()
    const id = this.sequence++
    const name = `file-${id.toString().padStart(8, '0')}`
    const candidatePath = join(this.path, name)
    let donor: FileHandle | undefined
    let original: FileHandle | undefined
    let candidate: FileHandle | undefined
    let targetParent: FileHandle | undefined
    let installed: FileHandle | undefined
    let displaced: FileHandle | undefined
    let swapped = false
    try {
      donor = await openRegular(donorPath)
      original = await openRegular(targetPath)
      targetParent = await openDirectory(dirname(targetPath))
      const donorStamp = await stamp(donor)
      const originalStamp = await stamp(original)
      if (donorStamp.device !== originalStamp.device || sameInode(donorStamp, originalStamp)) {
        throw new CandidateRefusal('different devices or same inode')
      }
      if (donorStamp.size !== originalStamp.size || !(await equalBytes(donor, original, originalStamp.size, signal))) {
        throw new CandidateRefusal('different current bytes')
      }
      await metadata(this.native, donor)
      const expectedMetadata = await metadata(this.native, original)
      if (!sameStamp(await stamp(original), originalStamp)) throw new CandidateRefusal('target changed during inspection')
      await this.record({
        phase: 'prepare-intent',
        target: targetPath,
        temporary: candidatePath,
        original: originalStamp.inode.toString(),
        clone: '0',
      })
      requireZero(
        this.native,
        'fclonefileat(candidate)',
        this.native.fclonefileat(donor.fd, this.directory.fd, name, CLONE_NOFOLLOW_ANY),
      )
      candidate = await openRegular(candidatePath, true)
      const candidateStamp = await stamp(candidate)
      if (candidateStamp.device !== originalStamp.device || sameInode(candidateStamp, originalStamp)) {
        throw new CandidateRefusal('candidate is not a private same-filesystem inode')
      }
      copyMetadata(this.native, original, candidate, expectedMetadata)
      if (!sameStamp(await stamp(donor), donorStamp)) throw new CandidateRefusal('donor changed during preparation')
      if (!sameStamp(await stamp(original), originalStamp)) throw new CandidateRefusal('target changed during preparation')
      if (!(await equalBytes(candidate, original, originalStamp.size, signal))) {
        throw new CandidateRefusal('candidate bytes changed during preparation')
      }
      if (!sameMetadata(await metadata(this.native, original), expectedMetadata)
        || !sameMetadata(await metadata(this.native, candidate), expectedMetadata)) {
        throw new CandidateRefusal('candidate metadata is not identical to target metadata')
      }
      const namedOriginal = await openRegular(targetPath)
      try {
        if (!sameStamp(await stamp(namedOriginal), originalStamp)) {
          throw new CandidateRefusal('target pathname changed before swap')
        }
      } finally {
        await namedOriginal.close()
      }
      await candidate.sync()
      signal?.throwIfAborted()
      await this.record({
        phase: 'swap-intent',
        target: targetPath,
        temporary: candidatePath,
        original: originalStamp.inode.toString(),
        clone: candidateStamp.inode.toString(),
      })
      requireZero(
        this.native,
        'renameatx_np(candidate)',
        this.native.renameatx(this.directory.fd, name, targetParent.fd, basename(targetPath), RENAME_SWAP),
      )
      swapped = true
      this.recoveryRequired = true
      await this.record({
        phase: 'swapped',
        target: targetPath,
        temporary: candidatePath,
        original: originalStamp.inode.toString(),
        clone: candidateStamp.inode.toString(),
      })
      installed = await openRegular(targetPath)
      displaced = await openRegular(candidatePath)
      if (!sameInode(await stamp(installed), candidateStamp) || !sameInode(await stamp(displaced), originalStamp)) {
        throw new Error('namespace changed after compaction swap')
      }
      if (!(await equalBytes(candidate, original, originalStamp.size))
        || !sameMetadata(await metadata(this.native, original), expectedMetadata)
        || !sameMetadata(await metadata(this.native, installed), expectedMetadata)) {
        throw new Error('post-swap data or metadata changed')
      }
      await targetParent.sync()
      await this.directory.sync()
      await this.record({
        phase: 'verified-retire-intent',
        target: targetPath,
        temporary: candidatePath,
        original: originalStamp.inode.toString(),
        clone: candidateStamp.inode.toString(),
      })
      await closeQuietly(displaced)
      displaced = undefined
      await closeQuietly(original)
      original = undefined
      const retained = await openRegular(candidatePath)
      try {
        if (!sameInode(await stamp(retained), originalStamp)) throw new Error('private original identity changed before retirement')
      } finally {
        await retained.close()
      }
      const retired = this.native.unlinkat(this.directory.fd, name, AT_NODELETEBUSY)
      if (retired !== 0) throw nativeFailure(this.native, 'unlinkat(original)')
      this.recoveryRequired = false
      await this.directory.sync().catch((_error: unknown) => {
        // The target parent was synced before retirement; this sync only
        // protects removal of the no-longer-needed recovery entry.
      })
      await this.record({
        phase: 'retired',
        target: targetPath,
        temporary: candidatePath,
        original: originalStamp.inode.toString(),
        clone: candidateStamp.inode.toString(),
      }).catch((_error: unknown) => {
        // The original is already retired and the installed target verified;
        // a missing terminal marker cannot create an ambiguous recovery copy.
      })
      signal?.throwIfAborted()
      return Number(originalStamp.size)
    } catch (error) {
      if (!swapped) {
        signal?.throwIfAborted()
        await rm(candidatePath, { force: true }).catch((_error: unknown) => {
          // The candidate was never published; cleanup cannot replace the primary failure.
        })
        if (error instanceof CandidateRefusal) return null
        throw error
      }
      if (!this.recoveryRequired) throw error
      throw new DarwinCompactRecoveryError(
        `compaction stopped after replacing ${targetPath}; retain both installed and recovery files`,
        this.journalPath,
        { cause: error },
      )
    } finally {
      await Promise.all([
        closeQuietly(displaced),
        closeQuietly(installed),
        closeQuietly(targetParent),
        closeQuietly(candidate),
        closeQuietly(original),
        closeQuietly(donor),
      ])
    }
  }

  /** Close the session; remove it only when no displaced original is retained. */
  async dispose(): Promise<void> {
    if (this.closed) return
    this.closed = true
    await closeQuietly(this.journal)
    await closeQuietly(this.directory)
    if (!this.recoveryRequired) {
      const parent = dirname(this.path)
      await rm(this.path, { recursive: true, force: true })
      await rm(parent, { recursive: false }).catch((_error: unknown) => {
        // Concurrent sessions may keep the shared parent nonempty.
      })
    }
  }
}
