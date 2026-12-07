/** A registry bundle's Versions section and the update dialog. */
import { Component, Mount } from '@effect/ui'
import { Effect, Schema, Stream } from 'effect'
import { Html } from '@effect/ui/html'
import type {
  IncompatiblePlugin, PluginUpdateResult, PluginUpdateStep, PluginVersion, PluginVersionList, Registry, RegistryAttempt,
} from '@deepseek-ai/dsh-api-remotes/client'
import {
  Button, Checkbox, componentProps, IconCheckOutlineRegular, IconChevronDownOutlineRegular,
  IconChevronRightOutlineRegular, IconCloseOutlineRegular, IconDownloadOutlineRegular, IconRefreshOutlineRegular,
  IconWarningOutlineRegular, Modal, StateDot, Tag, Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { installable, updateCandidate, type PackageView, type UpdateSource, type UpdateState, type VersionCheck } from './manager-store.ts'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'
import { managementText, registryText, restartText } from './presentation.ts'
import css from './PluginManagerPage.module.css'

type Translate = TranslateNS<'pluginManager'>
type Tone = 'info' | 'success' | 'warn' | 'error' | 'neutral'
type GlyphKind = 'ongoing' | 'close' | 'download' | 'check' | 'warning' | 'none'

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function publishedDate(version: PluginVersion): string | undefined {
  if (version.publishedAt === undefined) return undefined
  const day = new Date(version.publishedAt)
  return `${String(day.getFullYear())}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`
}

function checkedTime(checkedAt: number): string {
  const time = new Date(checkedAt)
  return `${pad(time.getHours())}:${pad(time.getMinutes())}`
}

function registryName(registry: Registry, t: Translate): string {
  return registryText(registry, t, null).name
}

function sourceName(source: UpdateSource, t: Translate): string {
  if (source.kind === 'registry') return registryName(source.registry, t)
  return source.spec.replace(/^git\+/i, '').replace(/#.*$/s, '').replace(/^[a-z]+:\/\//i, '').replace(/\.git$/i, '')
}

function peersText(incompatible: IncompatiblePlugin): string {
  return Object.entries(incompatible.requirements).map(([name, range]) => `${name} ${range}`).join(', ')
}

const PROBLEM_KEYS = {
  'network': 'versionsProblemNetwork',
  'not-found': 'versionsProblemNotFound',
  'unknown': 'versionsProblemUnknown',
} as const

function Glyph<Msg>(h: Html.H<Msg>, { tone, kind, key }: { tone: Tone; kind: GlyphKind; key?: string }) {
  return h.span.class(css.versionGlyph).attr('data-tone', tone).attr('aria-hidden', 'true').children(
    kind === 'ongoing' ? StateDot(h, { key, props: { state: 'ongoing', size: 14 } })
      : kind === 'close' ? IconCloseOutlineRegular(h, { key, props: { size: 14 } })
        : kind === 'download' ? IconDownloadOutlineRegular(h, { key, props: { size: 14 } })
          : kind === 'check' ? IconCheckOutlineRegular(h, { key, props: { size: 14 } })
            : kind === 'warning' ? IconWarningOutlineRegular(h, { key, props: { size: 14 } })
              : null,
  )
}

interface Summary {
  tone: Tone
  glyph: GlyphKind
  title: string
  sub?: string
  newer: number
}

function summaryOf(check: VersionCheck | undefined, t: Translate): Summary {
  if (check === undefined || check.phase === 'checking') {
    return { tone: 'neutral', glyph: 'ongoing', title: t('versionsChecking'), newer: 0 }
  }
  const { list } = check
  if (list.status === 'refused') {
    const failed = list.attempts.at(-1)
    return {
      tone: 'error', glyph: 'close',
      title: t(list.problem === 'network' ? 'versionsFailedNetwork' : 'versionsFailedOther'),
      sub: failed?.problem === undefined ? list.reason : `${registryName(failed.registry, t)} ${t(PROBLEM_KEYS[failed.problem])}`,
      newer: 0,
    }
  }
  const candidate = updateCandidate(list)
  if (candidate !== undefined) {
    const date = publishedDate(candidate)
    return {
      tone: 'info', glyph: 'download', title: t('versionsAvailable', { version: candidate.version }),
      ...date === undefined ? {} : { sub: t('versionsPublished', { date }) }, newer: list.versions.length,
    }
  }
  if (list.versions.length === 0) {
    return { tone: 'success', glyph: 'check', title: t('versionsLatest'), sub: t('versionsCheckedAt', { time: checkedTime(check.checkedAt) }), newer: 0 }
  }
  const blocked = list.versions.find(version => !version.prerelease && version.incompatible !== undefined)?.incompatible
  return blocked === undefined
    ? { tone: 'warn', glyph: 'warning', title: t('versionsNoneInstallable'), sub: t('versionsNoneInstallableDetail'), newer: list.versions.length }
    : {
      tone: 'warn', glyph: 'warning', title: t('versionsBlocked'), newer: list.versions.length,
      sub: t('versionsBlockedDetail', { version: blocked.version, peers: peersText(blocked), runtime: blocked.runtimeVersion }),
    }
}

function VersionRow<Msg>(h: Html.H<Msg>, { version, installed, t, busy, onUpdate }: {
  version: PluginVersion | { version: string; installedRow: true }
  installed: string
  t: Translate
  busy: boolean
  onUpdate: (version: string) => void
}) {
  if ('installedRow' in version) {
    return h.li.class(css.versionRow).attr('data-plugin-version', version.version).children(
      h.div.class(css.versionMain).children(
        h.div.class(css.versionTitle).children(
          h.span.class(css.versionNumber).children(version.version),
          Tag(h, { className: css.statusTag, tone: 'neutral' }).children(t('versionsInstalledTag')),
        ),
      ),
    )
  }
  const usable = installable(version)
  const note = version.incompatible !== undefined ? t('versionsNeedsDsh', { peers: peersText(version.incompatible) })
    : !version.bundle ? t('versionsNotBundle') : version.deprecated
  const date = publishedDate(version)
  return h.li.class(css.versionRow).attr('data-plugin-version', version.version)
    .attr('data-blocked', usable ? undefined : '').children(
      h.div.class(css.versionMain).children(
        h.div.class(css.versionTitle).children(
          h.span.class(css.versionNumber).children(version.version),
          version.tags.map(tag => Tag(h, { className: css.statusTag, tone: 'outline' }).key(tag).children(tag)),
          version.prerelease ? Tag(h, { className: css.statusTag, tone: 'outline' }).children(t('versionsPrereleaseTag')) : null,
          version.deprecated === undefined ? null : Tag(h, { className: css.statusTag, tone: 'warning' }).children(t('versionsDeprecatedTag')),
        ),
        note === undefined ? null : h.span.class(css.versionNote)
          .attr('data-tone', usable && version.deprecated !== undefined ? 'warn' : undefined).children(note),
      ),
      date === undefined ? null : h.span.class(css.versionDate).children(date),
      h.span.class(css.versionAction).children(
        usable && version.version !== installed && Button(h, {
          variant: version.deprecated === undefined && !version.prerelease ? 'outline' : 'ghost',
          size: 'sm',
        }).prop('disabled', busy)
          .attr('aria-label', t('versionsUpdateLabel', { version: version.version }))
          .on('click', () => { onUpdate(version.version); return undefined }).children(t('update')),
      ),
    )
}

function AttemptRows<Msg>(h: Html.H<Msg>, { attempts, t }: { attempts: readonly RegistryAttempt[]; t: Translate }) {
  return h.ul.class(css.versionRows).children(attempts.map((attempt, index) => h.li.key(`${String(attempt.registry)}:${String(index)}`)
    .class(css.versionRow).children(
      h.div.class(css.versionMain).children(
        h.div.class(css.versionTitle).children(
          h.span.class(css.versionNumber).children(registryText(attempt.registry, t, null).host),
          Tag(h, { className: css.statusTag, tone: 'outline' }).children(t(index === 0 ? 'versionsPrimaryTag' : 'versionsFallbackTag')),
          attempt.problem === undefined ? null : Tag(h, { className: css.statusTag, tone: 'danger' }).children(t(PROBLEM_KEYS[attempt.problem])),
        ),
        attempt.reason === undefined ? null : h.code.class(css.versionLog).children(attempt.reason),
      ),
    )))
}

const VersionListMessage = Schema.Struct({ _tag: Schema.Literal('Prereleases'), value: Schema.Boolean })

const VersionList = Html.component({
  name: 'VersionList',
  props: componentProps<{
    list: Extract<PluginVersionList, { status: 'listed' }>
    checkedAt: number
    t: Translate
    busy: boolean
    onUpdate: (version: string) => void
  }>(),
  model: Schema.Boolean,
  message: VersionListMessage,
}).make({
  init: () => false,
  update: (_$, message) => message.value,
  view: (h, prereleases) => {
    const { list, checkedAt, t, busy, onUpdate } = h.props
    const shown = list.versions.filter(version => prereleases || !version.prerelease)
    const fallback = list.attempts.length > 1 ? list.attempts[0] : undefined
    return h.div.class(css.versionBody).children(
      h.ul.class(css.versionRows).children(
        shown.map(version => VersionRow(h, { version, installed: list.installed, t, busy, onUpdate })),
        VersionRow(h, { version: { version: list.installed, installedRow: true }, installed: list.installed, t, busy, onUpdate }),
      ),
      list.omitted > 0 && h.p.class(css.versionNote).children(t('versionsOmitted', { count: String(list.omitted) })),
      h.div.class(css.versionMeta).children(
        h.dl.class(css.versionFact).children(
          h.dt.children(t('versionsRegistry')),
          h.dd.children(
            registryName(list.registry, t),
            fallback !== undefined && Tooltip(h, {
              props: { label: t('versionsFallbackHint', { registry: registryName(fallback.registry, t) }), side: 'top', portal: true },
              view: tip => h.span.style({ display: 'contents' }).children(
                tip.trigger(h.span.class(css.versionHint).attr('tabIndex', '0').children(
                  Tag(h, { className: css.statusTag, tone: 'outline' }).children(t('versionsFallbackTag')),
                )),
                tip.open ? tip.popup(h.span) : null,
              ),
            }),
          ),
        ),
        h.dl.class(css.versionFact).children(
          h.dt.children(t('versionsCheckedAtLabel')),
          h.dd.children(checkedTime(checkedAt)),
        ),
        h.span.class(css.versionSpacer),
        list.versions.some(version => version.prerelease) && Checkbox(h, {
          checked: prereleases,
          label: t('versionsShowPrerelease'),
        }).on('change', ({ checked }: { readonly checked: boolean }) => ({ _tag: 'Prereleases' as const, value: checked })),
      ),
    )
  },
})

const EnsureVersions = Mount.makeStream('VersionSection.ensure', {
  args: Schema.Struct({
    name: Schema.String,
    ensure: Schema.declare<(packageName: string) => void>((value): value is (packageName: string) => void => typeof value === 'function'),
  }),
}, (_node, initial, changes) => Stream.callback<void>(_queue => Effect.gen(function*() {
  let current = initial
  current.ensure(current.name)
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    if (next.name !== current.name) next.ensure(next.name)
    current = next
  }))
})))

