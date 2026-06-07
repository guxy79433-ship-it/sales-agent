# 图片库

发帖时自动从这里随机选取对应类型的图片。

## 目录结构

```
images/
├── babies/           宠物面板截图
├── analysis/         AI打书分析结果截图
├── comparison/       打书前后对比图
├── knowledge/        干货知识图（技能冲突/位置图/流程图）
├── covers/           小红书封面模板
└── chat_records/     用户反馈/聊天记录截图
```

## 文件命名约定

格式：`{分类}-{描述}-{序号}.png`

### 规则

| 部分 | 说明 | 示例 |
|------|------|------|
| 分类 | 所属文件夹名 | `baby` |
| 描述 | 英文简短描述，用 `-` 连接 | `8skill-xuemi` |
| 序号 | 两位数字，从 01 开始 | `01` |

### 各类别命名示例

```
babies/
  baby-8skill-xuemi-01.png          8技能须弥宝宝
  baby-6skill-quanhong-01.png       6技能全红攻宠
  baby-jingtai-pili-01.png          净台力劈双特殊
  baby-riyouzi-bb-01.png            日游神胚子
  baby-huayao-7skill-01.png         画魂7技能

analysis/
  analysis-dashu-result-01.png      打书分析结果
  analysis-skill-conflict-01.png    技能冲突检测结果
  analysis-probability-01.png       概率预测结果
  analysis-gailu-chart-01.png       概率图表

comparison/
  comparison-before-after-01.png    打书前后对比
  comparison-diaoshu-01.png         掉书惨案
  comparison-success-01.png         成功案例对比

knowledge/
  knowledge-skill-map-01.png        技能位置图
  knowledge-conflict-table-01.png   技能互斥表
  knowledge-3tu-diff-01.png         三张图区别
  knowledge-qiantui-houtui-01.png   前推后推原理

covers/
  cover-redbook-template-01.png     小红书封面
  cover-dashu-guide-01.png          打书攻略封面
  cover-bikeng-01.png               避坑封面

chat_records/
  chat-user-thanks-01.png           用户感谢截图
  chat-user-ask-01.png              用户咨询截图
  chat-group-talk-01.png            群聊讨论截图
```

### 使用方式

发帖脚本会自动：
1. 闲鱼发帖从 `images/babies/` 或 `images/analysis/` 随机选取
2. 小红书笔记从 `images/covers/` 选取封面，`images/knowledge/` 作为配图
3. 回复时如需发图，从 `images/analysis/` 或 `images/chat_records/` 选取
