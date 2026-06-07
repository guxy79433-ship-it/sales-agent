// 小红书图文草稿保存
// 用法: echo '{"title":"标题","content":"正文","hashtags":["标签1","标签2"],"imagePath":"可选图片路径"}' | node actions/draft.js
import { createBrowser, loadCookies, saveCookies, config } from '../lib/browser.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const platformConfig = config.platforms.xiaohongshu;

// 从 stdin 读取内容
const chunks = [];
for await (const chunk of process.stdin) {
  chunks.push(chunk);
}
const input = Buffer.concat(chunks).toString().trim();

let draftData;
try {
  draftData = JSON.parse(input);
} catch {
  console.error('Invalid input. Provide JSON with at least {title, content}.');
  process.exit(1);
}

if (!draftData.title && !draftData.content) {
  console.error('"title" or "content" field is required.');
  process.exit(1);
}

function rand(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}
function delay(ms) {
  return new Promise(r => setTimeout(r, ms));
}

// 随机选取图片
function pickImage() {
  const imagesDir = path.join(__dirname, '..', 'images');
  const candidates = [];

  // 优先按顺序尝试：covers > knowledge > babies
  const dirs = ['covers', 'knowledge', 'babies'];
  for (const d of dirs) {
    const dirPath = path.join(imagesDir, d);
    if (fs.existsSync(dirPath)) {
      const files = fs.readdirSync(dirPath).filter(f => /\.(png|jpg|jpeg|webp)$/i.test(f));
      for (const f of files) {
        candidates.push(path.join(dirPath, f));
      }
    }
    if (candidates.length > 0) break;
  }

  // fallback: old default asset
  if (candidates.length === 0) {
    const defPath = path.join(__dirname, '..', 'assets', 'cover_default.png');
    if (fs.existsSync(defPath)) return defPath;
    return null;
  }

  return candidates[rand(0, candidates.length - 1)];
}

