# @inhai/cli

[个人主页](https://inhai.wiki/) · [Agent 安装指南](https://inhai.wiki/readme.md) · [npm](https://www.npmjs.com/package/@inhai/cli) · [GitHub](https://github.com/inhai-wiki/cli)

一份可以安装的个人说明书。把银海的写作习惯和产品判断方法带进你的项目。

写产品首页时，我会先问三个问题。用户手上有什么？他要做哪一步？做完能拿到什么？

比如一个小程序支持上传照片并生成文案，介绍可以写成「拍一张照片，生成一篇小红书笔记草稿。」

## 从一句话开始

需要 Node.js 20 或更新版本。在项目目录运行以下命令，先阅读，再决定是否安装。

```sh
npx @inhai/cli
```

交互式菜单提供阅读、安装和工具指引。直接回车可以退出。也可以单独执行命令。

```sh
npx @inhai/cli list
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

## 两份可选的 Skill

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

## 移除与更新

```sh
npx @inhai/cli remove writing --dry-run
npx @inhai/cli remove writing
npx @inhai/cli remove context --agent claude
```

安装和移除仅处理当前目录下相应的 Skill 文件。重复添加同版内容不会写入文件。如遇不同内容或符号链接，操作会停止。更新前请先对比本地修改，再用原版本移除旧内容，或手动备份后移走原文件。

CLI 随包提供 Markdown 内容，无运行时依赖。查看和安装 Skill 在本地完成，不读取你的对话、不上传项目资料，也不执行第三方安装脚本。首次通过 npx 获取包需要访问 npm。运行 Agent 时，请遵循所用客户端的数据与权限设置。

## 可选扩展

[inhai-wiki/skills](https://github.com/inhai-wiki/skills) 独立维护扩展目录和安装规范。安装 CLI 只会带上本页列出的两份内置 Skill。
