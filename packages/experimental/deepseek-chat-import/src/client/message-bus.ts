/**
 * Bridge for declared owner callbacks that must reach a native component's
 * state: the callback sends a message, and the component's Subscription turns
 * each one into an update. Component-internal only.
 */
import { Effect, Queue, Stream } from 'effect'

/** One component's callback-to-message channel. */
export class MessageBus<Msg> {
  private readonly target = new EventTarget()

  /**
   * Deliver one message to the owning component.
   * @param message - message to dispatch.
   */
  send(message: Msg): void {
    this.target.dispatchEvent(new CustomEvent<Msg>('message', { detail: message }))
  }

  /**
   * Stream every dispatched message for the component's subscriptions.
   * @returns a Stream that ends when its subscription scope closes.
   */
  stream(): Stream.Stream<Msg> {
    return Stream.callback<Msg>(queue => Effect.sync(() => {
      const listener = (event: Event): void => {
        Queue.offerUnsafe(queue, (event as CustomEvent<Msg>).detail)
      }
      this.target.addEventListener('message', listener)
      return () => { this.target.removeEventListener('message', listener) }
    }))
  }
}
