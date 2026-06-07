// 登录操作 - 输出扫码URL/状态，等待用户扫码登录
import { createBrowser, loadCookies, saveCookies, config } from '../lib/browser.js';
import { waitForLogin, SELECTORS } from '../platforms/xianyu.js';
import * as xhs from '../platforms/xiaohongshu.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const platform = process.argv[2] || 'xianyu';
const platformConfig = config.platforms[platform];

if (!platformConfig) {
  console.error(`Unknown platform: ${platform}. Use "xianyu" or "xiaohongshu".`);
  process.exit(1);
}

async function login() {
  const { context, page } = await createBrowser(false);

  // 尝试恢复cookie
  const hasCookies = await loadCookies(context, platformConfig.cookie_file);
  if (hasCookies) {
    console.log('Found saved cookies, trying to restore session...');
    await page.goto(platformConfig.base_url, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(3000);
    const loggedIn = platform === 'xianyu'
      ? await waitForLogin(page)
      : await xhs.waitForLogin(page);

    if (loggedIn) {
      console.log('Session restored successfully! Already logged in.');
      await saveCookies(context, platformConfig.cookie_file);
      await context.close();
      return;
    }
    console.log('Session expired, need to login again.');
  }

  // 开始登录流程
  console.log(`Opening ${platform} login page...`);
  await page.goto(platformConfig.login_url || platformConfig.base_url, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);

  // 截图保存当前页面状态
  const screenshotPath = path.join(__dirname, '..', 'session', `${platform}_login.png`);
  await page.screenshot({ path: screenshotPath, fullPage: false });
  console.log(`Login page screenshot saved to: ${screenshotPath}`);
  console.log('Scan the QR code on the page to login, or use the screenshot.');

  // 等待登录成功
  const success = platform === 'xianyu'
    ? await waitForLogin(page)
    : await xhs.waitForLogin(page);
  if (success) {
    console.log('Login successful!');

    // 小红书：在 www 登录后，确保 creator 域也同步
    if (platform === 'xiaohongshu') {
      console.log('Syncing login to creator.xiaohongshu.com...');
      await page.goto('https://creator.xiaohongshu.com', { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(3000);
    }

    await saveCookies(context, platformConfig.cookie_file);
    console.log(`Cookies saved to ${platformConfig.cookie_file}`);
  } else {
    console.log('Login did not complete in time. Please try again.');
  }

  await context.close();
}

login().catch(e => {
  console.error('Login error:', e.message);
  process.exit(1);
});
