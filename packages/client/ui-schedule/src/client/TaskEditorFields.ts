/** Fields shared by manual creation and editing inside the existing Rules view. */
import { Effect, Queue, Schema, Stream } from 'effect'
import { Command, Component, Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { WorkspaceSnapshot } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { ScheduleCatalogEntry, SchedulePatch, ScheduleTargetRequest } from '@deepseek-ai/dsh-schedule/client'
import { Cron, RRule } from '@deepseek-ai/dsh-util-time'
import { DEFAULT_WORKSPACE_DIRECTORY, workspaceDisplayTitle } from '@deepseek-ai/dsh-api-workspace-controller/default-workspace'
import {
  IconClockOutlineRegular, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'
import { ClockPicker } from './ClockPicker.ts'
import { DatePicker } from './DatePicker.ts'
import { defaultTiming, rruleFromDraft, timingFromDraft, timingFromRecord } from './editor-timing.ts'
import type { FrequencyPreset, TimingDraft } from './editor-timing.ts'
import { RuleSelectRow, RuleZoneRow } from './RuleSelectRow.ts'
import type { RuleMenuEntry } from './RuleSelectRow.ts'
import { formatScheduleFrequency, zoneLabel } from './schedule-format.ts'
import type { FrequencyZone } from './schedule-format.ts'
import { RuleStepper, RuleWeekdayRow } from './TaskRuleControls.ts'
import { IconCalendarOutlineRegular } from './CalendarIcon.ts'
import type { TaskManagerKey } from './task-manager-locales.ts'
import css from './TaskManagerPage.module.css'

/** Local form values; only Save writes a task. */
export interface TaskEditorDraft extends TimingDraft {
  readonly title: string
  readonly prompt: string
  readonly target: 'session' | 'new_once' | 'new'
  readonly sessionId: string
  readonly cwd: string
}

/** Registered Workspaces offered as the directory of a created Session. */
export interface ProjectChoices {
  readonly items: readonly { readonly value: string; readonly label: string }[]
  /** Directory a new destination starts with: the default Workspace, else the first listed one, else empty. */
  readonly defaultCwd: string
}

/**
 * Label Workspaces as the Workspace list does and select the directory a new destination starts with.
 * @param workspaces - registered Workspace items.
 * @param defaultName - default Workspace name.
 * @returns labeled Workspace choices and the directory a new destination starts with.
 */
export function projectChoices(workspaces: WorkspaceSnapshot['items'], defaultName: string): ProjectChoices {
  return {
    items: workspaces.map(workspace => ({ value: workspace.path, label: workspaceDisplayTitle(workspace.title, defaultName) })),
    defaultCwd: (workspaces.find(workspace => workspace.title === DEFAULT_WORKSPACE_DIRECTORY) ?? workspaces[0])?.path ?? '',
  }
}

/**
 * Initialize a new task without creating or activating a Session.
 * @returns a blank draft with default timing.
 */
export function newTaskDraft(): TaskEditorDraft {
  return { ...defaultTiming(), title: '', prompt: '', target: 'new_once', sessionId: '', cwd: '' }
}

/**
 * Seed an edit without normalizing unsupported stored rules.
 * @param task - catalog entry to edit.
 * @returns the draft seeded from the task.
 */
export function taskDraft(task: ScheduleCatalogEntry): TaskEditorDraft {
  return {
    ...timingFromRecord(task), title: task.title, prompt: task.prompt,
    target: task.target.kind, sessionId: task.target.kind === 'session' ? task.target.sessionId : '',
    cwd: task.target.kind === 'session' ? '' : task.target.create.cwd ?? '',
  }
}

/**
 * Validate the form while retaining untouched stored timing.
 * @param draft - Current form values.
 * @param changes - Existing task patch; omitted validates a new timing as well.
 * @returns First correction key, `incomplete` for missing required fields, or undefined when valid.
 */
export function taskDraftIssue(draft: TaskEditorDraft, changes?: SchedulePatch): TaskManagerKey | 'incomplete' | undefined {
  if (draft.title.trim() === '' || draft.prompt.trim() === '' || draft.target === 'session' && draft.sessionId === '') return 'incomplete'
  if (draft.title.trim().length > 120) return 'rule.invalidTitle'
  if (draft.frequency !== 'once' && draft.frequency !== 'advanced'
    && (!/^[1-9]\d*$/.test(draft.interval) || !Number.isSafeInteger(Number(draft.interval)))) return 'rule.invalidInterval'
  if (draft.frequency === 'weekly' && draft.weekdays.length === 0) return 'rule.requiredWeekday'
  if (draft.frequency === 'monthly' && (!Number.isInteger(draft.monthDay) || draft.monthDay < 1 || draft.monthDay > 31)) return 'rule.invalidMonthDay'
  if (draft.frequency === 'daily' && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(draft.dailyTime)) return 'rule.invalidTime'
  // An untouched stored rule remains authoritative for a content-only edit.
  if (changes !== undefined && changes.timing === undefined) return undefined
  const timing = timingFromDraft(draft, true)
  let parsed: ReturnType<typeof Cron.parse> | ReturnType<typeof RRule.parse> | undefined
  if (timing.kind === 'cron') parsed = Cron.parse(timing.cron.expression, timing.cron.time_zone)
  else if (timing.kind === 'rrule') parsed = RRule.parse(timing.rrule, { rejectIneffectiveSetPositions: true })
  if (parsed?.kind !== 'rejected') return undefined
  if (parsed.reason === 'time_zone') return 'rule.invalidZone'
  if (parsed.reason === 'density') return 'rule.tooComplex'
  return draft.frequency === 'advanced' ? 'rule.invalid' : 'rule.invalidTime'
}

/**
 * Only meaningful field changes enter the CAS edit; untouched timing is never rewritten.
 * @param draft - current form values.
 * @param original - stored catalog entry before editing.
 * @param intervalFromNow - whether a new timing starts from now.
 * @returns the minimal patch of changed field groups.
 */
export function taskDraftPatch(draft: TaskEditorDraft, original: ScheduleCatalogEntry, intervalFromNow = false): SchedulePatch {
  const seeded = taskDraft(original)
  const timingChanged = JSON.stringify(timingFromDraft(draft)) !== JSON.stringify(timingFromDraft(seeded))
  const targetChanged = draft.target !== seeded.target || draft.sessionId !== seeded.sessionId || draft.cwd !== seeded.cwd
  return {
    ...(draft.title.trim() === seeded.title.trim() ? {} : { title: draft.title.trim() }),
    ...(draft.prompt.trim() === seeded.prompt.trim() ? {} : { prompt: draft.prompt.trim() }),
    ...(timingChanged ? { timing: timingFromDraft(draft, intervalFromNow) } : {}),
    ...(targetChanged ? { target: draftTarget(draft, original) } : {}),
  }
}

/**
 * Reapply changed field groups only after the user chooses to review a newer revision.
 * @param draft - the user's current form values.
 * @param latest - newer stored catalog entry.
 * @param changes - field groups the user chose to keep.
 * @returns the merged draft.
 */
export function reapplyTaskDraft(draft: TaskEditorDraft, latest: ScheduleCatalogEntry, changes: SchedulePatch): TaskEditorDraft {
  const { title, prompt, target, sessionId, cwd, ...timing } = draft
  const { title: latestTitle, prompt: latestPrompt, target: latestTarget,
    sessionId: latestSessionId, cwd: latestCwd, ...latestTiming } = taskDraft(latest)
  return {
    ...(changes.timing === undefined ? latestTiming : timing),
    title: changes.title === undefined ? latestTitle : title,
    prompt: changes.prompt === undefined ? latestPrompt : prompt,
    ...(changes.target === undefined ? { target: latestTarget, sessionId: latestSessionId, cwd: latestCwd } : { target, sessionId, cwd }),
  }
}

/**
 * Resolve the explicit destination, preserving an existing preset when the project is unchanged.
 * @param draft - current form values.
 * @param original - stored entry whose preset is preserved when the project is unchanged.
 * @returns the destination request.
 */
export function draftTarget(draft: TaskEditorDraft, original?: ScheduleCatalogEntry): ScheduleTargetRequest {
  if (draft.target === 'session') return { kind: 'session', sessionId: draft.sessionId as SessionId }
  const previous = original?.target.kind === 'session' ? undefined : original?.target.create
  const create = {
    ...(draft.cwd === '' ? {} : { cwd: draft.cwd }),
    ...((previous?.cwd ?? '') === draft.cwd && previous?.agentPreset !== undefined ? { agentPreset: previous.agentPreset } : {}),
  }
  return { kind: draft.target, create }
}

type EditorRow = 'target' | 'project' | 'frequency' | 'zone'
type Picker = 'date' | 'time'

interface TaskEditorModel {
  readonly openRow: EditorRow | null
  readonly picker: Picker | null
  readonly anchors: { date: HTMLButtonElement | null; clock: HTMLButtonElement | null }
}

/** Inputs of the shared editor fields. */
export interface TaskEditorFieldsProps {
  readonly draft: TaskEditorDraft
  readonly onChange: (draft: TaskEditorDraft) => void
  readonly projects: ProjectChoices
  readonly disabled: boolean
  readonly held: boolean
  readonly original?: ScheduleCatalogEntry | undefined
  readonly t: TranslateNS<'schedule.manager'>
}

const CaptureAnchorArgs = Schema.Struct({ slot: Schema.Literals(['date', 'clock']) })

const Message = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal('OpenRow'), row: Schema.Literals(['target', 'project', 'frequency', 'zone']) }),
  Schema.Struct({ _tag: Schema.Literal('CloseRow') }),
  Schema.Struct({ _tag: Schema.Literal('OpenPicker'), picker: Schema.Literals(['date', 'time']) }),
  Schema.Struct({ _tag: Schema.Literal('ClosePicker'), picker: Schema.Literals(['date', 'time']) }),
  Schema.Struct({ _tag: Schema.Literal('ChangeTarget'), value: Schema.Literals(['session', 'new_once', 'new']) }),
  Schema.Struct({ _tag: Schema.Literal('ChangeProject'), value: Schema.String }),
  Schema.Struct({ _tag: Schema.Literal('ChangeFrequency'), value: Schema.String }),
  Schema.Struct({ _tag: Schema.Literal('PickDate'), date: Schema.String }),
  Schema.Struct({ _tag: Schema.Literal('PickTime'), time: Schema.String }),
  Schema.Struct({ _tag: Schema.Literal('DismissPicker') }),
  Schema.Struct({ _tag: Schema.Literal('CaptureAnchor'), slot: Schema.Literals(['date', 'clock']) }),
])

