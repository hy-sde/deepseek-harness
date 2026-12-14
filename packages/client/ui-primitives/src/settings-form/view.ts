/**
 * Effect UI view builders for the settings form: the frame, the value field,
 * and the secret field. The native {@link ./SettingsForm.ts | SettingsForm}
 * and {@link ./fields.tsx | fields} components render through these builders,
 * so every settings surface shares one DOM shape.
 *
 * These are plain functions over the Effect view vocabulary, not components:
 * a settings card composes one frame and its fields inline, owns the field
 * state, and translates each control's report into its own messages — no
 * child-component plumbing for what is one tree. A frame that owns staged
 * edits passes `discard`: the mount finalizer calls the latest discard when
 * the frame leaves the page.
 *
 * @module
 */
import { Component, Mount } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { Effect, Stream } from 'effect'

import { Tag } from '../Tag.tsx'
import { componentProps } from '../props.ts'
import css from './fields.module.css'
import cssForm from './SettingsForm.module.css'

/** The copy the form frame renders, from the owning plugin's dictionary. */
export interface SettingsFormLabelsEffect {
  /** Shown in place of the controls while the namespace is not served. */
  readonly unavailable: string
  /** Shown over the controls while the document is read-only. */
  readonly readOnly: string
  /** Shown beside the save after a save the Host did not accept. */
  readonly saveFailed: string
  /** The save control. */
  readonly save: string
  /** The save control while a save is crossing the wire. */
  readonly saving: string
}

/** The shell state every settings form frame renders. */
export interface SettingsFormShellEffect {
  /** False while the namespace is not served to this client. */
  readonly available: boolean
  /** Whether the Host document accepts writes. */
  readonly writable: boolean
  /** Whether the form holds edits that a save would write. */
  readonly dirty: boolean
  /** Whether any staged draft is invalid, which blocks the save. */
  readonly invalid: boolean
  /** Whether a save is crossing the wire. */
  readonly saving: boolean
  /** Whether the last save did not land as staged. */
  readonly failed: boolean
}

/** Frame actions the owning card binds to its own messages. */
export interface SettingsFormFrameActions {
  /** Write every staged edit. */
  readonly onSave: () => void
}

/** Shared copy and state of one settings field control. */
export interface SettingsFieldBaseEffect {
  /** Stable id associating the label with its control. */
  readonly id: string
  /** Visible label. */
  readonly label: string
  /** Draft text this control renders. */
  readonly text: string
  /** Disables every control (read-only document, or an unavailable namespace). */
  readonly disabled: boolean
  /** Stage draft text. */
  readonly onEdit: (text: string) => void
}

/** Value-field copy: override badge, reset, and the invalid-draft line. */
export interface SettingsValueFieldEffectProps<M = never> extends SettingsFieldBaseEffect {
  /** One-line explanation rendered under the control. */
  readonly hint?: string
  /** Rules disclosed by the information button beside the label, as one line of text or a structured render. */
  readonly help?: { label: string; content: string | ((h: Html.H<never>) => unknown) }
  /** Whether the help region stands open; omit to keep it closed. The owner owns the toggle state. */
  readonly helpOpen?: boolean
  /** Return the owner's help-toggle message, or nothing to leave the region alone. */
  readonly onToggleHelp?: () => M | undefined
  /** Hints a numeric keypad without narrowing what the control accepts. */
  readonly numeric?: boolean
  /** Placeholder shown while the draft is empty. */
  readonly placeholder?: string
  /** True when saving would leave a user-layer entry for this field. */
  readonly overridden: boolean
  /** Copy for the overridden badge. */
  readonly overriddenLabel: string
  /** Copy for the reset control. */
  readonly resetLabel: string
  /** True when the staged draft breaks the field's rule. */
  readonly invalid?: boolean
  /** Copy shown in place of the hint while the draft is invalid. */
  readonly invalidLabel: string
  /** Stage a clear so the field re-inherits the composition layer. */
  readonly onReset: () => void
}