async function saveDraft() {
  const { context, page } = await createBrowser(false);
  const hasCookies = await loadCookies(context, platformConfig.cookie_file);
  if (!hasCookies) {
    console.log(JSON.stringify({
      error: 'not_logged_in',
      message: '请先登录小红书: node actions/login.js xiaohongshu',
    }));
    await context.close();
    return;
  }

  // Step 0: 先访问 www.xiaohongshu.com 确保登录态
  console.log('[0/6] 检查登录状态...');
  await page.goto('https://www.xiaohongshu.com', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);

  const currentUrl = page.url();
  if (currentUrl.includes('/login')) {
    console.log(JSON.stringify({
      error: 'login_expired',
      message: '小红书登录已过期，请重新登录: node actions/login.js xiaohongshu',
    }));
    await context.close();
    return;
  }
  console.log('  已登录 ✓');

  // Step 1: 进创作者中心发布页
  console.log('[1/6] 进入创作者中心...');
  await page.goto('https://creator.xiaohongshu.com/publish/publish', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(5000);

  // Step 2: 点击"上传图文" (使用 post.js 验证过的 xpath + text 兜底)
  console.log('[2/6] 点击上传图文...');
  try {
    // 优先用 xpath（post.js 验证过）
    const tuwenBtn = page.locator('xpath=/html/body/div[1]/div/div[2]/div/div[2]/main/div[3]/div/div/div/div/div/div/div[1]/div[1]/div[5]/span');
    await tuwenBtn.click({ timeout: 8000 });
    await page.waitForTimeout(4000);
    console.log('  已进入图文编辑器 (xpath)');
  } catch {
    try {
      const uploadBtn = page.locator('text=上传图文').first();
      await uploadBtn.click({ timeout: 5000 });
      await page.waitForTimeout(4000);
      console.log('  已进入图文编辑器 (text)');
    } catch {
      console.log('  ⚠️ 找不到"上传图文"按钮，尝试继续...');
      await page.waitForTimeout(2000);
    }
  }

  // Step 3: 上传图片（必须先传图，标题和编辑器才会出现）
  console.log('[3/6] 上传图片...');
  let imgPath = draftData.imagePath;
  if (!imgPath || !fs.existsSync(imgPath)) {
    imgPath = pickImage();
  }
  let imageUploaded = false;
  if (imgPath) {
    try {
      const fileInput = page.locator('input[type="file"]').first();
      await fileInput.setInputFiles(imgPath);
      // 图片上传后页面会重渲染，需要等足够久
      await page.waitForTimeout(8000);
      imageUploaded = true;
      console.log(`  已上传: ${path.basename(imgPath)}`);
    } catch (e) {
      console.log(`  ⚠️ 上传失败: ${e.message}`);
      await page.waitForTimeout(2000);
    }
  }

  // 调试截图：看看图片上传后页面长什么样
  if (!imageUploaded) {
    console.log('  ⚠️ 无可用图片，保存纯文字草稿（可能失败，小红书必须配图）');
  }

  // Step 4: 填写标题（与 post.js 相同选择器策略）
  console.log('[4/6] 填写标题...');
  if (draftData.title) {
    try {
      const titleInput = page.locator('input[placeholder*="标题"], [class*="title"] input, [data-placeholder*="标题"]').first();
      await titleInput.waitFor({ state: 'visible', timeout: 10000 });
      await titleInput.click();
      await page.waitForTimeout(500);
      await titleInput.fill(draftData.title);
      console.log(`  标题已填写: ${draftData.title.substring(0, 30)}`);
    } catch (e) {
      // 兜底：尝试所有 input
      console.log(`  主选择器失败: ${e.message}，尝试兜底...`);
      try {
        const allInputs = page.locator('input:visible');
        const count = await allInputs.count();
        for (let i = 0; i < count; i++) {
          const inp = allInputs.nth(i);
          const ph = await inp.getAttribute('placeholder');
          if (ph && ph.includes('标题')) {
            await inp.fill(draftData.title);
            console.log(`  标题已填写 (兜底)`);
            break;
          }
        }
      } catch (e2) {
        console.log(`  ⚠️ 标题填写失败: ${e2.message}`);
      }
    }
  }

  // Step 5: 填写正文（含话题关联）
  console.log('[5/6] 填写正文...');
  try {
    let fullContent = draftData.content || '';
    const hashtags = draftData.hashtags || [];

    const editor = page.locator('[contenteditable="true"], [data-placeholder*="正文"], [class*="ql-editor"]').first();
    await editor.waitFor({ state: 'visible', timeout: 10000 });
    await editor.click();
    await page.waitForTimeout(500);

    // 逐字输入正文
    for (const ch of fullContent) {
      await page.keyboard.type(ch, { delay: rand(20, 80) });
    }

    // 输入话题标签（需要关联：输入#话题 → 点击弹窗第一个建议）
    if (hashtags.length > 0) {
      await page.keyboard.press('Enter');
      await page.waitForTimeout(300);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(500);

      for (const tag of hashtags) {
        const tagName = tag.startsWith('#') ? tag.slice(1) : tag;
        // 输入 #话题名
        await page.keyboard.type('#' + tagName, { delay: rand(30, 80) });
        await page.waitForTimeout(1500); // 等待下拉建议出现

        // 点击第一个话题建议
        try {
          const firstSuggestion = page.locator('[class*="topic-item"], [class*="suggest-item"], [class*="mention-item"], [class*="topic"] [class*="item"]').first();
          await firstSuggestion.waitFor({ state: 'visible', timeout: 3000 });
          await firstSuggestion.click();
          await page.waitForTimeout(500);
          console.log(`  话题已关联: #${tagName}`);
        } catch {
          // 兜底：按 Enter 选第一个
          try {
            await page.keyboard.press('Enter');
            await page.waitForTimeout(500);
            console.log(`  话题已关联(Enter): #${tagName}`);
          } catch {
            console.log(`  ⚠️ 话题关联失败: #${tagName}`);
          }
        }

        // 两个话题之间加空格
        await page.keyboard.type(' ', { delay: 50 });
        await page.waitForTimeout(300);
      }
    }

    console.log(`  正文已填写 (${fullContent.length} 字 + ${hashtags.length} 个话题)`);
  } catch (e) {
    console.log(`  主选择器失败: ${e.message}，尝试兜底...`);
    try {
      // 兜底：用 evaluate 直接设置 innerText
      await page.evaluate((text) => {
        const editors = document.querySelectorAll('[contenteditable="true"]');
        for (const el of editors) {
          if (el.offsetParent !== null) { // visible
            el.innerText = text;
            el.dispatchEvent(new Event('input', { bubbles: true }));
            return;
          }
        }
      }, fullContent);
      console.log(`  正文已填写 (evaluate 兜底)`);
    } catch (e2) {
      console.log(`  ⚠️ 正文填写失败: ${e2.message}`);
    }
  }

  // Step 6: 等待手动操作（3分钟倒计时）
  console.log('[6/6] 等待手动操作...');
  console.log('');
  console.log('========================================');
  console.log('  表单已填写完毕！请在浏览器中操作：');
  console.log('  1. 检查标题和正文');
  console.log('  2. 确认图片无误');
  console.log('  3. 点击"发布笔记" 或 "暂存离开"');
  console.log('  ⏰ 浏览器将在 3 分钟后自动关闭');
  console.log('========================================');
  console.log('');

  const totalSeconds = 180;
  for (let remaining = totalSeconds; remaining > 0; remaining -= 30) {
    const minutes = Math.floor(remaining / 60);
    const seconds = remaining % 60;
    console.log(`  ⏳ 剩余 ${minutes}分${seconds}秒...`);
    await delay(30000);
  }
  console.log('  ⏰ 时间到，关闭浏览器');

  const screenshotPath = path.join(__dirname, '..', 'session', `xhs_draft_${Date.now()}.png`);
  await page.screenshot({ path: screenshotPath, fullPage: true });
  console.log(`📸 截图: ${screenshotPath}`);

  await saveCookies(context, platformConfig.cookie_file);

  const result = {
    platform: 'xiaohongshu',
    title: draftData.title,
    image: imgPath ? path.basename(imgPath) : null,
    status: 'filled_manual_review',
    time: new Date().toISOString(),
  };
  console.log(JSON.stringify(result, null, 2));
  await context.close();
}

saveDraft().catch(e => {
  console.log(JSON.stringify({ error: 'draft_failed', message: e.message }));
  process.exit(1);
});
