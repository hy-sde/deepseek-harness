/** Turn changes use a compact single-file card or a header with a folded file list. */
import { Component, Mount, Subscription } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import type { Atom } from 'effect/reactivity'
import { resolveWorkspacePath } from '@deepseek-ai/dsh-util-workspace-path'
import {
  componentProps, FileTypeIcon, HoverCard, IconChevronDownOutlineRegular, IconChevronUpOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { WorkspaceChangedFile } from '@deepseek-ai/dsh-workspace-changes/types'
import { changesDiffUrl, type ChangesSummary } from '../changes.ts'
import type { ChangesDiffState } from './changes-diff.ts'
import { FileDiff } from './FileDiff.ts'
import diffCss from './FileDiff.module.css'
import { basename } from './turn-deliverables.ts'
import type { NS } from './locales.ts'
import css from './ChangedFiles.module.css'

/** Rows shown before the fold; the design's summary height for a closing message. */
const COLLAPSED_ROWS = 4

const GROUPED = new Intl.NumberFormat('en-US')

/** The card element a preview sizes itself against. */
interface WidthAnchor {
  node: HTMLElement | null
}

const TrackWidth = Mount.make('ChangedFiles.WidthAnchor', { args: { anchor: componentProps<WidthAnchor>() } }, (node, { anchor }) =>
  Effect.sync(() => {
    anchor.node = node as HTMLElement
    return Component.noop
  }))

/** Added and deleted line counts in the card's colors. */
/** One file's stat line: a binary or oversized note, else its added and deleted counts. */
function fileStat<Msg>(
  h: Html.H<Msg>,
  file: WorkspaceChangedFile | undefined,
  added: number,
  deleted: number,
  t: PropsLocale<typeof NS>['t'],
) {
  if (file?.binary === true) return t('changes.binary')
  if (file?.oversized === true) return t('changes.oversized')
  return Counts(h, added, deleted, t)
}

function Counts<Msg>(h: Html.H<Msg>, added: number, deleted: number, t: PropsLocale<typeof NS>['t']) {
  return [
    h.span.class(css.added).children(t('changes.added', { count: GROUPED.format(added) })),
    h.span.class(css.deleted).children(t('changes.deleted', { count: GROUPED.format(deleted) })),
  ]
}

/** Props of one hover preview: the coordinates, its comparison source, and copy. */
interface PreviewProps {
  readonly sessionId: SessionId
  readonly seq: number
  readonly index: number
  readonly display: string
  readonly state: Atom.Atom<ChangesDiffState | undefined>
  readonly load: () => void
  readonly t: PropsLocale<typeof NS>['t']
}

const PreviewStateRead = atomRead('deliverables/changed-file-preview', (state: ChangesDiffState | undefined) => state)

/** Mounted only while its hover card is open, so passing over a row does not read a comparison. */
const ChangedFilePreview = Html.component({
  name: 'ChangedFilePreview',
  props: componentProps<PreviewProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { state: { owner: PreviewStateRead, select: (_model, props) => props.state } },
}).make({
  init: () => null,
  update: $ => $.model,
  subscriptions: $ => [Subscription.make(
    `deliverables/preview:${String($.props.index)}`,
    $.props.index,
    () => Stream.fromEffect(Effect.sync(() => { $.props.load() })).pipe(Stream.drain),
  )],
  view: (h) => {
    const { display, load, t } = h.props
    return h.div.class(diffCss.root, css.preview).attr('data-changes-hover-preview', '').children(
      h.div.class(diffCss.header).children(
        h.span.class(css.previewPath).attr('data-changes-preview-path', '').children(display),
      ),
      FileDiff(h, { props: { state: h.reads.state, split: false, wrap: false, retry: load, t } }),
    )
  },
})

/** Props of the turn's changed-files card. */
export interface ChangedFilesProps {
  /** The served summary with the sequence of the event that announced it; paths resolve against its `cwd`. */
  readonly changes: Pick<ChangesSummary, 'cwd' | 'files' | 'total' | 'added' | 'deleted'> & { seq: number }
  /** Open the turn's review on the file at an original summary index. */
  readonly openReview: (index: number) => void
  readonly sessionId: SessionId
  readonly t: PropsLocale<typeof NS>['t']
  /** Current comparison atom for one changed file. */
  readonly diffOf: (url: string) => Atom.Atom<ChangesDiffState | undefined>
  readonly loadChangesDiff: (sessionId: SessionId, seq: number, index: number) => void
}

/**
 * Render one turn's changed files. The header opens the turn's review in the
 * right Sidebar on its first file. A single file uses only the header; it and
 * multi-file rows preview their comparison after a 500ms hover.
 * @returns the card.
 */
export const ChangedFiles = Html.component({
  name: 'ChangedFiles',
  props: componentProps<ChangedFilesProps>(),
  model: Schema.Struct({ expanded: Schema.optional(Schema.Boolean), width: componentProps<WidthAnchor>() }),
  message: Schema.Struct({ _tag: Schema.Literal('Toggle') }),
}).make({
  init: () => ({ width: { node: null } }),
  update: $ => $.evolve({ expanded: expanded => expanded !== true }),
  view: (h, model) => {
    const { changes, openReview, sessionId, t, diffOf, loadChangesDiff } = h.props
    const singleFile = changes.total === 1 ? changes.files[0] : undefined
    const expanded = model.expanded === true
    const foldable = changes.files.length > COLLAPSED_ROWS
    const rows = foldable && !expanded ? changes.files.slice(0, COLLAPSED_ROWS) : changes.files
    const descriptionId = h.id('changed-files-path')
    const toggleCount = { count: String(changes.files.length) }
    const toggleLabel = t(expanded ? 'changes.collapseAria' : 'changes.expandAria', toggleCount)
    const toggleText = t(expanded ? 'changes.collapse' : 'changes.all', toggleCount)
    const toggleIcon = expanded ? IconChevronUpOutlineRegular(h, {}) : IconChevronDownOutlineRegular(h, {})
    const toggleControl = h.button
      .class(css.toggle)
      .attr('type', 'button')
      .attr('aria-expanded', expanded ? 'true' as const : 'false' as const)
      .attr('aria-label', toggleLabel)
      .on('click', () => ({ _tag: 'Toggle' }) as const)
      .children(h.span.children(toggleText), toggleIcon)
    const toggleButton = foldable ? toggleControl : undefined
    const preview = (index: number, display: string) => ChangedFilePreview(h, {
      key: `${String(changes.seq)}:${String(index)}`,
      props: {
        sessionId,
        seq: changes.seq,
        index,
        display,
        state: diffOf(changesDiffUrl(sessionId, changes.seq, index)),
        load: () => { loadChangesDiff(sessionId, changes.seq, index) },
        t,
      },
    })
    const header = h.button
      .class(css.header)
      .attr('type', 'button')
      .attr('aria-label', singleFile === undefined ? t('changes.openReview') : t('changes.viewDiff', { name: singleFile.display }))
      .attr('aria-describedby', singleFile === undefined ? undefined : descriptionId)
      .on('click', () => { openReview(0); return undefined })
      .children(
        h.span.class(css.tile).children(
          singleFile === undefined
            ? FileTypeIcon(h, { key: 'code', props: { kind: 'code', size: 20 } })
            : FileTypeIcon(h, { key: singleFile.path, props: { path: singleFile.path, size: 20 } }),
        ),
        h.span.class(css.titles).children(
          h.span.class(css.title).children(
            singleFile === undefined
              ? t('changes.title', { count: String(changes.total) })
              : t('changes.singleTitle', { name: basename(singleFile.path) }),
          ),
          h.span.class(css.stat).children(
            h.span.class(css.statCounts).children(
              fileStat(h, singleFile, changes.added, changes.deleted, t),
            ),
            h.span.class(css.previewHint).children(t('presented.preview')),
          ),
        ),
      )
    return h.div
      .class(css.card)
      .attr('data-changed-files', '')
      .attr('data-single', singleFile === undefined ? undefined : '')
      .onMount(TrackWidth({ anchor: model.width }))
      .children(
        singleFile === undefined
          ? header
          : [
            HoverCard(h, {
              key: 'header',
              props: { variant: 'preview' as const, openDelayMs: 500, widthAnchor: () => model.width.node },
              view: card => h.span.style({ display: 'contents' }).children(
                card.trigger(header),
                card.open
                  ? card.popup(h.div).children(preview(0, resolveWorkspacePath(changes.cwd, singleFile.path)))
                  : null,
              ),
            }),
            h.span.id(descriptionId).attr('hidden', '').children(resolveWorkspacePath(changes.cwd, singleFile.path)),
          ],
        singleFile === undefined
          ? h.ul.class(css.list).children(rows.map((file, index) => h.li.key(file.display).children(
            HoverCard(h, {
              key: file.display,
              props: { variant: 'preview' as const, openDelayMs: 500, widthAnchor: () => model.width.node },
              view: card => h.span.style({ display: 'contents' }).children(
                card.trigger(
                  h.button
                    .class(css.row)
                    .attr('type', 'button')
                    .attr('aria-label', t('changes.viewDiff', { name: file.display }))
                    .attr('aria-describedby', `${descriptionId}-${String(index)}`)
                    .on('click', () => { openReview(index); return undefined })
                    .children(
                      h.span.class(css.path).children(file.display),
                      h.span.class(css.counts).children(
                        fileStat(h, file, file.added, file.deleted, t),
                      ),
                    ),
                ),
                card.open
                  ? card.popup(h.div).children(preview(index, resolveWorkspacePath(changes.cwd, file.path)))
                  : null,
              ),
            }),
            h.span.id(`${descriptionId}-${String(index)}`).attr('hidden', '').children(resolveWorkspacePath(changes.cwd, file.path)),
          )))
          : undefined,
        toggleButton,

      )
  },
})
