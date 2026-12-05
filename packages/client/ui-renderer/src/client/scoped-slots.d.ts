import { type SlotRenderer, type SlotRendererHost } from '@deepseek-ai/dsh-client-ui-slots';
/**
 * Mount a React slot subtree inside an Effect-owned element. The ordinary
 * providers and outlet retain injection, child authorization and live bindings.
 * @param host - registry renderer host.
 * @param container - element owned by this React root.
 * @param slotKey - declared slot to render.
 * @param entryKey - selected keyed entry, when applicable.
 * @returns disposer for the React root.
 */
export declare function mountReactSlot(host: SlotRendererHost, container: HTMLElement, slotKey: string, entryKey: string | undefined): () => void;
/**
 * Build the renderer installed into the `ui-renderer` SlotRegistry
 * (ctx.slots.install(createSlotRenderer()) at boot; the service owns the
 * install/renderSlot contract and the double-install/not-installed throws).
 * @returns the renderer.
 */
export declare function createSlotRenderer(): SlotRenderer;
//# sourceMappingURL=scoped-slots.d.ts.map