/** Secret-field state: whether a credential stands, as its badge says. */
export interface SettingsSecretFieldEffectProps extends SettingsFieldBaseEffect {
  /** Whether the Host reports a configured credential for this reference. */
  readonly configured: boolean
  /** Copy describing the configured state. */
  readonly stateLabel: string
  /** One-line explanation rendered under the control. */
  readonly hint: string
}

const DiscardOnUnmount = Mount.make('SettingsForm.Discard', {
  args: { onDiscard: componentProps<() => void>() },
}, (element: HTMLElement, initial, changes) =>
  Effect.scoped(Effect.gen(function*() {
    let discard = initial.onDiscard
    yield* Effect.addFinalizer(() => Effect.sync(() => { discard() }))
    yield* Stream.runForEach(changes, next => Effect.sync(() => { discard = next.onDiscard }))
    void element
    return Component.noop
  })))

type Element<M = never> =
  | ReturnType<Html.H<M>['div']>
  | ReturnType<Html.H<M>['p']>

const ICON_INFO_D =
  'M8 1.5C4.4 1.5 1.5 4.4 1.5 8C1.5 11.6 4.4 14.5 8 14.5C11.6 14.5 14.5 11.6 14.5 8C14.5 4.4 11.6 1.5 8 1.5Z'
  + 'M8.65 12.2H7.35V7.3H8.65V12.2ZM8.65 5.9H7.35V4.6H8.65V5.9Z'

/**
 * Render one plugin's settings form frame, or the unavailable line while the
 * namespace is not served. The owner renders the controls between the
 * read-only notice and the footer, then reports the save press.
 * @param h - the Effect view vocabulary.
 * @param props - the form's copy, shell state, save action, and controls.
 * @returns the form, or the unavailable line.
 */
export function settingsFormFrame<M>(
  h: Html.H<M>,
  props: {
    readonly labels: SettingsFormLabelsEffect
    readonly state: SettingsFormShellEffect
    readonly onSave: () => void
    readonly children: unknown
    /** Drop staged edits when the frame leaves the page. */
    readonly discard?: (() => void) | undefined
  },
): Element<M> {
  const mount = props.discard === undefined ? undefined : DiscardOnUnmount({ onDiscard: props.discard })
  if (!props.state.available) {
    const unavailable = h.p.class(cssForm.unavailable).attr('role', 'status').children(props.labels.unavailable)
    return mount === undefined ? unavailable : unavailable.onMount(mount)
  }
  const blocked = !props.state.dirty || props.state.invalid || props.state.saving
  const frame = h.div.class(cssForm.form).children(
    !props.state.writable
      ? h.p.class(cssForm.readOnly).attr('role', 'status').children(props.labels.readOnly)
      : false,
    props.children as never,
    h.div.class(cssForm.footer).children(
      props.state.failed
        ? h.p.class(cssForm.failed).attr('role', 'status').children(props.labels.saveFailed)
        : false,
      h.button
        .class(cssForm.save)
        .attr('type', 'button')
        .prop('disabled', blocked)
        .on('click', () => { props.onSave() })
        .children(props.state.saving ? props.labels.saving : props.labels.save),
    ),
  )
  return mount === undefined ? frame : frame.onMount(mount)
}
/** Rules text, calling a content function so it reads the current state. */
function renderHelpContent<Msg>(h: Html.H<Msg>, content: unknown): never {
  return (typeof content === 'function' ? (content as (h: never) => unknown)(h as never) : content) as never
}

/**
 * Render one staged text field with its override badge, reset affordance, message line, and optional rules region.
 * @param h - the Effect view vocabulary.
 * @param props - the field's copy, staged text, and edit actions.
 * @returns the labelled control.
 */
