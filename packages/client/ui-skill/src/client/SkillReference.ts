/** Skill-reference presentation with activation owned by this keyed entry's Session injection. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { componentProps, ReferenceChip } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'

/** Session-bound preview action; accepting a preview is not a completion promise. */
export interface SkillReferenceInjected {
  /**
   * Ask the skill source to preview a confirmed name in this entry's Session.
   * @param name - skill name without its slash.
   */
  readonly openSkill: (name: string) => void
}

type SkillReferenceProps = ComposedProps<'conversation.user.text.node', 'skill', never, undefined, SkillReferenceInjected>

/**
 * Render a skill chip; previews omit activation even when the entry has an injected action.
 */
export const SkillReference = Html.component({
  name: 'SkillReference',
  props: componentProps<SkillReferenceProps>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => ReferenceChip(h, {
    appearance: 'skill',
    label: `/${h.props.node.data.name}`,
    title: h.props.raw,
    ...h.props.interactive ? { onActivate: () => { h.props.openSkill(h.props.node.data.name) } } : {},
  }),
})