const VersionSectionMessage = Schema.Struct({ _tag: Schema.Literal('Toggle') })

/**
 * The Versions section of a registry bundle's page.
 * @param h - the owning view helper.
 * @param open - whether the newer versions unfold.
 * @returns the version section, or nothing for a bundle that lists no versions.
 */
export const VersionSection = Html.component({
  name: 'VersionSection',
  props: componentProps<{
    pkg: PackageView
    check: VersionCheck | undefined
    t: Translate
    busy: boolean
    onEnsure: (packageName: string) => void
    onCheck: () => void
    onUpdate: (version: string) => void
  }>(),
  model: Schema.Boolean,
  message: VersionSectionMessage,
}).make({
  init: () => false,
  update: $ => !$.model,
  view: (h, open) => {
    const { pkg, check, t, busy, onCheck, onUpdate } = h.props
    if (pkg.update !== 'registry') return h.span.attr('hidden', '')
    const done = check?.phase === 'done' ? check : undefined
    const summary = summaryOf(check, t)
    const refused = done?.list.status === 'refused' ? done.list : undefined
    const listed = done?.list.status === 'listed' ? done.list : undefined
    const unfolds = summary.newer > 0 || (refused !== undefined && refused.attempts.length > 0)
    const expanded = open && unfolds
    const text = h.span.class(css.versionSummaryText).children(
      h.span.class(css.versionSummaryTitle).children(summary.title),
      summary.sub === undefined ? null : h.span.class(css.versionSummarySub).children(summary.sub),
    )
    return h.section.class(css.detailSection).attr('data-plugin-versions', '')
      .onMount(EnsureVersions({ name: pkg.name, ensure: h.props.onEnsure }).pipe(Mount.map(() => Component.noop))).children(
        h.div.class(css.sectionHead).children(
          h.h4.class(css.sectionTitle).children(t('versionsTitle')),
          h.span.class(css.versionSpacer),
          refused === undefined && Button(h, { variant: 'ghost', size: 'sm' })
            .prop('disabled', check?.phase !== 'done').on('click', () => { onCheck(); return undefined }).children(
              IconRefreshOutlineRegular(h, { props: { size: 13 } }),
              t('versionsRecheck'),
            ),
        ),
        h.div.class(css.versionPanel).children(
          listed !== undefined && summary.newer > 0
            ? h.button.attr('type', 'button').class(css.versionSummary)
              .attr('aria-expanded', expanded ? 'true' as const : 'false' as const)
              .on('click', { _tag: 'Toggle' as const }).children(
                Glyph(h, { key: 'summary', tone: summary.tone, kind: summary.glyph }),
                text,
                h.span.class(css.versionSummaryEnd).children(
                  expanded ? t('versionsCollapse') : t('versionsNewerCount', { count: String(summary.newer) }),
                  IconChevronDownOutlineRegular(h, { props: { className: css.detailsChevron } }),
                ),
              )
            : h.div.class(css.versionSummary).attr('role', 'status').children(
              Glyph(h, { key: 'summary', tone: summary.tone, kind: summary.glyph }),
              text,
              refused !== undefined && h.span.class(css.versionSummaryEnd).children(
                unfolds && h.button.attr('type', 'button').class(css.detailsToggle)
                  .attr('aria-expanded', expanded ? 'true' as const : 'false' as const)
                  .on('click', { _tag: 'Toggle' as const }).children(
                    t('versionsDetails'),
                    IconChevronDownOutlineRegular(h, { props: { className: css.detailsChevron } }),
                  ),
                Button(h, { variant: 'outline', size: 'sm' }).on('click', () => { onCheck(); return undefined }).children(t('retry')),
              ),
            ),
          expanded && listed !== undefined && done !== undefined && VersionList(h, {
            key: String(done.checkedAt),
            props: { list: listed, checkedAt: done.checkedAt, t, busy, onUpdate },
          }),
          expanded && refused !== undefined && h.div.class(css.versionBody).children(
            AttemptRows(h, { attempts: refused.attempts, t }),
          ),
        ),
      )
  },
})

