/** Composed prop type of the frame-wide Cordis inventory panel. */
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import type { CordisPanelFace } from './slots.ts'

/** Full panel props composed by the sidebar footer-action slot. */
export type CordisPanelProps =
  ComposedProps<'sidebar.footer.action', 'cordis-panel', never, undefined, CordisPanelFace, never, 'cordis'>
