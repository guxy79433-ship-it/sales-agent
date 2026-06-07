// 小红书 (xiaohongshu.com) 平台操作封装
// 注意：小红书反爬机制较强，建议始终使用 headed 模式

const SELECTORS = {
  // 登录相关
  login_modal: '.login-container, [class*="login"], .login-modal',
  qr_code: '.qrcode, [class*="qrcode"], img[src*="qrcode"]',
  phone_login: '[class*="phone-login"], [class*="phone"] button',
  login_status: '.user-info, [class*="user"], .avatar',

  // 发布笔记
  publish_btn: '.publish-btn, [class*="publish"], .creator-btn, [class*="creator"]',
  title_input: 'input[class*="title"], [class*="title"] input, input[placeholder*="标题"]',
  content_editor: '[contenteditable], [class*="editor"], textarea, [class*="content"] [contenteditable]',

  // 消息
  message_btn: '[class*="message"], .msg-btn, a[href*="message"], a[href*="notification"]',
  chat_list: '[class*="chat-list"], [class*="conversation"]',
  chat_item: '[class*="chat-item"], [class*="conversation-item"]',
  message_input: '[contenteditable][class*="input"], textarea, [class*="input-box"]',
  send_button: '[class*="send"], button:has-text("发送")',

  // 评论
  comment_section: '[class*="comment"], [class*="note-comment"]',
  comment_item: '[class*="comment-item"], [class*="comment-list"] > *',
  comment_reply_btn: '[class*="reply"] button, [class*="reply-btn"]',
  comment_input: '[class*="reply"] textarea, [class*="comment-input"], [contenteditable]',

  // 通用
  login_button: 'button:has-text("登录"), [class*="login-btn"]',
  note_card: '[class*="note-item"], [class*="note"]',
};

async function waitForLogin(page) {
  try {
    // 先检查 www 域（消息通知需要）
    await page.goto('https://www.xiaohongshu.com', { waitUntil: 'domcontentloaded', timeout: 15000 });
    await page.waitForTimeout(3000);
    const url = page.url();
    if (url.includes('/login')) return false;
    const loginBtn = await page.$('text=登录, button:has-text("登录"), .login-btn');
    if (loginBtn) return false;

    // 再检查 creator 域（发帖需要）
    await page.goto('https://creator.xiaohongshu.com', { waitUntil: 'domcontentloaded', timeout: 15000 });
    await page.waitForTimeout(2000);
    const creatorUrl = page.url();
    if (creatorUrl.includes('/login')) return false;
    const creatorLoginBtn = await page.$('text=登录, button:has-text("登录")');
    if (creatorLoginBtn) return false;

    return true;
  } catch {
    return false;
  }
}

async function goToMessages(page) {
  // 小红书消息页
  await page.goto('https://www.xiaohongshu.com/notification', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4000);
}

async function getUnreadMessages(page) {
  return await page.evaluate(() => {
    const items = document.querySelectorAll('[class*="chat-item"], [class*="msg"], [class*="notification-item"]');
    const results = [];
    items.forEach((item, index) => {
      const text = item.textContent?.trim() || '';
      const badge = item.querySelector('[class*="badge"], [class*="unread"], [class*="count"]');
      const isUnread = badge !== null && badge.textContent?.trim() !== '0';
      const linkEl = item.querySelector('a[href]');
      results.push({
        index,
        text: text.substring(0, 200),
        isUnread,
        href: linkEl?.getAttribute('href') || null,
      });
    });
    return results;
  });
}

async function sendMessage(page, conversationIndex, text) {
  const items = await page.$$(SELECTORS.chat_item);
  if (items[conversationIndex]) {
    await items[conversationIndex].click();
    await page.waitForTimeout(3000);
  }

  // 尝试多种输入方式
  const inputSelectors = [
    '[contenteditable="true"]',
    'textarea',
    '[class*="input"]',
    '[class*="editor"]',
  ];
  for (const sel of inputSelectors) {
    const el = await page.$(sel);
    if (el) {
      await el.click();
      await page.waitForTimeout(500);
      await page.keyboard.type(text, { delay: 50 });
      await page.waitForTimeout(500);
      const sendBtn = await page.$(SELECTORS.send_button);
      if (sendBtn) {
        await sendBtn.click();
        return true;
      }
      break;
    }
  }
  return false;
}

async function getComments(page) {
  return await page.evaluate(() => {
    const items = document.querySelectorAll('[class*="comment-item"], [class*="comment"] > div');
    return Array.from(items).map((item, index) => ({
      index,
      user: item.querySelector('[class*="name"], [class*="nickname"], [class*="user"]')?.textContent?.trim() || '',
      content: item.querySelector('[class*="content"], [class*="text"], [class*="body"]')?.textContent?.trim() || '',
      time: item.querySelector('[class*="time"], [class*="date"]')?.textContent?.trim() || '',
      replied: !!item.querySelector('[class*="replied"]'),
    }));
  });
}

async function replyToComment(page, commentIndex, text) {
  const replyBtns = await page.$$(SELECTORS.comment_reply_btn);
  if (replyBtns[commentIndex]) {
    await replyBtns[commentIndex].click();
    await page.waitForTimeout(1500);
    const inputSel = '[contenteditable="true"], textarea, [class*="reply-input"]';
    const inputEl = await page.$(inputSel);
    if (inputEl) {
      await inputEl.click();
      await page.waitForTimeout(300);
      await page.keyboard.type(text, { delay: 60 });
      await page.waitForTimeout(500);
      const submitBtn = await page.$('button:has-text("发送"), button:has-text("回复"), [class*="submit"]');
      if (submitBtn) await submitBtn.click();
      return true;
    }
  }
  return false;
}

async function postContent(page, title, content, imagePaths = []) {
  // 导航到创作者中心/发布页
  await page.goto('https://creator.xiaohongshu.com/publish/publish', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(5000);

  // 填写标题
  if (title) {
    try {
      await page.fill(SELECTORS.title_input, title);
    } catch {
      const input = page.locator('input[placeholder*="标题"]').first();
      if (await input.isVisible()) await input.fill(title);
    }
    await page.waitForTimeout(1000);
  }

  // 填写正文
  if (content) {
    try {
      const editor = page.locator(SELECTORS.content_editor).first();
      await editor.click();
      await page.keyboard.type(content, { delay: 30 });
    } catch {
      const ta = page.locator('textarea').first();
      if (await ta.isVisible()) await ta.fill(content);
    }
    await page.waitForTimeout(1000);
  }

  // 上传图片
  for (const imgPath of imagePaths) {
    try {
      const fileInput = page.locator('input[type="file"]').first();
      await fileInput.setInputFiles(imgPath);
      await page.waitForTimeout(3000);
    } catch {
      console.log(`Warning: Could not upload image: ${imgPath}`);
    }
  }

  return { success: true, message: 'Content filled, ready to publish (manual confirm recommended)' };
}

export { SELECTORS, waitForLogin, goToMessages, getUnreadMessages, sendMessage, getComments, replyToComment, postContent };
