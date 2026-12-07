/** Plugin settings page for Timeline. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import {
  Button, IconPlusOutlineRegular, IconQuestionOutlineRegular, IconTrashOutlineRegular, Switch, Tooltip, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { HostObservable, InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { ConfigFormSnapshot } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { Config } from '../config.ts'
import defaults from '../defaults.ts'
import type { createSettingsStore, SettingsState } from './store.ts'
import { formatPeriod, reportPeriods, validReportPeriods } from '../periods.ts'
import {
  HISTORY_MS, languages, languageText, outputLanguages, MINUTE_MS, PROMPT_LIMIT, progressPrecisions,
} from '../policy.ts'

/** One editable settings draft. */
export type EditableSettings = Pick<
  Config,
  | 'language' | 'progressDecimals' | 'segmentedProgress' | 'allowTodo' | 'autoOpenSidebar'
  | 'reminderIterations' | 'reportsEnabled' | 'taskPrompt' | 'summaryPrompt' | 'levelPrompts'
> & { periods: number[] }

/** Source bindings and the accepted-value writer. */
export interface SettingsInjected {
  sources: {
    locale: HostObservable<{ active: string }>
    settings: HostObservable<ConfigFormSnapshot<Config>>
  }
  save: (value: EditableSettings, revision: number | undefined) => Promise<boolean>
}

/** Full props of the settings page. */
export type SettingsProps = PropsRuntime<'plugins.bundle.config'>
  & PropsLocale<'timeline'>
  & import('@deepseek-ai/dsh-client-store').PropsStore<ReturnType<typeof createSettingsStore>>
  & InjectFace<SettingsInjected>

const LocaleRead = atomRead('TimelineSettings.locale', (value: { active: string }) => value)
const SettingsRead = atomRead('TimelineSettings.settings', (value: ConfigFormSnapshot<Config>) => value)
const StoreRead = atomRead('TimelineSettings.store', (value: SettingsState) => value)

/** Materialize previous per-rollup overrides before saving level-specific instructions. */
export function editableSettings(value: Config): EditableSettings {
  const periods = reportPeriods(value)
  return {
    language: value.language,
    progressDecimals: value.progressDecimals,
    segmentedProgress: value.segmentedProgress,
    allowTodo: value.allowTodo,
    autoOpenSidebar: value.autoOpenSidebar,
    reminderIterations: value.reminderIterations,
    reportsEnabled: value.reportsEnabled,
    taskPrompt: value.taskPrompt,
    summaryPrompt: value.summaryPrompt,
    periods,
    levelPrompts: periods.map((_, index) => value.levelPrompts[index] ?? ''),
  }
}

function OptionHelp<Msg>(h: Html.H<Msg>, text: string) {
  return Tooltip(h, {
    props: { label: text, side: 'top', maxWidth: 280, portal: true, openOnClick: true },
    view: tip => h.span.style({ display: 'contents' }).children(
      tip.trigger(h.button.attr('type', 'button').class('timeline-option-help').attr('aria-label', text)
        .children(IconQuestionOutlineRegular(h, { props: { size: 14 } }))),
      tip.open ? tip.popup(h.span) : null,
    ),
  })
}

function PromptCount<Msg>(h: Html.H<Msg>, length: number, locale: string) {
  return h.div.class('timeline-prompt-foot timeline-muted').children(
    `${length.toLocaleString(locale)} / ${PROMPT_LIMIT.toLocaleString(locale)}`,
  )
}

