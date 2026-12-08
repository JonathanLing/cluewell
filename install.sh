#!/usr/bin/env bash
# Cluewell 一行安装（macOS / Apple 芯片 或 Intel）
#   curl -fsSL https://raw.githubusercontent.com/JonathanLing/cluewell/main/install.sh | bash
set -euo pipefail

REPO="JonathanLing/cluewell"
APP="Cluewell.app"
DEST="/Applications"

if [ "$(uname)" != "Darwin" ]; then
  echo "这个脚本只处理 macOS；Windows / Linux 请到 https://github.com/$REPO/releases 下载对应安装包。"
  exit 1
fi

ARCH="$(uname -m)"
if [ "$ARCH" = "arm64" ]; then
  PATTERN="mac-arm64.dmg"
else
  PATTERN="mac-x64.dmg"
fi

echo "→ 查找最新版本…"
API="https://api.github.com/repos/$REPO/releases/latest"
URL="$(curl -fsSL "$API" | grep -o "https://[^\"]*${PATTERN}\"" | head -1 | tr -d '"')"

if [ -z "$URL" ]; then
  echo "没找到 ${PATTERN} 的安装包，去 https://github.com/$REPO/releases 手动下载吧。"
  exit 1
fi

TMP="$(mktemp -d)"
echo "→ 下载 $(basename "$URL")…"
curl -fL "$URL" -o "$TMP/cluewell.dmg"

echo "→ 挂载镜像…"
MNT="$TMP/mnt"
mkdir -p "$MNT"
hdiutil attach "$TMP/cluewell.dmg" -nobrowse -readonly -mountpoint "$MNT" >/dev/null

if [ -d "$MNT/$APP" ]; then
  echo "→ 复制到 $DEST（可能需要输入密码）…"
  rm -rf "$DEST/$APP"
  cp -R "$MNT/$APP" "$DEST/"
  xattr -dr com.apple.quarantine "$DEST/$APP" 2>/dev/null || true
else
  echo "镜像里没有找到 $APP"
  hdiutil detach "$MNT" -quiet || true
  exit 1
fi

hdiutil detach "$MNT" -quiet || true
rm -rf "$TMP"

echo "✓ 装好了：open -a Cluewell"
echo "  数据在 ~/.cluewell/cluewell.json，接口在 http://127.0.0.1:7788"