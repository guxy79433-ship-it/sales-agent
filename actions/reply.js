// 回复消息/评论 - 支持 API / Browser 双模式
// 用法: node actions/reply.js <platform> <message|comment> [--mode auto|api|browser]
// 输入: echo '{"targetIndex":0,"targetId":"xxx","text":"回复内容"}' | node actions/reply.js xianyu message
import { createBrowser, loadCookies, saveCookies, config, humanDelay, detectVerification } from '../lib/browser.js';
import { sendMessage, replyToComment } from '../platforms/xianyu.js';
import * as xhs from '../platforms/xiaohongshu.js';
import {
  isBridgeAvailable,
  xianyuSendMessage,
  xhsSendMessage,
} from '../bridge/index.js';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SENT_FILE = path.join(__dirname, '..', 'session', 'sent_messages.json');
const platform = process.argv[2] || 'xianyu';
const modeArg = process.argv[3] || 'message'; // message | comment | --mode
const modeFlagIdx = process.argv.indexOf('--mode');
const mode = modeFlagIdx !== -1 ? process.argv[modeFlagIdx + 1] : 'auto';
const replyMode = modeFlagIdx !== -1 ? process.argv[3] : modeArg;

function loadSentMessages() {
  try { return JSON.parse(fs.readFileSync(SENT_FILE, 'utf-8')); } catch { return {}; }
}
function saveSentMessages(data) {
  // 清理7天前的记录
  const cutoff = Date.now() - 7 * 24 * 3600 * 1000;
  for (const key of Object.keys(data)) {
    if (new Date(data[key].timestamp).getTime() < cutoff) delete data[key];
  }
  const dir = path.dirname(SENT_FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(SENT_FILE, JSON.stringify(data, null, 2));
}
function recordSentMessage(platform, user, text) {
  if (!user || !text) return;
  const sent = loadSentMessages();
  const key = `${platform}_${user.trim()}`;
  sent[key] = { text: text.trim(), timestamp: new Date().toISOString() };
  saveSentMessages(sent);
}

const platformConfig = config.platforms[platform];

if (!platformConfig) {
  console.error(`Unknown platform: ${platform}. Use "xianyu" or "xiaohongshu".`);
  process.exit(1);
}

if (!['message', 'comment'].includes(replyMode)) {
  console.error(`Unknown reply mode: ${replyMode}. Use "message" or "comment".`);
  process.exit(1);
}

// 从 stdin 读取回复数据
const chunks = [];
for await (const chunk of process.stdin) {
  chunks.push(chunk);
}
const input = Buffer.concat(chunks).toString().trim();

let replyData;
try {
  replyData = JSON.parse(input);
} catch {
  console.error('Invalid input. Provide JSON with {targetIndex, text} or {targetId, text}');
  process.exit(1);
}

if (!replyData.text) {
  console.error('Missing "text" in reply data.');
  process.exit(1);
}

// ===== API 模式 =====
async function replyViaApi() {
  const cookieFile = path.join(__dirname, '..', platformConfig.cookie_file);

  if (!fs.existsSync(path.resolve(cookieFile))) {
    return { error: 'not_logged_in', message: 'No saved cookies.' };
  }

  // API 模式下评论回复暂不支持（小红书/闲鱼评论 API 较复杂），只支持私信
  if (replyMode === 'comment') {
    return { error: 'api_not_supported', message: '评论回复暂不支持 API 模式，请使用 --mode browser' };
  }

  const targetId = replyData.targetId || replyData.userId || '';
  if (platform === 'xianyu') {
    return xianyuSendMessage(cookieFile, targetId, replyData.text);
  } else {
    return xhsSendMessage(cookieFile, targetId, replyData.text);
  }
}

// ===== 浏览器模式（原有逻辑） =====
async function replyViaBrowser() {
  const { context, page } = await createBrowser();
  const hasCookies = await loadCookies(context, platformConfig.cookie_file);
  if (!hasCookies) {
    const errResult = { error: 'not_logged_in' };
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
      message: '触发平台验证码，请在浏览器中手动完成验证后重试',
      screenshot: ssPath,
    };
    console.log(JSON.stringify(result));
    console.error(`\n⚠️  验证码！请在浏览器中手动验证，然后重试。截图: ${ssPath}`);
    await new Promise(r => setTimeout(r, 90000));
    await context.close();
    return result;
  }

  let result;
  const targetIndex = replyData.targetIndex || 0;

  if (replyMode === 'message') {
    const plat = platform === 'xianyu' ? { sendMessage } : { sendMessage: xhs.sendMessage };
    const sent = await plat.sendMessage(page, targetIndex, replyData.text);
    if (sent && replyData.user) {
      recordSentMessage(platform, replyData.user, replyData.text);
    }
    result = { success: sent, mode: 'message', targetIndex, source: 'browser' };
  } else {
    const plat = platform === 'xianyu' ? { replyToComment } : { replyToComment: xhs.replyToComment };
    const success = await plat.replyToComment(page, targetIndex, replyData.text);
    result = { success, mode: 'comment', targetIndex, source: 'browser' };
  }

  await humanDelay();
  await saveCookies(context, platformConfig.cookie_file);

  const screenshotPath = path.join(__dirname, '..', 'session', `${platform}_reply_${Date.now()}.png`);
  await page.screenshot({ path: screenshotPath });
  result.screenshot = screenshotPath;
  result.platform = platform;

  await context.close();
  return result;
}

// ===== 主流程 =====
async function reply() {
  let result;

  if (mode === 'api') {
    result = await replyViaApi();
    // API 不支持评论回复时自动回退
    if (result.error === 'api_not_supported') {
      console.error('[api] 评论回复需使用浏览器模式，自动切换...');
      result = await replyViaBrowser();
    }
  } else if (mode === 'browser') {
    result = await replyViaBrowser();
  } else {
    // auto 模式
    const bridge = isBridgeAvailable();
    if (bridge.available && replyMode === 'message') {
      console.error('[auto] 尝试 API 模式...');
      try {
        result = await replyViaApi();
        if (result.error && result.error !== 'api_not_supported') {
          console.error(`[auto] API 失败，回退浏览器模式...`);
          result = await replyViaBrowser();
        }
      } catch (e) {
        console.error(`[auto] API 异常: ${e.message}，回退浏览器模式...`);
        result = await replyViaBrowser();
      }
    } else {
      if (replyMode === 'comment') {
        console.error('[auto] 评论回复使用浏览器模式...');
      } else {
        console.error('[auto] Python 桥接不可用，使用浏览器模式...');
      }
      result = await replyViaBrowser();
    }
  }

  console.log(JSON.stringify(result, null, 2));
}

reply().catch(e => {
  console.log(JSON.stringify({ error: 'reply_failed', message: e.message }));
  process.exit(1);
});
