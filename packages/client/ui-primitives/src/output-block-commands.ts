import { Command } from '@effect/ui'
import { Effect, Schema } from 'effect'
import { writeClipboard } from './clipboard.ts'

/** Copy the exact payload; refusal leaves the control in its idle state. */
export const CopyOutput = Command.make('OutputBlock.Copy', { args: { text: Schema.String } },
  ({ text }) => Effect.promise(() => writeClipboard(text)))

/** The confirmation window is cancelled with its owning component. */
export const ResetCopied = Command.make('OutputBlock.ResetCopied', {}, () => Effect.sleep(1000))
