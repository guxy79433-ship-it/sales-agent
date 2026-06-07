// 24/7 监控守护进程 — 定时检查闲鱼和小红书的新消息/评论
import { createBrowser, loadCookies, saveCookies, config, detectVerification } from '../lib/browser.js';
import { getUnreadMessages, getComments, goToMessages } from '../platforms/xianyu.js';
import * as xhs from '../platforms/xiaohongshu.js';
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOG_DIR = path.join(__dirname, '..', 'logs');
const SEEN_FILE = path.join(__dirname, '..', 'session', 'seen_items.json');
const SENT_FILE = path.join(__dirname, '..', 'session', 'sent_messages.json');

if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });

function loadSentMessages() {
  try { return JSON.parse(fs.readFileSync(SENT_FILE, 'utf-8')); } catch { return {}; }
}

// 检查一条消息是否是我们自己发出的（最后一条是我们回的，不需要再处理）
function isMessageFromUs(platform, user, text) {
  if (!user || !text) return false;
  const sent = loadSentMessages();
  const key = `${platform}_${user.trim()}`;
  const record = sent[key];
  if (!record) return false;
  // 如果对话预览的文本和我们发出的文本一致 → 最后一条是我们发的 → 跳过
  return record.text.trim() === text.trim();
}

function loadSeen() {
  try {
    return JSON.parse(fs.readFileSync(SEEN_FILE, 'utf-8'));
  } catch {
    return {};
  }
}
function saveSeen(data) {
  for (const key of Object.keys(data)) {
    if (data[key].length > 500) data[key] = data[key].slice(-500);
  }
  fs.writeFileSync(SEEN_FILE, JSON.stringify(data, null, 2));
}

function fingerprint(item) {
  const text = (item.text || item.content || '') + (item.user || '');
  return Buffer.from(text).toString('base64').substring(0, 50);
}

function notify(platform, type, count) {
  try {
    execSync(`osascript -e 'display notification "${count}条新${type === 'messages' ? '私信' : '评论'}" with title "${platform === 'xianyu' ? '闲鱼' : '小红书'}"'`, { timeout: 3000 });
  } catch {}
}

function logNew(platform, type, items) {
  if (items.length === 0) return;
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const logFile = path.join(LOG_DIR, `${platform}_${type}_${ts}.json`);
  fs.writeFileSync(logFile, JSON.stringify(items, null, 2));
  console.log(`  📬 [${platform}/${type}] ${items.length} 条新消息 → ${path.basename(logFile)}`);
  notify(platform, type, items.length);

  // 写入收件箱（待 Claude 生成回复建议）
  const INBOX_FILE = path.join(__dirname, '..', 'session', 'inbox.json');
  let inbox = { last_updated: ts, messages: [] };
  try {
    inbox = JSON.parse(fs.readFileSync(INBOX_FILE, 'utf-8'));
  } catch {}

  let newCount = 0;
  for (const item of items) {
    // 过滤系统通知：只保留看起来是真人发的消息
    const user = (item.user || '').trim();
    const text = (item.text || '').trim();

    // 系统账号
    if (user === '通知消息') continue;

    // 纯媒体无文字
    if (text === '[视频]' || text === '[图片]' || text === '[语音]') continue;

    // 交易状态标签
    if (text.includes('等待买家收货') || text.includes('订单即将自动确认')) continue;
    if (text.includes('有新交易评价') || text.includes('我完成了评价')) continue;
    if (text.includes('分钟内回复能更快卖出')) continue;

    // 最后一条是我们自己发出的 → 客户还没回复，跳过
    if (isMessageFromUs(platform, user, text)) continue;

    const id = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    inbox.messages.push({
      id,
      platform,
      type,
      index: item.index,
      text: item.text || '',
      user: item.user || '',
      time: item.time || '',
      href: item.href || null,
      detected_at: new Date().toISOString(),
      reply_suggestion: null,
      status: 'pending',  // pending → suggested → approved → sent
    });
    newCount++;
  }

  if (newCount > 0) {
    inbox.last_updated = new Date().toISOString();
    // 只保留最近200条待处理消息
    if (inbox.messages.length > 200) {
      inbox.messages = inbox.messages.slice(-200);
    }
    fs.writeFileSync(INBOX_FILE, JSON.stringify(inbox, null, 2));
    console.log(`  📥 收件箱 +${newCount} 条待处理 → session/inbox.json`);
  }
}

