# DeepSeek Harness

[English](README.md) | 中文

DeepSeek Harness（`dsh`）是由 [DeepSeek AI](https://deepseek.com) 开发的开源 agent harness（智能体框架）。

它构建于**一切皆插件**的架构之上，由 [Cordis](https://github.com/cordiverse/cordis) 驱动，其设计参见论文 [_A Programming Paradigm for Spatiotemporal Composability_](https://arxiv.org/abs/2608.25512)。

本 fork（`hy-sde/deepseek-harness`）跟踪上游 [deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness)，在其之上新增 **1,092 个提交的能力**——**40 个 fork 独有的能力包**、超过 **51.7 万行新增代码**——并通过持续回移上游修复保持同步（dsh-v0.3.0-rc.1 已于 2026-12-13 合入）。

![以产品视角看这个 fork：相对上游的能力与定制](.github/assets/fork-brief.png)

用户能实际感受到的：

- **面向局域网自用**——所有模型路由都指向 LAN/Tailscale 推理服务（零云提供方）；账号登录机制已从代码库删除，网络搜索运行在免凭据的公共引擎上。
- **fork 依赖，精简表面**——24 个包以源码内置副本形式放在 `vendor/`；133 个上游包与 4 个额外应用被移除——约 5,600 个文件、72.7 万行无需再回移的上游代码。
- **局域网路由，刻意收窄的窗口**——默认 atlas-spark 路由以 256K token 窗口提供 qwen3.8-flash-next-atlas；GLM-5.3 局域网路由以 bf16（完整 16 位）权重保留刻意收紧的 160K 窗口，其他局域网路由可达 1M；压缩流程会自动修剪工具输出，并把长对话折叠为可恢复的摘要。
- **冷启动类型检查快 7.7 倍**——在 337 个项目的 monorepo 上从 54 秒降到 7 秒，输出经字节级一致性验证；同一 Go 原生编译器还驱动编辑器的语言服务。
- **整仓代码智能**——知识图谱一步回答「谁在调用它」、路由与架构问题，无需反复 grep 加阅读。
- **每次推送都有独立评审**——并行评审 agent 将发现按 P0–P3 分级，并以 ship / no-ship 结论为推送把关。
- **Agent 重启后依然存活**——持久化对话将转录保存在存储中，可从任意节点分叉重试，而非重放。
- **精心维护的项目记忆**——决策、偏好与经验跨会话留存，并注入后续工作。
- **提示词精简，能力不缩水**——持久化 Python/TypeScript 内核、可过反爬检测的隐身浏览器、真正的 DAP 调试器，以及 42 个按 agent 预设范围挂载的专用工具包。

文档位于仓库内：[docs/architecture.zh.md](docs/architecture.zh.md) 描述组合结构，[docs/](docs/) 收存子系统、指南与操作手册页面。

## 开发者预览

DeepSeek Harness 处于 _开发者预览_ 阶段，正在快速迭代。**未来将出现破坏兼容性的变更。**

运行本项目前，请阅读[安全说明](SAFETY.zh.md)。

<a id="run"></a>

## 运行

### 通过 `npm` 运行

安装 `Node.js`，然后运行：

```sh
npx @deepseek-ai/dsh web
```

该命令默认会在 `http://127.0.0.1:3080` 启动 Web UI，本机启动时还会用默认浏览器打开页面。通过 SSH 启动时只打印宿主机 URL，因为本地转发地址由 SSH 客户端或编辑器持有。传入 `--no-open` 可仅运行服务器而不打开浏览器。详见 [Web UI 指南](docs/user/guide/index.zh.md)。

<a id="run-from-source"></a>

### 从源码运行

如需从仓库源码运行：

```sh
git clone https://github.com/hy-sde/deepseek-harness.git
cd deepseek-harness
pnpm install
pnpm run build
pnpm dsh web
```

`pnpm run build` 会准备仓库产物。`pnpm dsh web` 会直接使用这些已构建产物，不会重新构建。

## 社区与支持

- 通过 [GitHub Discussions](https://github.com/deepseek-ai/deepseek-harness/discussions) 提交反馈或 bug 报告。
- 为你的插件仓库添加 [`dsh-plugin`](https://github.com/topics/dsh-plugin) 话题，便于被发现。
- 欢迎加入 DeepSeek Harness 企微群！扫描下方二维码填写入群问卷，小助手会定期发送入群邀请。

<table>
  <thead>
    <tr>
      <th align="center">入群问卷</th>
      <th align="center">微信公众号</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td align="center"><a href="https://trtgsjkv6r.feishu.cn/share/base/form/shrcnIt5twSVdLGD52KJBckGCgg"><img src="https://cdn.deepseek.com/harness/readme/community-wecom-survey.png" alt="DeepSeek Harness 入群问卷二维码" width="180" height="180"></a></td>
      <td align="center"><img src="https://cdn.deepseek.com/harness/readme/community-wechat-official-account.png" alt="DeepSeek Harness 团队微信公众号二维码" width="180" height="180"></td>
    </tr>
  </tbody>
</table>

## 参与贡献

参见 [CONTRIBUTING.md](CONTRIBUTING.zh.md)。

## 开发

请先阅读[开发指南](docs/development.zh.md)与[架构文档](docs/architecture.zh.md)。

`pnpm run dev:web` 会在一个终端里完成构建、启动，并在源码修改时重建 client bundle；`make help` 列出 Web 与 Desktop 对应的 Make target。完整表格见开发指南的「应用命令」一节。

面向 agent：请遵循 [AGENTS.md](AGENTS.md)。

## 引用

```bibtex
@misc{deepseek-harness2026,
  title={DeepSeek Harness: Everything is a Plugin},
  author={DeepSeek-AI},
  year={2026},
  publisher={GitHub},
  howpublished={\url{https://github.com/deepseek-ai/deepseek-harness}},
}
```

## 许可证

[MIT](LICENSE)

第三方依赖及其许可证见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