/** Current label of one frequency entry; the stored value stands in when the list lacks it. */
function frequencyLabel(items: readonly RuleMenuEntry[], value: string): string {
  const found = items.find(entry => !('type' in entry) && entry.id === value)
  return found === undefined || 'type' in found ? value : found.label
}

const Call = Command.make(
  'TaskEditorFields.Call',
  { args: { run: componentProps<() => void>() } },
  ({ run }) => Effect.sync(() => { run(); return Component.noop }),
)

/** Capture one picker trigger into the form's anchor record. */
const CaptureAnchorMount = Mount.make(
  'TaskEditorFields.CaptureAnchor',
  { args: { ...CaptureAnchorArgs.fields, anchors: componentProps<TaskEditorModel['anchors']>() } },
  (element: HTMLButtonElement, initial) => Effect.acquireRelease(
    Effect.sync(() => {
      initial.anchors[initial.slot] = element
      return () => { if (initial.anchors[initial.slot] === element) initial.anchors[initial.slot] = null }
    }),
    release => Effect.sync(release),
  ).pipe(Effect.as(Component.noop)),
)

/** Close the open picker on any pointer press outside the fieldset. */
const DismissPicker = Mount.makeStream(
  'TaskEditorFields.DismissPicker',
  { args: { picker: Schema.NullOr(Schema.Literals(['date', 'time'])) } },
  (element: HTMLElement) => Stream.callback<{ _tag: 'DismissPicker' }>(queue => Effect.acquireRelease(
    Effect.sync(() => {
      const press = (event: PointerEvent): void => {
        if (event.composedPath().includes(element)) return
        Queue.offerUnsafe(queue, { _tag: 'DismissPicker' })
      }
      element.ownerDocument.addEventListener('pointerdown', press)
      return () => { element.ownerDocument.removeEventListener('pointerdown', press) }
    }),
    release => Effect.sync(release),
  ).pipe(Effect.as(Component.noop))),
)

