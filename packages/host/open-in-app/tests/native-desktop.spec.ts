/** The native-desktop plugin exposes native command helpers through the Cordis service seam. */
import { Context } from '@deepseek-ai/cordis'
import * as nativeCommand from '@deepseek-ai/dsh-native-command'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import * as NativeDesktopPlugin from '../src/native-desktop.ts'

vi.mock('@deepseek-ai/dsh-native-command', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@deepseek-ai/dsh-native-command')>()
  return {
    ...actual,
    canOpenNativePath: vi.fn(() => true),
    nativeFileManager: vi.fn(() => 'finder'),
    nativeFileApplications: vi.fn(async () => [{ id: 'com.example.App', name: 'Example', default: true, icon: null }]),
    openNativeFileApplication: vi.fn(async () => {}),
    openNativeAssociatedPath: vi.fn(async () => {}),
    revealNativePath: vi.fn(async () => {}),
  }
})

describe('nativeDesktop service', () => {
  it('delegates each file operation to the installed native command helpers', async () => {
    const ctx = new Context()
    onTestFinished(() => ctx.fiber.dispose())
    await ctx.plugin(NativeDesktopPlugin)
    const signal = new AbortController().signal
    expect(ctx.nativeDesktop.canOpenPath()).toBe(true)
    expect(ctx.nativeDesktop.fileManager()).toBe('finder')
    await expect(ctx.nativeDesktop.fileApplications('/tmp/file.txt', signal)).resolves.toEqual([
      { id: 'com.example.App', name: 'Example', default: true, icon: null },
    ])
    await ctx.nativeDesktop.openFileApplication('/tmp/file.txt', 'com.example.App', signal)
    await ctx.nativeDesktop.openPath('/tmp/file.txt', signal)
    await ctx.nativeDesktop.revealPath('/tmp/file.txt', signal)
    expect(nativeCommand.canOpenNativePath).toHaveBeenCalledOnce()
    expect(nativeCommand.nativeFileManager).toHaveBeenCalledOnce()
    expect(nativeCommand.nativeFileApplications).toHaveBeenCalledWith('/tmp/file.txt', signal)
    expect(nativeCommand.openNativeFileApplication).toHaveBeenCalledWith('/tmp/file.txt', 'com.example.App', signal)
    expect(nativeCommand.openNativeAssociatedPath).toHaveBeenCalledWith('/tmp/file.txt', signal)
    expect(nativeCommand.revealNativePath).toHaveBeenCalledWith('/tmp/file.txt', signal)
  })
})
