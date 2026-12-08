#!/bin/bash
# bootstrap.sh — 给新建的 RikkaHub 工作区装运行环境
#
# 为什么需要这个脚本：
#   RikkaHub 的每个工作区有一套独立的 rootfs（linux/ 目录按工作区 uuid 分开），
#   apt 装的东西不会跨工作区共享。而 skill 文件在 files/skills/ 下、是全局的，
#   笔记库在共享存储里、也是全局的。所以新建工作区后：
#     - skill 代码还在
#     - 笔记库还在
#     - 但 Node 没了 → bri.js 跑不起来
#
#   这个脚本把缺的那一层补上。
#
# 用法（在新工作区里跑一次）：
#   bash /storage/emulated/0/Project/bootstrap.sh
#
# 脚本是幂等的，重复跑不会出问题。

set -uo pipefail

echo "=== RikkaHub 工作区环境初始化 ==="
echo

# ── 1. 检查是否已经是 root ──────────────────────────────
if [ "$(id -u)" != "0" ]; then
  echo "错误：需要 root 权限。proot 里默认就是 root，这里出问题说明环境异常。" >&2
  exit 1
fi

# ── 2. 装依赖 ──────────────────────────────────────────
# nodejs   skill 的 bri.js 必需（SKILL.md 的 compatibility 字段要求 Node 18+）
# curl     调试、下载用；bri 不依赖它
# git      需要提交/克隆时用；bri 不依赖它
NEED=()
command -v node >/dev/null 2>&1 || NEED+=(nodejs)
command -v curl >/dev/null 2>&1 || NEED+=(curl)
command -v git  >/dev/null 2>&1 || NEED+=(git)

if [ ${#NEED[@]} -gt 0 ]; then
  echo "需要安装：${NEED[*]}"
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq || { echo "错误：apt-get update 失败" >&2; exit 1; }
  apt-get install -y -qq --no-install-recommends "${NEED[@]}" \
    || { echo "错误：apt-get install 失败" >&2; exit 1; }
  echo
else
  echo "依赖已齐全，跳过安装。"
  echo
fi

# ── 3. 验证 ────────────────────────────────────────────
echo "=== 版本 ==="
printf "node  "
if command -v node >/dev/null 2>&1; then
  node -v
else
  echo "缺失 ❌"
  exit 1
fi
printf "curl  "; command -v curl >/dev/null 2>&1 && curl --version 2>/dev/null | head -1 || echo "缺失"
printf "git   "; command -v git  >/dev/null 2>&1 && git --version || echo "缺失"

# ── 4. 检查 skill 是否就位 ─────────────────────────────
echo
echo "=== skill 检查 ==="
SKILL=/skills/block-reference-interpreter-mobile/scripts/bri.js
if [ -f "$SKILL" ]; then
  echo "✅ $SKILL"
else
  echo "❌ 找不到 $SKILL"
  echo "   skill 文件在 App 的全局目录（files/skills/），理论上跨工作区共享。"
  echo "   如果确实没有，去 RikkaHub 的「扩展 → 技能」里确认已安装。"
fi

# ── 5. 找笔记库并验证 ──────────────────────────────────
echo
echo "=== 笔记库探测 ==="
VAULTS=()
while read -r mp; do
  [ -d "$mp/pages" ] && VAULTS+=("$mp")
done < <(awk '{print $5}' /proc/self/mountinfo 2>/dev/null \
         | grep -E '^/storage/emulated/0/.+' | grep -v '^/storage/emulated/0$')

if [ ${#VAULTS[@]} -eq 0 ]; then
  echo "⚠️  没找到挂载进来的笔记库（需要含 pages/ 子目录）"
  echo "   去工作区设置 →「文件」里把笔记库目录加进来。"
elif [ ${#VAULTS[@]} -eq 1 ]; then
  V="${VAULTS[0]}"
  echo "找到笔记库：$V"
  if [ -f "$SKILL" ] && command -v node >/dev/null 2>&1; then
    echo
    node "$SKILL" stats --root "$V" 2>&1 | head -8
  fi
else
  echo "找到多个候选，请手动确认用哪个："
  for v in "${VAULTS[@]}"; do echo "  - $v"; done
fi

echo
echo "=== 完成 ==="
echo "如果上面 stats 输出了 files / blocksWithId，说明 skill 已可用。"