/** Edit Timeline settings from its plugin detail page. */
export const Settings = Html.component({
  name: 'TimelineSettings',
  props: componentProps<SettingsProps>(),
  model: componentProps<{ handles: { saving: boolean } }>(),
  message: Schema.Never,
  reads: {
    locale: { owner: LocaleRead, select: (_model, props) => props.sources.locale },
    settings: { owner: SettingsRead, select: (_model, props) => props.sources.settings },
    store: { owner: StoreRead, select: (_model, props) => props.store },
  },
}).make({
  init: () => ({ handles: { saving: false } }),
  update: $ => $.model,
  view: (h, model) => {
    const { t, actions } = h.props
    const locale = h.reads.locale.active
    const source = h.reads.settings
    const state = h.reads.store
    const value = state.draft ?? (source.value === undefined ? undefined : editableSettings(source.value))
    const periods = value?.periods ?? []
    const lastPeriod = periods.at(-1) ?? 0
    const level = Math.min(state.level, periods.length - 1)
    const selectedPeriod = periods[level]
    const summaryPrompt = (level < 0 ? value?.summaryPrompt : value?.levelPrompts[level]) ?? ''
    const field = h.id('settings')
    const unitAt = (index: number, period: number): 'minute' | 'hour' =>
      state.units[index] ?? (period >= 3600000 && period % 3600000 === 0 ? 'hour' : 'minute')
    const edit = (current: EditableSettings, patch: Partial<EditableSettings>) => {
      actions.update({
        draft: { ...current, ...patch },
        revision: state.draft === null ? source.revision : state.revision,
        messageKey: null,
      })
    }
    const invalidReminder = value !== undefined
      && (!Number.isSafeInteger(value.reminderIterations) || value.reminderIterations < 1)
    const invalid = value !== undefined && (invalidReminder
      || !languages.includes(value.language)
      || !progressPrecisions.includes(value.progressDecimals)
      || !validReportPeriods(periods)
      || value.taskPrompt.length > PROMPT_LIMIT
      || !value.summaryPrompt.trim()
      || value.summaryPrompt.length > PROMPT_LIMIT
      || value.levelPrompts.some(prompt => prompt.length > PROMPT_LIMIT))
    const saveDraft = (draft: EditableSettings) => {
      if (!model.handles.saving) {
        model.handles.saving = true
        actions.update({ saving: true, messageKey: null })
        void h.props.save(draft, state.revision).then((accepted) => {
          actions.update(accepted ? { draft: null, messageKey: 'saved' } : { messageKey: 'saveFailed' })
        }, () => {
          actions.update({ messageKey: 'saveFailed' })
        }).finally(() => {
          model.handles.saving = false
          actions.update({ saving: false })
        })
      }
    }
    const switchControl = (checked: boolean, label: string, onToggle: () => void, disabled: boolean) =>
      h.div.class('timeline-switch-control').children(
        h.div.class('timeline-setting-label').children(
          h.span.children(label),
        ),
        h.div.class('timeline-switch-row').children(
          Switch(h, { checked, label, disabled }).on('click', () => { onToggle(); return undefined }),
        ),
      )
    const selectDisabled = state.saving || !source.writable
    return h.div.class('dsh-timeline timeline-settings').children(
      h.header.class('timeline-page-header').children(
        h.div.class('timeline-page-title').children(
          h.h2.children(t('settings')),
          h.div.class('timeline-save-actions').children(
            h.span.attr('role', 'status')
              .class(state.messageKey === 'saveFailed' ? 'timeline-error' : 'timeline-muted')
              .children(value === undefined ? '' : state.messageKey === null
                ? state.draft === null ? t('upToDate') : t('unsaved')
                : t(state.messageKey)),
            state.draft !== null && Button(h, {})
              .attr('disabled', state.saving ? 'true' : undefined)
              .on('click', () => { actions.update({ draft: null, messageKey: null }) })
              .children(t('discard')),
            Button(h, { className: 'timeline-primary' })
              .attr('disabled', state.draft === null || state.saving || invalid || !source.writable ? 'true' : undefined)
              .on('click', () => { if (state.draft !== null) saveDraft(state.draft) })
              .children(t(state.saving ? 'saving' : 'save')),
          ),
        ),
      ),
      value === undefined
        ? h.p.attr('role', 'status').children(t(source.status === 'loading' ? 'loading' : 'settingsUnavailable'))
        : h.span.style({ display: 'contents' }).children(
          h.section.class('timeline-settings-section').attr('aria-label', t('general')).children(
            h.h2.children(t('general')),
            h.div.class('timeline-config-controls').children(
              h.div.class('timeline-setting').children(
                h.div.class('timeline-setting-label').children(
                  h.label.attr('for', `${field}-language`).children(t('language')),
                  OptionHelp(h, t('languageHint')),
                ),
                h.select.attr('id', `${field}-language`).prop('value', value.language)
                  .attr('disabled', selectDisabled ? 'true' : undefined)
                  .on('change', (event) => {
                    const language = languages.find(item => item === event.value)
                    if (language !== undefined) edit(value, { language })
                    return undefined
                  })
                  .children(
                    h.option.attr('value', 'ui').children(t('followAppLanguage')),
                    h.option.attr('value', 'chat').children(t('followChatLanguage')),
                    outputLanguages.map(language => h.option.key(language).attr('value', language)
                      .children(languageText[language].label)),
                  ),
              ),
              h.div.class('timeline-setting').children(
                h.div.class('timeline-setting-label').children(
                  h.label.attr('for', `${field}-decimals`).children(t('progressDecimals')),
                  OptionHelp(h, t('progressDecimalsHint')),
                ),
                h.select.attr('id', `${field}-decimals`).prop('value', String(value.progressDecimals))
                  .attr('disabled', selectDisabled ? 'true' : undefined)
                  .on('change', (event) => {
                    const progressDecimals = progressPrecisions.find(precision => String(precision) === event.value)
                    if (progressDecimals !== undefined) edit(value, { progressDecimals })
                    return undefined
                  })
                  .children(progressPrecisions.map(precision => h.option.key(String(precision))
                    .attr('value', String(precision)).children(String(precision)))),
              ),
              switchControl(value.segmentedProgress, t('segmentedProgress'),
                () => { edit(value, { segmentedProgress: !value.segmentedProgress }) }, selectDisabled),
            ),
          ),
          h.section.class('timeline-settings-section').attr('aria-label', t('taskTracking')).children(
            h.h2.children(t('taskTracking')),
            h.div.class('timeline-config-controls').children(
              switchControl(!value.allowTodo, t('replaceTodo'),
                () => { edit(value, { allowTodo: !value.allowTodo }) }, selectDisabled),
              switchControl(value.autoOpenSidebar, t('autoOpenSidebar'),
                () => { edit(value, { autoOpenSidebar: !value.autoOpenSidebar }) }, selectDisabled),
              h.div.class('timeline-setting').children(
                h.div.class('timeline-setting-label').children(
                  h.label.attr('for', `${field}-reminder`).children(t('reminderIterations')),
                  OptionHelp(h, t('reminderHint')),
                ),
                h.span.class('timeline-reminder-input').children(
                  h.input.attr('id', `${field}-reminder`).attr('type', 'number').attr('min', '1')
                    .attr('max', String(Number.MAX_SAFE_INTEGER)).attr('step', '1')
                    .prop('value', String(value.reminderIterations))
                    .attr('aria-invalid', invalidReminder ? 'true' : undefined)
                    .attr('disabled', selectDisabled ? 'true' : undefined)
                    .on('input', (event) => {
                      edit(value, { reminderIterations: Number(event.value) })
                      return undefined
                    }),
                  h.span.children(t('iterations')),
                ),
              ),
            ),
          ),
          invalid && h.p.attr('role', 'alert').class('timeline-error')
            .children(t(invalidReminder ? 'invalidReminder' : 'invalidSettings')),
          !source.writable && h.p.attr('role', 'status').class('timeline-muted').children(t('settingsReadOnly')),
          h.section.class('timeline-settings-section').attr('aria-label', t('progressReports')).children(
            h.h2.children(t('progressReports')),
            switchControl(value.reportsEnabled, t('reportsEnabled'),
              () => { edit(value, { reportsEnabled: !value.reportsEnabled }) }, selectDisabled),
            h.div.class('timeline-config-layout').children(
              h.section.class('timeline-levels').attr('aria-label', t('hierarchy')).children(
                h.h3.class('timeline-setting-label').children(t('hierarchy')),
                h.button.class('timeline-global-choice').attr('aria-pressed', level === -1 ? 'true' : 'false')
                  .on('click', () => { actions.update({ level: -1 }) })
                  .children(h.strong.children(t('globalPrompt')), h.small.children(t('globalPromptHint'))),
                h.div.class('timeline-level-list').children(
                  periods.map((period, index) => h.div.class('timeline-level-row').key(String(index))
                    .attr('data-level', String(index)).children(
                      h.button.class('timeline-level-choice').attr('aria-pressed', level === index ? 'true' : 'false')
                        .on('click', () => { actions.update({ level: index }) })
                        .children(
                          h.span.class('timeline-level-marker').attr('aria-hidden', 'true').children(String(index + 1)),
                          h.span.children(h.strong.children(formatPeriod(period)), h.small.children(`${t('level')} ${index + 1}`)),
                        ),
                      h.div.class('timeline-period-input').children(
                        h.input.attr('aria-label', `${t('period')} ${index + 1}`).attr('type', 'number')
                          .attr('min', unitAt(index, period) === 'hour' ? String(1 / 60) : '1').attr('step', 'any')
                          .prop('value', String(period / (unitAt(index, period) === 'hour' ? 3600000 : MINUTE_MS)))
                          .attr('disabled', selectDisabled ? 'true' : undefined)
                          .on('input', (event) => {
                            edit(value, {
                              periods: periods.map((item, position) => position === index
                                ? Math.round(Number(event.value) * (unitAt(index, period) === 'hour' ? 3600000 : MINUTE_MS))
                                : item),
                            })
                            return undefined
                          }),
                        h.select.attr('aria-label', `${t('unit')} ${index + 1}`).prop('value', unitAt(index, period))
                          .attr('disabled', selectDisabled ? 'true' : undefined)
                          .on('change', (event) => {
                            const unit = event.value === 'hour' ? 'hour' : 'minute'
                            actions.update({
                              units: periods.map((period, position) => position === index ? unit : unitAt(position, period)),
                            })
                            return undefined
                          })
                          .children(
                            h.option.attr('value', 'minute').children(t('minutes')),
                            h.option.attr('value', 'hour').children(t('hours')),
                          ),
                      ),
                      Button(h, { className: 'timeline-icon-button timeline-delete' })
                        .attr('aria-label', `${t('removeLevel')} ${index + 1}`)
                        .attr('title', `${t('removeLevel')} ${index + 1}`)
                        .attr('disabled', periods.length <= 1 || selectDisabled ? 'true' : undefined)
                        .on('click', () => {
                          edit(value, {
                            periods: periods.filter((_, position) => position !== index),
                            levelPrompts: value.levelPrompts.filter((_, position) => position !== index),
                          })
                          actions.update({
                            level: level === index ? -1 : level > index ? level - 1 : level,
                            units: periods.map((period, position) => unitAt(position, period))
                              .filter((_, position) => position !== index),
                          })
                        })
                        .children(IconTrashOutlineRegular(h, { props: { size: 17 } })),
                    )),
                  h.button.class('timeline-add-level').attr('aria-label', t('addLevel')).attr('title', t('addLevel'))
                    .attr('disabled', periods.length >= 5 || lastPeriod >= HISTORY_MS || invalid || selectDisabled ? 'true' : undefined)
                    .on('click', () => {
                      edit(value, {
                        periods: [...periods, Math.min(lastPeriod * 2, HISTORY_MS)],
                        levelPrompts: [...value.levelPrompts, ''],
                      })
                      actions.update({ level: periods.length })
                    })
                    .children(IconPlusOutlineRegular(h, { props: { size: 20 } })),
                ),
              ),
              h.section.class('timeline-prompt-editor').attr('aria-label', t('prompt')).children(
                h.div.class('timeline-heading').children(
                  h.div.children(h.h3.children(selectedPeriod === undefined
                    ? t('globalPrompt')
                    : `${t('levelSummary', { level: level + 1, period: formatPeriod(selectedPeriod) })} ${t('levelPrompt')}`)),
                  Button(h, {}).attr('disabled', selectDisabled ? 'true' : undefined)
                    .attr('title', level < 0 ? t('resetPrompt') : t('resetLevelHint'))
                    .on('click', () => {
                      edit(value, level < 0
                        ? { summaryPrompt: defaults.summaryPrompt }
                        : { levelPrompts: value.levelPrompts.map((prompt, index) => index === level ? '' : prompt) })
                    })
                    .children(t('resetPrompt')),
                ),
                h.p.class('timeline-muted').children(t(level < 0 ? 'basePromptHint' : 'rollupPromptHint')),
                h.textarea.attr('aria-label', t('prompt')).attr('spellcheck', 'false')
                  .attr('maxlength', String(PROMPT_LIMIT)).prop('value', summaryPrompt)
                  .attr('placeholder', level < 0 ? undefined : t('levelPromptPlaceholder'))
                  .attr('disabled', selectDisabled ? 'true' : undefined)
                  .on('input', (event) => {
                    edit(value, level < 0
                      ? { summaryPrompt: event.value }
                      : { levelPrompts: value.levelPrompts.map((prompt, index) => index === level ? event.value : prompt) })
                    return undefined
                  }),
                PromptCount(h, summaryPrompt.length, locale),
              ),
            ),
          ),
          h.section.class('timeline-settings-section timeline-task-prompt').attr('aria-label', t('taskPrompt')).children(
            h.div.class('timeline-heading').children(
              h.h2.children(t('taskPrompt')),
              Button(h, {}).attr('aria-label', `${t('resetPrompt')}: ${t('taskPrompt')}`)
                .attr('disabled', selectDisabled ? 'true' : undefined)
                .on('click', () => { edit(value, { taskPrompt: defaults.taskPrompt }) })
                .children(t('resetPrompt')),
            ),
            h.p.class('timeline-muted').children(t('taskPromptHint')),
            h.div.children(
              h.textarea.attr('aria-label', t('taskPrompt')).attr('rows', '4').attr('spellcheck', 'false')
                .attr('maxlength', String(PROMPT_LIMIT)).prop('value', value.taskPrompt)
                .attr('disabled', selectDisabled ? 'true' : undefined)
                .on('input', (event) => { edit(value, { taskPrompt: event.value }); return undefined }),
              PromptCount(h, value.taskPrompt.length, locale),
            ),
          ),
        ),
    )
  },
})
