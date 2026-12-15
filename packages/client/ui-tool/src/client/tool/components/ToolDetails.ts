/** Compact, read-only fields and lists for recorded Tool results. */
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import {
  CodeBlock, IconCheckOutlineRegular, IconChevronRightOutlineRegular, IconPlayOutlineRegular, MarkdownText,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'
import type { OpenFileOptions } from '@deepseek-ai/dsh-client-ui-chat/client'
import { codeToolbarLabels, markdownLabels } from '../models/primitive-labels.ts'
import css from './ToolDetails.module.css'

/** One recorded entity, receipt, or collapsible group of related values. */
export interface ToolDetailItem {
  title?: string
  subtitle?: string
  description?: string
  badge?: { label: string; tone: 'neutral' | 'info' | 'success' | 'warning' | 'error' }
  status?: { value: 'completed' | 'in_progress' | 'pending'; label: string }
  previousStatus?: string
  change?: { value: 'added' | 'removed' | 'updated'; label: string }
  fields: readonly { label: string; value: string }[]
  lines?: readonly string[]
  markdown?: string
  code?: { text: string; language?: string }
  location?: { path: string; line?: number }
  groups?: readonly { label: string; items: readonly ToolDetailItem[] }[]
}

/** Localized display data shared by the built-in detail cards. */
export interface ToolDetailsModel {
  items: readonly ToolDetailItem[]
  compact?: boolean
  summary?: string
  expandedSummary?: string
  empty?: string
  caption?: string
  unchanged?: { label: string; items: ToolDetailsModel['items'] }
}

interface DetailContentProps {
  readonly t: TranslateNS<'conversation'>
  readonly onOpenFile?: ((path: string, options?: OpenFileOptions) => void) | undefined
}

/**
 * Build one recorded detail item.
 * @param h - the details view's HTML helper.
 * @param item - recorded entity, receipt, or group.
 * @param props - localized copy and the file opener.
 * @returns the list item.
 */
function DetailItem<Msg>(
  h: Html.H<Msg>,
  item: ToolDetailItem,
  props: DetailContentProps,
): View.Input<Msg, unknown> {
  const { t, onOpenFile } = props
  const status = item.status
  const heading = (() => {
    if (item.title === undefined) return undefined
    let statusGlyph
    if (item.change?.value === 'added') statusGlyph = '+'
    else if (item.change?.value === 'removed') statusGlyph = '−'
    else if (status?.value === 'completed') statusGlyph = IconCheckOutlineRegular(h, { props: { size: 14 } })
    else if (status?.value === 'in_progress') statusGlyph = IconPlayOutlineRegular(h, { props: { size: 14 } })
    else statusGlyph = h.span.class(css.pending)
    const previousStatus = item.previousStatus !== undefined
      ? [h.span.class(css.previous).children(item.previousStatus), h.span.children(' → ')]
      : undefined
    const changeNotice = item.change?.value === 'updated' && item.previousStatus === undefined
      ? h.span.children(` · ${item.change.label}`)
      : undefined
    return h.div.class(css.heading).attr('data-has-status', status === undefined ? undefined : '').children(
      status !== undefined
        ? h.span.class(css.status).attr('role', 'img').attr('aria-label', item.change?.label ?? status.label).children(statusGlyph)
        : undefined,
      item.location !== undefined && onOpenFile !== undefined
        ? h.button.class(css.path).attr('type', 'button').on('click', () => {
          const location = item.location
          if (location !== undefined) onOpenFile(location.path, location.line === undefined ? undefined : { line: location.line })
          return undefined
        }).children(item.title)
        : h.span.class(css.text).children(item.title),
      item.badge !== undefined ? h.span.class(css.badge).attr('data-tone', item.badge.tone).children(item.badge.label) : undefined,
      status !== undefined
        ? h.span.class(css.statusText).children(
          previousStatus,
          h.span.children(status.label),
          changeNotice,
        )
        : undefined,
    )
  })()
  return h.li.class(css.item).attr('data-change', item.change?.value).children(
    heading,
    item.subtitle !== undefined ? h.div.class(css.subtitle).children(item.subtitle) : undefined,
    item.description !== undefined ? h.p.class(css.description).children(item.description) : undefined,
    item.fields.length > 0
      ? h.dl.class(css.fields).children(item.fields.map(field => h.div.key(field.label).class(css.field).children(
        h.dt.children(field.label),
        h.dd.children(field.value),
      )))
      : undefined,
    item.lines !== undefined
      ? h.ul.class(css.lines).children(item.lines.map((line, index) => h.li.key(String(index)).children(line)))
      : undefined,
    item.markdown !== undefined
      ? h.div.class(css.prose).children(MarkdownText(h, { props: { text: item.markdown, labels: markdownLabels(t) } }))
      : undefined,
    item.code !== undefined
      ? CodeBlock(h, {
        props: {
          toolbarLabels: codeToolbarLabels(t),
          className: css.code,
          code: item.code.text,
          lang: item.code.language,
          copyLabel: t('copy'),
          copiedLabel: t('copied'),
        },
      })
      : undefined,
    item.groups?.map((group, index) => h.details.key(String(index)).class(css.group).children(
      h.summary.children(IconChevronRightOutlineRegular(h, {}), h.span.children(group.label)),
      h.ul.class(css.list).children(
        group.items.map((child, childIndex) => h.li.key(String(childIndex)).children(DetailItem(h, child, props))),
      ),
    )),
  )
}

/**
 * Render recorded values with local disclosures, copy controls, and file navigation.
 * @param h - the row's HTML helper.
 * @param model - localized fields or list items; an empty list uses its empty label.
 * @param hasInspect - reserve space for the row's upper-right Inspect button.
 * @param t - conversation dictionary for shared Markdown and code controls.
 * @param onOpenFile - open a recorded file location in the session workspace.
 * @returns the expanded detail body.
 */
export function ToolDetails<Msg>(
  h: Html.H<Msg>,
  model: ToolDetailsModel,
  hasInspect: boolean,
  t: TranslateNS<'conversation'>,
  onOpenFile: DetailContentProps['onOpenFile'],
): Html.Element<Msg, unknown, Html.Events, HTMLDivElement, 'div'> {
  const content = { t, onOpenFile }
  return h.div
    .class(css.root)
    .attr('data-compact', model.compact ? '' : undefined)
    .attr('data-inspect', hasInspect ? '' : undefined)
    .attr('data-caption', model.caption !== undefined ? '' : undefined)
    .children(
      model.caption !== undefined ? h.div.class(css.caption).children(model.caption) : undefined,
      model.items.length === 0
        ? h.p.class(css.empty).children(model.empty)
        : h.ul.class(css.list).children(
          model.items.map((item, index) => h.li.key(String(index)).children(DetailItem(h, item, content))),
        ),
      model.unchanged !== undefined
        ? h.details.class(css.unchanged).children(
          h.summary.children(IconChevronRightOutlineRegular(h, {}), model.unchanged.label),
          h.ul.class(css.list).children(
            model.unchanged.items.map((item, index) => h.li.key(String(index)).children(DetailItem(h, item, content))),
          ),
        )
        : undefined,
    )
}
