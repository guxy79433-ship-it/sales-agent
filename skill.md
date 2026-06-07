# Sales Agent Skill

AI自动化获客销售Agent，通过Playwright操控闲鱼和小红书网页版，实现自动发帖、评论回复、私信互动，最终引导用户添加微信。

## 技能概述

这个技能让你使用Claude作为"大脑"来驱动浏览器自动化作为"手"，在两个平台上执行获客运营。Claude负责决策（写什么内容、怎么回复），Playwright脚本负责执行（点击、输入、提交）。

### 核心能力
- **内容创作与发布**：AI撰写符合平台调性的帖子，自动填写并发布
- **评论监控与回复**：定期检测新评论，AI生成个性化回复
- **私信互动**：回复用户私信，引导添加微信
- **会话管理**：Cookie持久化，一次扫码登录后持续复用

### 平台支持
| 平台 | 状态 | 日发帖上限 | 日回复上限 |
|------|------|-----------|-----------|
| 闲鱼 | ✅ | 5 | 30 |
| 小红书 | ✅ | 3 | 20 |

## 工作流程

### 完整获客流程
```
1. 登录（一次性）  → 扫码登录，Cookie自动保存
2. 发帖（每天）    → AI写内容 → 浏览器自动填充表单
3. 检查（每小时）  → 检测新评论/私信 → 输出JSON
4. 回复（按需）    → AI读评论 → 生成个性化回复 → 浏览器发送
5. 转化（自然）    → 提供价值后引导加微信
```

### 具体命令

#### 登录（首次使用）
```
cd /Volumes/文档/githubProject/sales-agent
node actions/login.js xianyu     # 闲鱼登录
node actions/login.js xiaohongshu  # 小红书登录
```
会打开浏览器，扫码登录后自动保存Cookie。

#### 发帖
```
# 闲鱼发帖
echo '{"title":"标题","content":"帖子内容"}' | node actions/post.js xianyu

# 小红书发帖
echo '{"title":"标题","content":"帖子内容"}' | node actions/post.js xiaohongshu
```

#### 检查新消息
```
node actions/check.js xianyu messages   # 闲鱼私信
node actions/check.js xianyu comments   # 闲鱼评论
node actions/check.js xiaohongshu messages
node actions/check.js xiaohongshu comments
```

#### 回复
```
echo '{"targetIndex":0,"text":"回复内容"}' | node actions/reply.js xianyu message
echo '{"targetIndex":0,"text":"回复内容"}' | node actions/reply.js xianyu comment
```

## Claude Agent 使用指南

当你被调用为此技能时，按以下规则行动：

### 1. 读取上下文
首先读取这些文件了解当前状态：
- `knowledge/product.md` — 产品知识库
- `brain/content-prompt.md` — 内容创作指南
- `brain/reply-prompt.md` — 回复策略指南
- `config.json` — 账号配置（检查wechat_id是否已填写）

### 2. 理解用户意图
用户的请求可能是：
- "帮我写一篇闲鱼帖子" → 直接创作内容，输出JSON格式
- "帮我检查有没有新消息" → 执行check命令，分析结果
- "有人问XXX，怎么回复" → 参考reply-prompt.md生成回复
- "分析今天的运营数据" → 读取session日志给出建议

### 3. 执行操作
- 所有浏览器操作通过 `node actions/*.js` 脚本执行
- Claude自身负责：创作内容、分析消息、生成回复、策略决策
- 脚本负责：浏览器操作、Cookie管理、表单填写

### 4. 安全规则
- 不要修改config.json中的平台URL和选择器
- 不要超过每日发布上限
- 首次使用前确认config.json中的wechat_id已填写真实微信号
- 发布前人工确认（脚本填写内容后不自动点击发布按钮）
- 检测到封号/验证码等异常时立即停止并报告

## 双模架构：API + 浏览器

本项目现已集成 cv-cat 系列项目（XianYuApis + Spider_XHS），支持两种运行模式：

