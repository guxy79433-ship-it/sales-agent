# Sales Agent - AI自动化获客系统

基于Claude Code Skill + Playwright的智能获客Agent，自动化运营闲鱼和小红书，引导用户添加微信。

## 快速开始

```bash
cd /Volumes/文档/githubProject/sales-agent
npm install
```

复制 `config.example.json` 为 `config.json`，填入你的微信号：

```bash
cp config.example.json config.json
```

```bash
# 1. 先登录（打开浏览器扫码）
node actions/login.js xianyu
node actions/login.js xiaohongshu

# 2. 检查消息
node actions/check.js xianyu messages

# 3. 让Claude帮你写帖子，或直接发帖
echo '{"title":"帖子标题","content":"帖子正文"}' | node actions/post.js xianyu

# 4. 回复消息
echo '{"targetIndex":0,"text":"你好，免费的，上yunagent.top直接用"}' | node actions/reply.js xianyu message
```

## ⚡ 双模架构（API + 浏览器）

现已集成 [cv-cat/XianYuApis](https://github.com/cv-cat/XianYuApis) + [cv-cat/Spider_XHS](https://github.com/cv-cat/Spider_XHS) 的 API 能力：

```bash
# 安装 API 桥接层（可选，但推荐）
bash bridge/setup.sh

# 之后所有操作自动使用 API 优先模式
node actions/check.js xianyu messages --mode auto
```

API 模式通过逆向平台协议直接发送请求，无需浏览器，速度快、资源低。浏览器模式作为稳定兜底。

## 文件说明

- `skill.md` — Claude Code技能定义（核心文件）
- `config.json` — 配置你的微信号等信息
- `knowledge/product.md` — 产品知识库，Claude写内容时的素材
- `brain/` — AI的内容创作和回复策略指南
- `bridge/` — **[新]** API桥接层（Python），集成cv-cat系列项目
- `platforms/` — 闲鱼和小红书的浏览器操作脚本（Playwright兜底）
- `actions/` — 登录/发帖/检查/回复 的具体操作脚本 [支持API/Browser双模]

## 工作方式

- **大脑** = Claude AI（写内容、做决策）
- **手** = Playwright脚本（浏览器操作）
- **眼** = check.js（检测新消息和评论）

## 常见问题

**Q: 需要一直开着电脑吗？**
A: 不需要。发帖是点状的，评论回复可以攒一批一起回。只有需要实时回复时才需要保持在线。

**Q: 会不会被封号？**
A: 脚本已内置反检测措施（随机延迟、人类行为模拟）。但建议保持合理的操作频率（不超过日上限），发布前人工确认。

**Q: 为什么发布按钮不自动点？**
A: 安全设计。脚本会帮你填写好所有内容，但最后一步的"发布"按钮需要你手动确认，防止AI生成的内容不合适被发布。
