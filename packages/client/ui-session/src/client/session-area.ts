/** Session-owned present/absent rendering; binding and owner data come from the renderer. */
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import type { StandardSourceBinding } from '@deepseek-ai/dsh-client-ui-slots'

/** The renderer binds the children's native props and the empty branch's owner data. */
export interface SessionAreaBody {
  children<Msg>(h: Html.H<Msg>): View.Content<Msg>
  empty?<Msg>(h: Html.H<Msg>): View.Content<Msg>
}

/**
 * Render one Session area's selected branch without creating another scope.
 * @param h - The owning native view helper.
 * @param binding - Explicit surrounding or reference-bound Session generation.
 * @param body - Renderer-bound children and optional empty branch.
 * @returns The selected native subtree, or absence when no empty branch is supplied.
 */
export function renderSessionArea<Msg>(
  h: Html.H<Msg>,
  binding: StandardSourceBinding,
  body: SessionAreaBody,
): View.Content<Msg> {
  return binding.key === undefined ? body.empty?.(h) ?? h.text('') : body.children(h)
}
