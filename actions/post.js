// 生成本地发布草稿（手动上传用）
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { config } from '../lib/browser.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DRAFT_DIR = path.join(__dirname, '..', 'drafts');
if (!fs.existsSync(DRAFT_DIR)) fs.mkdirSync(DRAFT_DIR, { recursive: true });

const platform = process.argv[2] || 'xianyu';
const platformConfig = config.platforms[platform];

if (!platformConfig) {
  console.error(`Unknown platform: ${platform}. Use "xianyu" or "xiaohongshu".`);
  process.exit(1);
}

// 从 stdin 读取内容
const chunks = [];
for await (const chunk of process.stdin) {
  chunks.push(chunk);
}
const input = Buffer.concat(chunks).toString().trim();

let data;
try {
  data = JSON.parse(input);
} catch {
  console.error('Invalid input. Provide JSON with at least {content}.');
  process.exit(1);
}

if (!data.content) {
  console.error('"content" field is required.');
  process.exit(1);
}

function rand(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function generateDraft() {
  const now = new Date();
  const ts = now.toISOString().replace(/[:.]/g, '-').substring(0, 19);
  const dateStr = now.toLocaleString('zh-CN');
  const filename = `${platform}_draft_${ts}.md`;
  const filepath = path.join(DRAFT_DIR, filename);

  let md = '';

  if (platform === 'xianyu') {
    const price = data.price || rand(1, 59);
    const content = (data.content || '').replace(/\{price\}/g, String(price));

    md += `# 闲鱼发布草稿\n\n`;
    md += `**生成时间**: ${dateStr}\n`;
    md += `**标价**: 0.01元\n`;
    md += `**实际服务费**: ${price}元（已在正文中体现）\n`;
    md += `**发货方式**: 无需邮寄\n`;
    md += `**分类**: 其他闲置\n`;
    md += `**成色**: 全新\n\n`;
    md += `---\n\n`;

    const imgPath = data.imagePath || path.join(__dirname, '..', 'assets', 'cover_default.png');
    md += `## 图片（依次上传）\n\n`;
    md += `1. \`${imgPath}\`\n\n`;
    md += `---\n\n`;
    md += `## 正文（粘贴到描述区）\n\n`;
    md += `${content}\n`;

  } else if (platform === 'xiaohongshu') {
    md += `# 小红书发布草稿\n\n`;
    md += `**生成时间**: ${dateStr}\n\n`;

    if (data.title) {
      md += `**标题**: ${data.title}\n\n`;
    }

    md += `---\n\n`;

    // 图片列表
    const imagePaths = data.imagePaths || (data.imagePath ? [data.imagePath] : []);
    if (imagePaths.length > 0) {
      md += `## 图片（依次上传）\n\n`;
      imagePaths.forEach((p, i) => {
        md += `${i + 1}. \`${p}\`\n`;
      });
      md += `\n`;
    }

    md += `---\n\n`;
    md += `## 正文（粘贴到编辑器）\n\n`;
    md += `${data.content}\n`;

    if (data.tags && data.tags.length > 0) {
      md += `\n---\n\n`;
      md += `## 话题标签（在编辑器中逐个输入并选择关联）\n\n`;
      data.tags.forEach(tag => {
        md += `- #${tag}\n`;
      });
    }
  }

  fs.writeFileSync(filepath, md, 'utf-8');
  return { filepath, filename };
}

const result = generateDraft();
result.platform = platform;
console.log(JSON.stringify(result, null, 2));
console.log(`\n📄 草稿已保存: drafts/${result.filename}`);
