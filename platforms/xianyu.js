// 闲鱼 (goofish.com) 平台操作封装
// 注：闲鱼网页版 DOM 结构可能随版本变化，使用前需验证选择器

const SELECTORS = {
  // 登录相关
  login_iframe: '#alibaba-login-box',
  qr_code: '.qrcode-img, [class*="qrcode"]',
  login_status: '.login-status, .user-info',

  // 发布内容
  post_button: '[class*="publish"], a[href*="publish"], .publish-btn',
  title_input: 'input[class*="title"], [class*="title"] input, input[name="title"]',
  desc_editor: '[class*="desc"] [contenteditable], textarea[name*="desc"], .richtext',

  // 消息/评论
  message_tab: '[class*="message"], a[href*="message"], .msg-tab',
  conversation_list: '[class*="conversation"], .msg-item, .chat-item',
  conversation_item: '[class*="conversation-item"], .msg-item, .chat-item',
  message_input: 'textarea[class*="input"], [contenteditable][class*="msg"]',
  send_button: 'button[class*="send"], [class*="send-btn"]',

  // 评论列表
  comment_list: '[class*="comment-list"], [class*="comments"]',
  comment_item: '[class*="comment-item"], [class*="comment"]',
  comment_reply_btn: '[class*="reply-btn"], [class*="reply"] button',
  comment_input: '[class*="reply"] textarea, [class*="comment-input"]',

  // 通用
  page_content: 'body',
  first_post: '[class*="post"]:first-child, [class*="item"]:first-child',
};

async function waitForLogin(page) {
  // 等待登录成功（扫码或密码登录后页面变化）
  try {
    await page.waitForSelector(SELECTORS.login_status, { timeout: 120000 });
    return true;
  } catch {
    // 备选：检查 cookie 中是否有登录态
    const cookies = await page.context().cookies();
    const hasLogin = cookies.some(c => c.name.includes('login') || c.name.includes('token') || c.name.includes('_m_h5_tk'));
    return hasLogin;
  }
}

