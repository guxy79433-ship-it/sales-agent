// 本地草稿保存
// 用法: echo '{"title":"标题","content":"正文","hashtags":["标签1"]}' | node actions/draft_local.js
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// 从 stdin 读取
const chunks = [];
for await (const chunk of process.stdin) {
  chunks.push(chunk);
}
const input = Buffer.concat(chunks).toString().trim();

let data;
try {
  data = JSON.parse(input);
} catch {
  console.error('Invalid JSON input');
  process.exit(1);
}

if (!data.title && !data.content) {
  console.error('"title" or "content" is required');
  process.exit(1);
}

// 保存到本地草稿目录
const draftsDir = path.join(__dirname, '..', 'drafts');
if (!fs.existsSync(draftsDir)) fs.mkdirSync(draftsDir, { recursive: true });

const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
const filename = `draft-${timestamp}.json`;

const draft = {
  filename,
  created_at: new Date().toISOString(),
  platform: data.platform || 'xiaohongshu',
  title: data.title || '',
  content: data.content || '',
  hashtags: data.hashtags || [],
  image_path: data.imagePath || null,
  status: 'pending', // pending | published
};

fs.writeFileSync(path.join(draftsDir, filename), JSON.stringify(draft, null, 2), 'utf-8');

console.log(JSON.stringify({
  success: true,
  message: `草稿已保存到 drafts/${filename}`,
  file: path.join(draftsDir, filename),
  preview: `标题: ${draft.title.substring(0, 40)} | ${draft.content.length}字 | ${draft.hashtags.length}个话题`,
}));
