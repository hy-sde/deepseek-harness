/** Unsaved task forms survive navigation without persisting business records. */
import { defineEffectStore, type EffectStoreHandle } from '@deepseek-ai/dsh-client-store'
import type { PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import type { ScheduleCatalogEntry } from '@deepseek-ai/dsh-schedule/client'
import type { TaskEditorDraft } from './TaskEditorFields.ts'
import type { HostEditFailure, TaskCreateOutcome } from './TaskDetail.ts'

type EditorFailure = HostEditFailure | Extract<TaskCreateOutcome, { failed: string }>['failed']

/** One entry's unsaved draft record. */
export interface EditorDraft {
  readonly draft: TaskEditorDraft
  readonly base: ScheduleCatalogEntry | undefined
  readonly initial?: TaskEditorDraft
  readonly pending?: boolean
  readonly failure?: EditorFailure
}

/** The entry store's complete state. */
export interface EditorState {
  drafts: Record<string, EditorDraft | undefined>
}

const editorActions = {
  setDraft: (state: EditorState, key: string, draft: EditorDraft) => { state.drafts[key] = draft },
  clearDraft: (state: EditorState, key: string) => {
    state.drafts = Object.fromEntries(Object.entries(state.drafts).filter(([id]) => id !== key))
  },
}

/**
 * Declare drafts retained by the framework for one entry's scope. The state
 * machine runs on the Effect engine; components read its snapshot as an atom.
 * @returns the entry's store handle.
 */
export function createEditorStore(): EffectStoreHandle<EditorState, typeof editorActions> {
  return defineEffectStore({
    init: (): EditorState => ({ drafts: {} }),
    actions: editorActions,
  })
}

/** Framework-bound selectors and actions; components never receive the store itself. */
export type TaskEditorStoreProps = PropsStore<ReturnType<typeof createEditorStore>>
