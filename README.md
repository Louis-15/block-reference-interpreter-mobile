# block-reference-interpreter-mobile

手机端块引用解读工具。把 Tine / Logseq 笔记里的 `((uuid))` 块引用展开成真实内容，供 RikkaHub 里的 AI 读笔记。

这是 [block-reference-interpreter](https://github.com/Louis-15/block-reference-interpreter)（VS Code 插件）的手机端版本，基线 **v0.5.7**。

## 目录结构

```
.
├── AGENTS.md                                开发文档（改代码前必读）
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

```bash
cp -a Skills/block-reference-interpreter-mobile /skills/
chmod +x /skills/block-reference-interpreter-mobile/scripts/bri.js
```

需要工作区里有 Node.js 18+。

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
