# @hy-sde-org/effect

A **trimmed source fork** of [`effect`](https://github.com/Effect-TS/effect) (`packages/effect` at commit `fc8c54436e6cc7ceb7dfa7ff44de81100c2953c5` (`effect@4.2.1`)), carrying only the combinator core that the [DeepSeek Harness](https://github.com/hy-sde) and its plugins consume:

- `Effect` (core combinators, `gen`, `scoped`, `acquireRelease`, promise boundaries, `race`/`raceFirst`, `timeout`/`timeoutOption`, `try`/`tryPromise`, `match`)
- `Cause`, `Exit`, `Deferred`, `Data`, `Scheduler` (incl. `Scheduler.MixedScheduler`), and `Supervisor`
- Their closed dependency set: `Option`, `Result`, `Context`, `Layer`-free `Logger`/`LogLevel`, `Clock`, `Duration`, `Fiber`/`Scope` surfaces, `Equal`/`Hash`, `Order`/`Equivalence`, `Predicate`/`Function`/`Tuple`/`Struct`/`Iterable`/`Record`/`Array` helpers, and the untouched fiber interpreter (`internal/effect.ts`). The `Layer` constructor on `Logger`, `ErrorReporter` and `Supervisor` is trimmed, as are the `Effect` APIs that need `Layer`, scheduled repetition, request batching, metrics or transactions.

Removed relative to upstream (89% smaller: 63 files / ~67k lines vs 904 files / ~617k): `Schema`, `Stream`/`Sink`/`Channel`, `Layer`, `Schedule`, `Request`/`RequestResolver`, `Metric`, transactional refs (`Tx*`), `Config`, `Platform` filesystem/network/HTTP subsystems, persistence, and their internals. The fiber runtime itself is unmodified, so behavior for the kept surface matches upstream 4.2.1.

MIT-licensed, © the Effect-TS authors (see `LICENSE`). This is **not** a general-purpose republish of `effect` — the removed surface is deliberately absent. Use upstream `effect` unless you specifically want this trimmed core.
