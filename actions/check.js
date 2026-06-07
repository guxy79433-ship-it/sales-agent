// 检测消息和评论 - 输出JSON供Claude AI消费
// 用法: node actions/check.js <platform> <messages|comments> [--mode auto|api|browser]
import { createBrowser, loadCookies, saveCookies, config, humanDelay, detectVerification } from '../lib/browser.js';
import { goToMessages, getUnreadMessages, getComments } from '../platforms/xianyu.js';
import * as xhs from '../platforms/xiaohongshu.js';
import {
  isBridgeAvailable,
  xianyuCheckMessages,
  xianyuCheckComments,
  xhsCheckMessages,
  xhsCheckComments,
} from '../bridge/index.js';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const platform = process.argv[2] || 'xianyu';
const modeArg = process.argv[3] || 'messages'; // messages | comments | --mode
const modeFlagIdx = process.argv.indexOf('--mode');
const mode = modeFlagIdx !== -1 ? process.argv[modeFlagIdx + 1] : 'auto';
const checkMode = modeFlagIdx !== -1 ? process.argv[3] : modeArg;

const platformConfig = config.platforms[platform];

if (!platformConfig) {
  console.error(`Unknown platform: ${platform}. Use "xianyu" or "xiaohongshu".`);
  process.exit(1);
}

if (!['messages', 'comments'].includes(checkMode)) {
  console.error(`Unknown check mode: ${checkMode}. Use "messages" or "comments".`);
  process.exit(1);
}

// ===== API 模式 =====
async function checkViaApi() {
  const cookieFile = path.join(__dirname, '..', platformConfig.cookie_file);
  const cookieAbsPath = path.resolve(cookieFile);

  if (!fs.existsSync(cookieAbsPath)) {
    return { error: 'not_logged_in', message: 'No saved cookies. Run login first.' };
  }

  if (platform === 'xianyu') {
    return checkMode === 'messages'
      ? xianyuCheckMessages(cookieFile)
      : xianyuCheckComments(cookieFile);
  } else {
    return checkMode === 'messages'
      ? xhsCheckMessages(cookieFile)
      : xhsCheckComments(cookieFile);
  }
}

// ===== 浏览器模式（原有逻辑） =====
async function checkViaBrowser() {
  const { context, page } = await createBrowser();
  const hasCookies = await loadCookies(context, platformConfig.cookie_file);
  if (!hasCookies) {
    const errResult = {
      error: 'not_logged_in',
      message: 'No saved cookies. Run login first: node actions/login.js',
      action_required: 'login',
    };
    console.log(JSON.stringify(errResult));
    await context.close();
    return errResult;
  }

  await page.goto(platformConfig.base_url, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);
  await humanDelay();

  // 检测验证码
  const v = await detectVerification(page);
  if (v.detected) {
    const ssPath = path.join(__dirname, '..', 'session', `${platform}_verify_${Date.now()}.png`);
    await page.screenshot({ path: ssPath, fullPage: true });
    const result = {
      error: 'verification_required',
      message: '触发平台验证码，请在浏览器中手动完成验证',
      screenshot: ssPath,
      detail: v,
    };
    console.log(JSON.stringify(result));
    console.error(`\n⚠️  检测到验证码！请在打开的浏览器中手动滑动验证。`);
    console.error(`📸 截图: ${ssPath}`);
    console.error(`⏳ 等待 90 秒供你手动验证...`);
    // 不关闭浏览器，等用户手动操作
    await new Promise(r => setTimeout(r, 90000));
    // 重新检查
    const v2 = await detectVerification(page);
    if (v2.detected) {
      result.message = '验证未完成，请重试';
      console.log(JSON.stringify(result));
      await context.close();
      return result;
    }
    console.error('✅ 验证似乎已通过，继续检查...');
  }

  const result = { platform, mode: checkMode, timestamp: new Date().toISOString(), items: [], source: 'browser' };

  if (checkMode === 'messages') {
    const plat = platform === 'xianyu' ? { goToMessages, getUnreadMessages } : xhs;
    if (plat.goToMessages) await plat.goToMessages(page);
    result.items = await plat.getUnreadMessages(page);
    result.items = result.items.filter(m => m.isUnread);
  } else {
    const plat = platform === 'xianyu' ? { getComments } : { getComments: xhs.getComments };
    result.items = await plat.getComments(page);
    result.items = result.items.filter(c => !c.replied);
  }

  await saveCookies(context, platformConfig.cookie_file);
  await context.close();
  return result;
}

// ===== 主流程 =====
async function check() {
  let result;

  if (mode === 'api') {
    // 纯 API 模式
    result = await checkViaApi();
  } else if (mode === 'browser') {
    // 纯浏览器模式
    result = await checkViaBrowser();
  } else {
    // auto 模式：API 优先，失败时回退到浏览器
    const bridge = isBridgeAvailable();
    if (bridge.available) {
      console.error('[auto] 尝试 API 模式...');
      try {
        result = await checkViaApi();
        if (result.error && result.error === 'bridge_not_ready') {
          console.error('[auto] API 桥接未就绪，回退到浏览器模式...');
          result = await checkViaBrowser();
        } else if (result.error) {
          // API 返回其他错误（如 cookie 过期等），不重试
        }
      } catch (e) {
        console.error(`[auto] API 调用失败: ${e.message}，回退浏览器模式...`);
        result = await checkViaBrowser();
      }
    } else {
      console.error('[auto] Python 桥接不可用，使用浏览器模式...');
      result = await checkViaBrowser();
    }
  }

  console.log(JSON.stringify(result, null, 2));

  // 保存消息到日志
  if (result.items && result.items.length > 0) {
    const logDir = path.join(__dirname, '..', 'logs');
    if (!fs.existsSync(logDir)) fs.mkdirSync(logDir, { recursive: true });
    const logFile = path.join(logDir, `${platform}_${checkMode}_${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    fs.writeFileSync(logFile, JSON.stringify(result, null, 2));
  }
}

check().catch(e => {
  console.log(JSON.stringify({ error: 'check_failed', message: e.message, source: 'browser' }));
  process.exit(1);
});