| 模式 | 原理 | 速度 | 资源 | 稳定性 |
|------|------|------|------|--------|
| **API 模式** | 逆向平台 HTTP/WebSocket 协议，直接发送请求 | 快 | 低 | 中（签名可能过期） |
| **浏览器模式** | Playwright 操控真实浏览器，模拟人类操作 | 慢 | 高 | 高（模拟真人行为） |

```
Claude AI (大脑)
    │
skill.md ← knowledge/product.md + brain/*.md
    │
actions/*.js ──→ [auto模式] ──→ bridge/*.py ──→ cv-cat API (快速)
    │                │
    │                └──→ (fallback) platforms/*.js ──→ Playwright 浏览器
    │
lib/browser.js (反检测/人类行为模拟)
```

### 安装 API 桥接层（可选）
```bash
bash bridge/setup.sh
```
这会自动克隆 cv-cat 仓库并配置 Python 虚拟环境。安装后，check 和 reply 命令默认使用 `auto` 模式（API 优先，失败时回退浏览器）。

### 手动指定运行模式
```bash
# 强制 API 模式
node actions/check.js xianyu messages --mode api

# 强制浏览器模式（原行为）
node actions/check.js xianyu messages --mode browser

# 自动模式（默认）
node actions/check.js xianyu messages --mode auto
```

## 项目文件结构
```
sales-agent/
├── skill.md                    # 本文件 — Claude Code技能定义
├── config.json                 # 账号/微信/平台/API模式配置
├── package.json                # Node依赖
├── knowledge/
│   └── product.md              # 产品知识库（Claude的素材来源）
├── brain/
│   ├── content-prompt.md       # 内容创作策略
│   └── reply-prompt.md         # 回复策略
├── lib/
│   └── browser.js              # 浏览器管理 + 反检测
├── bridge/                     # [新] API桥接层
│   ├── setup.sh                # 一键安装cv-cat项目+Python环境
│   ├── index.js                # Node.js桥接模块
│   ├── xianyu_api.py           # 闲鱼API Python封装
│   └── xhs_api.py              # 小红书API Python封装
├── platforms/                  # 浏览器模式（Playwright DOM操作）
│   ├── xianyu.js               # 闲鱼DOM选择器与操作
│   └── xiaohongshu.js          # 小红书DOM选择器与操作
├── actions/
│   ├── login.js                # 登录脚本（扫码）
│   ├── post.js                 # 发帖脚本
│   ├── check.js                # 消息/评论检查 [支持双模]
│   ├── reply.js                # 回复脚本 [支持双模]
│   └── monitor.js              # 后台监控守护进程
└── session/                    # Cookie/截图自动保存
```

## 首次使用步骤

### Step 1: 安装依赖
```bash
cd /Volumes/文档/githubProject/sales-agent
npm install
```

### Step 2: 配置
编辑 `config.json`，将 `wechat_id` 改为你的真实微信号。

### Step 3: 登录平台
```bash
node actions/login.js xianyu
node actions/login.js xiaohongshu
```
浏览器打开后，手动扫码登录。登录成功后Cookie会自动保存到 `session/` 目录。

### Step 4: 开始运营
回到Claude Code，输入 `/sales-agent` 开始使用。

## 日常运营模式

### 模式A：手动（推荐新手）
每天在Claude Code中对话：
- "帮我写一篇闲鱼帖子，角度用避坑省钱"
- "检查闲鱼有没有新评论"
- "有人评论说'这个准吗'，帮我回复"

### 模式B：半自动（熟悉后）
使用 `/loop` 让Agent定时检查：
```
/loop 3h /sales-agent 检查闲鱼和小红书的新消息，有需要回复的帮我写回复
```

### 模式C：定时任务（稳定运营后）
设置cron每天定时发帖：
```
/schedule "每天早上10点，帮我写一篇小红书帖子并发到闲鱼和小红书"
```
