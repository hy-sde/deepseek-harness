/** Native desktop file operations exposed to Host file surfaces through Cordis. */
import type { Context } from '@deepseek-ai/cordis'
import {
  canOpenNativePath, nativeFileApplications, nativeFileManager, openNativeAssociatedPath,
  openNativeFileApplication, revealNativePath,
  type NativeFileApplication, type NativeFileManager,
} from '@deepseek-ai/dsh-native-command'

/** Native desktop file operations shared with other Host file surfaces. */
export interface NativeDesktop {
  /**
   * Report whether the serving Host has a native path opener.
   * @returns whether native path opening is available.
   */
  canOpenPath(): boolean
  /**
   * Identify the serving desktop's file manager.
   * @returns the file manager kind, or null when unavailable.
   */
  fileManager(): NativeFileManager | null
  /**
   * List the applications registered for one verified Host path.
   * @param path - verified Host path to query.
   * @param signal - cancellation signal for the Host query.
   * @returns registered applications for the path.
   */
  fileApplications(path: string, signal: AbortSignal): Promise<readonly NativeFileApplication[]>
  /**
   * Open one Host path with an explicitly selected registered application.
   * @param path - verified Host path to open.
   * @param application - registered application identifier.
   * @param signal - cancellation signal for the Host launch.
   * @returns completion once the launch is accepted.
   */
  openFileApplication(path: string, application: string, signal: AbortSignal): Promise<void>
  /**
   * Open one Host path with its default application.
   * @param path - verified Host path to open.
   * @param signal - cancellation signal for the Host launch.
   * @returns completion once the launch is accepted.
   */
  openPath(path: string, signal: AbortSignal): Promise<void>
  /**
   * Reveal one Host path in the desktop file manager.
   * @param path - verified Host path to reveal.
   * @param signal - cancellation signal for the Host launch.
   * @returns completion once the launch is accepted.
   */
  revealPath(path: string, signal: AbortSignal): Promise<void>
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Native desktop file operations backed by the Host native command utilities. */
    nativeDesktop: NativeDesktop
  }
}

const nativeDesktop: NativeDesktop = {
  canOpenPath: () => canOpenNativePath(),
  fileManager: () => nativeFileManager(),
  fileApplications: (path, signal) => nativeFileApplications(path, signal),
  openFileApplication: (path, application, signal) => openNativeFileApplication(path, application, signal),
  openPath: (path, signal) => openNativeAssociatedPath(path, signal),
  revealPath: (path, signal) => revealNativePath(path, signal),
}

/**
 * Provide native desktop file operations to Host file surfaces.
 * @param ctx - Host plugin context that owns the service registration.
 */
export function apply(ctx: Context): void {
  ctx.provide('nativeDesktop', nativeDesktop)
}
