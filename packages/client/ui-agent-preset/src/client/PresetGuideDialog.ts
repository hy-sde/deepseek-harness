/** Read-only help stays local to Settings and never changes the selected preset. */
import { Schema } from 'effect'
import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import {
  Button, IconCloseOutlineRegular, IconListPenOutlineRegular, MarkdownText, Modal, SegmentedTabs, Tag,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'
import type { AgentPresetSettingsKey } from './locales.ts'
import css from './PresetGuideDialog.module.css'

/** The two pages of read-only help for one shipped preset. */
export type PresetGuidePage = 'explanation' | 'usage'

/** Locale references for one known, shipped preset. */
export interface PresetGuide {
  name: AgentPresetSettingsKey
  intro: AgentPresetSettingsKey
  explanation: AgentPresetSettingsKey
  usage: AgentPresetSettingsKey
}

const guides = new Map<string, PresetGuide>([
  ['standard', { name: 'presetStandardName', intro: 'guideStandardIntro', explanation: 'guideStandardExplanation', usage: 'guideStandardUsage' }],
  ['ptc', { name: 'presetPtcName', intro: 'guidePtcIntro', explanation: 'guidePtcExplanation', usage: 'guidePtcUsage' }],
  ['minimal', { name: 'presetMinimalName', intro: 'guideMinimalIntro', explanation: 'guideMinimalExplanation', usage: 'guideMinimalUsage' }],
  ['cordis', { name: 'presetCordisName', intro: 'guideCordisIntro', explanation: 'guideCordisExplanation', usage: 'guideCordisUsage' }],
])

/**
 * Look up help only for known, shipped presets.
 * @param id - preset identifier from the roster.
 * @param trust - roster source; custom presets own their capability claims.
 * @returns the shipped guide, or undefined for unknown and custom presets.
 */
export function presetGuide(id: string, trust: string): PresetGuide | undefined {
  return trust === 'system' ? guides.get(id) : undefined
}

/** Keep keyboard focus inside a preset reader while Tab moves through its controls.
 * @param event Keyboard event from the active reader.
 */
export function trapPresetReaderTab(event: KeyboardEvent): void {
  if (event.key !== 'Tab') return
  const root = event.currentTarget
  if (!(root instanceof Element)) return
  const targets = Array.from(root.querySelectorAll<HTMLElement>(
    'button:not([disabled]):not([tabindex="-1"]), [tabindex="0"]',
  )).filter(element => !element.closest('[hidden]'))
  const first = targets[0]
  const last = targets[targets.length - 1]
  if (event.shiftKey && root.ownerDocument.activeElement === first) {
    event.preventDefault()
    last?.focus()
  } else if (!event.shiftKey && root.ownerDocument.activeElement === last) {
    event.preventDefault()
    first?.focus()
  }
}

/** Curated usage dictionaries contain only level-three example sections. */
function GuideUsage<Msg>(h: Html.H<Msg>, { text, t }: {
  text: string
  t: TranslateNS<'settings.agentPreset'>
}) {
  const labels = {
    code: {
      copyLabel: t('guideCopy'), copiedLabel: t('guideCopied'),
      toolbarLabels: { codeLabel: t('codeBlock.title'), wrapLabel: t('codeBlock.wrap'), unwrapLabel: t('codeBlock.unwrap') },
    },
    footnotes: t('guideFootnotes'),
  }
  return text.split(/(?=^### )/m).map((section, index) => {
    const headingEnd = section.indexOf('\n')
    const title = section.slice(4, headingEnd)
    return h.section.key(title).class(css.guideExample).children(
      h.div.class(css.guideExampleHeader).children(
        h.h3.children(title),
        Tag(h, { tone: 'neutral', className: css.guideExampleTag }).children(
          IconListPenOutlineRegular(h, { key: `example:${String(index)}`, props: { size: 12 } }),
          t('guideExampleTask'),
        ),
      ),
      MarkdownText(h, { key: `body:${String(index)}`, props: { text: section.slice(headingEnd + 1), labels } }),
    )
  })
}

/** Dialog model: the selected guide page. */
const GuideModel = Schema.Struct({ page: Schema.Literals(['explanation', 'usage']) })

/**
 * Open read-only help without changing the selected preset.
 * @param h - the owning view helper.
 * @param model - the selected page.
 * @returns the modal reader with independent scroll positions for each page.
 */
export const PresetGuideDialog = Html.component({
  name: 'PresetGuideDialog',
  props: componentProps<{
    guide: PresetGuide
    initialPage: PresetGuidePage
    t: TranslateNS<'settings.agentPreset'>
  }>(),
  model: GuideModel,
  message: UiSchema.TaggedEnum({ Select: { page: Schema.Literals(['explanation', 'usage']) }, Close: {} }),
  events: UiSchema.TaggedEnum({ Close: {} }),
}).make({
  init: $ => ({ page: $.props.initialPage }),
  update: ($, message) => message._tag === 'Select'
    ? { page: message.page }
    : $.emit({ _tag: 'Close' as const }),
  view: (h, model) => {
    const { guide, t } = h.props
    const guideId = h.id('guide')
    const labels = {
      code: {
        copyLabel: t('guideCopy'), copiedLabel: t('guideCopied'),
        toolbarLabels: { codeLabel: t('codeBlock.title'), wrapLabel: t('codeBlock.wrap'), unwrapLabel: t('codeBlock.unwrap') },
      },
      footnotes: t('guideFootnotes'),
    }
    const panels = (['explanation', 'usage'] as const).map(section =>
      h.div.key(section).attr('id', `${guideId}-${section}-panel`).attr('role', 'tabpanel')
        .attr('aria-labelledby', `${guideId}-${section}-tab`).class(css.guidePanel)
        .attr('data-guide-page', section).attr('hidden', model.page !== section ? '' : undefined)
        .attr('tabindex', '0').children(
          section === 'usage'
            ? GuideUsage(h, { text: t(guide.usage), t })
            : MarkdownText(h, { key: `${section}:body`, props: { text: t(guide.explanation), labels } }),
        ))
    const body = h.div.class(css.guideLayout).attr('role', 'presentation').children(
      h.div.class(css.guideHeader).children(
        h.div.class(css.guideTitleRow).children(
          h.h2.class(css.guideTitle).children(t(guide.name)),
          Button(h, { variant: 'ghost', className: css.guideClose }).attr('aria-label', t('close'))
            .on('click', { _tag: 'Close' as const }).children(IconCloseOutlineRegular(h, { props: { size: 18 } })),
        ),
        h.p.class(css.guideIntro).children(t(guide.intro)),
      ),
      SegmentedTabs(h, {
        props: {
          className: css.guideTabs,
          label: t('guideSections'),
          value: model.page,
          items: [
            { value: 'explanation', label: t('modeExplanation'), id: `${guideId}-explanation-tab`, panelId: `${guideId}-explanation-panel` },
            { value: 'usage', label: t('howToUse'), id: `${guideId}-usage-tab`, panelId: `${guideId}-usage-panel` },
          ],
        },
        onEmit: ({ value }) => ({ _tag: 'Select', page: value as PresetGuidePage }),
      }),
      panels,
    )
    return Modal(h, {
      props: {
        open: true,
        title: t(guide.name),
        headless: true,
        className: css.guideDialog ?? '',
        onKeyDownCapture: (event: KeyboardEvent) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            return
          }
          trapPresetReaderTab(event)
        },
      },
      onEmit: { RequestedClose: () => ({ _tag: 'Close' as const }) },
      slots: { body },
    } as never)
  },
})
