// @vitest-environment jsdom
/** The body registers into the shared card registry with its copy and leaves both on unload. */
import { afterEach, expect, it, onTestFinished, vi } from 'vitest'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { Context } from '@deepseek-ai/cordis'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ActionCardId, ActionCardFields } from '@deepseek-ai/dsh-action-cards/types'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { ActionCardDescriptor } from '@deepseek-ai/dsh-client-ui-action-cards/client'
import type { ActionCardBodyProps, ActionCardSummaryProps, ActionCardViewComponent } from '@deepseek-ai/dsh-client-ui-action-cards/client'
import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { FoldedText } from '@deepseek-ai/dsh-client-ui-action-cards/src/client/Card.ts'
import { mountComponent } from '@deepseek-ai/dsh-client-test-runtime'
import { apply, inject } from '../src/client/mount.ts'
import { apply as hostApply } from '../src/index.ts'
import { en } from '../src/client/locales.ts'

afterEach(() => { document.body.replaceChildren(); localStorage.clear() })

const Summary: ActionCardViewComponent<ActionCardSummaryProps> = (h, { props }) => [
  h.strong.children(props.title), h.p.children(props.brief),
]

it('registers the page body and its copy for the plugin lifetime', async () => {
  hostApply()
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  const unregister = vi.fn()
  const register = vi.fn((_descriptor: ActionCardDescriptor<'creationRecommendations'>) => unregister)
  ctx.provide('actionCards', { register })
  const locale = new LocaleRuntime(ctx)
  ctx.provide('locale', locale)
  const fiber = await ctx.plugin({ inject, apply })
  const descriptor = register.mock.calls[0]![0]
  expect(descriptor).toMatchObject({ action: 'create_personalized_page', locale: 'creationRecommendations' })
  expect(locale.bind('creationRecommendations')('heading')).toBe('Personalized pages')
  const t = locale.bind('creationRecommendations')
  const bodyProps: ActionCardBodyProps<'creationRecommendations'> & { infoDismissed: SnapshotStore<boolean> } = {
    proposal: { cardId: brandString<ActionCardId>('card'), turn: 1, action: 'create_personalized_page', title: 'Counter', brief: 'Keep count.',
      details: { slot: 'page' } },
    decision: undefined, sessionId: brandString<SessionId>('session'),
    summary: { title: 'Counter', brief: 'Keep count.', expandLabel: t('expandContent'), collapseLabel: t('collapseContent') },
    Summary, Folded: FoldedText,
    fallback: { summary: { title: 'Counter', brief: 'Keep count.', expandLabel: t('expandContent'), collapseLabel: t('collapseContent') },
      decision: undefined, act: vi.fn(async (_verb: string, _payload?: ActionCardFields) => ({ status: 'accepted' as const })),
      labels: { dismiss: t('dismiss'), dismissed: t('dismissed'), transport: t('transport'), unavailable: t('unavailable') } },
    Fallback: (h => h.p.children('fallback')) as never,
    act: vi.fn(async (_verb: string, _payload?: ActionCardFields) => ({ status: 'accepted' as const })),
    infoDismissed: createSnapshotStore(false),
    t,
  } as never
  const Frame = Html.component({
    name: 'CreationRecommendationTestFrame',
    props: componentProps<{ body: typeof bodyProps }>(),
    model: Schema.Null,
    message: Schema.Never,
  }).make({
    init: () => null,
    update: $ => $.model,
    view: h => descriptor.Body(h, { props: h.props.body }),
  })
  const mount = await mountComponent(Frame as never, { body: bodyProps } as never)
  expect(mount.container.querySelector('[role="note"]')?.textContent).toContain(en.creationCost)
  await mount.dispose()
  await fiber.dispose()
  expect(unregister).toHaveBeenCalledOnce()
  expect(locale.bind('creationRecommendations')('heading')).toBe('heading')
})
