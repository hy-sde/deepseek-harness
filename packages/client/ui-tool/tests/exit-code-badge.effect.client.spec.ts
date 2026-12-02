// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { Effect, Exit, Scope } from 'effect'
import { BrowserHost } from '@effect/ui/html'
import { ExitCodeBadgeEffect } from '../src/client/tool/components/ExitCodeBadge.component'

describe('ExitCodeBadgeEffect', () => {
  it('renders the neutral capsule with dot and label', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const scope = Scope.makeUnsafe()
    Effect.runFork(
      Effect.provideService(
        Effect.gen(function*() {
          yield* BrowserHost.mountEffect(
            ExitCodeBadgeEffect,
            { label: 'exit 137' },
            container,
            { head: false, key: 'test-badge' },
          )
          yield* Effect.never
        }),
        Scope.Scope,
        scope,
      ),
    )
    await new Promise(resolve => setTimeout(resolve, 60))

    const badge = container.querySelector('span[data-tone="neutral"]')
    expect(badge).not.toBeNull()
    expect(badge?.querySelector('span[aria-hidden="true"]')).not.toBeNull()
    expect(badge?.textContent).toContain('exit 137')

    Scope.close(scope, Exit.void)
    container.remove()
  })
})