function stepLabel(step: PluginUpdateStep, update: UpdateState, t: Translate): string {
  switch (step) {
    case 'checking': return t('updateStepChecking', { version: update.to })
    case 'removing': return t('updateStepRemoving', { version: update.from })
    case 'installing': return t('updateStepInstalling', { version: update.to, source: sourceName(update.source, t) })
    case 'restoring': return t('updateStepRestoring', { version: update.from })
  }
}

function failed(application: PluginUpdateResult['result']['application']): boolean {
  return application === 'failed' || application === 'cancelled'
}

const STEP_ORDER: readonly PluginUpdateStep[] = ['checking', 'removing', 'installing', 'restoring']

function settledSteps(announced: readonly PluginUpdateStep[], result: PluginUpdateResult): PluginUpdateStep[] {
  const implied = new Set<PluginUpdateStep>(['checking', ...announced])
  if (result.step === 'remove') implied.add('removing')
  if (result.step === 'install') implied.add('installing')
  if (result.restore !== undefined) implied.add('restoring')
  return STEP_ORDER.filter(step => implied.has(step))
}

function stepState(step: PluginUpdateStep, update: UpdateState, last: boolean): 'running' | 'done' | 'failed' | 'unknown' {
  const result = update.result
  if (update.phase === 'running') return last ? 'running' : 'done'
  if (result === null) return last ? 'unknown' : 'done'
  switch (step) {
    case 'checking': return result.step === 'check' ? 'failed' : 'done'
    case 'removing': return result.step === 'remove' ? 'failed' : 'done'
    case 'installing': return failed(result.result.application) ? 'failed' : 'done'
    case 'restoring': return result.restore !== undefined && failed(result.restore.application) ? 'failed' : 'done'
  }
}

