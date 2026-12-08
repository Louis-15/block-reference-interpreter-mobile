# block-reference-interpreter-mobile

手机端块引用解读工具。把 Tine / Logseq 笔记里的 `((uuid))` 块引用展开成真实内容，供 RikkaHub 里的 AI 读笔记。

这是 [block-reference-interpreter](https://github.com/Louis-15/block-reference-interpreter)（VS Code 插件）的手机端版本，基线 **v0.5.7**。

## 目录结构

```
.
├── AGENTS.md                                开发文档（改代码前必读）
├── bootstrap.sh                             工作区环境初始化脚本（新工作区跑一次）
├── rikkahub-system-prompt.md                RikkaHub 通用系统提示词（不含具体笔记库）
├── 网文理论大师-system-prompt.md            网文理论助手系统提示词（含具体笔记库配置）
├── bri-src/                                 TypeScript 源码（上游 v0.5.7 + 本地 CLI 层）
│   ├── cli.ts                               CLI 入口（上游没有，本地私有）
│   ├── index-store.ts                       索引读写（上游没有，本地私有）
│   └── src/core/                            上游核心逻辑
└── Skills/
    └── block-reference-interpreter-mobile/ 纯 skill 目录，只放运行时需要的东西
        ├── SKILL.md                        技能说明与命令参考
        ├── references/grammar.md           Tine / Logseq 块语法细则
        └── scripts/bri.js                  CLI 产物（由 bri-src/ 构建，不要手改）
```

`Skills/block-reference-interpreter-mobile/` 会被整体复制到 RikkaHub 的 `/skills/` 下加载，所以里面**不能放开发文档、测试脚本或临时文件**。

## 构建与测试

```bash
cd bri-src
npm install --no-save --no-audit --no-fund
npm test           # 548 个单元测试
npm run typecheck
./node_modules/.bin/esbuild cli.ts --bundle \
  --outfile=../Skills/block-reference-interpreter-mobile/scripts/bri.js \
  --format=cjs --platform=node --target=node18 --external:vscode
```

产物 3011 行 / 99552 字节，连续构建三次 md5 一致。**不要手改 `bri.js`**，改了下次构建就丢。

⚠️ `npm test` 需要 **Node 20+**（`vitest` 依赖 `node:util` 的 `styleText`，Node 18 没有）。
如果系统 Node 是 18，装一份便携版：

```bash
curl -sSL -o /tmp/node20.tar.xz https://nodejs.org/dist/v20.20.2/node-v20.20.2-linux-arm64.tar.xz
tar xf /tmp/node20.tar.xz -C /tmp
mv /tmp/node-v20.20.2-linux-arm64 /workspace/node20
export PATH=/workspace/node20/bin:$PATH
```

`bri.js` 本身只要求 Node 18+，Node 20 只是跑测试用的。

## 安装

### 第一步：把 skill 复制到 App 的全局技能目录

```bash
cp -a Skills/block-reference-interpreter-mobile /skills/
chmod +x /skills/block-reference-interpreter-mobile/scripts/bri.js
```

`/skills/` 是 RikkaHub 的全局技能目录（`files/skills/`），**跨工作区共享**，装一次就够了。

### 第二步：给工作区装运行环境

```bash
bash bootstrap.sh
```

**这一步不能省。** skill 文件是全局的，但 Node 不是——RikkaHub 的每个工作区有独立 rootfs
（`workspaces/<uuid>/linux/`），`apt` 装的东西不跨工作区共享。新建工作区后 skill 代码还在、
笔记库还在，但 Node 没了，`bri.js` 就跑不起来。

`bootstrap.sh` 做的事：

1. 检查并安装 `nodejs`（`bri.js` 必需）、`curl`、`git`
2. 验证版本
3. 检查 `/skills/block-reference-interpreter-mobile/scripts/bri.js` 是否就位
4. 探测挂载进来的笔记库，跑一次 `bri stats` 验证

脚本是**幂等**的，重复跑不会出问题。依赖已齐时会跳过安装直接验证。

如果脚本不在手边，手动等价命令是：

```bash
apt-get update && apt-get install -y --no-install-recommends nodejs curl git
node /skills/block-reference-interpreter-mobile/scripts/bri.js stats --root "<笔记库根目录>"
```

### 什么情况下需要重跑

| 场景 | 需要重跑吗 |
|---|---|
| 新建工作区 | ✅ 需要（rootfs 是全新的） |
| 换 rootfs 镜像 / 重装系统 | ✅ 需要（`linux/` 会被整个删掉重建） |
| 同一个工作区重启 App | ❌ 不需要 |
| 更新 skill 文件 | ❌ 不需要（只重做第一步） |

## 用法

```bash
B="node /skills/block-reference-interpreter-mobile/scripts/bri.js"

$B stats --root "<笔记库根目录>"
$B blockFind --file "pages/某笔记.md" --outline --root "<笔记库根目录>"
$B blockRef --file "pages/某笔记.md" --start 30 --end 41 --root "<笔记库根目录>"
```

笔记库路径不写死在 skill 里，由系统提示词指定或环境变量 `BRI_ROOT` 提供。详见 `SKILL.md` 的「怎么确定 `--root`」一节。

## 与上游的关系

`bri.js` 由本仓库 `bri-src/` 用 esbuild 构建。`bri-src/` 是上游 v0.5.7 的完整源码，
加上两个本地私有文件 `cli.ts` 与 `index-store.ts`（上游只有 VS Code 插件入口，没有 CLI 层）。

本地相对上游的改动记录在 `AGENTS.md` 的 §0.0.1。

## 版本

`SKILL.md` 的 frontmatter 里有 `version` 字段，与上游 VS Code 插件版本号保持一致。
