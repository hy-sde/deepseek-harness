import { Command, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { componentProps } from './props.ts'
import { CopyOutput, ResetCopied } from './output-block-commands.ts'
import { parseAnsiLines, type AnsiLine } from './ansi.ts'
import { headTailCap } from './head-tail-cap.ts'
import { Pill } from './Pill.tsx'
import { StateDot, type StateDotState } from './StateDot.tsx'
import css from './TerminalBlock.module.css'
import { CommandText } from './CommandText.tsx'
import { ariaBool } from './aria.ts'

/** Output lines shown before the height cap collapses the middle. */
export const DEFAULT_TERMINAL_MAX_LINES = 16

/**
 * Display copy for the terminal surface; the owner passes localized labels
 * (this package is cordis-free, so copy arrives via props).
 */
export interface TerminalBlockLabels {
  /** Accessible name for an overflowing authored command line, numbered from one. */
  commandLine: (line: number) => string
  /** Status pill text for a signal-terminated command. */
  signal: (signal: string) => string
  /** Status pill text for a non-zero exit code. */
  exitCode: (exitCode: number) => string
  /** Status pill text for a command that ended without an exit code: killed by a signal the view does not know, or never started. */
  noExitCode: string
  /** Run-state text while the command is still running. */
  running: string
  /** Run-state text for a signal or non-zero-exit settle. */
  failed: string
  /** Run-state text for a clean settle. */
  done: string
  /** Copy-button idle label. */
  copy: string
  /** Copy-button label during the post-copy confirmation window. */
  copied: string
  /** Placeholder when a settled command produced no visible output. */
  noOutput: string
  /** Collapse-toggle aria label while expanded. */
  collapseAria: string
  /** Collapse-toggle text while expanded. */
  collapse: string
  /** Expand-toggle aria label while capped, given the hidden line count. */
  expandAria: (hidden: number) => string
  /** Expand-toggle text while capped, given the hidden line count. */
  expand: (hidden: number) => string
}

export interface TerminalBlockProps {
  /** The command, rendered verbatim after the prompt label; long lines scroll horizontally unless the host enables wrapping. */
  command: string
  /** Working directory for the prompt label; absent renders a plain `$`. */
  cwd?: string | undefined
  /** Absolute home directory, so a cwd equal to it collapses to `~`; absent disables that collapse. */
  home?: string | undefined
  /** The command's output text; may contain ANSI escape sequences. */
  output?: string | undefined
  /** Settled exit code; a non-zero value renders the status pill, and null (settled without one) the no-exit-code pill. */
  exitCode?: number | null | undefined
  /** Settled terminating signal name; any value renders the status pill, taking precedence over the exit code. */
  signal?: string | undefined
  /**
   * The command is still running: with no `output` the block shows the prompt
   * line alone; with output it renders the live text under the running state.
   */
  running?: boolean | undefined
  /**
   * The call launches background work (default false). `running` describes the
   * launch call only; after it returns, retain the command without job status
   * or output. An explicit `copyText` override remains available.
   */
  background?: boolean | undefined
  /** Height cap in output lines before the middle collapses (default {@link DEFAULT_TERMINAL_MAX_LINES}); Infinity disables the cap. */
  maxLines?: number | undefined
  /**
   * Copy-control payload override; the control copies the raw output when
   * absent. Supplying it also keeps the control rendered before any output
   * exists — a command is copyable before it prints.
   */
  copyText?: string | undefined
  /**
   * Draw the run-state dot and its assistive label in the card gutter
   * (default true). Hosts whose surrounding row already carries the same
   * state omit both and reclaim the gutter via `--dsl-terminal-gutter`.
   */
  runStateDot?: boolean | undefined
  /** Extra class merged onto the wrapper (callers position; this component draws). */
  className?: string | undefined
  /** Localized display copy supplied by the owning render site. */
  labels: TerminalBlockLabels
}

/**
 * Prompt label for a working directory: `~` for the home directory itself,
 * otherwise the path's last segment (both separators accepted, trailing
 * separators ignored), falling back to the path itself when it has no
 * segment.
 * @param cwd - the working directory path.
 * @param home - absolute home directory, when the caller knows it.
 * @returns the prompt label.
 */
function promptLabel(cwd: string, home: string | undefined): string {
  const trimmed = cwd.replace(/[/\\]+$/, '')
  if (home !== undefined && trimmed === home.replace(/[/\\]+$/, '')) return '~'
  const segment = trimmed.split(/[/\\]/).pop()
  return segment === undefined || segment === '' ? cwd : segment
}

/**
 * Status pill text for a settled command, or undefined when the command
 * settled cleanly (exit 0, no signal) and needs no pill — the same
 * distinction the bash tool's own exit-status markers draw.
 * @param exitCode - settled exit code, when known; null when the command settled without one.
 * @param signal - settled terminating signal name, when known.
 * @param labels - display copy for the pill text.
 * @returns the pill text, or undefined for a clean exit.
 */
function statusText(
  exitCode: number | null | undefined,
  signal: string | undefined,
  labels: TerminalBlockLabels,
): string | undefined {
  if (signal !== undefined) return labels.signal(signal)
  if (exitCode === null) return labels.noExitCode
  if (exitCode !== undefined && exitCode !== 0) return labels.exitCode(exitCode)
  return undefined
}

/**
 * Run-state indicator for the command, shown at the head of the prompt line so
 * the card states whether the command is still running without the reader
 * having to infer it from the presence of output. Three of {@link StateDotState}'s
 * five states are reachable: the running chase (the same
 * indicator a running tool row's leading icon uses, so the row and its card
 * never disagree), green for a clean settle, red for a signal or a non-zero
 * exit — the same status distinction {@link statusText} draws for the pill. A
 * settled command whose exit status never reached the view counts as a clean
 * settle: the view says it finished and says nothing went wrong.
 * @param running - the command has not settled.
 * @param exitCode - settled exit code, when known; null when the command settled without one.
 * @param signal - settled terminating signal name, when known.
 * @param labels - display copy for the text label.
 * @returns the dot's state and its text label, since the dot is aria-hidden.
 */
function runState(
  running: boolean,
  exitCode: number | null | undefined,
  signal: string | undefined,
  labels: TerminalBlockLabels,
): { state: StateDotState; label: string } {
  if (running) return { state: 'ongoing', label: labels.running }
  if (statusText(exitCode, signal, labels) !== undefined) return { state: 'error', label: labels.failed }
  return { state: 'done', label: labels.done }
}

export const TerminalBlock = Html.component({
  name: 'TerminalBlock',
  props: componentProps<TerminalBlockProps>(),
  model: Schema.Struct({ expanded: Schema.Boolean, copied: Schema.Boolean }),
  message: UiSchema.TaggedEnum({ Toggle: {}, Copy: {}, Copied: { ok: Schema.Boolean }, ResetCopied: {} }),
}).make({
  init: () => ({ expanded: false, copied: false }),
  update: ($, message) => {
    switch (message._tag) {
      case 'Toggle': return $.evolve({ expanded: !$.model.expanded })
      case 'Copy': return $.model.copied ? $.model : $.run(CopyOutput.make({ text: $.props.copyText ?? $.props.output ?? '' })
        .pipe(Command.map(ok => ({ _tag: 'Copied' as const, ok }))))
      case 'Copied': return message.ok
        ? $.evolve({ copied: true }).run(ResetCopied.make().pipe(Command.map(() => ({ _tag: 'ResetCopied' as const }))))
        : $.model
      case 'ResetCopied': return $.evolve({ copied: false })
    }
  },
  view: (h, model) => {
    const { command, cwd, home, output, exitCode, signal, running = false, background = false,
      maxLines = DEFAULT_TERMINAL_MAX_LINES, copyText, runStateDot = true, className, labels: copy } = h.props
    const { expanded, copied } = model
    const parsed = parseAnsiLines(output ?? '')
    const last = parsed[parsed.length - 1]
    // A parsed empty terminal row is the output terminator even if an ANSI reset follows it.
    const lines = parsed.length > 1 && last !== undefined && last.every(span => span.text === '')
      ? parsed.slice(0, -1) : parsed
    const status = background ? undefined : statusText(exitCode, signal, copy)
    const state = runState(running, exitCode, signal, copy)
    const showState = runStateDot && (!background || running)
    const commandLines = (command.endsWith('\n') ? command.slice(0, -1) : command).split('\n')
    const empty = lines.every(line => line.every(span => span.text.trim() === ''))
    const { hidden, capped, headLines, tailLines } = headTailCap(lines.length, maxLines, expanded)
    const body = !background && (!running || !empty)
    const rows = (values: AnsiLine[]) => values.map(line => h.div.class(css.line).children(
      ...line.map(span => span.style === undefined ? span.text : h.span.style(span.style).children(span.text)),
    ))
    // Copying is offered whenever there is text to copy, or an ordinary finished run that reports nothing.
    const copyable = copyText !== undefined || (!background && !running && !empty)
    const copyLabel = copied ? copy.copied : copy.copy
    const expandButton = h.button.attr('type', 'button').class(css.expand).attr('aria-expanded', ariaBool(expanded))
      .attr('aria-label', expanded ? copy.collapseAria : copy.expandAria(hidden)).on('click', { _tag: 'Toggle' })
      .children(expanded ? copy.collapse : copy.expand(hidden))
    // The body shows the capped rows with an expand control, the empty-output note, or nothing.
    const outputBody = (() => {
      if (!body) return undefined
      if (empty) return h.div.class(css.empty).children(copy.noOutput)
      return h.div.class(css.output).attr('data-terminal-output', '').children(
        ...rows(capped ? lines.slice(0, headLines) : lines),
        hidden > 0 ? expandButton : undefined,
        ...rows(capped && tailLines > 0 ? lines.slice(lines.length - tailLines) : []),
      )
    })()

    return h.div.class(css.block, className ?? false).attr('data-terminal', '')
      .attr('data-running', running ? '' : undefined).attr('data-body', body ? '' : undefined).children(
        h.div.class(css.header).attr('data-terminal-banner', '').children(
          h.div.class(css.prompt).children(
            showState ? h.span.class(css.runStateLabel).attr('data-terminal-state-label', '').children(state.label) : undefined,
            ...commandLines.map((line, index) => h.div.key(String(index)).class(css.promptLine).children(
              index === 0 && showState ? StateDot(h, { key: 'state', props: { state: state.state, className: css.runState } }) : undefined,
              h.span.class(css.cwd).attr('data-terminal-prompt', '').children(index > 0 || cwd === undefined ? '$' : promptLabel(cwd, home)),
              CommandText(h, { key: `line:${String(index)}`, props: { className: css.command, text: line, label: copy.commandLine(index + 1) } }),
            )),
          ),
          status !== undefined ? Pill(h, { className: css.status }).children(status) : undefined,
          copyable
            ? h.button.attr('type', 'button').class(css.copyButton).on('click', { _tag: 'Copy' }).children(copyLabel)
            : undefined,
        ),
        outputBody,
      )
  },
})
