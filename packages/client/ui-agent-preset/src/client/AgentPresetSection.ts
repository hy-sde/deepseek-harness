/** Preset selection settings: the roster, its default, mode help, a read-only view of each composition, and the Creator-mode entry. */
import { Component, Mount, UiSchema } from '@effect/ui'
import { Effect, Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import {
  Button, componentProps, IconBrowseOutlineRegular, IconPlusOutlineRegular, Modal, Tag, Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import type { AgentPresetSectionState } from './section-store.ts'
import { isBuiltInPreset, presetDisplayText } from './locales.ts'
import { requiresCodingTools } from './settings-store.ts'
import {
  PresetGuideDialog, presetGuide, trapPresetReaderTab, type PresetGuide,
} from './PresetGuideDialog.ts'
import css from './AgentPresetSection.module.css'

/** Settings actions and their shared controller state. */
export interface AgentPresetSectionInjected {
  sources: {
    agentPresetSection: { getSnapshot(): AgentPresetSectionState; subscribe(listener: () => void): () => void }
    developerTools: { getSnapshot(): boolean; subscribe(listener: () => void): () => void }
  }
  /** Stage the `cordis` preset and start a Creator-mode task; absent without a conversation flow. */
  startCreatorDraft?: () => void
  load: () => Promise<void>
  /** Open one preset's declared composition in the read-only viewer. */
  view: (id: string) => Promise<void>
  /** Close the read-only viewer. */
  closeView: () => void
  makeDefault: (id: string) => Promise<void>
}

/** Props assembled by the settings renderer. */
export type AgentPresetSectionProps = ComposedProps<
  'settings.section', string, never, undefined, AgentPresetSectionInjected, never, 'settings.agentPreset'
>

const SectionState = atomRead('AgentPresetSection.state', (value: AgentPresetSectionState) => value)
const DeveloperTools = atomRead('AgentPresetSection.developerTools', (value: boolean) => value)

const Load = Mount.make('AgentPresetSection.load', {
  args: Schema.Struct({ load: Schema.declare<() => Promise<void>>((value): value is () => Promise<void> => typeof value === 'function') }),
}, (_node, args) => Effect.sync(() => { void args.load() }).pipe(Effect.as(Component.noop)))

/** Return the viewer's leave action when the modal unmounts. */
const CloseViewOnLeave = Mount.make('AgentPresetSection.closeViewOnLeave', {
  args: Schema.Struct({ closeView: Schema.declare<() => void>((value): value is () => void => typeof value === 'function') }),
}, (_node, args) => Effect.gen(function*() {
  yield* Effect.addFinalizer(() => Effect.sync(() => { args.closeView() }))
  yield* Effect.never
  return Component.noop
}))

const SectionMessage = UiSchema.TaggedEnum({
  OpenGuide: { id: Schema.String, page: Schema.Literals(['explanation', 'usage']) },
  CloseGuide: {},
  OpenViewer: { id: Schema.String },
  CloseViewer: {},
  MakeDefault: { id: Schema.String },
  StartCreator: {},
  CloseSettings: {},
})

const SectionModel = Schema.Struct({
  guide: Schema.NullOr(Schema.Struct({ id: Schema.String, page: Schema.Literals(['explanation', 'usage']) })),
})

/** One card's truncated description, disclosed through the shared tooltip. */
function CardDescription<Msg>(h: Html.H<Msg>, { id, text }: { id: string; text: string }) {
  return Tooltip(h, {
    key: `description-${id}`,
    props: { label: text, side: 'bottom', delayMs: 400, maxWidth: 360, onlyWhenClipped: true },
    view: tip => h.span.style({ display: 'contents' }).children(
      tip.trigger(h.span.class(css.cardDesc).attr('title', 'true').children(text)),
      tip.open ? tip.popup(h.span) : null,
    ),
  })
}

/** Render the roster with its default, mode help, composition viewer, and the guidance to Creator mode.
 * @param h - the owning view helper.
 * @param model - the open guide, if any.
 * @returns the preset settings section.
 */
export const AgentPresetSection = Html.component({
  name: 'AgentPresetSection',
  props: componentProps<AgentPresetSectionProps>(),
  model: SectionModel,
  message: SectionMessage,
  reads: {
    state: { owner: SectionState, select: (_model, props) => props.sources.agentPresetSection },
    developerTools: { owner: DeveloperTools, select: (_model, props) => props.sources.developerTools },
  },
}).make({
  init: () => ({ guide: null }),
  update: ($, message) => {
    if (message._tag === 'OpenGuide') return $.evolve({ guide: { id: message.id, page: message.page } })
    if (message._tag === 'CloseGuide') return $.evolve({ guide: null })
    if (message._tag === 'OpenViewer') { void $.props.view(message.id); return $.model }
    if (message._tag === 'CloseViewer') { $.props.closeView(); return $.model }
    if (message._tag === 'MakeDefault') { void $.props.makeDefault(message.id); return $.model }
    if (message._tag === 'StartCreator') {
      $.props.startCreatorDraft?.()
      $.props.close()
      return $.model
    }
    return $.model
  },
  view: (h, model) => {
    const { t } = h.props
    const state = h.reads.state
    const developerTools = h.reads.developerTools
    const viewed = state.view
    const viewedRow = viewed === null ? undefined : state.rows.find(row => row.id === viewed.id)
    let viewedTitle = ''
    if (viewed !== null) viewedTitle = viewedRow === undefined ? viewed.title : presetDisplayText(viewedRow, t).name
    const creator = h.props.startCreatorDraft !== undefined && state.rows.some(row => row.id === 'cordis')
      ? h.props.startCreatorDraft
      : undefined
    const creatorButton = creator === undefined ? null : h.button.attr('type', 'button').class(css.creatorButton)
      .prop('disabled', state.saving).on('click', SectionMessage.StartCreator()).children(
        IconPlusOutlineRegular(h, { props: { size: 14 } }),
        t('creatorDraft'),
      )
    const guideRow = model.guide === null ? undefined : state.rows.find(row => row.id === model.guide?.id)
    let guideContent: PresetGuide | undefined
    if (model.guide !== null && guideRow !== undefined) {
      const guideKind = isBuiltInPreset(guideRow) ? 'system' : 'user'
      guideContent = presetGuide(guideRow.id, guideKind)
    }
    return h.section.class(css.section).onMount(Load({ load: h.props.load })).children(
      h.span.key('close-view-on-leave').style({ display: 'contents' })
        .onMount(CloseViewOnLeave({ closeView: h.props.closeView })),
      h.div.class(css.sectionHeader).children(
        h.h2.class(css.title).children(t('nav')),
        h.p.class(css.intro).children(t('sectionIntro')),
      ),
      state.error !== null && h.p.class(css.error).attr('role', 'alert').children(state.error),
      ([true, false] as const).map((builtIn) => {
        const rows = state.rows.filter(row => isBuiltInPreset(row) === builtIn
          && (developerTools || !requiresCodingTools(row)))
        const entry = builtIn ? null : creatorButton
        if (rows.length === 0 && entry === null) return null
        return h.section.key(String(builtIn)).class(css.group).children(
          h.h3.class(css.groupHead).children(t(builtIn ? 'builtInGroup' : 'customGroup')),
          // The renderer refuses two children of one component that share a
          // path at any depth below this view, so each repeated row child
          // carries the row id in its key.
          rows.length > 0 && h.ul.class(css.cards).children(rows.map((row) => {
            const display = presetDisplayText(row, t)
            const help = presetGuide(row.id, builtIn ? 'system' : 'user')
            let selectionAction: string
            if (row.broken !== undefined) selectionAction = t('brokenBadge')
            else selectionAction = t(row.isDefault ? 'inUse' : 'setDefault')
            return h.li.key(row.id).attr('data-agent-preset-id', row.id)
              .class(css.card, row.broken === undefined ? undefined : css.cardBroken, row.isDefault ? css.cardActive : undefined)
              .children(
                h.button.attr('type', 'button').class(css.cardMain)
                  .attr('aria-pressed', row.isDefault ? 'true' as const : 'false' as const)
                  .prop('disabled', row.isDefault || (row.broken === undefined && state.saving))
                  .attr('aria-disabled', row.broken === undefined ? undefined : 'true' as const)
                  .attr('aria-label', `${selectionAction}: ${display.name}`).attr('title', selectionAction)
                  .on('click', () => row.broken === undefined ? SectionMessage.MakeDefault({ id: row.id }) : undefined)
                  .children(
                    h.span.class(css.cardHead).children(
                      h.span.class(css.cardIdentity).children(
                        h.span.class(css.cardName).attr('title', display.name).children(display.name),
                        row.broken === undefined ? null : h.span.class(css.brokenBadge).children(
                          t('brokenBadge'),
                          h.span.class(css.brokenTip).attr('aria-hidden', 'true').children(row.broken),
                        ),
                        (() => {
                          let groupLabel: string
                          if (row.isDefault) groupLabel = t('inUse')
                          else groupLabel = t(builtIn ? 'builtInGroup' : 'customGroup')
                          return Tag(h, { tone: row.isDefault ? 'solid' : 'outline' }).children(groupLabel)
                        })(),
                      ),
                      h.code.class(css.cardId).attr('title', row.id).children(row.id),
                    ),
                    CardDescription(h, { id: row.id, text: display.description ?? t('noDescription') }),
                    row.broken === undefined ? null : h.span.class(css.cardBrokenReason).attr('role', 'alert').children(row.broken),
                  ),
                h.div.class(css.cardFoot).children(
                  help === undefined ? null : h.div.class(css.cardHelp).children(
                    Button(h, { variant: 'ghost', className: css.helpButton })
                      .attr('aria-label', `${t('modeExplanation')}: ${display.name}`)
                      .on('click', SectionMessage.OpenGuide({ id: row.id, page: 'explanation' }))
                      .children(t('modeExplanation')),
                    Button(h, { variant: 'ghost', className: css.helpButton })
                      .attr('aria-label', `${t('howToUse')}: ${display.name}`)
                      .on('click', SectionMessage.OpenGuide({ id: row.id, page: 'usage' }))
                      .children(t('howToUse')),
                  ),
                  h.button.attr('type', 'button').class(css.iconButton).attr('data-tip', t('view'))
                    .attr('aria-label', `${t('view')}: ${display.name}`)
                    .on('click', SectionMessage.OpenViewer({ id: row.id }))
                    .children(IconBrowseOutlineRegular(h, { key: `viewer-${row.id}` })),
                ),
              )
          })),
          entry,
        )
      }),
      model.guide !== null && guideContent !== undefined && PresetGuideDialog(h, {
        key: `${model.guide.id}:${model.guide.page}`,
        props: { guide: guideContent, initialPage: model.guide.page, t },
        onEmit: { Close: () => SectionMessage.CloseGuide() },
      }),
      Modal(h, {
        props: {
          open: viewed !== null,
          title: viewed === null ? '' : `${t('view')} · ${viewedTitle}`,
          closeLabel: t('close'),
          className: css.dialog ?? '',
          onKeyDownCapture: (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              event.stopPropagation()
              h.props.closeView()
            } else trapPresetReaderTab(event)
          },
        },
        onEmit: { RequestedClose: () => SectionMessage.CloseViewer() },
        slots: {
          body: viewed === null ? null : h.pre.class(css.viewerCode).children(viewed.content),
          footer: Button(h, { variant: 'outline' }).attr('data-modal-autofocus', '')
            .on('click', SectionMessage.CloseViewer()).children(t('close')),
        },
      }),
    )
  },
})