async function checkAll(context, platform, seen) {
  const platformConfig = config.platforms[platform];
  if (!platformConfig) return;

  // 检查登录态
  const hasCookies = await loadCookies(context, platformConfig.cookie_file);
  if (!hasCookies) {
    console.log(`  ⚠️ [${platform}] 未登录`);
    return;
  }

  // 先导航到首页检查验证码
  const checkPage = await context.newPage();
  await checkPage.goto(platformConfig.base_url, { waitUntil: 'domcontentloaded' });
  await checkPage.waitForTimeout(3000);
  const v = await detectVerification(checkPage);
  await checkPage.close();
  if (v.detected) {
    console.log(`  🛡️ [${platform}] 触发验证码，本轮跳过（需手动验证）`);
    const ssPath = path.join(__dirname, '..', 'session', `${platform}_verify_${Date.now()}.png`);
    await context.pages()[0]?.screenshot({ path: ssPath, fullPage: true });
    return;
  }

  // 开两个 page，分别查私信和评论
  const msgPage = await context.newPage();
  const cmtPage = await context.newPage();

  // --- 私信 ---
  try {
    if (platform === 'xianyu') {
      await msgPage.goto('https://www.goofish.com/im', { waitUntil: 'domcontentloaded' });
      await msgPage.waitForTimeout(4000);
      const items = await getUnreadMessages(msgPage);
      const msgKey = `${platform}_messages`;
      const known = seen[msgKey] || [];
      const newItems = items.filter(item => !known.includes(fingerprint(item)));
      newItems.forEach(item => known.push(fingerprint(item)));
      seen[msgKey] = known;
      logNew(platform, 'messages', newItems);
    } else {
      await xhs.goToMessages(msgPage);
      const items = await xhs.getUnreadMessages(msgPage);
      const msgKey = `${platform}_messages`;
      const known = seen[msgKey] || [];
      const newItems = items.filter(item => !known.includes(fingerprint(item)));
      newItems.forEach(item => known.push(fingerprint(item)));
      seen[msgKey] = known;
      logNew(platform, 'messages', newItems);
    }
  } catch (e) {
    console.log(`  ❌ [${platform}/messages] ${e.message}`);
  }

  // --- 评论（暂时只查闲鱼商品页，需要商品链接）---
  // 评论检查需要先导航到自己的商品详情页
  // 此功能待完善：需要先获取自己的商品列表
  try {
    if (platform === 'xianyu') {
      await cmtPage.goto('https://www.goofish.com/personal?tab=sold', { waitUntil: 'domcontentloaded' });
      await cmtPage.waitForTimeout(4000);
      // 获取自己发布的商品列表
      const items = await cmtPage.evaluate(() => {
        return Array.from(document.querySelectorAll('[class*="item"], [class*="card"], [class*="goods"]'))
          .map(el => ({ text: el.textContent?.trim().substring(0, 80) }));
      });
      if (items.length > 0) {
        const cmtKey = `${platform}_comments`;
        seen[cmtKey] = seen[cmtKey] || [];
        // 评论功能待细化
      }
    }
  } catch (e) {
    // 评论检查是可选的，失败不报错
  }

  await msgPage.close();
  await cmtPage.close();
  await saveCookies(context, platformConfig.cookie_file);
}

async function main() {
  const intervalMin = parseInt(process.env.CHECK_INTERVAL_MIN || '20', 10);
  const platforms = (process.env.PLATFORMS || 'xianyu,xiaohongshu').split(',');

  console.log(`🔍 Sales Agent Monitor 已启动`);
  console.log(`   平台: ${platforms.join(', ')} | 间隔: ${intervalMin} 分钟/轮`);
  console.log(`   日志: ${LOG_DIR}\n`);

  const seen = loadSeen();

  while (true) {
    const roundStart = Date.now();
    const timestamp = new Date().toLocaleString('zh-CN');
    console.log(`⏰ [${timestamp}] 检查中...`);

    for (const platform of platforms) {
      const { context } = await createBrowser(false);  // headful 防检测，持久化 profile
      try {
        await checkAll(context, platform, seen);
      } catch (e) {
        console.log(`  ❌ [${platform}] ${e.message}`);
      }
      await context.close();
    }

    saveSeen(seen);

    const elapsed = (Date.now() - roundStart) / 1000;
    const sleepSec = Math.max(intervalMin * 60 - elapsed, 300); // 最少5分钟
    console.log(`  ⏱ 本轮 ${elapsed.toFixed(0)}s，${(sleepSec / 60).toFixed(0)} 分钟后下一轮\n`);

    await new Promise(r => setTimeout(r, sleepSec * 1000));
  }
}

main().catch(e => {
  console.error('Monitor crashed:', e.message);
  process.exit(1);
});