function stepGlyph<Msg>(h: Html.H<Msg>, state: 'running' | 'done' | 'failed' | 'unknown', key: string) {
  return state === 'running' ? StateDot(h, { key, props: { state: 'ongoing', size: 12 } })
    : state === 'done' ? IconCheckOutlineRegular(h, { key, props: { size: 12 } })
      : state === 'failed' ? IconCloseOutlineRegular(h, { key, props: { size: 12 } })
        : null
}

function outcomeOf(update: UpdateState, title: string, t: Translate): { tone: Tone; glyph: GlyphKind; title: string; detail: string } {
  const error = { tone: 'error' as const, glyph: 'close' as const }
  const result = update.result
  if (result === null) return { ...error, title: t('updateLost'), detail: t('updateLostDetail', { reason: String(update.lost) }) }
  const reason = (change: PluginUpdateResult['result']): string =>
    managementText({ code: 'operation-error', ...change.error, installing: true }, t)
  if (result.step === 'check') return { ...error, title: t('updateRefused', { version: update.to }), detail: reason(result.result) }
  if (result.step === 'remove') return { ...error, title: t('updateRemoveFailed', { version: update.from }), detail: reason(result.result) }
  if (!failed(result.result.application)) {
    return result.result.application === 'restart-required'
      ? { tone: 'warn', glyph: 'warning', title: t('updateRestart', { version: update.to }), detail: restartText('restartNotice', result.result.restartReason, t) }
      : { tone: 'success', glyph: 'check', title: t('updateDone', { version: update.to }), detail: t('updateDoneDetail') }
  }
  if (result.restore === undefined) {
    return { ...error, title: t('updateKept', { version: update.to }), detail: t('updateKeptDetail', { from: update.from, reason: reason(result.result) }) }
  }
  return failed(result.restore.application)
    ? { ...error, title: t('updateBroken'), detail: t('updateBrokenDetail', { from: update.from, to: update.to, name: title }) }
    : {
      ...error,
      title: t('updateRestored', { version: update.from }),
      detail: [
        t('updateRestoredDetail', { from: update.from, to: update.to }),
        ...result.result.error === undefined || result.result.error.code === 'operation-error' ? [] : [reason(result.result)],
      ].join(t('sentenceSeparator')),
    }
}

