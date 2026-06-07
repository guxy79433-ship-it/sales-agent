#!/bin/bash
# bridge/setup.sh — 安装 cv-cat 系列项目的 Python 桥接层
set -e

BRIDGE_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(dirname "$BRIDGE_DIR")"
VENV_DIR="$BRIDGE_DIR/.venv"

echo "=== Sales Agent Bridge Setup ==="
echo ""

# 检查 Python
if ! command -v python3 &>/dev/null; then
  echo "❌ 需要 Python 3.9+，请先安装 Python"
  exit 1
fi

PYTHON_VERSION=$(python3 -c 'import sys; print(".".join(map(str, sys.version_info[:2])))')
echo "✅ Python $PYTHON_VERSION"

# 检查 Node.js (cv-cat 的签名算法需要)
if ! command -v node &>/dev/null; then
  echo "❌ 需要 Node.js 18+"
  exit 1
fi
echo "✅ Node.js $(node -v)"

# 创建虚拟环境
if [ ! -d "$VENV_DIR" ]; then
  echo ""
  echo "[1/3] 创建 Python 虚拟环境..."
  python3 -m venv "$VENV_DIR"
fi

source "$VENV_DIR/bin/activate"

# 安装依赖
echo "[2/3] 安装 Python 依赖..."
pip install -q aiohttp aiofiles protobuf websockets pyexecjs requests loguru python-dotenv retry openpyxl opencv-python numpy qrcode pydantic typing_extensions blackboxprotobuf 2>&1 | tail -1

# 克隆 cv-cat 仓库（如果还没有）
echo "[3/3] 检查 cv-cat 仓库..."
REPOS_DIR="$BRIDGE_DIR/repos"
mkdir -p "$REPOS_DIR"

clone_if_missing() {
  local name=$1
  local url=$2
  if [ ! -d "$REPOS_DIR/$name" ]; then
    echo "  克隆 $name ..."
    git clone --depth 1 "$url" "$REPOS_DIR/$name" 2>/dev/null || {
      echo "  ⚠️  无法克隆 $name，请手动下载："
      echo "     git clone $url $REPOS_DIR/$name"
    }
  else
    echo "  ✅ $name 已存在"
  fi
}

clone_if_missing "XianYuApis" "https://github.com/cv-cat/XianYuApis.git"
clone_if_missing "Spider_XHS" "https://github.com/cv-cat/Spider_XHS.git"

echo ""
echo "=== 安装完成 ==="
echo ""
echo "使用方式："
echo "  1. 配置 Cookie（在各平台登录后从浏览器获取）"
echo "  2. 测试 API 模式:"
echo "     node actions/check.js xianyu messages --mode auto"
echo "     node actions/check.js xiaohongshu messages --mode auto"
echo ""
echo "  Python 环境: source $VENV_DIR/bin/activate"
