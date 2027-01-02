# 维护 @inhai/cli

这里的 `package.json` 管理版本与 npm 发布清单，`src/catalog.js` 管理对用户和 Agent 展示的目录。使用 Node.js 内置模块，无需安装开发依赖。

## 目录分工

| 位置 | 内容 |
| --- | --- |
| `bin/` | 终端入口和参数 |
| `src/` | 目录、读取和安装逻辑 |
| `content/skills/` | 随 npm 包发布的内置技能 |
| `test/` | 临时目录内的 CLI 行为测试 |
| `scripts/` | 发布清单与网站安装指南校验 |

网站单独部署。扩展提交到 [inhai-wiki/skills](https://github.com/inhai-wiki/skills)，避免 CLI 因扩展更新而重复发版。第三方工具在命令行中展示官方来源。

## 本地验证

在仓库根目录执行以下命令。最后一行只显示安装计划。

```sh
node bin/inhai.js
node bin/inhai.js list --json
node bin/inhai.js add writing --dry-run
```

## 增加内置 Skill

1. 新建 `content/skills/inhai-<id>/SKILL.md`。沿用同级文件的 YAML 结构。`name` 与目录同名，`description` 写清触发场景。
2. 在 `src/catalog.js` 的 `items` 里补全 `id`、`name`、`title`、`description` 和 `example`。使用简短、唯一的小写英文 ID。
3. 把文件的完整相对路径加入 `package.json` 的 `files` 白名单。当前安装器只处理单个 `SKILL.md`。如果内容需要其它文件，请先扩展安装器和测试。
4. 给 `README.md` 补一条能复现的例子，检查是否包含私人配置、客户资料、未授权内容或凭据。
5. 要增加第三方工具，只需更新 `src/catalog.js` 中的 `tools`，保留原作者的官方链接。CLI 只展示工具说明。

## 更新可选扩展

扩展和展示案例在 [inhai-wiki/skills](https://github.com/inhai-wiki/skills) 维护。官网发布 [机器可读目录](https://inhai.wiki/skills/registry.json) 后，CLI 会在下次查询时读取。常规扩展更新无需发 npm 版本。

`src/registry.js` 校验 `inhai-skills-v1` 格式和路径。扩展安装清单仅包含入口、客户端配置和参考文档。`metadata.json` 与 `cases/*.json` 只用于生成目录和网页。测试通过临时目录与离线响应验证网络请求、项目文件、哈希和冲突处理。

`src/extensions.json` 是随包发布的离线快照。更新快照时，从已审核的目录选取条目，保留完整提交号和安装文件的 SHA-256。在检出对应提交的仓库旁运行 `node scripts/check-extensions.js ../skills`。检查从 Git 对象读取原始文件，不执行扩展代码。

## 检查和打包

```sh
npm test
npm run check:pack
npm pack --ignore-scripts
```

在临时目录中安装本地压缩包，核对安装、重复安装、移除和 Agent 读取结果。发布时只使用已审核的压缩包。`npm publish --dry-run` 只做演练，不会保留名称或版本。

## 后续版本

修复问题时将版本的第三段加一，新增兼容的命令或 Skill 时将第二段加一并归零第三段。保留已经对外发布的 ID。检查版本、账号和完整文件清单，确认后再发布。

## 对齐官网指南

发布前在网站工作区准备好对应版本的 `llms.txt`，然后在 CLI 仓库执行以下检查。命令只读文件，不访问网络。路径换成实际位置。

```sh
npm run check:guide -- /path/to/site/llms.txt
```

确认 npm 可匿名安装、版本与源码标签一致后，再部署网站指南。只有 `llms.txt` 一份正文，`/readme.md` 是它的公开入口。
