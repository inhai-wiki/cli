# 维护 @inhai/cli

网站和 CLI 各自维护。这里的 `package.json` 管理版本与 npm 发布清单，`src/catalog.js` 管理对用户和 Agent 展示的目录。第一版使用 Node.js 内置模块，无需安装开发依赖。

## 本地验证

在仓库根目录执行以下命令。最后一行只显示安装计划。

```sh
node bin/inhai.js
node bin/inhai.js list --json
node bin/inhai.js add writing --dry-run
```

## 增加一份 Skill

1. 新建 `content/skills/inhai-<id>/SKILL.md`。沿用同级文件的 YAML 结构。`name` 与目录同名，`description` 写清触发场景。
2. 在 `src/catalog.js` 的 `items` 里补全 `id`、`name`、`title`、`description` 和 `example`。使用简短、唯一的小写英文 ID。
3. 把文件的完整相对路径加入 `package.json` 的 `files` 白名单。当前安装器只处理单个 `SKILL.md`。如果内容需要其它文件，请先扩展安装器和测试。
4. 给 `README.md` 补一条能复现的例子，检查是否包含私人配置、客户资料、未授权内容或凭据。
5. 要增加第三方工具，只需更新 `src/catalog.js` 中的 `tools`，保留原作者的官方链接。CLI 只展示工具说明。

## 检查和打包

```sh
npm test
npm run check:pack
npm pack --ignore-scripts
```

在临时目录中安装本地压缩包，核对安装、重复安装、移除和 Agent 读取结果。发布时只使用已审核的压缩包。`npm publish --dry-run` 只做演练，不会保留名称或版本。

## 后续版本

修复问题时将版本的第三段加一，新增兼容的命令或 Skill 时将第二段加一并归零第三段。保留已经对外发布的 ID。检查版本、账号和完整文件清单，确认后再发布。项目不自动推送或发布。
