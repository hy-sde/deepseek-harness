/** Non-default package roles retained outside the experimental group. */

/** Product role that does not require a default runtime mount. */
export type ProductPackageCategory = 'optional' | 'sdk' | 'build' | 'test' | 'web-distribution' | 'declarations'

/** One explicitly maintained package role and its reason. */
export interface ProductPackagePolicy {
  /** Why this package remains outside the experimental group. */
  readonly reason: string
  /** The supported product role checked against its directory. */
  readonly category: ProductPackageCategory
}

/**
 * Exceptions to default runtime reachability, keyed by repository-relative package directory.
 * Optional integrations may be reached by an optional bundle without becoming default capabilities.
 */
export const PRODUCT_PACKAGE_POLICY: Readonly<Record<string, ProductPackagePolicy>> = {
  'packages/session-query/tool-session-list': { category: 'optional', reason: 'Explicitly grants model callers read access to runtime Workspace and Session metadata.' },
  'packages/host/authentication-desktop': { category: 'optional', reason: 'Mounted by the private Desktop Host with its parent-process credential, outside default Web profiles.' },
  'packages/core/agent-tool-presentation': { category: 'optional', reason: 'Deprecated selector retained for existing executor configurations.' },
  'packages/client/script-realm': { category: 'optional', reason: 'Script environment provider registry for explicitly selected Client integrations.' },
  'packages/client/script-realm-iframe': { category: 'optional', reason: 'Iframe execution provider registered only by an explicitly selected Client plugin.' },
  'packages/browser-use/browser-use': { category: 'optional', reason: 'Service definition used by explicitly selected browser providers.' },
  'packages/computer-use/computer-use': { category: 'optional', reason: 'Service definition used by explicitly selected computer providers.' },
  'packages/lsp/lsp': { category: 'optional', reason: 'Service definition for deployment-configured language servers.' },
  'packages/lsp/lsp-stdio': { category: 'optional', reason: 'Requires an explicit server list and language-server executables.' },
  'packages/lsp/tool-lsp': { category: 'optional', reason: 'Model tools selected together with a configured LSP provider.' },
  'packages/core/tool-executor-catalog': { category: 'optional', reason: 'Catalog device presentation selected by explicit configuration.' },
  'packages/session/tool-session-control': { category: 'optional', reason: 'Cross-Session messaging enabled explicitly on the disabled dsh-web-app row.' },
  'packages/session/session-persistence-sqlite': { category: 'optional', reason: 'Selected through global or profile Cordis patches; imports retained JSONL history on first open.' },
  'packages/subagent/subagent-dsh-sdk': { category: 'optional', reason: 'Requires an explicitly configured external DSH home.' },
  'packages/connector/linear': { category: 'optional', reason: 'Separately installed app plugin that requires the user to authorize a Linear account.' },
  'packages/connector/notion': { category: 'optional', reason: 'Separately installed app plugin that requires the user to authorize a Notion account.' },
  'packages/connector/tencent-docs': { category: 'optional', reason: 'Separately installed app plugin that requires the user to authorize a Tencent Docs account.' },
  'packages/connector/wecom': { category: 'optional', reason: 'Separately installed app plugin that requires wecom-cli and a user-authorized WeCom bot.' },
  'packages/connector/dingtalk': { category: 'optional', reason: 'Separately installed app plugin that downloads dws and requires a DingTalk account in an organization with CLI access.' },
  'packages/context/tmux-context': { category: 'optional', reason: 'Context contribution requiring a tmux pane.' },
  'packages/fs/tool-str-replace-editor': { category: 'optional', reason: 'Explicit alternative to the default filesystem editing tools.' },
  'packages/connector/feishu': { category: 'optional', reason: 'Separately installed app plugin: the Feishu CLI, its skills, and the account operations of a user-authorized Feishu account.' },
  'packages/connector/tencent-meeting': { category: 'optional', reason: 'Separately installed app plugin that requires tmeet and a user-authorized Tencent Meeting account.' },
  'packages/fs/fs-observation-policy': { category: 'optional', reason: 'Read-before-mutation guard that a deployment enables on the disabled dsh-base row.' },
  'packages/sdk/client': { category: 'sdk', reason: 'Published TypeScript embedding client runs in the consumer process.' },
  'packages/typert/generator': { category: 'build', reason: 'Build-time generation of type metadata.' },
  'packages/test-support/agent-loop-testkit': { category: 'test', reason: 'Published agent-loop test harness.' },
  'packages/test-support/tool-testkit': { category: 'test', reason: 'Shared tool definition and execution fixtures for tests and benchmarks.' },
  'packages/test-support/client-runtime': { category: 'test', reason: 'Published browser plugin test harness.' },
  'packages/test-support/llm-mock-server': { category: 'test', reason: 'Published model-provider test server.' },
  'packages/test-support/llm-replay': { category: 'test', reason: 'Published recorded-model replay harness.' },
  'packages/test-support/loader-smoke': { category: 'test', reason: 'Published plugin Loader smoke-test harness.' },
  'packages/test-support/remote-mock': { category: 'test', reason: 'Published typed Remote test proxies.' },
  'packages/test-support/session-snapshot': { category: 'test', reason: 'Published Session snapshot replay harness.' },
  'packages/client/web': { category: 'web-distribution', reason: 'Browser boot kernel bundled into the Web distribution.' },
  'packages/client/ui-dockkit': { category: 'web-distribution', reason: 'Layout library bundled into the Web distribution.' },
  'packages/util/package-manifest': { category: 'declarations', reason: 'Shared package metadata declarations have no runtime mount.' },
  'packages/agentsview/tool-agentsview': { category: 'optional', reason: 'Model tools over the local agentsview archive, mounted by explicitly configured deployments.' },
  'packages/util/plugin-market-index': { category: 'optional', reason: 'Market index validation backing the boot plugin-market host plugin; the fork keeps the host plugin without the generator app.' },
  'packages/av/tool-av': { category: 'optional', reason: 'Automic Vault tool mounted by explicitly configured deployments.' },
  'packages/browser/tool-browser': { category: 'optional', reason: 'Browser tool mounted by explicitly configured deployments.' },
  'packages/code-runtime/code-runtime-kernels': { category: 'optional', reason: 'Kernel provider mounted by explicitly configured deployments.' },
  'packages/codebase-memory/tool-codebase-memory': { category: 'optional', reason: 'Model tools over the codebase-memory graph, mounted by explicitly configured deployments.' },
  'packages/debug/dap': { category: 'optional', reason: 'DAP debug seam mounted by explicitly configured deployments.' },
  'packages/debug/tool-debug': { category: 'optional', reason: 'Model tools over the DAP debug seam, mounted by explicitly configured deployments.' },
  'packages/edit/tool-edit': { category: 'optional', reason: 'Multi-mode single-file editor mounted by explicitly configured deployments.' },
  'packages/examples/agent-spine-demo': { category: 'optional', reason: 'Demo spine assembled by explicitly configured example deployments.' },
  'packages/git/tool-git': { category: 'optional', reason: 'Agentic git tools mounted by explicitly configured deployments.' },
  'packages/graph/graph-control': { category: 'optional', reason: 'Supervision graph control service mounted by explicitly configured deployments.' },
  'packages/graph/graph-executor': { category: 'optional', reason: 'Graph operator executor mounted by explicitly configured deployments.' },
  'packages/graph/graph-host': { category: 'optional', reason: 'Agent Graph host plugin mounted by explicitly configured deployments.' },
  'packages/graph/graph-projection': { category: 'optional', reason: 'Session graph projection consumed by the Web distribution and explicit deployments.' },
  'packages/graph/graph-stream': { category: 'optional', reason: 'Graph stream executor mounted by explicitly configured deployments.' },
  'packages/graph/graph-wakes': { category: 'optional', reason: 'Graph wake scheduler mounted by explicitly configured deployments.' },
  'packages/graph/tool-graph': { category: 'optional', reason: 'Model tools over the supervision graph, mounted by explicitly configured deployments.' },
  'packages/logseq/tool-logseq': { category: 'optional', reason: 'Logseq CLI tools mounted by explicitly configured deployments.' },
  'packages/memory/tool-memory': { category: 'optional', reason: 'Model tools over the memory store, mounted by explicitly configured deployments.' },
  'packages/openwiki/openwiki-core': { category: 'optional', reason: 'OpenWiki generation engine used by the tool under explicit configuration.' },
  'packages/openwiki/tool-openwiki': { category: 'optional', reason: 'Model tools over the OpenWiki engine, mounted by explicitly configured deployments.' },
  'packages/orchestration/policy': { category: 'optional', reason: 'Config-driven fan-out policy mounted by explicitly configured deployments.' },
  'packages/skill/skill-plugin-use': { category: 'optional', reason: 'Host-plane skill advice provider mounted by explicitly configured deployments.' },
  'packages/subagent/tool-subagent-report': { category: 'optional', reason: 'Continuable child report tool mounted by explicitly configured deployments.' },
  'packages/client/config': { category: 'declarations', reason: 'Types of browser-synced plugin configuration; Client Modules implements them and plugins import them type-only.' },
}
