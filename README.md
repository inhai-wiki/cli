# @inhai/cli

[个人主页](https://inhai.wiki/) · [Agent 安装指南](https://inhai.wiki/readme.md) · [npm](https://www.npmjs.com/package/@inhai/cli) · [GitHub](https://github.com/inhai-wiki/cli)

一份可以安装的个人说明书。把银海的写作习惯和产品判断方法带进你的项目。

写产品首页时，我会先问三个问题。用户手上有什么？他要做哪一步？做完能拿到什么？

比如一个小程序支持上传照片并生成文案，介绍可以写成“拍一张照片，生成一篇小红书笔记草稿。”

## 从一句话开始

需要 Node.js 20 或更新版本。在项目目录运行以下命令，先阅读，再决定是否安装。

```sh
npx @inhai/cli
```

交互式菜单提供阅读、安装和工具指引。直接回车可以退出。也可以单独执行命令。

```sh
npx @inhai/cli list
npx @inhai/cli search 动画
npx @inhai/cli show writing
npx @inhai/cli add writing --dry-run
npx @inhai/cli add writing
```

在这个项目的 Codex 会话中输入以下示例，把产品资料换成自己的初稿。

```text
$inhai-writing 我们做了一个拍照生成小红书笔记草稿的小程序。请帮我写一句首页介绍。
```

## 直接使用 inhai 命令

如果经常用，可以全局安装 CLI。进入想要使用的项目后再添加 Skill。

```sh
npm install -g @inhai/cli
inhai list
```

## CLI 版本提醒

从 0.2.1 起，每次在线运行都会向 npm 查询 `@inhai/cli` 的最新稳定版。有新版时，终端会显示当前版本和目标版本。输入 `y` 确认，直接回车保留当前版本并继续。已是最新版、断网或查询超时都会照常运行。

- 全局安装的 `inhai` 会在原安装目录升级，然后用新版执行本次命令。通过 `npx` 或源码运行时，确认后仅临时使用新版，保留项目依赖和全局安装。
- `--json` 有新版时会增加 `cliUpdate`，包含 `current`、`latest` 和 `command`。Agent 应先取得用户确认再升级。管道、CI 和 `--dry-run` 只提示，不会询问或安装。
- 设置 `INHAI_NO_UPDATE_CHECK=1` 可以单独关闭版本检查。`--offline` 或 `INHAI_OFFLINE=1` 可关闭全部联网请求。

`inhai update` 仍用于检查项目里已安装的扩展。

## 两份内置 Skill

| 名称 | 适合的任务 |
| --- | --- |
| `writing` | 写产品介绍、版本更新、案例和界面文案 |
| `context` | 按需参考银海的写作偏好、产品判断和视觉取向 |

`context` 作为独立的 Skill 按需调用，保留项目已有的 `AGENTS.md` 和 `CLAUDE.md`。两份 Skill 都可独立使用。

| 目标 | 命令 | 写入当前项目的路径 |
| --- | --- | --- |
| [Codex](https://developers.openai.com/codex/skills/) | `npx @inhai/cli add writing` | `.agents/skills/inhai-writing/SKILL.md` |
| [Claude Code](https://code.claude.com/docs/en/skills) | `npx @inhai/cli add context --agent claude` | `.claude/skills/inhai-context/SKILL.md` |

在 Claude Code 中可以试试 `/inhai-context 帮我评审这个首页，指出手机用户最难完成的一步。` 如果当前会话没发现新技能，请在同一个项目重新打开会话。

## 让 Agent 读取

```sh
npx @inhai/cli list --json
npx @inhai/cli show context --json
npx @inhai/cli add context --agent codex --dry-run --json
npx @inhai/cli tools --json
```

`--json` 使 CLI 将结果写入标准输出。失败时错误对象写入标准错误，进程返回非零状态。非交互环境下无参数等同于 `list`。`tools` 列出第三方工具的官方文档，需自行选择安装、登录和授权。

## 在线扩展

从 0.2.0 起，`list`、`search` 和扩展的 `show`、`add` 会读取 [Skills 目录](https://inhai.wiki/skills/registry.json)。搜索在本地完成。新扩展上线后，无需重新安装 CLI。查看[案例墙](https://inhai.wiki/skills/)了解实际用法。

以[动画提示词优化](https://inhai.wiki/skills/animation-prompt-optimizer/)为例。在项目根目录运行，短名 `animation` 和全名 `animation-prompt-optimizer` 均可使用。

```sh
inhai search 动画
inhai show animation
inhai add animation --dry-run
inhai add animation
```

安装后可以在 Codex 中这样试用。Claude Code 的调用前缀改为 `/`。

```text
$animation-prompt-optimizer 黏土小熊把最后一颗星星送给朋友，有点舍不得。固定机位，六秒，无对白。请分别给出首帧和视频提示词。
```

CLI 从 `inhai-wiki/skills` 的指定提交读取入口、参考文档和客户端配置，核对 SHA-256 后再写入。首次安装同时在该扩展目录写入 `.inhai-install.json`，记录所安装的版本和文件，供更新和离线移除使用。CLI 不执行扩展代码，不上传项目内容。

## 检查更新和移除

```sh
inhai update
inhai update animation --dry-run
inhai update animation --apply
inhai update --agent claude --apply
inhai remove animation --dry-run
inhai remove animation
inhai remove writing
```

- `update` 默认只检查当前项目中通过本版 CLI 安装、仍在在线目录中的扩展。指定 `--apply` 才更新，无名称时检查或更新全部。指定 `--dry-run` 始终只预览。
- 默认操作 Codex。Claude Code 使用 `--agent claude`。每个扩展独立校验和写入。遇到本地修改、文件冲突或链接时停止，请先对比并备份。对同一版本重复运行 `add` 可补回缺失的文件。
- 手动安装或其他工具安装的扩展没有安装记录，继续用原工具更新。内置 Skill 随 CLI 版本发布。切换内置 Skill 版本前，请先备份本地文件并用原版本移除。
- `list --offline` 和 `search 动画 --offline` 使用随包快照。也可设置 `INHAI_OFFLINE=1`。网络不可用时，目录查询会回退到快照，`--json` 输出中的 `registry` 为 `offline`。正常在线时为 `live`。更新需要在线目录，下载需要访问 GitHub。读取和安装内置 Skill、移除已安装的扩展均可在本地完成。
