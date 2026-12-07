/** Chat-owned approval detail resolving a correlated running Tool command. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import type { PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots'
import { atomRead, shallowEqual } from '@deepseek-ai/dsh-client-store'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-approval/client'
import type { ChatNode } from '../contract/chat-nodes.ts'
import type { ChatSnapshot } from '../contract/snapshot.ts'

interface ApprovalToolCall {
  readonly callId: string
  readonly name: string
  readonly argsRaw: string
}

/** Return a shell command or terminal input, omitting malformed and empty arguments. */
export function commandOf(call: ApprovalToolCall | undefined): string | undefined {
  if (call === undefined) return undefined
  try {
    const args = JSON.parse(call.argsRaw) as Record<string, unknown>
    const command = call.name === 'terminal_send' ? args.text : args.command
    return typeof command === 'string' && command.length > 0 ? command : undefined
  } catch {
    return undefined
  }
}

const RunningCalls = atomRead('chat/approval/running-calls', (snapshot: ChatSnapshot) => {
  const calls: ApprovalToolCall[] = []
  for (const node of snapshot.nodes.values()) {
    const root = node.kind === 'tool-call' ? (node as ChatNode<'tool-call'>).data.root : undefined
    if (root !== undefined && !('kind' in root) && root.phase === 'start') calls.push(root)
  }
  return calls
}, shallowEqual)

export const ApprovalCommand = Html.component({
  name: 'ApprovalCommand',
  props: componentProps<PropsRuntime<'conversation.approval.detail'> & PropsRenderSlots<never>>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { calls: { owner: RunningCalls, select: (_model, props) => props.sources.chat } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const command = commandOf(h.reads.calls.find(call => call.callId === h.props.callId))
    return command === undefined ? h.span.attr('hidden', '') : h.span.style({ display: 'contents' }).children(command)
  },
})
