/** Effect-reader seat for the resources domain (see contract.ts for the React face). */
import type { ResourceProtocolMap } from '@deepseek-ai/dsh-client-ui-slots'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import type { ResourceSnapshot, Resources } from './contract.ts'

/**
 * Resource seat for Effect readers: the per-protocol `Query.Service` seam.
 * The registry's per-address source is the live query face — first
 * subscription or `pin` opens the provider stream, later readers get the
 * latest `ResourceSnapshot` at once.
 * @typeParam P - resource protocol key.
 * @param resources - the resources registry (`ctx.resources`).
 * @param address - resource address in the `dsh-resource://` form.
 * @returns the snapshot source for that address.
 */
export function resourceSource<P extends keyof ResourceProtocolMap>(
  resources: Resources,
  address: string,
): ObservableSnapshot<ResourceSnapshot<ResourceProtocolMap[P]>> {
  return resources.source(address) as ObservableSnapshot<ResourceSnapshot<ResourceProtocolMap[P]>>
}
