/** One localized tool summary and its expandable result card. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import type { View } from '@effect/ui'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import {
  CodeBlock, DiffBlock, DisclosureRow, IconInspectOutlineRegular, ReadBlock, SearchBlock,
  TerminalBlock, TextShimmer, WebBlock, diffTotals,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ContextMenuPart } from '@deepseek-ai/dsh-client-ui-context-menu/client'
import type { PropsRenderSlots, TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'
import type { OpenFileOptions } from '@deepseek-ai/dsh-client-ui-chat/client'
import type { MessageImageLoader } from '@deepseek-ai/dsh-client-ui-conversation/client'
import { CHAT_DIFF_MAX_LINES, type DiffCardModel } from '../models/diff-card-model.ts'
import { CHAT_READ_MAX_LINES, type ReadCardModel } from '../models/read-card-model.ts'
import type { ImageCardModel } from '../models/image-card-model.ts'
import { CHAT_SEARCH_MAX_LINES, type SearchCardModel } from '../models/search-card-model.ts'
import {
  localizeTerminalCardModel, terminalBlockLabels, terminalExitLabel, type TerminalCardModel,
} from '../models/terminal-card-model.ts'
import {
  codeToolbarLabels, diffBlockLabels, readBlockLabels, searchBlockLabels, webBlockLabels,
} from '../models/primitive-labels.ts'
import type { AskQuestionCardModel } from '../models/ask-question-card-model.ts'
import {
  FILE_TARGET_MOVE, FILE_TARGET_SEPARATOR, formatToolBody, type ToolRowFileTarget, type ToolRowState, type ToolRowVariant,
} from '../models/tool-call-model.ts'
import type { WebCardModelProps } from '../models/web-card-model.ts'
import { AskQuestionCard } from './AskQuestionCard.ts'
import { ToolDetails, type ToolDetailsModel } from './ToolDetails.ts'
import { ExitCodeBadge } from './ExitCodeBadge.ts'
import css from './ToolRow.module.css'

export interface ToolRowProps {
  t: TranslateNS<'conversation'>
  variant: ToolRowVariant
  toolName?: string | undefined
  /** Decorative element built by the caller; opaque because it may carry the caller's message type. */
  icon: unknown
  title: string
  summary: string
  summarySuffix?: string | null | undefined
  bodyRaw?: string | null | undefined
  output?: string | null | undefined
  askQuestion?: AskQuestionCardModel | null | undefined
  errorSummary?: string | null | undefined
  terminal?: TerminalCardModel | null | undefined
  diff?: DiffCardModel | null | undefined
  read?: ReadCardModel | null | undefined
  image?: ImageCardModel | null | undefined
  renderSlot?: PropsRenderSlots<'tool.call.images'>['renderSlot'] | undefined
  loadImage?: MessageImageLoader | undefined
  search?: SearchCardModel | null | undefined
  web?: WebCardModelProps | null | undefined
  details?: ToolDetailsModel | null | undefined
  state: ToolRowState
  filePath?: string | undefined
  filePathLine?: number | undefined
  onOpenFile?: ((path: string, options?: OpenFileOptions) => void) | undefined
  /** Gesture decorator for the recorded file summary. */
  fileContextMenuPart?: ContextMenuPart | undefined
  fileTargets?: readonly ToolRowFileTarget[] | undefined
  fileTargetContextMenuPart?: ((path: string) => ContextMenuPart) | undefined
  /** Gesture decorator for the summary URL. */
  urlContextMenuPart?: ContextMenuPart | undefined
  href?: string | undefined
  inspect?: (() => void) | undefined
}

/** Visually hidden run-state label for color-only running and settlement cues. */
function stateStatus(state: ToolRowState, t: TranslateNS<'conversation'>): string | null {
  switch (state) {
    case 'preparing': return t('row.preparing')
    case 'running': return t('row.running')
    case 'error': return t('row.failed')
    case 'stopped': return t('row.stopped')
    default: return null
  }
}

/**
 * Render one localized tool summary and lazily mounted result card.
 * @returns the tool disclosure.
 */
