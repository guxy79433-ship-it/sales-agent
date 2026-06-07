// 浏览器实例管理 + 反检测措施
// 使用持久化 profile 目录模拟真实用户的浏览器（防验证码）
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_DIR = path.join(__dirname, '..');
const config = JSON.parse(fs.readFileSync(path.join(PROJECT_DIR, 'config.json'), 'utf-8'));

// 持久化浏览器用户目录（保持 cookie/localStorage/浏览历史）
const PROFILE_DIR = path.join(PROJECT_DIR, 'session', 'browser_profile');
if (!fs.existsSync(PROFILE_DIR)) fs.mkdirSync(PROFILE_DIR, { recursive: true });

function rand(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function delay(ms) {
  return new Promise(r => setTimeout(r, ms));
}

async function humanDelay() {
  const ms = rand(
    config.anti_detection.min_action_delay_ms,
    config.anti_detection.max_action_delay_ms
  );
  await delay(ms);
}

function randomViewport() {
  return {
    width: rand(
      config.anti_detection.viewport_width_min,
      config.anti_detection.viewport_width_max
    ),
    height: rand(
      config.anti_detection.viewport_height_min,
      config.anti_detection.viewport_height_max
    ),
  };
}

const UA_POOL = [
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36',
];

async function createBrowser(headless = null) {
  const h = headless !== null ? headless : config.anti_detection.headless;
  const viewport = randomViewport();
  const ua = UA_POOL[rand(0, UA_POOL.length - 1)];

  // 使用持久化 context，模拟真实用户的浏览器
  const context = await chromium.launchPersistentContext(PROFILE_DIR, {
    headless: h,
    viewport,
    userAgent: ua,
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    geolocation: { latitude: 30.2741, longitude: 120.1551 }, // 杭州（阿里总部）
    permissions: [],
    colorScheme: 'light',
    deviceScaleFactor: 2,
    isMobile: false,
    hasTouch: false,
    args: [
      '--disable-blink-features=AutomationControlled',
      '--no-sandbox',
      '--disable-dev-shm-usage',
    ],
  });

  // 注入反检测脚本
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
    Object.defineProperty(navigator, 'plugins', { get: () => [1, 2, 3, 4, 5] });
    Object.defineProperty(navigator, 'languages', { get: () => ['zh-CN', 'zh', 'en'] });
    Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' });
    Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 8 });
    Object.defineProperty(navigator, 'deviceMemory', { get: () => 8 });
    window.chrome = {
      runtime: {},
      loadTimes: function() {},
      csi: function() {},
      app: {},
    };
    const origQuery = window.navigator.permissions.query;
    window.navigator.permissions.query = (parameters) => (
      parameters.name === 'notifications' ?
        Promise.resolve({ state: Notification.permission }) :
        origQuery(parameters)
    );
  });

  const page = context.pages()[0] || await context.newPage();
  return { context, page };
}

// cookie 现在由持久化 profile 自动管理，这些函数保留作为兼容层
async function loadCookies(context, cookieFile) {
  const cookiePath = path.join(PROJECT_DIR, cookieFile);
  if (fs.existsSync(cookiePath)) {
    try {
      const cookies = JSON.parse(fs.readFileSync(cookiePath, 'utf-8'));
      if (cookies.length > 0) {
        await context.addCookies(cookies);
        return true;
      }
    } catch {}
  }
  // 持久化 context 自带 cookie 存储，检查登录态
  const existingCookies = await context.cookies();
  return existingCookies.length > 0;
}

async function saveCookies(context, cookieFile) {
  const cookiePath = path.join(PROJECT_DIR, cookieFile);
  const dir = path.dirname(cookiePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const cookies = await context.cookies();
  fs.writeFileSync(cookiePath, JSON.stringify(cookies, null, 2));
}

async function typeHuman(page, selector, text) {
  const el = await page.waitForSelector(selector, { timeout: 10000 });
  await el.click();
  for (const ch of text) {
    await page.keyboard.type(ch, {
      delay: rand(
        config.anti_detection.typing_delay_min_ms,
        config.anti_detection.typing_delay_max_ms
      ),
    });
  }
}

async function moveMouseHuman(page, selector) {
  const box = await page.locator(selector).boundingBox();
  if (!box) return;
  const targetX = box.x + box.width / 2 + rand(-5, 5);
  const targetY = box.y + box.height / 2 + rand(-5, 5);
  const startX = rand(100, 500);
  const startY = rand(100, 500);
  const steps = rand(8, 15);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const cx = startX + (targetX - startX) * t + rand(-3, 3);
    const cy = startY + (targetY - startY) * t + rand(-3, 3);
    await page.mouse.move(cx, cy);
    await delay(rand(5, 15));
  }
}

// 检测验证码/滑块
async function detectVerification(page) {
  const indicators = [
    '[class*="nc_wrapper"]', '[id*="nc_"]', '.nc-lang-cnt',
    '[class*="captcha"]', '[class*="verification"]',
    'text=请按住滑块', 'text=拖动下方滑块', 'text=请完成安全验证',
    'text=当前访问人数过多', 'text=网络不给力',
    '[id*="baxia"]', '[class*="baxia"]', '#nocaptcha',
    '[class*="slider"]', '.captcha_box',
  ];

  for (const sel of indicators) {
    try {
      const el = await page.$(sel);
      if (el && await el.isVisible()) {
        return { detected: true, selector: sel };
      }
    } catch {}
  }

  try {
    const title = await page.title();
    if (title.includes('验证') || title.includes('滑块') || title.includes('安全')) {
      return { detected: true, title };
    }
  } catch {}

  return { detected: false };
}

export { createBrowser, loadCookies, saveCookies, typeHuman, moveMouseHuman, humanDelay, delay, rand, config, detectVerification };
