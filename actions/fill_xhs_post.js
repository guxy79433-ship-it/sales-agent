// 填写小红书发布页，停在人工确认发布前
import path from 'path';
import { fileURLToPath } from 'url';
import { createBrowser, loadCookies, saveCookies, config, detectVerification } from '../lib/browser.js';
import { postContent } from '../platforms/xiaohongshu.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const platformConfig = config.platforms.xiaohongshu;

const chunks = [];
for await (const chunk of process.stdin) {
  chunks.push(chunk);
}

let data;
try {
  data = JSON.parse(Buffer.concat(chunks).toString().trim());
} catch {
  console.error('Invalid input. Provide JSON with {title, content, imagePaths}.');
  process.exit(1);
}

if (!data.title || !data.content) {
  console.error('Missing required fields: title and content.');
  process.exit(1);
}

async function main() {
  const { context, page } = await createBrowser(false);
  const hasCookies = await loadCookies(context, platformConfig.cookie_file);
  if (!hasCookies) {
    console.log(JSON.stringify({ error: 'not_logged_in', message: '先执行 node actions/login.js xiaohongshu' }, null, 2));
    await context.close();
    return;
  }

  const imagePaths = data.imagePaths?.length
    ? data.imagePaths
    : [path.join(__dirname, '..', 'assets', 'cover_default.png')];

  const result = await postContent(page, data.title, data.content, imagePaths);
  const verification = await detectVerification(page);
  if (verification.detected) {
    const screenshot = path.join(__dirname, '..', 'session', `xhs_verification_${Date.now()}.png`);
    await page.screenshot({ path: screenshot, fullPage: false });
    console.log(JSON.stringify({ error: 'verification_required', verification, screenshot }, null, 2));
    await page.waitForTimeout(120000);
    await saveCookies(context, platformConfig.cookie_file);
    await context.close();
    return;
  }

  const screenshot = path.join(__dirname, '..', 'session', `xhs_publish_ready_${Date.now()}.png`);
  await page.screenshot({ path: screenshot, fullPage: true });
  await saveCookies(context, platformConfig.cookie_file);
  console.log(JSON.stringify({
    ...result,
    platform: 'xiaohongshu',
    screenshot,
    next_step: '浏览器已停在发布页，请检查图片/标题/正文后手动点击发布。',
  }, null, 2));
  await page.waitForTimeout(180000);
  await context.close();
}

main().catch((error) => {
  console.error(JSON.stringify({ error: 'fill_xhs_post_failed', message: error.message }, null, 2));
  process.exit(1);
});
