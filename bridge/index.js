// bridge/index.js — Node.js ↔ Python API 桥接层
// 自动检测 Python 环境，提供 API 操作接口
//
// 能力矩阵:
//   闲鱼:  消息检查 ❌ (需 WebSocket 长连接) | 发布 ✅ (HTTP API)
//   小红书: 消息检查 ✅ (get_unread_message)  | 评论检查 ✅ | 发布 ✅

import { spawn } from 'child_process';
import { existsSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BRIDGE_DIR = __dirname;
const VENV_PYTHON = path.join(BRIDGE_DIR, '.venv', 'bin', 'python3');
const REPOS_DIR = path.join(BRIDGE_DIR, 'repos');

function isBridgeAvailable() {
  const hasVenv = existsSync(VENV_PYTHON);
  const hasXianyuRepo = existsSync(path.join(REPOS_DIR, 'XianYuApis', 'goofish_apis.py'));
  const hasXhsRepo = existsSync(path.join(REPOS_DIR, 'Spider_XHS', 'apis', 'xhs_pc_apis.py'));
  return {
    available: hasVenv && (hasXianyuRepo || hasXhsRepo),
    hasXianyuRepo,
    hasXhsRepo,
    // 小红书支持 HTTP 消息检查，闲鱼消息检查需要 WebSocket（不适合一次性查询）
    xhsMessagesApiReady: hasVenv && hasXhsRepo,
    xianyuMessagesApiReady: false, // WebSocket 模式不适合 check 命令
    python: VENV_PYTHON,
  };
}

function callPython(scriptName, args = [], timeoutMs = 30000) {
  const scriptPath = path.join(BRIDGE_DIR, scriptName);
  const pythonPath = existsSync(VENV_PYTHON) ? VENV_PYTHON : 'python3';

  return new Promise((resolve, reject) => {
    const proc = spawn(pythonPath, [scriptPath, ...args], {
      cwd: BRIDGE_DIR,
      timeout: timeoutMs,
    });

    let stdout = '';
    let stderr = '';

    proc.stdout.on('data', (d) => { stdout += d.toString(); });
    proc.stderr.on('data', (d) => { stderr += d.toString(); });

    proc.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`Python exited ${code}: ${stderr.substring(0, 200)}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout.trim()));
      } catch {
        reject(new Error(`Invalid JSON from Python: ${stdout.substring(0, 200)}`));
      }
    });

    proc.on('error', (err) => {
      reject(new Error(`Failed to start Python: ${err.message}`));
    });
  });
}

// ===== 小红书 API（HTTP，可用于 check/reply） =====

async function xhsCheckMessages(cookieFile) {
  return callPython('xhs_api.py', ['check_messages', '--cookie-file', cookieFile]);
}

async function xhsCheckComments(cookieFile) {
  return callPython('xhs_api.py', ['check_comments', '--cookie-file', cookieFile]);
}

async function xhsSendMessage(cookieFile, targetId, text) {
  return callPython('xhs_api.py', [
    'send_message', '--cookie-file', cookieFile, '--target-id', targetId, '--text', text,
  ]);
}

// ===== 闲鱼 API（仅发布/上传，消息检查用浏览器模式） =====

async function xianyuCheckMessages(_cookieFile) {
  // 闲鱼消息是 WebSocket 长连接，不适合一次性查询
  return { error: 'api_unsupported', message: '闲鱼消息检查仅支持浏览器模式' };
}

async function xianyuCheckComments(_cookieFile) {
  return { error: 'api_unsupported', message: '闲鱼评论检查仅支持浏览器模式' };
}

async function xianyuSendMessage(_cookieFile, _targetId, _text) {
  return { error: 'api_unsupported', message: '闲鱼消息发送仅支持浏览器模式' };
}

export {
  isBridgeAvailable,
  callPython,
  xianyuCheckMessages,
  xianyuCheckComments,
  xianyuSendMessage,
  xhsCheckMessages,
  xhsCheckComments,
  xhsSendMessage,
};
