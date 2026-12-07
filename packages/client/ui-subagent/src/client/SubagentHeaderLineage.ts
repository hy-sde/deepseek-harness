/** Breadcrumb switcher for subagent Sessions: the current title opens its siblings' tree. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { UiAtom } from '@effect/ui'
import { Atom } from 'effect/reactivity'
import { propsFamily } from '@deepseek-ai/dsh-client-store'
import type { SessionListState, SessionSummary } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionStatusSnapshot } from '@deepseek-ai/dsh-client-ui-session-status/client'
import type { SessionSnapshot } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { componentProps, Menu, MenuPopup } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRenderFactories, PropsRuntime, PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { NS } from './locales.ts'
import {
  CatalogTree, deriveCatalogs, entryName, levelPreparer,
  type Catalogs, type SubagentCatalogSnapshot,
} from './SubagentCatalog.ts'
import type { SubagentCatalogInjected } from './SubagentCatalog.ts'
import css from './SubagentCatalog.module.css'

/** Full props for the session-header lineage renderer. */
export type SubagentHeaderLineageProps =
  PropsRuntime<'conversation.session.header.lineage'> & PropsRenderSlots<never> & PropsRenderFactories

  & InjectFace<SubagentCatalogInjected>
  & PropsLocale<typeof NS>

type HeaderProps = SubagentHeaderLineageProps

interface LineageFacts {
  readonly parentId: SessionId | undefined
  readonly catalogs: Catalogs
  readonly summaries: Readonly<Record<SessionId, SessionSummary>>
  readonly catalog: SubagentCatalogSnapshot | undefined
  readonly title: string
}

function lineageFacts(props: {
  lineageSessionId: SessionId
  displayTitle: string
  sources: {
    session: Atom.Atom<SessionSnapshot>
    sessions: Atom.Atom<SessionListState>
    sessionStatus: Atom.Atom<SessionStatusSnapshot>
  }
}): Atom.Atom<LineageFacts> {
  return Atom.readable((get) => {
    const session = get(props.sources.session)
    const list = get(props.sources.sessions)
    const statuses = get(props.sources.sessionStatus)
    const address = session.subagent?.address
    let parentId: SessionId | undefined
    if (address?.childSessionId === props.lineageSessionId) parentId = address.parentSessionId
    if (parentId === undefined) {
      for (const [id, snapshot] of Object.entries(list.projectionsBySession)) {
        if (snapshot.values.subagentCatalog?.some(entry => entry.id === props.lineageSessionId)) {
          parentId = id as SessionId
          break
        }
      }
    }
    const summary = list.byId[props.lineageSessionId]
    if (parentId === undefined && summary?.origin === 'subagent') parentId = summary.parentId
    const catalogs = deriveCatalogs(list.projectionsBySession, list.byId, statuses)
    const catalog = parentId === undefined ? undefined : catalogs[parentId]
    const current = catalog?.entries.find(entry => entry.id === props.lineageSessionId)
    return {
      parentId,
      catalogs,
      summaries: list.byId,
      catalog,
      title: current === undefined ? props.displayTitle : current.label || entryName(current),
    } satisfies LineageFacts
  })
}

const LineageTitleRead = UiAtom.family(
  propsFamily((props: HeaderProps) => Atom.map(lineageFacts(props), facts => facts.title)),
  { name: 'ui-subagent/lineage-title' },
)
const LineageParentRead = UiAtom.family(
  propsFamily((props: HeaderProps) => Atom.map(lineageFacts(props), facts => facts.parentId !== undefined)),
  { name: 'ui-subagent/lineage-parent' },
)

const SwitcherIcon = <Msg>(h: Html.H<Msg>) => h.svg
  .attr('width', '16')
  .attr('height', '16')
  .attr('viewBox', '0 0 20 20')
  .attr('fill', 'none')
  .attr('aria-hidden', 'true')
  .children(
    h.path.attrs({
      d: 'M5.99951 12.7L8.95546 14.9478C9.40011 15.2859 9.62244 15.455 9.87526 15.488C9.95774 15.4988 10.0413 15.4988 10.1238 15.488C10.3766 15.455 10.5989 15.2859 11.0436 14.9478L13.9995 12.7',
      stroke: 'currentColor',
      strokeWidth: '1.5',
    }),
    h.path.attrs({
      d: 'M13.9995 7.7417L11.0436 5.49387C10.5989 5.15574 10.3766 4.98668 10.1238 4.95362C10.0413 4.94283 9.95775 4.94283 9.87527 4.95362C9.62245 4.98668 9.40012 5.15574 8.95547 5.49387L5.99952 7.7417',
      stroke: 'currentColor',
      strokeWidth: '1.5',
    }),
  )

