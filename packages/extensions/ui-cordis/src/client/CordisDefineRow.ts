/** Read-only `cordis_define` card with Host and Client source tabs. */
import { UiSchema } from '@effect/ui'
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import {
  CodeBlock, componentProps, DisclosureRow, IconCodeOutlineRegular, IconInspectOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import { cordisDefineCard, type CordisToolState } from './card-model.ts'
import type { CordisCardFace } from './slots.ts'
import type { CordisInventorySnapshot } from './inventory.ts'
import type { DynamicCordisLivePackage } from '@deepseek-ai/dsh-cordis-client-runner/client'
import { cordisVisibleStatus, type CordisVisibleStatus } from './status.ts'
import type { CordisKey } from './locales.ts'
import css from './CordisDefineRow.module.css'
import { CordisPreparingRow } from './CordisPreparingRow.ts'

/** Full card props composed by the keyed Tool slot. */
export type CordisDefineRowProps =
  ComposedProps<'tool.call.toolview', 'cordis_define', never, undefined, CordisCardFace, never, 'cordis'>

type CardReading = CordisVisibleStatus | 'removed'
type SourceTab = 'client' | 'host'

const READING_LABELS = {
  idle: 'status.idle',
  'client-pending': 'status.clientPending',
  running: 'status.running',
  removed: 'status.removed',
} as const satisfies Record<CardReading, CordisKey>

const Message = UiSchema.TaggedEnum({
  Toggle: {},
  SelectSource: { source: Schema.Literals(['client', 'host']) },
})

const InventoryRead = atomRead('ui-cordis/define-inventory', (inventory: CordisInventorySnapshot) => inventory)
const LoadedRead = atomRead('ui-cordis/define-loaded', (loaded: readonly DynamicCordisLivePackage[]) => loaded)

function stateStatus(state: CordisToolState): CordisKey | null {
  switch (state) {
    case 'running': return 'a11y.defining'
    case 'error': return 'a11y.failed'
    case 'stopped': return 'a11y.stopped'
    default: return null
  }
}

/**
 * Render one immutable Package definition with its source tabs and output.
 * Expansion and the selected source tab are component-local state, so a replay
 * of the same call renders identically until the user interacts.
 */
export const CordisDefineRow = Html.component({
  name: 'CordisDefineRow',
  props: componentProps<CordisDefineRowProps>(),
  model: Schema.Struct({
    expanded: Schema.Boolean,
    source: Schema.Literals(['client', 'host']),
  }),
  message: Message,
  reads: {
    inventory: { owner: InventoryRead, select: (_model, props) => props.sources.inventory },
    loaded: { owner: LoadedRead, select: (_model, props) => props.sources.loaded },
  },
}).make({
  init: $ => ({
    expanded: false,
    source: cordisDefineCard($.props.block).clientCode === null ? 'host' as const : 'client' as const,
  }),
  update: ($, message) => message._tag === 'Toggle'
    ? $.evolve({ expanded: !$.model.expanded })
    : $.evolve({ source: message.source }),
  view: (h, model) => {
    const { phase, block, callId, inspect, toolName, t } = h.props
    if (phase === 'preparing') {
      return CordisPreparingRow(h, {
        toolName,
        t,
        icon: target => IconCodeOutlineRegular(target, { props: { size: 14 } }),
        title: t('row.defineTitle'),
        className: css.card,
        rowClassName: css.row,
        titleClassName: css.title,
      })
    }
    const card = cordisDefineCard(block)
    const inventory = h.reads.inventory
    const loaded = h.reads.loaded
    const row = card.pluginId === null
      ? undefined
      : inventory.rows.find(candidate => candidate.pluginId === card.pluginId)
    let reading: CardReading
    if (card.pluginId !== null && inventory.removed.has(card.pluginId)) reading = 'removed'
    else if (row !== undefined && card.packageId !== null) reading = cordisVisibleStatus(row, card.packageId, loaded)
    else reading = 'idle'
    const name = card.name ?? callId
    const expandable = card.hostCode !== null || card.clientCode !== null || card.output !== null
    const open = model.expanded && expandable
    const a11yState = stateStatus(card.state)
    const hasSource = card.clientCode !== null || card.hostCode !== null
    let activeSource: SourceTab
    if (model.source === 'client' && card.clientCode !== null) activeSource = 'client'
    else if (model.source === 'host' && card.hostCode !== null) activeSource = 'host'
    else if (card.clientCode !== null) activeSource = 'client'
    else activeSource = 'host'
    const activeCode = activeSource === 'client' ? card.clientCode : card.hostCode
    const outputErrorAttr = card.state === 'error' ? '' : undefined
    const sourcePanelId = h.id('source')
    return h.div.class(css.card)
      .attr('data-tool', 'cordis_define')
      .attr('data-state', card.state)
      .attr('data-terminal', reading === 'removed' ? '' : undefined)
      .attr('data-cordis-plugin-id', card.pluginId ?? undefined)
      .attr('data-cordis-package-id', card.packageId ?? undefined)
      .attr('data-cordis-status', reading)
      .children(
        a11yState !== null ? h.span.class(css.visuallyHidden).children(t(a11yState)) : null,
        DisclosureRow(h, {
          rowClassName: css.row,
          titleClassName: css.title,
          chevronClassName: css.chevron,
          icon: target => IconCodeOutlineRegular(target, { props: { size: 14 } }),
          title: t('row.defineTitle'),
          open,
          expandable,
          expandOnRowClick: true,
          keepContentWhenOpen: true,
          onToggle: () => Message.Toggle(),
          collapsedContent: [
            h.span.class(css.separator).attr('aria-hidden', 'true'),
            h.span.class(card.errorSummary === null ? css.name : css.errorSummary)
              .children(card.errorSummary ?? name),
            card.errorSummary === null
              ? h.span.class(css.purpose).children(card.purpose ?? t('purpose.missing'))
              : null,
            card.pluginId !== null
              ? h.span.class(css.readout).children(
                h.span.class(css.statusLabel).children(t(READING_LABELS[reading])),
              )
              : null,
          ],
        },
        h.div.class(css.bodyWrap).children(
          hasSource && activeCode !== null
            ? h.section.class(css.sourceCard).children(
              h.div.class(css.sourceTabs).attr('role', 'tablist').attr('aria-label', t('body.source')).children(
                (['client', 'host'] as const).map((source) => {
                  const available = source === 'client' ? card.clientCode !== null : card.hostCode !== null
                  return h.button
                    .key(source)
                    .attr('id', `${sourcePanelId}-${source}`)
                    .attr('type', 'button')
                    .attr('role', 'tab')
                    .attr('aria-controls', sourcePanelId)
                    .attr('aria-selected', activeSource === source ? 'true' : 'false')
                    .class(activeSource === source ? `${css.sourceTab} ${css.sourceTabActive}` : css.sourceTab)
                    .prop('disabled', !available)
                    .on('click', () => Message.SelectSource({ source }))
                    .children(t(source === 'client' ? 'body.clientCode' : 'body.hostCode'))
                }),
              ),
              h.div
                .attr('id', sourcePanelId)
                .class(css.sourcePanel)
                .attr('role', 'tabpanel')
                .attr('aria-labelledby', `${sourcePanelId}-${activeSource}`)
                .children(CodeBlock(h, {
                  props: {
                    toolbarLabels: {
                      codeLabel: t('codeBlock.title'),
                      wrapLabel: t('codeBlock.wrap'),
                      unwrapLabel: t('codeBlock.unwrap'),
                    },
                    code: activeCode,
                    lang: 'javascript',
                    copyLabel: t('body.copy'),
                    copiedLabel: t('body.copied'),
                    className: css.sourceCode,
                  },
                })),
            )
            : null,
          card.output !== null
            ? h.section.class(css.codeSection).children(
              h.div.class(css.sectionLabel).children(t('body.output')),
              h.pre.class(css.output).attr('data-error', outputErrorAttr)
                .children(card.output),
            )
            : null,
          card.pluginId !== null ? h.div.class(css.panelHint).children(t('panel.hint')) : null,
          inspect === undefined
            ? null
            : h.button.attr('type', 'button').class(css.inspectButton)
              .on('click', () => { inspect() })
              .children(IconInspectOutlineRegular(h, {}), t('action.inspect')),
        )),
      )
  },
})
