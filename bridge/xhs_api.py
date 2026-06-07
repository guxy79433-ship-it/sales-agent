"""
bridge/xhs_api.py — 小红书 API 桥接脚本
对 cv-cat/Spider_XHS 的封装，输出 JSON 供 Node.js 消费。

XHS_Apis 每个方法都接收 cookies_str 参数（不通过构造函数）。
Cookie 格式: "a1=xxx; web_session=xxx"

用法:
  python bridge/xhs_api.py check_messages --cookie-file session/xhs_cookies.json
  python bridge/xhs_api.py check_comments --cookie-file session/xhs_cookies.json
"""

import argparse
import asyncio
import json
import os
import sys
from datetime import datetime
from pathlib import Path

BRIDGE_DIR = Path(__file__).resolve().parent
REPO_DIR = BRIDGE_DIR / "repos" / "Spider_XHS"
sys.path.insert(0, str(REPO_DIR))
os.chdir(str(REPO_DIR))


def load_cookies(filepath):
    """加载 cookie JSON，转为 cv-cat 需要的字符串格式 'k1=v1; k2=v2'"""
    path = Path(filepath)
    if not path.exists():
        return None
    data = json.loads(path.read_text())
    if isinstance(data, list):
        pairs = []
        for c in data:
            if c.get('name') and c.get('value'):
                pairs.append(f"{c['name']}={c['value']}")
        return "; ".join(pairs)
    if isinstance(data, dict):
        return "; ".join(f"{k}={v}" for k, v in data.items())
    return str(data)


async def check_messages(args):
    """检查未读私信"""
    cookies = load_cookies(args.cookie_file)
    if not cookies:
        print(json.dumps({"error": "no_cookies"}))
        return

    try:
        from apis.xhs_pc_apis import XHS_Apis
        api = XHS_Apis()
        raw = api.get_unread_message(cookies)

        items = []
        if raw and isinstance(raw, list):
            for i, msg in enumerate(raw):
                items.append({
                    "index": i,
                    "user": str(msg.get("nickname", "") or msg.get("sender_name", "")),
                    "text": str(msg.get("content", "") or msg.get("last_msg", ""))[:200],
                    "time": str(msg.get("time", "") or msg.get("create_time", "")),
                    "isUnread": True,
                    "conversationId": str(msg.get("conversation_id", "") or msg.get("session_id", "")),
                })

        print(json.dumps({
            "platform": "xiaohongshu",
            "mode": "messages",
            "timestamp": datetime.now().isoformat(),
            "items": items,
            "source": "api",
        }, ensure_ascii=False))
    except Exception as e:
        print(json.dumps({"error": "api_error", "message": str(e)}))


async def check_comments(args):
    """检查评论"""
    cookies = load_cookies(args.cookie_file)
    if not cookies:
        print(json.dumps({"error": "no_cookies"}))
        return

    try:
        from apis.xhs_pc_apis import XHS_Apis
        api = XHS_Apis()

        user_info = api.get_user_self_info(cookies)
        user_id = user_info.get("userId", "") if user_info else ""

        all_comments = []
        if user_id:
            notes = api.get_user_all_notes(user_id, cookies)
            notes_list = notes if isinstance(notes, list) else notes.get("notes", [])
            for note_idx, note in enumerate(notes_list):
                note_id = note.get("noteId", "") or note.get("note_id", "")
                if not note_id:
                    continue
                comments = api.get_note_all_comment(note_id, cookies) or []
                comment_list = comments if isinstance(comments, list) else comments.get("comments", [])
                for c in comment_list:
                    all_comments.append({
                        "index": len(all_comments),
                        "noteIndex": note_idx,
                        "noteTitle": note.get("title", "") or note.get("displayTitle", ""),
                        "user": c.get("userName", "") or c.get("nickname", ""),
                        "content": c.get("content", ""),
                        "time": c.get("createTime", ""),
                        "replied": c.get("replied", False),
                    })

        print(json.dumps({
            "platform": "xiaohongshu",
            "mode": "comments",
            "timestamp": datetime.now().isoformat(),
            "items": all_comments,
            "source": "api",
        }, ensure_ascii=False))
    except Exception as e:
        print(json.dumps({"error": "api_error", "message": str(e)}))


async def cmd_status(args):
    """检查桥接可用性"""
    try:
        from apis.xhs_pc_apis import XHS_Apis
        print(json.dumps({"status": "ready", "api": "XHS_Apis"}))
    except Exception as e:
        print(json.dumps({"status": "unavailable", "error": str(e)}))


def main():
    parser = argparse.ArgumentParser(description="Xiaohongshu API Bridge")
    subparsers = parser.add_subparsers(dest="command")

    p = subparsers.add_parser("check_messages")
    p.add_argument("--cookie-file", required=True)

    p = subparsers.add_parser("check_comments")
    p.add_argument("--cookie-file", required=True)

    p = subparsers.add_parser("status")

    args = parser.parse_args()

    cmds = {
        "check_messages": check_messages,
        "check_comments": check_comments,
        "status": cmd_status,
    }

    if args.command in cmds:
        asyncio.run(cmds[args.command](args))
    else:
        parser.print_help()


if __name__ == "__main__":
    main()
