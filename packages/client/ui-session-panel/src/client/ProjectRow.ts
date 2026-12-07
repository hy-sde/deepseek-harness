/** Environment row naming the Session's working folder. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { Atom } from 'effect/reactivity'
import { IconFolderCloseRegular, Tooltip, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { abbreviateHomePath, pathPartsOf } from '@deepseek-ai/dsh-util-workspace-path'
import type { RemoteHostFacts } from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-working-directory/types'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import type { WorkspaceSnapshot } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { ProjectRowProps } from './slots.ts'
import css from './ProjectRow.module.css'

const ROOT = /^(?:[/\\]|[A-Za-z]:[/\\])$/
const sessionsRead = atomRead('ProjectRow.sessions', (value: SessionListState) => value)
const hostRead = atomRead('ProjectRow.host', (value: RemoteHostFacts) => value)
const cwdRead = atomRead('ProjectRow.cwd', (value: string | null | undefined) => value ?? undefined)
const workspacesRead = atomRead('ProjectRow.workspaces', (value: WorkspaceSnapshot) => value)

/** The Session's working folder, its label tooltip, and its menu. */
export const ProjectRow = Html.component({
  name: 'SessionPanelProjectRow',
  props: componentProps<ProjectRowProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: {
    sessions: { owner: sessionsRead, select: (_model, props) => props.sources.sessions },
    host: { owner: hostRead, select: (_model, props) => props.sources.host },
    cwd: { owner: cwdRead, select: (_model, props) => props.keyedSources.projection('workingDirectory') },
    workspaces: { owner: workspacesRead, select: (_model,
      props) => (props.sources as typeof props.sources & { workspaces: Atom.Atom<WorkspaceSnapshot> }).workspaces },
  },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const workspacePath = h.reads.workspaces.items.find(item => item.sessionIds.includes(h.props.sessionId))?.path
    const path = h.reads.cwd ?? h.reads.sessions.byId[h.props.sessionId]?.cwd ?? workspacePath
    if (path === undefined) return h.text('')
    const shown = abbreviateHomePath(path, h.reads.host.home)
    const { directory, name } = pathPartsOf(shown)
    const parent = ROOT.test(directory) ? directory : directory.replace(/[/\\]+$/, '')
    const target = { kind: 'directory', value: { sessionId: h.props.sessionId, path } } as const
    let row = h.div
      .attr('data-session-panel-row', '')
      .attr('data-session-panel-project', '')
      .children(
        h.span.attr('data-row-part', 'body').children(
          h.span.attr('data-row-part', 'icon').attr('aria-hidden', 'true').children(IconFolderCloseRegular(h, { props: { size: 16 } })),
          h.span.attr('data-row-part', 'content').children(
            Tooltip(h, {
              props: { label: `${h.props.t('project.label')}\n${shown}`, side: 'left', delayMs: 500 },
              view: tip => h.span.style({ display: 'contents' }).children(
                tip.trigger(h.span.class(css.folder).attr('tabindex', '0').children(
                  h.span.class(css.name).children(name),
                  parent === '' ? null : h.span.class(css.parent).children(parent),
                )),
                tip.open ? tip.popup(h.span) : null,
              ),
            }),
          ),
        ),
        h.span.attr('data-row-part', 'menu').children(
          h.props.renderFactorySlot(h, 'contextMenu.button', { target, label: h.props.t('project.actions') }),
        ),
      )
    row = (h.props.contextMenuPart?.(target)?.(row as never) ?? row) as never
    return row
  },
})