/** Workspace menu label carrying the directory the title stands for. */
function workspaceLabel<Msg>(h: Html.H<Msg>, choice: ProjectChoices['items'][number]) {
  const cut = choice.value.lastIndexOf('/')
  const directory = cut < 0 ? '' : choice.value.slice(0, cut + 1)
  const name = cut < 0 ? choice.value : choice.value.slice(cut + 1)
  return h.span.class(css.workspaceMenuItem ?? false).children(
    h.span.children(choice.label),
    h.span.class(css.workspaceMenuPath ?? false).attr('title', choice.value).children(
      directory === '' ? null : h.span.children(directory),
      h.span.children(name),
    ),
  )
}

/**
 * Render manual creation and inline edits with the existing task rule controls.
 * @param props.disabled - whether the fields reject input.
 * @param props.held - whether a disabled state keeps the enabled look because it lasts only one brief request.
 */
export const TaskEditorFields = Html.component({
  name: 'TaskEditorFields',
  props: componentProps<TaskEditorFieldsProps>(),
  model: componentProps<TaskEditorModel>(),
  message: Message,
}).make({
  init: () => ({ openRow: null, picker: null, anchors: { date: null, clock: null } }),
  update: ($, message) => {
    switch (message._tag) {
      case 'OpenRow': return $.evolve({ openRow: message.row, picker: null })
      case 'CloseRow': return $.evolve({ openRow: null })
      case 'OpenPicker': return $.evolve({ picker: message.picker, openRow: null })
      case 'ClosePicker': {
        const target = message.picker === 'date' ? $.model.anchors.date : $.model.anchors.clock
        return $.evolve({ picker: null }).run(Call.make({ run: () => { target?.focus() } }))
      }
      case 'ChangeTarget': {
        const draft = $.props.draft
        const currentSessionId = $.props.original?.target.kind === 'session' ? $.props.original.target.sessionId : ''
        const value = message.value
        return $.evolve({ openRow: null }).run(Call.make({ run: () => {
          let cwd: string
          if (value === 'session') cwd = ''
          else if (draft.target === 'session') cwd = $.props.projects.defaultCwd
          else cwd = draft.cwd
          $.props.onChange({
            ...draft, target: value,
            sessionId: value === 'session' ? currentSessionId : draft.sessionId,
            cwd,
          })
        } }))
      }
      case 'ChangeProject':
        return $.evolve({ openRow: null }).run(Call.make({ run: () => {
          $.props.onChange({ ...$.props.draft, cwd: message.value })
        } }))
      case 'ChangeFrequency': {
        const draft = $.props.draft
        const frequency = message.value === 'weekdays' ? 'weekly' : message.value as FrequencyPreset
        return $.evolve({ openRow: null }).run(Call.make({ run: () => {
          $.props.onChange({
            ...draft, frequency,
            ...(message.value === 'weekdays' ? { weekdays: [1, 2, 3, 4, 5] } : {}),
            ...(frequency === 'advanced' ? { rrule: rruleFromDraft(draft, $.props.original === undefined) } : {}),
          })
        } }))
      }
      case 'PickDate': {
        const draft = $.props.draft
        const clock = draft.frequency === 'daily' ? `${draft.dailyTime}:00` : draft.start.slice(11)
        return $.evolve({ picker: null }).run(Call.make({ run: () => {
          $.props.onChange({ ...draft, start: `${message.date}T${clock}` })
        } }))
      }
      case 'PickTime': {
        const draft = $.props.draft
        return $.evolve({ picker: null }).run(Call.make({ run: () => {
          $.props.onChange(draft.frequency === 'daily'
            ? { ...draft, dailyTime: message.time.slice(0, 5) }
            : { ...draft, start: `${draft.start.slice(0, 10)}T${message.time}` })
        } }))
      }
      case 'DismissPicker': {
        const picker = $.model.picker
        if (picker === null) return $.model
        const target = picker === 'date' ? $.model.anchors.date : $.model.anchors.clock
        return $.evolve({ picker: null }).run(Call.make({ run: () => { target?.focus() } }))
      }
      case 'CaptureAnchor': {
        const slot = message.slot
        return $.evolve(slot === 'date'
          ? { anchors: { ...$.model.anchors, date: null } }
          : { anchors: { ...$.model.anchors, clock: null } })
      }
    }
  },
  view: (h, model) => {
    const { draft, onChange, projects, disabled, held, original, t } = h.props
    const id = h.id('task-editor')
    const rowId = (name: string): string => `${id}-${name}`
    const change = (patch: Partial<TaskEditorDraft>): void => { onChange({ ...draft, ...patch }) }
    const clock = draft.frequency === 'daily' ? `${draft.dailyTime}:00` : draft.start.slice(11)
    const frequencyZone: FrequencyZone = { system: Intl.DateTimeFormat().resolvedOptions().timeZone, label: zone => zoneLabel(zone, t) }
    const targetLabel = (target: TaskEditorDraft['target']): string => {
      let key: 'host.currentConversation' | 'host.targetNewOnce' | 'host.targetNew'
      if (target === 'session') key = 'host.currentConversation'
      else if (target === 'new_once') key = 'host.targetNewOnce'
      else key = 'host.targetNew'
      return t(key)
    }
    const currentSessionId = original?.target.kind === 'session' ? original.target.sessionId : ''
    const weekdays = draft.frequency === 'weekly' && draft.weekdays.length === 5 && [1, 2, 3, 4, 5].every(day => draft.weekdays.includes(day))
    const frequencyItems: RuleMenuEntry[] = [
      { id: 'weekly', label: t('rule.weekly') }, { id: 'weekdays', label: t('rule.weekdays') },
      { id: 'daily', label: t('rule.daily') }, { id: 'hourly', label: t('rule.everyHours') },
      { id: 'minutely', label: t('rule.everyMinutes') }, { id: 'monthly', label: t('host.frequency.monthly') },
      { id: 'once', label: t('rule.once') }, { id: 'advanced', label: t('host.frequency.advanced') },
    ]
    const frequencyValue = weekdays ? 'weekdays' : draft.frequency
    const targetItems: RuleMenuEntry[] = [
      ...(currentSessionId === '' ? [] : [{ id: 'session', label: targetLabel('session') }]),
      ...(['new_once', 'new'] as const).map(value => ({
        id: value,
        label: targetLabel(value),
        content: <Msg>(h: Html.H<Msg>) => h.span.class(css.targetMenuItem ?? false).children(
          h.span.children(targetLabel(value)),
          h.span.class(css.targetMenuDescription ?? false)
            .children(t(value === 'new_once' ? 'host.targetNewOnceHelp' : 'host.targetNewHelp')),
        ),
      })),
    ]
    const workspaceItems: RuleMenuEntry[] = projects.items.map(choice => ({
      id: choice.value, label: choice.label,
      content: <Msg>(h: Html.H<Msg>) => workspaceLabel(h, choice),
    }))
    const anchorName = (name: string): string => `--dsh-schedule-${name}-${id.replaceAll(':', '')}`
    const dateAnchorName = anchorName('date')
    const clockAnchorName = anchorName('clock')
    const workspaceMenuItems: RuleMenuEntry[] = workspaceItems.length === 0
      ? [{ id: '', label: t('host.ungrouped'), disabled: true }]
      : workspaceItems
    const dateExpanded = model.picker === 'date' ? 'true' : 'false'
    const datePicker = model.picker === 'date'
      ? DatePicker(h, {
        key: 'date-picker',
        props: {
          anchorName: dateAnchorName,
          value: draft.start.slice(0, 10),
          t,
        },
        onEmit: { Picked: ({ date }) => ({ _tag: 'PickDate' as const, date }) },
      })
      : null
    const clockExpanded = model.picker === 'time' ? 'true' : 'false'
    const clockPicker = model.picker === 'time'
      ? ClockPicker(h, {
        key: 'clock-picker',
        props: {
          anchorName: clockAnchorName,
          value: clock,
          seconds: draft.frequency !== 'daily',
          t,
        },
        onEmit: { Picked: ({ time }) => ({ _tag: 'PickTime' as const, time }) },
      })
      : null
    const originalFrequency = original !== undefined && original.kind !== 'rrule' && original.kind !== 'cron' && draft.rrule === ''
      ? h.p.children(formatScheduleFrequency(original, t, frequencyZone))
      : null

    return h.fieldset
      .class(css.taskEditor ?? false)
      .class(held && (css.editorHeld ?? false))
      .prop('disabled', disabled)
      .onMount(DismissPicker({ picker: model.picker }))
      .on('keydown', ({ key }) => {
        if (key !== 'Escape' || model.picker === null) return undefined
        return { _tag: 'ClosePicker', picker: model.picker }
      }, { preventDefault: true })
      .children(
        h.label.class(css.editorField ?? false).children(
          t('detail.name'),
          h.input
            .class('')
            .value(draft.title)
            .attr('maxlength', '120')
            .attr('aria-required', 'true')
            .attr('placeholder', t('detail.namePlaceholder'))
            .on('input', ({ value }) => { change({ title: value }) }),
        ),
        h.label.class(css.editorField ?? false).children(
          t('detail.instruction'),
          h.textarea
            .class(css.instruction ?? false)
            .attr('aria-required', 'true')
            .attr('placeholder', t('detail.instructionPlaceholder'))
            .value(draft.prompt)
            .on('input', ({ value }) => { change({ prompt: value }) }),
        ),
        h.div.class(css.ruleRows ?? false).children(
          RuleSelectRow(h, {
            key: 'target-row',
            props: {
              label: t('host.target'), value: draft.target, current: targetLabel(draft.target),
              disabled, open: model.openRow === 'target', items: targetItems,
            },
            onEmit: {
              Toggled: () => ({ _tag: 'OpenRow', row: 'target' }),
              Dismissed: () => ({ _tag: 'CloseRow' }),
              Changed: ({ id: value }) => ({
                _tag: 'ChangeTarget', value: value as TaskEditorDraft['target'],
              }),
            },
          }),
          draft.target !== 'session'
            ? RuleSelectRow(h, {
              key: 'project-row',
              props: {
                label: t('host.project'), value: draft.cwd, disabled, open: model.openRow === 'project',
                current: projects.items.find(choice => choice.value === draft.cwd)?.label ?? (draft.cwd || t('host.ungrouped')),
                listClassName: css.workspaceMenu,
                items: workspaceMenuItems,
              },
              onEmit: {
                Toggled: () => ({ _tag: 'OpenRow', row: 'project' }),
                Dismissed: () => ({ _tag: 'CloseRow' }),
                Changed: ({ id }) => ({ _tag: 'ChangeProject', value: id }),
              },
            })
            : null,
        ),
        h.section.class(css.editorField ?? false).attr('aria-label', t('rule.title')).children(
          h.h3.children(t('rule.title')),
          h.div.class(css.ruleRows ?? false).children(
            RuleSelectRow(h, {
              key: 'frequency-row',
              props: {
                label: t('rule.repeat'), value: frequencyValue, disabled, open: model.openRow === 'frequency',
                current: frequencyLabel(frequencyItems, frequencyValue),
                items: frequencyItems,
              },
              onEmit: {
                Toggled: () => ({ _tag: 'OpenRow', row: 'frequency' }),
                Dismissed: () => ({ _tag: 'CloseRow' }),
                Changed: ({ id }) => ({ _tag: 'ChangeFrequency', value: id }),
              },
            }),
            draft.frequency !== 'once' && draft.frequency !== 'advanced'
              ? h.div.class(css.ruleRow ?? false).children(
                h.label.class(css.ruleLabel ?? false).attr('for', rowId('interval')).children(t('host.interval')),
                RuleStepper(h, {
                  id: rowId('interval'), min: 1, max: Number.MAX_SAFE_INTEGER, value: Number(draft.interval), disabled,
                  increaseLabel: t('timing.intervalIncrease'), decreaseLabel: t('timing.intervalDecrease'),
                  onChange: (value) => { change({ interval: String(value) }) },
                }),
              )
              : null,
            draft.frequency === 'weekly'
              ? RuleWeekdayRow(h, {
                weekdays: draft.weekdays, disabled, t, rowId,
                onToggle: (day) => {
                  change({ weekdays: draft.weekdays.includes(day)
                    ? draft.weekdays.filter(value => value !== day) : [...draft.weekdays, day].sort() })
                },
              })
              : null,
            draft.frequency === 'monthly'
              ? h.div.class(css.ruleRow ?? false).children(
                h.label.class(css.ruleLabel ?? false).attr('for', rowId('monthDay')).children(t('host.monthDay')),
                RuleStepper(h, {
                  id: rowId('monthDay'), min: 1, max: 31, value: draft.monthDay, disabled,
                  increaseLabel: t('timing.intervalIncrease'), decreaseLabel: t('timing.intervalDecrease'),
                  onChange: (value) => { change({ monthDay: value }) },
                }),
              )
              : null,
            draft.frequency === 'once'
              ? h.div.class(css.ruleRow ?? false).children(
                h.label.class(css.ruleLabel ?? false).attr('for', rowId('date')).children(t('timing.date')),
                h.button
                  .id(rowId('date'))
                  .attr('type', 'button')
                  .style({ anchorName: dateAnchorName })
                  .prop('disabled', disabled)
                  .class(css.ruleInput ?? false)
                  .class(css.ruleControl ?? false)
                  .class(css.pickerTrigger ?? false)
                  .attr('aria-label', t('timing.date'))
                  .attr('aria-haspopup', 'dialog')
                  .attr('aria-expanded', dateExpanded)
                  .on('click', () => ({ _tag: 'OpenPicker', picker: 'date' }))
                  .onMount(CaptureAnchorMount({ slot: 'date', anchors: model.anchors }))
                  .children(
                    h.span.children(draft.start.slice(0, 10).replaceAll('-', '/')),
                    IconCalendarOutlineRegular(h, { className: css.pickerIcon }),
                  ),
                datePicker,
              )
              : null,
            draft.frequency !== 'advanced' && draft.frequency !== 'minutely' && draft.frequency !== 'hourly'
              ? h.div.class(css.ruleRow ?? false).children(
                h.label.class(css.ruleLabel ?? false).attr('for', rowId('time')).children(t('timing.time')),
                h.button
                  .id(rowId('time'))
                  .attr('type', 'button')
                  .style({ anchorName: clockAnchorName })
                  .prop('disabled', disabled)
                  .class(css.ruleInput ?? false)
                  .class(css.ruleControl ?? false)
                  .class(css.pickerTrigger ?? false)
                  .attr('aria-label', t('timing.time'))
                  .attr('aria-haspopup', 'dialog')
                  .attr('aria-expanded', clockExpanded)
                  .on('click', () => ({ _tag: 'OpenPicker', picker: 'time' }))
                  .onMount(CaptureAnchorMount({ slot: 'clock', anchors: model.anchors }))
                  .children(
                    h.span.children(clock),
                    IconClockOutlineRegular(h, { props: { className: css.pickerIcon } }),
                  ),
                clockPicker,
              )
              : null,
            (draft.frequency !== 'advanced' || draft.rrule.trim() !== '' && !draft.rrule.trimStart().startsWith('DTSTART'))
              ? RuleZoneRow(h, {
                key: 'zone-row',
                props: { value: draft.timeZone, disabled, t, onChange: (timeZone) => { change({ timeZone }) } },
              })
              : null,
          ),
        ),
        draft.frequency === 'advanced'
          ? h.div.class(css.editorField ?? false).children(
            originalFrequency,
            h.label.class(css.editorField ?? false).children(
              t('host.customRule'),
              h.textarea
                .class(css.instruction ?? false)
                .value(draft.rrule)
                .on('input', ({ value }) => { change({ rrule: value }) }),
            ),
          )
          : null,
      )
  },
})