async function goToMessages(page) {
  await page.goto('https://www.goofish.com/im', { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForTimeout(3000);
}

async function getUnreadMessages(page) {
  const messages = await page.evaluate(() => {
    const TIME_RE = /^\d+分钟前$|^\d+小时前$|^\d+天前$|^\d{2}-\d{2}$/;
    const STATUS_LABELS = ['等待买家收货', '等待卖家发货', '等待买家付款', '交易成功', '交易关闭'];

    // 递归收集叶子 div（有直接文字、无子元素的 div）
    function collectLeafTexts(el, depth, out) {
      for (const child of el.children) {
        if (['svg', 'style', 'path', 'img', 'br'].includes(child.tagName.toLowerCase())) continue;
        const text = (child.textContent || '').trim();
        if (!text) continue;

        // 检查是否有更深层的文字子元素
        let hasTextGrandchild = false;
        for (const c of child.children) {
          if ((c.textContent || '').trim()) { hasTextGrandchild = true; break; }
        }

        if (!hasTextGrandchild && child.children.length === 0) {
          out.push({ depth, text });
        } else if (child.children.length > 0 && depth < 8) {
          collectLeafTexts(child, depth + 1, out);
        }
      }
    }

    const items = document.querySelectorAll('[class*="conversation-item"]');
    const results = [];

    items.forEach((item, idx) => {
      const leaves = [];
      collectLeafTexts(item, 0, leaves);

      // 最深层的文字 = 昵称
      const maxDepth = leaves.length > 0 ? Math.max(...leaves.map(l => l.depth)) : 0;
      const deepLeaves = leaves.filter(l => l.depth === maxDepth);
      const shallowLeaves = leaves.filter(l => l.depth < maxDepth);

      // 昵称 = 最深层的第一个非时间文字
      let nickname = '';
      for (const l of deepLeaves) {
        if (!TIME_RE.test(l.text) && !STATUS_LABELS.some(s => l.text.includes(s))) {
          nickname = l.text;
          break;
        }
      }

      // 时间和正文从较浅层取
      let body = '';
      let time = '';
      for (const l of shallowLeaves) {
        if (TIME_RE.test(l.text)) {
          time = l.text;
        } else if (!STATUS_LABELS.some(s => l.text.includes(s))) {
          body = body ? body + ' ' + l.text : l.text;
        }
      }

      // 如果没有通过深度分离开，则回退到正则分割
      if (!nickname && !body && leaves.length > 0) {
        const fullText = leaves.map(l => l.text).join(' ');
        const timeMatch = fullText.match(/(\d+分钟前|\d+小时前|\d+天前|\d{2}-\d{2})$/);
        if (timeMatch) {
          time = timeMatch[1];
          const rest = fullText.substring(0, fullText.length - timeMatch[1].length).trim();
          // 第一个空格前的可能是昵称（短的话）
          const parts = rest.split(/\s+/);
          if (parts.length >= 2 && parts[0].length <= 12) {
            nickname = parts[0];
            body = parts.slice(1).join(' ');
          } else {
            body = rest;
          }
        } else {
          body = fullText;
        }
      }

      const isUnread = item.querySelector('[class*="unread"], [class*="badge"]') !== null;
      const linkEl = item.querySelector('a[href]');

      results.push({
        index: idx,
        user: nickname,
        text: body,
        time,
        isUnread,
        href: linkEl?.getAttribute('href') || null,
      });
    });

    return results;
  });
  return messages;
}

async function sendMessage(page, conversationIndex, text) {
  // 进入第 conversationIndex 个对话
  const items = await page.$$(SELECTORS.conversation_item);
  if (items[conversationIndex]) {
    await items[conversationIndex].click();
    await page.waitForTimeout(2000);
  }

  // 输入并发送
  const inputEl = await page.$(SELECTORS.message_input);
  if (inputEl) {
    await inputEl.click();
    await page.keyboard.type(text, { delay: 50 });
    await page.waitForTimeout(500);
    const sendBtn = await page.$(SELECTORS.send_button);
    if (sendBtn) await sendBtn.click();
    return true;
  }
  return false;
}

async function getComments(page) {
  return await page.evaluate(() => {
    const items = document.querySelectorAll('[class*="comment-item"], [class*="comment"]');
    return Array.from(items).map((item, index) => ({
      index,
      user: item.querySelector('[class*="user"], [class*="name"], [class*="nickname"]')?.textContent?.trim() || '',
      content: item.querySelector('[class*="content"], [class*="text"], [class*="body"]')?.textContent?.trim() || '',
      time: item.querySelector('[class*="time"], [class*="date"]')?.textContent?.trim() || '',
      replied: !!item.querySelector('[class*="replied"], [class*="my-reply"]'),
    }));
  });
}

async function replyToComment(page, commentIndex, text) {
  const replyBtns = await page.$$(SELECTORS.comment_reply_btn);
  if (replyBtns[commentIndex]) {
    await replyBtns[commentIndex].click();
    await page.waitForTimeout(1000);
    const inputEl = await page.$(SELECTORS.comment_input);
    if (inputEl) {
      await inputEl.click();
      await page.keyboard.type(text, { delay: 50 });
      await page.waitForTimeout(500);
      const submitBtn = await page.$('button[class*="submit"], button[class*="publish"], [class*="send"]');
      if (submitBtn) await submitBtn.click();
      return true;
    }
  }
  return false;
}

async function postContent(page, title, content, imagePaths = []) {
  // 导航到发布页
  await page.goto('https://www.goofish.com/publish', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);

  // 填写标题
  if (title) {
    try {
      await page.fill(SELECTORS.title_input, title);
    } catch {
      await page.locator(SELECTORS.title_input).first().fill(title);
    }
    await page.waitForTimeout(1000);
  }

  // 填写描述
  if (content) {
    try {
      const descEl = page.locator(SELECTORS.desc_editor).first();
      await descEl.click();
      await page.keyboard.type(content, { delay: 30 });
    } catch {
      // fallback: 找任意 textarea
      await page.locator('textarea').first().fill(content);
    }
    await page.waitForTimeout(1000);
  }

  // 上传图片（如果有）
  for (const imgPath of imagePaths) {
    try {
      const fileInput = page.locator('input[type="file"]').first();
      await fileInput.setInputFiles(imgPath);
      await page.waitForTimeout(2000);
    } catch {
      console.log(`Warning: Could not upload image: ${imgPath}`);
    }
  }

  // 点击发布（需要手动确认，不自动点击）
  // const publishBtn = await page.$('button:has-text("发布"), button:has-text("发布闲置")');
  // if (publishBtn) await publishBtn.click();

  return { success: true, message: 'Content filled, ready to publish (manual confirm recommended)' };
}

export { SELECTORS, waitForLogin, goToMessages, getUnreadMessages, sendMessage, getComments, replyToComment, postContent };
