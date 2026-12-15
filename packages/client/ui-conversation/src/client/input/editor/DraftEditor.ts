/** Text-area presentation over the InputBar's borrowed editor. */
import type { Scope } from 'effect'
import { Html } from '@effect/ui/html'
import type { LexicalEditor } from 'lexical'
import { HoverCardGroup } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { InputState } from '../../contract/input.ts'
import { ComposerEditorHost } from './DecoratorPortals.ts'
import { ownerContent } from '../../owner-content.ts'

/** Text-area values the resident composer binds. */
export interface DraftEditorProps {
  /** The composer's CSS-module classes. */
  readonly classNames: Readonly<Record<string, string>>
  readonly editor: LexicalEditor | null
  /** Stable id of the placeholder description the textbox is labelled by. */
  readonly placeholderId: string
  readonly editable: boolean
  readonly editorDisabled: boolean
  readonly phase: InputState['phase'] | 'inert'
  readonly placeholderText: string
  /** Session eligible for plugin guidance while the empty editor accepts input. */
  readonly placeholderSessionId: SessionId | undefined
  readonly renderSlotChain: PropsRenderSlots<'conversation.input.placeholder'>['renderSlotChain']
  readonly ariaLabel: string
  readonly workspaceTrigger: boolean
  readonly workspacePickerOpen: boolean
  readonly onWorkspaceKeyDown: ((event: KeyboardEvent) => void) | undefined
  readonly hint: string | null
  readonly showPlaceholder: boolean
}

/**
 * Render the scrollport, editable surface, placeholder, and chip portals.
 * @param h - the owning composer's native HTML helper.
 * @param props - borrowed editor, presentation values and placeholder slot renderer.
 * @returns the existing text-area DOM without an additional wrapper.
 */
export function DraftEditor<Msg>(h: Html.H<Msg>, props: DraftEditorProps): Html.Element<Msg, Scope.Scope, Html.Events, HTMLDivElement, 'div'> {
  const css = props.classNames
  const editor = props.workspaceTrigger ? null : props.editor
  let ariaExpanded: 'true' | 'false' | undefined
  if (props.workspaceTrigger) ariaExpanded = props.workspacePickerOpen ? 'true' : 'false'
  const placeholder = (() => {
    if (!props.showPlaceholder) return null
    const content = props.placeholderSessionId === undefined
      ? h.text(props.placeholderText)
      : props.renderSlotChain(h, 'conversation.input.placeholder', { sessionId: props.placeholderSessionId }, { fallback: ownerContent(h.text(props.placeholderText)) })
    return h.div.id(props.placeholderId).class(css.placeholder).attr('aria-hidden', 'true').attr('data-composer-placeholder', '').children(content)
  })()
  return h.div.class(css.scroll).attr('data-input-scroll', '').children(
    HoverCardGroup(h, {
      props: {},
      view: group => group.root(
        h.div.class(css.grow).children(
          ComposerEditorHost(h, {
            editor,
            editable: props.editable,
            workspace: props.workspaceTrigger,
            onWorkspaceKeyDown: props.onWorkspaceKeyDown,
          })
            .class(css.input, props.editorDisabled && css.inputDisabled)
            .attr('data-phase', props.phase)
            .attr('aria-disabled', props.editorDisabled ? 'true' : 'false')
            .attr('data-placeholder', props.placeholderText)
            .attr('aria-label', props.ariaLabel)
            .attr('aria-labelledby', props.showPlaceholder && props.placeholderSessionId !== undefined ? props.placeholderId : undefined)
            .attr('aria-haspopup', props.workspaceTrigger ? 'menu' : undefined)
            .attr('aria-expanded', ariaExpanded)
            .attr('tabindex', props.workspaceTrigger ? '0' : undefined)
            .style(props.hint === null ? {} : { '--dsh-composer-hint': JSON.stringify(props.hint) }),
          placeholder,
        ),
      ),
    }),
  )
}
