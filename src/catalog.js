import { readFileSync } from 'node:fs'

export const { version, homepage } = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8')
)

// Built-ins remain available without contacting the extension catalog.
export const items = [
  {
    id: 'writing',
    name: 'inhai-writing',
    title: '科技产品写作',
    description: '从场景、动作和结果出发，改写产品介绍、更新日志或案例。',
    example: '我们做了一个拍照生成小红书笔记草稿的小程序。请帮我写一句首页介绍。'
  },
  {
    id: 'context',
    name: 'inhai-context',
    title: '银海的工作偏好',
    description: '按需参考我的写作、产品判断与界面设计习惯。',
    example: '帮我评审这个首页，指出手机用户最难完成的一步。'
  }
]

export const tools = [
  {
    id: 'bailian', title: '阿里云百炼 CLI', description: '调用模型、管理应用与工作流',
    url: 'https://help.aliyun.com/zh/model-studio/cli/installation',
    install: 'npm install -g bailian-cli'
  },
  {
    id: 'lark', title: '飞书 CLI', description: '连接飞书文档、表格与协作工具',
    url: 'https://github.com/larksuite/cli'
  },
  {
    id: 'github', title: 'GitHub CLI', description: '管理仓库、议题与合并请求',
    url: 'https://cli.github.com/'
  }
]

export function lookup(id) {
  const item = items.find(item => item.id === id || item.name === id)
  if (!item) throw new Error('请选择已有的 Skill。运行 npx @inhai/cli list 查看可用名称。')
  return item
}
