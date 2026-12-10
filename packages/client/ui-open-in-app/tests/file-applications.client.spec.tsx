// @vitest-environment jsdom
/** Shared association reads retain one native request until the last control leaves. */
import { afterEach, expect, it, vi } from 'vitest'
import type { SessionWorkspacePathApplication } from '@deepseek-ai/dsh-api-session-controller/types'
import { FileApplications, queryRoute } from '../src/client/file-applications.ts'

afterEach(() => { vi.unstubAllGlobals() })

const music = [{ id: 'music', name: 'Music', default: true, icon: null }]
const player = [{ id: 'player', name: 'Player', default: true, icon: null }]

it('shares the initial read and publishes a menu refresh to both controls', async () => {
  const query = vi.fn(async (_target: string, _signal: AbortSignal) => music)
  const applications = new FileApplications({ path: query, route: query })
  const first = applications.source('path', '/file.mp3')
  const second = applications.source('path', '/file.mp3')
  const seen = vi.fn()
  const releaseFirst = first.subscribe(seen)
  const releaseSecond = second.subscribe(seen)
  expect(query).toHaveBeenCalledOnce()
  expect(first.getSnapshot()).toEqual({ apps: [], loading: true, failed: false })
  await vi.waitFor(() => { expect(first.getSnapshot()).toEqual({ apps: music, loading: false, failed: false }) })
  expect(second.getSnapshot()).toEqual(first.getSnapshot())

  query.mockResolvedValueOnce(player)
  applications.refresh('path', '/file.mp3')
  await vi.waitFor(() => { expect(first.getSnapshot().apps).toEqual(player) })
  expect(second.getSnapshot()).toEqual(first.getSnapshot())
  expect(query).toHaveBeenCalledTimes(2)
  releaseFirst()
  releaseSecond()
})

it('cancels only after the last consumer leaves and discards the released result', async () => {
  const pending = Promise.withResolvers<readonly SessionWorkspacePathApplication[] | null>()
  const query = vi.fn((_target: string, _signal: AbortSignal) => pending.promise)
  const applications = new FileApplications({ path: query, route: query })
  const first = applications.source('path', '/file.mp3')
  const second = applications.source('path', '/file.mp3')
  const releaseFirst = first.subscribe(() => {})
  const releaseSecond = second.subscribe(() => {})
  const signal = query.mock.calls[0]![1]
  releaseFirst()
  expect(signal.aborted).toBe(false)
  releaseSecond()
  expect(signal.aborted).toBe(true)

  pending.resolve(music)
  await vi.waitFor(() => { expect(applications.source('path', '/file.mp3').getSnapshot().loading).toBe(true) })
  const next = applications.source('path', '/file.mp3')
  next.subscribe(() => {})
  expect(query).toHaveBeenCalledTimes(2)
})

it('asks the Host only once a control holds the read', async () => {
  const query = vi.fn(async (_target: string, _signal: AbortSignal) => music)
  const applications = new FileApplications({ path: query, route: query })
  const unheld = applications.source('path', '/file.mp3')
  expect(unheld.getSnapshot()).toEqual({ apps: [], loading: true, failed: false })
  expect(query).not.toHaveBeenCalled()
  const release = applications.source('path', '/file.mp3').subscribe(() => {})
  await vi.waitFor(() => { expect(query).toHaveBeenCalledOnce() })
  release()
})

it('reports a failed read as failed rather than as an empty catalog', async () => {
  const applications = new FileApplications({
    path: async (_target, _signal) => null,
    route: async (_target, _signal) => null,
  })
  const source = applications.source('path', '/file.mp3')
  source.subscribe(() => {})
  await vi.waitFor(() => { expect(source.getSnapshot()).toEqual({ apps: [], loading: false, failed: true }) })
})

it('reads an authorized route and refuses unreadable answers', async () => {
  const valid = vi.fn(async () => Response.json(music))
  vi.stubGlobal('fetch', valid)
  await expect(queryRoute('/action', new AbortController().signal)).resolves.toEqual(music)
  expect(valid).toHaveBeenCalledWith('/action', { signal: expect.any(AbortSignal) as AbortSignal })

  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })))
  await expect(queryRoute('/action', new AbortController().signal)).resolves.toBeNull()

  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
  await expect(queryRoute('/action', new AbortController().signal)).resolves.toBeNull()

  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ apps: music })))
  await expect(queryRoute('/action', new AbortController().signal)).resolves.toBeNull()
})