export const ToolRow = Html.component({
  name: 'ToolRow',
  props: componentProps<ToolRowProps>(),
  model: Schema.Struct({ expanded: Schema.optional(Schema.Boolean) }),
  message: Schema.Struct({ _tag: Schema.Literal('Toggle') }),
}).make({
  init: () => ({}),
  update: $ => $.evolve({ expanded: current => current !== true }),
  view: (h, model) => {
    const props = h.props
    const { t, variant, toolName, icon, title, summary, state } = props
    const expanded = model.expanded === true
    const terminalLabels = terminalBlockLabels(t)
    const diffLabels = diffBlockLabels(t)
    const readLabels = readBlockLabels(t)
    const searchLabels = searchBlockLabels(t)
    const webLabels = webBlockLabels(t)
    const terminalBody = props.terminal === undefined || props.terminal === null
      ? null
      : localizeTerminalCardModel(props.terminal, t)
    const diffBody = props.diff ?? null
    const readBody = props.read ?? null
    const imageBody = props.image !== undefined && props.image !== null && props.renderSlot !== undefined && props.loadImage !== undefined
      ? props.image
      : null
    const searchBody = props.search ?? null
    const webBody = props.web ?? null
    const askQuestionBody = props.askQuestion ?? null
    const detailsBody = props.details ?? null
    const inputRaw = props.bodyRaw ?? null
    const outputText = props.output ?? null
    const card = askQuestionBody ?? terminalBody ?? diffBody ?? readBody ?? imageBody ?? searchBody ?? webBody ?? detailsBody
    const expandable = state !== 'preparing' && (inputRaw !== null || outputText !== null || card !== null)
    const open = expanded && expandable
    const bodyText = open && card === null && inputRaw !== null ? formatToolBody(variant, inputRaw) : null
    const status = stateStatus(state, t)
    const running = state === 'running' || state === 'preparing'
    const normalSummary = terminalBody?.description ?? (open ? detailsBody?.expandedSummary ?? summary : summary)
    const exitLabel = terminalExitLabel(props.terminal ?? null, t)
    const failureLine = state === 'error' && exitLabel === null ? props.errorSummary ?? normalSummary : null
    const summaryText = failureLine ?? normalSummary
    const diffStat = diffBody === null ? null : diffTotals(diffBody.card.diffs)
    const settledWithCue = state === 'error' || state === 'stopped'
    const suffix = settledWithCue ? null : props.summarySuffix ?? null
    const totals = settledWithCue ? null : diffStat
    const filePath = props.filePath
    const onOpenFile = props.onOpenFile
    const openFile = filePath !== undefined && onOpenFile !== undefined && !settledWithCue
      ? (): void => {
        if (props.filePathLine === undefined) onOpenFile(filePath)
        else onOpenFile(filePath, { line: props.filePathLine })
      }
      : undefined
    const linkHref = settledWithCue ? undefined : props.href
    const openTarget = state === 'ok' && props.fileTargets?.some(target => target.filePath !== undefined) === true
      ? onOpenFile : undefined
    const summaryLinkKeyDown = (_event: { key: string }): void => {
      // The row's own key handler owns expansion; link activation stays native.
    }
    const cardBody = variant === 'code' ? null : bodyText
    const collapsedContent = summaryText === ''
      ? undefined
      : [
        h.span.class(css.sep).attr('data-shimmer-decoration', '').attr('aria-hidden', 'true'),
        exitLabel === null && props.fileTargets !== undefined && openTarget !== undefined
          ? h.span.class(css.fileLinks).children(
            props.fileTargets.flatMap((target, index) => [
              index > 0 ? FILE_TARGET_SEPARATOR : undefined,
              target.from !== undefined ? `${target.from}${FILE_TARGET_MOVE}` : undefined,
              target.filePath === undefined
                ? h.span.children(target.label)
                : (() => {
                  const part = props.fileTargetContextMenuPart?.(target.filePath)
                  const button = h.button
                    .class(css.fileTargetLink)
                    .attr('type', 'button')
                    .on('click', () => { openTarget(target.filePath as string) })
                    .on('keydown', () => {})
                    .children(target.label)
                  return part === undefined ? button : part(button)
                })(),
            ]),
          )
          : exitLabel === null && openFile !== undefined
            ? (() => {
              const button = h.button
                .class(css.fileLink)
                .attr('type', 'button')
                .on('click', () => { openFile() })
                .on('keydown', (event) => { summaryLinkKeyDown(event); return undefined })
                .children(TextShimmer(h, { active: running, text: summaryText }))
              const part = props.fileContextMenuPart
              return part === undefined ? button : part(button)
            })()
            : exitLabel === null && linkHref !== undefined
              ? (() => {
                const link = h.a
                  .class(css.fileLink)
                  .attr('href', linkHref)
                  .attr('target', '_blank')
                  .attr('rel', 'noopener noreferrer')
                  .on('click', () => {})
                  .on('keydown', (event) => { summaryLinkKeyDown(event); return undefined })
                  .children(TextShimmer(h, { active: running, text: summaryText }))
                const part = props.urlContextMenuPart
                return part === undefined ? link : part(link)
              })()
              : h.span
                .class(css.summary, exitLabel === null && state === 'error' && css.errorSummary, exitLabel === null && state === 'stopped' && css.stoppedSummary)
                .children(TextShimmer(h, { active: running, text: summaryText })),
        exitLabel !== null ? ExitCodeBadge(h, { props: { label: exitLabel } }) : undefined,
        suffix !== null ? TextShimmer(h, { active: running, className: css.summarySuffix, text: suffix }) : undefined,
        totals !== null
          ? TextShimmer(h, { active: running, className: [css.summarySuffix, css.diffStat].join(' ') }, [
            h.span.class(css.diffAdded).children(`+${String(totals.added)}`),
            ' ',
            h.span.class(css.diffRemoved).children(`-${String(totals.removed)}`),
          ])
          : undefined,
      ]
    const expandedContent = open
      ? h.div.class(css.bodyWrap, detailsBody !== null && css.detailsBodyWrap).children(
        askQuestionBody !== null
          ? AskQuestionCard(h, askQuestionBody)
          : terminalBody !== null
            ? TerminalBlock(h, {
              props: {
                ...terminalBody.card,
                maxLines: Number.POSITIVE_INFINITY,
                labels: terminalLabels,
                className: css.terminalBody,
              },
            })
            : diffBody !== null
              ? [
                DiffBlock(h, { props: { ...diffBody.card, labels: diffLabels, maxLines: CHAT_DIFF_MAX_LINES, className: css.diffBody } }),
                state === 'error' && outputText !== null
                  ? h.div.class(css.ioCard).children(
                    h.div.class(css.ioSection).children(
                      h.span.class(css.ioLabel).children(t('row.output')),
                      h.span.class(css.ioText).attr('data-error', '').children(outputText),
                    ),
                  )
                  : undefined,
              ]
              : readBody !== null
                ? ReadBlock(h, { props: { ...readBody, labels: readLabels, maxLines: CHAT_READ_MAX_LINES, className: css.readBody } })
                : imageBody !== null
                  ? h.div.class(css.imageBody).children(
                    props.renderSlot === undefined || props.loadImage === undefined
                      ? undefined
                      : props.renderSlot(h, 'tool.call.images', {
                        images: imageBody.images,
                        loadImage: props.loadImage,
                        align: 'start',
                      }),
                    h.div.class(css.imageMeta).children(
                      h.div.children(imageBody.path),
                      imageBody.images.map(({ attachment }, index) => h.div.key(String(index)).children(
                        attachment.originalDimensions === undefined
                          ? t('row.imageSize', {
                            width: attachment.width, height: attachment.height, bytes: attachment.bytes,
                          })
                          : t('row.imageSizeDownscaled', {
                            width: attachment.width,
                            height: attachment.height,
                            originalWidth: attachment.originalDimensions.width,
                            originalHeight: attachment.originalDimensions.height,
                            bytes: attachment.bytes,
                          }),
                      )),
                    ),
                    imageBody.extraText !== null ? h.div.class(css.imageExtra).children(imageBody.extraText) : undefined,
                  )
                  : searchBody !== null
                    ? [
                      SearchBlock(h, {
                        props: { ...searchBody.card, labels: searchLabels, maxLines: CHAT_SEARCH_MAX_LINES, className: css.searchBody },
                      }),
                      searchBody.recovery !== undefined
                        ? h.div.class(css.searchRecovery).children(searchBody.recovery)
                        : undefined,
                    ]
                    : webBody !== null
                      ? WebBlock(h, { props: { ...webBody, labels: webLabels, className: css.webBody } })
                      : detailsBody !== null
                        ? ToolDetails(h, detailsBody, props.inspect !== undefined, t, props.onOpenFile)
                        : [
                          variant === 'code' && bodyText !== null
                            ? h.div.class(css.bodyScroll).children(
                              CodeBlock(h, {
                                props: {
                                  code: bodyText,
                                  lang: 'typescript',
                                  copyLabel: t('copy'),
                                  copiedLabel: t('copied'),
                                  toolbarLabels: codeToolbarLabels(t),
                                  className: css.codeBody,
                                },
                              }),
                            )
                            : undefined,
                          cardBody !== null || outputText !== null
                            ? h.div.class(css.ioCard).children(
                              cardBody !== null
                                ? h.div.class(css.ioSection).children(
                                  h.span.class(css.ioLabel).children(t('row.input')),
                                  h.span.class(css.ioText).children(cardBody),
                                )
                                : undefined,
                              cardBody !== null && outputText !== null
                                ? h.span.class(css.ioDivider).attr('aria-hidden', 'true')
                                : undefined,
                              outputText !== null
                                ? h.div.class(css.ioSection).children(
                                  h.span.class(css.ioLabel).children(t('row.output')),
                                  h.span.class(css.ioText).attr('data-error', state === 'error' ? '' : undefined).children(outputText),
                                )
                                : undefined,
                            )
                            : undefined,
                        ],
        props.inspect !== undefined
          ? h.button
            .class(css.inspectButton)
            .attr('type', 'button')
            .on('click', () => { props.inspect?.(); return undefined })
            .children(IconInspectOutlineRegular(h, {}), t('row.inspect'))
          : undefined,
      )
      : undefined
    return h.div.class(css.root).attr('data-variant', variant).attr('data-tool', toolName).attr('data-state', state).children(
      status !== null ? h.span.class(css.visuallyHidden).children(status) : undefined,
      DisclosureRow(
        h,
        {
          rowClassName: css.row,
          leadingClassName: css.leading,
          titleClassName: css.title,
          icon: icon as View.Content<{ readonly _tag: 'Toggle' }, unknown>,
          title,
          running,
          open,
          expandable,
          expandOnRowClick: true,
          keepContentWhenOpen: true,
          onToggle: () => ({ _tag: 'Toggle' }) as const,
          collapsedContent,
        },
        expandedContent,
      ),
    )
  },
})