type SwitcherMessage =
  | { readonly _tag: 'Open'; readonly mode: 'hover' | 'pinned' | 'keyboard' }
  | { readonly _tag: 'Close' }

/**
 * Render one breadcrumb title together with its sibling switcher.
 * @returns A title-and-chevron sibling switcher, or nothing on a root session.
 */
export const SubagentHeaderLineage = Html.component({
  name: 'SubagentHeaderLineage',
  props: componentProps<HeaderProps>(),
  model: Schema.Struct({ open: Schema.optional(Schema.Boolean) }),
  message: Schema.Struct({ _tag: Schema.Literals(['Open', 'Close']), mode: Schema.optional(Schema.String) }),
  reads: {
    parent: { owner: LineageParentRead, select: (_model, props) => props },
    title: { owner: LineageTitleRead, select: (_model, props) => props },
  },
}).make({
  init: () => ({}),
  update: ($, message: SwitcherMessage) => message._tag === 'Close'
    ? $.set({ open: false })
    : $.set({ open: true }),
  view: (h, model) => {
    const { lineageSessionId, openTitle, openChild, openChildAside, prepareCatalog, t } = h.props
    const parentFacts = h.reads.parent
    const title = h.reads.title
    if (!parentFacts.parentId) return h.el('span').attr('style', 'display: contents')
    const parentId = parentFacts.parentId
    const catalogs = parentFacts.catalogs
    const summaries = h.reads.parent.summaries
    const catalog = catalogs[parentId] ?? { entries: [], state: 'idle' as const, error: null }
    const prepareLevel = levelPreparer(prepareCatalog)
    const open = model.open === true
    return h.div
      .class(css.root, css.switcherRoot)
      .attr('data-subagent-action', '')
      .on('pointerleave', (event) => {
        if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return undefined
        return { _tag: 'Close' }
      })
      .children(
        Menu(h, {
          props: {
            open,
            autoFocus: true,
            portal: true,
            align: 'start',
            items: [],
            submenuBackLabel: t('back'),
          },
          onEmit: {
            RequestedClose: () => ({ _tag: 'Close' }),
            Selected: () => ({ _tag: 'Close' }),
          },
          view: menu => [
            menu.trigger(
              h.button
                .class(css.switcherTrigger, openTitle === undefined ? false : css.ancestorSwitcherTrigger)
                .attr('type', 'button')
                .attr('aria-haspopup', 'dialog')
                .attr('aria-expanded', open ? 'true' : 'false')
                .attr('aria-label', t('switcher.aria', { title }))
                .on('pointerenter', event => event.pointerType === 'touch'
                  ? undefined
                  : ({ _tag: 'Open', mode: 'hover' }))
                .on('click', () => {
                  if (openTitle !== undefined) {
                    openTitle()
                    return { _tag: 'Close' }
                  }
                  prepareLevel(parentId)
                  return { _tag: 'Open', mode: 'pinned' }
                })
                .on('keydown', (event) => {
                  if (event.key !== 'ArrowDown') return undefined
                  event.preventDefault()
                  prepareLevel(parentId)
                  return { _tag: 'Open', mode: 'keyboard' }
                })
                .children(
                  h.span.class(css.switcherTitle).children(title),
                  SwitcherIcon(h),
                ),
            ),
            MenuPopup(h, menu, {
              rows: h.div.class(css.menuBody).children(
                CatalogTree(h, {
                  props: {
                    rootSessionId: parentId,
                    currentSessionId: lineageSessionId,
                    catalog,
                    catalogs,
                    summaries,
                    openChild,
                    openChildAside,
                    prepareLevel,
                    onOpened: () => { /* the menu closes through the owner's open handler */ },
                    t,
                  },
                }),
              ),
            }),
          ],
        }),
      )
  },
})
