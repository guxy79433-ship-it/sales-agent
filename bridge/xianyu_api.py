"""
bridge/xianyu_api.py — 闲鱼 API 桥接脚本
对 cv-cat/XianYuApis 的封装，输出 JSON 供 Node.js 消费。

说明：cv-cat 的消息操作基于 WebSocket 长连接（XianyuLive），
不适合"快速查一次"的场景。消息检查仍建议使用浏览器模式。
本脚本聚焦于发布、上传等 HTTP API 操作。

用法:
  python bridge/xianyu_api.py publish --cookie <str> --title "..." --content "..."
  python bridge/xianyu_api.py upload_image --cookie <str> --file ./img.png
"""

import argparse
import asyncio
import json
import os
import sys
from datetime import datetime
from pathlib import Path

BRIDGE_DIR = Path(__file__).resolve().parent
REPO_DIR = BRIDGE_DIR / "repos" / "XianYuApis"
sys.path.insert(0, str(REPO_DIR))
os.chdir(str(REPO_DIR))


def cookie_str_to_dict(raw):
    """转换 cookie 字符串/JSON 为 dict"""
    if not raw:
        return {}
    # 先尝试 JSON 数组格式（Playwright 导出的格式）
    try:
        data = json.loads(raw) if isinstance(raw, str) else raw
        if isinstance(data, list):
            result = {}
            for c in data:
                if c.get('name') and c.get('value'):
                    result[c['name']] = c['value']
            return result
        if isinstance(data, dict):
            return data
    except (json.JSONDecodeError, TypeError):
        pass
    # key=value; key2=value2 格式
    result = {}
    for part in raw.split(';'):
        part = part.strip()
        if '=' in part:
            k, v = part.split('=', 1)
            result[k.strip()] = v.strip()
    return result


async def cmd_publish(args):
    """发布商品"""
    cookies = cookie_str_to_dict(args.cookie)
    if not cookies:
        print(json.dumps({"error": "no_cookies"}))
        return

    try:
        from goofish_apis import XianyuApis
        api = XianyuApis(cookies)
        result = await api.public(
            title=args.title or "",
            content=args.content or "",
            price=args.price or "0.01",
            images=args.images.split(",") if args.images else [],
        )
        print(json.dumps({"success": True, "result": result, "source": "api"}, ensure_ascii=False))
    except Exception as e:
        print(json.dumps({"error": "api_error", "message": str(e)}))


async def cmd_upload(args):
    """上传图片"""
    cookies = cookie_str_to_dict(args.cookie)
    if not cookies:
        print(json.dumps({"error": "no_cookies"}))
        return

    try:
        from goofish_apis import XianyuApis
        api = XianyuApis(cookies)
        result = await api.upload_media(args.file)
        print(json.dumps({"success": True, "url": result, "source": "api"}, ensure_ascii=False))
    except Exception as e:
        print(json.dumps({"error": "api_error", "message": str(e)}))


async def cmd_status(args):
    """检查 API 是否可用（只做 import 测试，不发请求）"""
    try:
        from goofish_apis import XianyuApis
        print(json.dumps({"status": "ready", "api": "XianyuApis", "class": "XianyuApis"}))
    except Exception as e:
        print(json.dumps({"status": "unavailable", "error": str(e)}))


def main():
    parser = argparse.ArgumentParser(description="Xianyu API Bridge")
    subparsers = parser.add_subparsers(dest="command")

    p = subparsers.add_parser("publish")
    p.add_argument("--cookie", default="")
    p.add_argument("--title", default="")
    p.add_argument("--content", default="")
    p.add_argument("--price", default="0.01")
    p.add_argument("--images", default="")

    p = subparsers.add_parser("upload_image")
    p.add_argument("--cookie", default="")
    p.add_argument("--file", default="")

    p = subparsers.add_parser("status")

    args = parser.parse_args()

    cmds = {
        "publish": cmd_publish,
        "upload_image": cmd_upload,
        "status": cmd_status,
    }

    if args.command in cmds:
        asyncio.run(cmds[args.command](args))
    else:
        parser.print_help()


if __name__ == "__main__":
    main()