/**
 * The update dialog: confirmation, then the Host's steps, then the outcome.
 * @param h - the owning view helper.
 * @returns the update dialog.
 */
export const UpdateDialog = Html.component({
  name: 'UpdateDialog',
  props: componentProps<{
    update: UpdateState
    title: string
    t: Translate
    onRun: () => void
    onClose: () => void
    onToggleOutput: () => void
  }>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { update, title, t, onRun, onClose, onToggleOutput } = h.props
    const running = update.phase === 'running'
    const steps = update.result === null ? update.steps : settledSteps(update.steps, update.result)
    const outcome = update.phase === 'done' ? outcomeOf(update, title, t) : undefined
    const output = [update.result?.result, update.result?.restore]
      .map(change => change !== undefined && failed(change.application) ? change.packageResult?.output : undefined)
      .find(text => text !== undefined && text !== '')
    return Modal(h, {
      props: {
        open: true,
        title: t('updateTitle', { name: title }),
        closeLabel: t('close'),
        className: css.updateDialog ?? '',
      },
      onEmit: { RequestedClose: () => { if (!running) onClose(); return undefined } },
      slots: {
        body: h.div.class(css.updateBody).attr('data-plugin-update', update.phase).children(
          update.phase === 'confirm' ? h.span.style({ display: 'contents' }).children(
            h.div.class(css.updateVersions).children(
              h.span.class(css.versionNumber).attr('data-old', '').children(update.from),
              IconChevronRightOutlineRegular(h, { props: { size: 14 } }),
              h.span.class(css.versionNumber).children(update.to),
            ),
            h.dl.class(css.versionFact).children(
              h.dt.children(t('updateSource')),
              h.dd.children(sourceName(update.source, t)),
            ),
            h.p.class(css.updateText).children(t('updateDescription', { from: update.from, to: update.to })),
          ) : h.span.style({ display: 'contents' }).children(
            outcome !== undefined && h.div.class(css.updateOutcome).attr('role', 'status').children(
              Glyph(h, { key: 'outcome', tone: outcome.tone, kind: outcome.glyph }),
              h.span.class(css.versionSummaryText).children(
                h.span.class(css.versionSummaryTitle).children(outcome.title),
                h.span.class(css.versionSummarySub).children(outcome.detail),
              ),
            ),
            output !== undefined && h.span.style({ display: 'contents' }).children(
              h.button.attr('type', 'button').class(css.detailsToggle)
                .attr('aria-expanded', update.outputOpen ? 'true' as const : 'false' as const)
                .on('click', () => { onToggleOutput(); return undefined }).children(
                  t('updateOutput'),
                  IconChevronDownOutlineRegular(h, { props: { className: css.detailsChevron } }),
                ),
              update.outputOpen && h.pre.class(css.updateOutput).children(output),
            ),
            h.ol.class(css.updateSteps).children(steps.map((step, index) => {
              const state = stepState(step, update, index === steps.length - 1)
              return h.li.key(step).class(css.updateStep).attr('data-state', state).children(
                h.span.class(css.updateStepDot).attr('aria-hidden', 'true').children(stepGlyph(h, state, step)),
                h.span.children(stepLabel(step, update, t)),
              )
            })),
          ),
        ),
        footer: update.phase === 'confirm' ? h.span.style({ display: 'contents' }).children(
          Button(h, { variant: 'outline' }).on('click', () => { onClose(); return undefined }).children(t('cancel')),
          Button(h, { variant: 'primary' }).on('click', () => { onRun(); return undefined }).children(t('update')),
        ) : running
          ? Button(h, { variant: 'outline' }).prop('disabled', true).children(t('updateRunning'))
          : Button(h, { variant: 'primary' }).on('click', () => { onClose(); return undefined }).children(t('updateFinish')),
      },
    })
  },
})