export function settingsValueField<M>(h: Html.H<M>, props: SettingsValueFieldEffectProps<M> & { readonly key?: string }): Element<M> {
  const helpId = `${props.id}-help`
  const messageId = `${props.id}-message`
  const hasMessage = props.invalid || Boolean(props.hint)
  const helpOpen = props.helpOpen === true
  const messageClass = props.invalid ? css.invalid : css.hint
  const messageText = props.invalid ? props.invalidLabel : props.hint
  const helpSource = props.help?.content
  const helpContent = helpSource === undefined ? false : renderHelpContent(h, helpSource)
  const description = [hasMessage ? messageId : '', props.help !== undefined && helpOpen ? helpId : '']
    .filter(Boolean)
    .join(' ')
  const root = h.div.class(css.field).key(props.key ?? props.id).children(
    h.div.class(css.head).children(
      h.div.class(css.labelGroup).children(
        h.label.class(css.label).attr('for', props.id).children(props.label),
        props.help !== undefined &&
        h.button
          .class(css.helpButton)
          .attr('type', 'button')
          .attr('aria-label', props.help.label)
          .attr('aria-expanded', helpOpen ? 'true' : 'false')
          .attr('aria-controls', helpId)
          .on('click', () => props.onToggleHelp?.())
          .children(
            h.svg
              .attr('width', '12')
              .attr('height', '12')
              .attr('viewBox', '0 0 16 16')
              .attr('fill', 'currentColor')
              .attr('aria-hidden', 'true')
              .children(h.path.attr('d', ICON_INFO_D)),
          ),
      ),
      props.overridden &&
      h.span.class(css.badges).children(
        Tag(h, { tone: 'neutral', className: css.badge }).children(props.overriddenLabel),
        h.button
          .class(css.reset)
          .attr('type', 'button')
          .prop('disabled', props.disabled)
          .on('click', () => { props.onReset() })
          .children(props.resetLabel),
      ),
    ),
    h.input
      .class(css.input)
      .key(props.id)
      .attr('id', props.id)
      .attr('type', 'text')
      .attr('inputmode', props.numeric === true ? 'numeric' : undefined)
      .attr('aria-invalid', props.invalid ? 'true' : undefined)
      .attr('aria-describedby', description || undefined)
      .value(props.text)
      .attr('placeholder', props.placeholder ?? '')
      .prop('disabled', props.disabled)
      .on('input', ({ value }: { readonly value: string }) => { props.onEdit(value) }),
    hasMessage
      ? h.p
        .class(messageClass)
        .key(messageId)
        .attr('id', messageId)
        .children(messageText)
      : false,
    props.help !== undefined && helpOpen
      ? h.div
        .class(css.help)
        .key(helpId)
        .attr('id', helpId)
        .attr('role', 'region')
        .attr('aria-label', props.help.label)
        .children(helpContent)
      : false,
  )
  return root
}

/**
 * Render one write-only credential control. The value never rides a response,
 * so the control reports only whether one is configured and starts blank; a
 * blank draft writes nothing, which keeps the stored key rather than clearing
 * it. The control asks browsers not to autofill saved login passwords.
 * @param h - the Effect view vocabulary.
 * @param props - the field's copy, staged text, and configured state.
 * @returns the labelled control.
 */
export function settingsSecretField<M>(h: Html.H<M>, props: SettingsSecretFieldEffectProps & { readonly key?: string }): Element<M> {
  const root = h.div.class(css.field).key(props.key ?? props.id).children(
    h.div.class(css.head).children(
      h.label.class(css.label).attr('for', props.id).children(props.label),
      h.span.class(css.badges).children(
        Tag(h, { tone: props.configured ? 'neutral' : 'quiet' }).children(props.stateLabel),
      ),
    ),
    h.input
      .class(css.input)
      .key(props.id)
      .attr('id', props.id)
      .attr('type', 'password')
      .attr('autocomplete', 'new-password')
      .value(props.text)
      .prop('disabled', props.disabled)
      .on('input', ({ value }: { readonly value: string }) => { props.onEdit(value) }),
    h.p.class(css.hint).children(props.hint),
  )
  return root
}
