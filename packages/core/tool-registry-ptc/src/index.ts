/** PTC root plugin: one program entry whose programs call the registry's bindings. @module */
import type { Context } from '@deepseek-ai/cordis'
import { RUN_CODE_NAME } from '@deepseek-ai/dsh-tools'
import { Config } from './config.ts'
import { PtcToolRegistry } from './registry.ts'

export { Config } from './config.ts'
export { CodeRunFailedError, CodeResetFailedError } from './errors.ts'
export type { CodeRunErrorCode } from './errors.ts'
export type { PtcDispatchLog } from './runtime-types.ts'
export type { PtcDispatchStartEventData, PtcDispatchEventData } from './types.ts'
export { jsonSchemaToTs, renderToolsSdk, type ToolSdkSchema } from './ts-types.ts'

/** Cordis plugin name. */
export const name = 'ptc-tool-registry'
/** Activate the root only while its registry, prompt service, and runtime are available. */
export const inject = ['tools', 'systemPrompt', 'ptcRuntime']

/**
 * Select a PTC root with the `run_code` entry in the mounting scope.
 * Schema projection and execution reject unsupported runtime languages.
 * @param ctx - context owning the root selection and its lifetime.
 * @param config - timeout-based program call allowance and concurrency limits.
 */
export function apply(ctx: Context, config: Config): void {
  // A program acts on the machine its run_code call runs on.
  new PtcToolRegistry(ctx, { name: RUN_CODE_NAME, config, host: 'bound' }).mountRoot()
}
