/** Shortcut reference visibility and search state, shared by its entry points. */
import { defineEffectStore, type EffectStoreHandle } from '@deepseek-ai/dsh-client-store'

type State = { open: boolean; query: string; focusRequest: number }
type Actions = { open(draft: State): void; close(draft: State): void; search(draft: State, query: string): void }

/**
 * Declare the reference dialog store on the Effect engine (MIGRATION-MAP M2
 * proof store): the state machine is a headless owner Component and the
 * ObservableSnapshot adapter keeps React consumers unchanged.
 * @returns root-scoped visibility, focus request, and search actions.
 */
export function createShortcutsStore(): EffectStoreHandle<State, Actions> {
  return defineEffectStore({
    init: (): State => ({ open: false, query: '', focusRequest: 0 }),
    actions: {
      open: (d) => { d.open = true; d.focusRequest++ },
      close: (d) => { d.open = false; d.query = '' },
      search: (d, query: string) => { d.query = query },
    },
  })
}
