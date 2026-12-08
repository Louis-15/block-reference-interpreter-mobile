# AGENTS.md

手机端 `block-reference-interpreter-mobile` skill：把 Tine / Logseq 笔记里的 `((uuid))` 展开成真实内容，供 RikkaHub 里的 AI 读笔记。

**这是开发文档，不属于 skill 运行时的一部分。** 它放在仓库根目录，和 `skills/` 平级，
刻意**不放进** `Skills/block-reference-interpreter-mobile/`——RikkaHub 会把那个目录整个当 skill 加载，
塞进去的每个文件都可能被模型读到、被误当成运行时说明。

本文件只写**改代码之前必须知道、读一遍仓库也看不出来**的事。
面向用户的用法见 [Skills/block-reference-interpreter-mobile/SKILL.md](Skills/block-reference-interpreter-mobile/SKILL.md)；
Tine 语法细节见 [Skills/block-reference-interpreter-mobile/references/grammar.md](Skills/block-reference-interpreter-mobile/references/grammar.md)。

---

## 零、先读这一节：源码与产物的关系

**`scripts/bri.js` 可以从 `bri-src/` 重新构建，构建结果可复现。**

| 事实 | 数值 |
|---|---|
| `bri-src` 基线 | **0.5.7**（`package.json` 可查） |
| 构建命令 | `esbuild cli.ts --bundle --outfile=bri.js --format=cjs --platform=node --target=node18 --external:vscode` |
| 产物 | **3011 行 / 99552 字节**（含 journals 支持与行号修复），md5 `eb8941e5dbf70ff6ecbc4a3e9ca19d67` |
| 可复现性 | 加入 journals 支持前连续构建三次 md5 一致；当前版本有本地手改，与 esbuild 产物不再等价 |

**0.5.7 同步时做的事**（2026-12-08）：

1. 把 `bri-src` 整体换成 0.5.7 源码，保留本地私有的 `cli.ts` / `index-store.ts`（上游没有这两个文件）
2. 删掉手写的 `noteOutline` / `lineSlice`，直接用 0.5.7 的 `src/core/` 版本
3. 把三个 CLI 分支回写进 `cli.ts`（按行读、summary、outline），并按 0.5.7 的语义修正
4. 构建、验收、部署

**从此改代码的流程**：

```bash
# 1. 改 TS 源码（src/core/*.ts、cli.ts 或 index-store.ts）
# 2. 构建
cd bri-src && ./node_modules/.bin/esbuild cli.ts --bundle \
  --outfile=../Skills/block-reference-interpreter-mobile/scripts/bri.js \
  --format=cjs --platform=node --target=node18 --external:vscode
# 3. 跑第九节验收清单
# 4. 同步到运行时（第十节）
```

**不要再手改 `bri.js`**——改了下次构建就丢。所有改动必须落在 `bri-src/` 里。

### 0.0 源码已入库，`bri.js` 由 `bri-src/` 构建

**`bri-src/` 现在在本仓库里**（2026-12-08 从旧工作区迁入），是完整的上游 v0.5.7 源码
加上本地私有的 `cli.ts` / `index-store.ts`。**改代码请改 `bri-src/`，不要再手改 `bri.js`。**

构建命令：

```bash
cd bri-src
npm install --no-audit --no-fund          # 只需一次；esbuild 可单独装
./node_modules/.bin/esbuild cli.ts --bundle --outfile=../Skills/block-reference-interpreter-mobile/scripts/bri.js \
  --format=cjs --platform=node --target=node18 --external:vscode
```

产物 **3011 行 / 99552 字节**，语法检查 `node --check` 必须通过。

**注意 `npm install` 在 Node 18 下会失败**：报 `Exit handler never called!`（某依赖 tarball 校验失败）。
**用 Node 20 便携版安装**（见第三节 3.1），或者只装构建需要的：

```bash
npm install --no-save --no-audit --no-fund esbuild
```

**单元测试用 Node 20 跑**（548 个用例，2.3 秒），见第三节 3.1。Node 18 下 `vitest` 启动即失败。

### 0.0.1 本地对上游 v0.5.7 的全部改动

以下改动都已写进 `bri-src/` 的源码（不再是手改产物）：

| 位置 | 原行为 | 现行为 |
|---|---|---|
| `index-store.ts` `walkMarkdown` | 只找 `root/pages`，有就只扫它 | 找 `root/pages` **和** `root/journals`（大小写不敏感），有就都扫；都没有才退回扫 `root` |
| `index-store.ts` `INDEX_VERSION` | 1 | **2**（缓存内容变了，必须 +1 强制重建） |
| `index-store.ts` `SKIP_DIRS` | 无 `assets` | 加入 `assets`（回退模式会扫到，必须排除） |
| `index-store.ts` `NOTE_DIR_NAMES` | 不存在 | 新增并导出 `['pages','journals']`，供 `walkMarkdown` 与 `cli.ts` 共用 |
| `src/core/blockLine.ts` `splitLines` | 末尾换行符会产生多余空串 | **去掉末尾空串**（见 8.3） |
| `cli.ts` `resolveRel` | 只补 `pages/${p}` 前缀 | 遍历 `NOTE_DIR_NAMES` 依次试前缀 |
| `cli.ts` `blockRef --file` 输出 | `header + '\n\n' + text`，内容无起点标记 | 加 `── 第 N–M 行原文 ──` 锚点（见 8.3） |
| `cli.ts` 两处报错文案 | 示例写死 `pages/傲娇.md` | 改为 `pages/示例笔记.md`，行号示例 `100–120` |
| `src/test/blockParser.test.ts` | 断言末尾空串存在 | 改为断言无空串，并补 3 个边界用例 |

### 0.1 上游没有 CLI 层

`cli.ts` 与 `index-store.ts` 是本地私有文件，上游仓库没有（`curl api.github.com/.../contents?ref=v0.5.7` 可验证）。
上游只有 VS Code 插件入口 `src/extension.ts`。

**含义**：每次上游升级，`src/core/` 的逻辑可以直接替换，但 **CLI 的接线（三个分支、`printHelp`、`--ttl` 单位）必须自己维护**。
升级时按这个顺序：换 `src/core/` → 看 `cli.ts` 的 import 有没有失效 → 重新构建 → 验收。

### 0.2 0.5.7 相对 0.5.6 的语义变化（改 CLI 时必须知道）

| 变化 | 影响 |
|---|---|
| `sliceLines` 返回 `references`（**切片相对坐标**）+ `absoluteReferences`（绝对坐标） | CLI 里**不要**再做 `hit.line - slice.startLine`，会减两次。展示行号用 `absoluteReferences` |
| `outline` 的层级参数改名 `outlineDepth` | CLI 用 `--outline-depth`，与 `--headings` 的 `--level` 分开。两者语义相反（见第八节） |
| `noteOutline` 兜底改为 `endLine < block.endLine` | 章节范围不再短于子树 |
| `buildNoteOutline` 折叠后为空会回落最浅层 | 全 `###` 的笔记不再返回空目录 |
| summary 文案改为「通常远低于上限」+ 截断时明说 | CLI 的 summary 分支也加了 20600 字符上限与提示 |

---

## 一、三份文件的关系

```
上游 GitHub (Louis-15/block-reference-interpreter)
   v0.5.7 源码 ──→ bri-src/  (TS 源码，本地加了 cli.ts + index-store.ts)
                        │
                        └─ esbuild ─→ bri.js 3011 行 / 99552 字节（**由 bri-src/ 构建**）
                                          │
                      ┌───────────────────┴───────────────────┐
                      ↓                                       ↓
          /skills/block-reference-interpreter-mobile/scripts/              /workspace/block-reference-interpreter-mobile/
          （RikkaHub 运行时，LF）                  Skills/block-reference-interpreter-mobile/scripts/（git 仓库，LF）
```

**单向依赖：`bri-src/` 是源，`bri.js` 是产物。** 改代码只改 `bri-src/`，构建产出 `bri.js`，
再部署到两处。手改 `bri.js` 会在下次构建时丢失。

**CLI 层是本地私有，上游没有。** 0.5.7 的 GitHub 仓库里没有 `cli.ts`、也没有 `index-store.ts`
（`curl api.github.com/.../contents?ref=v0.5.7` 可验证）。上游只有 VS Code 插件入口
`src/extension.ts`。所以每次上游更新，**core 的逻辑可以照搬，CLI 的接线必须自己维护**。

---

## 二、硬约束

**`bri.js` 是 CommonJS 单文件，不是 ESM。** 顶部有 `#!/usr/bin/env node` 和 `"use strict"`，
用 `require("node:fs")`。往里面加代码时**不要写 import/export**，那会让整个文件语法错误。

**两种文件的缩进风格不同，别混：**

| 文件 | 风格 |
|---|---|
| `bri-src/**/*.ts`（含 `cli.ts`） | **Tab** |
| `bri.js`（打包产物） | **2 空格**（esbuild 输出，不要手改） |
| `Skills/block-reference-interpreter-mobile/SKILL.md` / `AGENTS.md`（本文件，在仓库根） | 无缩进要求，但表格要对齐 |

**改代码只改 `bri-src/`，`bri.js` 是产物。** 手改 `bri.js` 会在下次构建时被覆盖，
且容易忘掉其中一处（两处部署 + 源码），导致「AI 看到的行为和你提交的代码不一致」。

**`bri.js` 内部按 `// src/core/xxx.ts` 注释分段**，0.5.7 版共 26 段。
这个注释头由 esbuild 从源码路径自动生成，**不需要手动维护**——但它是对照上游源码的索引，
排查问题时可据此定位某个函数来自哪个模块。

**改完必须两处同步**：`/skills/block-reference-interpreter-mobile/`（运行时，AI 实际读的）和
`/workspace/block-reference-interpreter-mobile/Skills/block-reference-interpreter-mobile/`（git 仓库）。两边都用 LF。
只改一处会导致「AI 看到的行为和你提交的代码不一致」。

**不要动 `references/grammar.md`**，除非是语法事实错误。它是 SKILL.md 的附件，
被 `use_skill` 的 `path` 参数按需读取，改错会让 AI 读到错误的语法规则。

**`Skills/block-reference-interpreter-mobile/` 里只放运行时需要的东西。** 目前是三个：`SKILL.md`、`references/grammar.md`、
`scripts/bri.js`。别往里加开发文档、测试脚本、临时笔记——RikkaHub 会把该目录当 skill 加载，
多出来的文件既占索引也容易被模型误读。**本文件就是因此放在上一层目录的。**

**但反过来说，任何「AI 必须知道」的事都得写进 `SKILL.md`。** `use_skill` 只自动读 `SKILL.md`，
`references/` 下的文件要模型显式传 `path` 才会读。本文件（AGENTS.md）**完全不在 skill 目录里**，
模型看不到它——它只给改代码的人看。

---

## 三、环境限制（实测，不要假设）

### 3.0 新工作区先跑 bootstrap.sh

**RikkaHub 的每个工作区有独立 rootfs**（`workspaces/<uuid>/linux/`），apt 装的东西不跨工作区共享。
而 skill 文件在 `files/skills/` 下、是全局的，笔记库在共享存储里、也是全局的。

所以**新建工作区后 skill 代码还在，但 Node 没了**，`bri.js` 跑不起来。跑一次：

```bash
bash /storage/emulated/0/Project/bootstrap.sh   # 或在仓库目录里 bash bootstrap.sh
```

它会装 `nodejs` / `curl` / `git`、验证版本、探测笔记库并跑一次 `stats`。幂等，重复跑无害。

什么情况需要重跑：新建工作区、换 rootfs 镜像（`linux/` 会被整个删掉重建）。
同一个工作区重启 App 不需要。

本机 proot 沙箱里：

| 工具 | 有吗 | 备注 |
|---|---|---|
| `node`（系统） | ✅ 18.19.1 | `/usr/bin/node`，够跑 `bri.js` |
| `node`（便携） | ✅ 20.20.2 | `/workspace/node20/bin/node`，跑测试必须用它 |
| `esbuild` | ✅ `bri-src/node_modules/.bin/` | 由 `npm install` 提供 |
| `npm` | ✅ 9.2.0（系统）/ 10.8.2（便携） | `apt-get install npm` 装的 |
| `git` | ✅ 2.43.0 | 可提交，推送需凭据 |
| `tsc` | ✅ `bri-src/node_modules/.bin/` | `npm run typecheck` |
| `vitest` | ✅ `bri-src/node_modules/.bin/` | **必须用 Node 20**，见下 |
| `python3` | ✅ 3.12.3 | |

### 3.1 Node 20 便携版：跑测试的唯一办法

系统 Node 是 18.19.1，而 `vitest` 的依赖 `rolldown` 用到了 `node:util` 的 `styleText`，
这是 **Node 20 才有的 API**。Node 18 下 `vitest` 直接启动失败：

```
SyntaxError: The requested module 'node:util' does not provide an export named 'styleText'
```

便携版装在 `/workspace/node20/`（工作区根，**不在仓库内**），用法：

```bash
export PATH=/workspace/node20/bin:$PATH
node -v          # v20.20.2

cd /workspace/block-reference-interpreter-mobile/bri-src
npm install --no-save --no-audit --no-fund   # 约 5 秒，装完有 155 个包
npm test                                      # 548 passed / 15 skipped
npm run typecheck                             # tsc --noEmit
```

如果 `/workspace/node20` 不存在了（工作区重建会丢），重新装：

```bash
cd /tmp
curl -sSL -o node20.tar.xz https://nodejs.org/dist/v20.20.2/node-v20.20.2-linux-arm64.tar.xz
tar xf node20.tar.xz
mv node-v20.20.2-linux-arm64 /workspace/node20
```

（`tar` 会报一堆 `Cannot change mode ... No such file or directory`，是 proot 下 chmod 的已知噪音，
不影响可用性，解压后 `node -v` 能跑就行。）

**`node_modules` 不进仓库**（`.gitignore` 已排除），跑完测试可以 `rm -rf node_modules` 省空间。

### 3.2 构建命令

```bash
cd bri-src && ./node_modules/.bin/esbuild cli.ts --bundle \
  --outfile=../Skills/block-reference-interpreter-mobile/scripts/bri.js \
  --format=cjs --platform=node --target=node18 --external:vscode
```

当前产物是 **3011 行 / 99552 字节**，md5 `47dc0f89f10e4604826382741a69a25f`。
**连续构建三次 md5 一致**（Node 18 与 Node 20 下结果也一致）。

**不要再手改 `bri.js`**，改源码后重新构建。这是改代码的**唯一正确路径**（见第零节）。

**注意 `package-lock.json` 会被 `npm install` 改动**（`version` 字段与部分 `libc` 声明），
那不是我们想提交的内容，`git checkout bri-src/package-lock.json` 还原即可。

**HOME 是 `/root`**，索引缓存默认在 `/root/.cache/bri/index.json`（几百篇的库约几十 KB），可写。

---

## 四、验证方法

**唯一的自动化手段是「探针法」**：把 `bri.js` 的 `main()` 剥掉，`require` 进来直接调纯函数。

```bash
cd /tmp && node -e '
const fs = require("fs");
let src = fs.readFileSync("/skills/block-reference-interpreter-mobile/scripts/bri.js", "utf8");
// 剥掉 CLI 入口，否则 require 时会立刻执行 main()
src = src.replace(/main\(\)\.catch\([\s\S]*$/, "");
src += "\nmodule.exports = { parseMarkdown, buildNoteOutline, sliceLines, renderOutline };\n";
fs.writeFileSync("/tmp/probe_lib.js", src);
const L = require("/tmp/probe_lib.js");
// 现在可以像单测一样调用
const p = L.parseMarkdown("x", "- # A\n\t- b", { tabSize: 4 });
console.log(p.blocks.length);   // 2
'
```

**可导出的纯函数**（截至 0.5.6 移植完成）：`parseMarkdown`、`buildNoteOutline`、
`outlineWasCollapsed`、`renderOutline`、`computeSectionRanges`、`sliceLines`、
`alignToBlocks`、`buildExpandedNoteWithBudget`、`searchBlocks`、`measureSubtree`、
`getBlockTitle`、`stripHeadingMarks`、`headingLevelOf`。

**全库压力测试的写法**（一次进程跑完全库，比循环调 CLI 快 100 倍）：

```bash
node -e '
const fs = require("fs");
const L = require("/tmp/probe_lib.js");
const ROOT = process.env.VAULT;   // 先 export VAULT=<你的笔记库根目录>
const dirs = ["pages", "journals"].filter(d => fs.existsSync(ROOT + "/" + d));
let fail = 0, total = 0;
for (const d of dirs) {
  const files = fs.readdirSync(ROOT + "/" + d).filter(f => f.endsWith(".md"));
  total += files.length;
  for (const f of files) {
    try {
      const p = L.parseMarkdown(d + "/" + f, fs.readFileSync(ROOT + "/" + d + "/" + f, "utf8"), { tabSize: 4 });
      L.buildNoteOutline(p, { limit: 200 });
    } catch (e) { fail++; console.log("FAIL", d + "/" + f, e.message); }
  }
}
console.log("文件数", total, "失败", fail);
'
```

**验收底线**（每次改完都要跑）：

1. `node --check bri.js` —— 语法必须过
2. 探针法导出全部纯函数，不抛错
3. 全库遍历（篇数以你的库为准），失败数 0
4. 11 条命令逐个实跑（见第九节清单）
5. 用真实笔记核对输出：挑一篇结构清楚的笔记，先跑 `blockFind --outline` 记下条数与行数，
   再挑一个有引用的章节跑 `blockRef --start/--end`，把「共 N 行 / M 处引用 / 展开 M 处」记成基线。
   **这些数字因库而异，第一次跑完就写进你自己的笔记，后续改动拿它对比。**

**临时脚本不要留在 skill 目录。** 放 `/tmp` 或 `/workspace/tmp`，跑完删掉。
写进 git 仓库的东西会被推送到 GitHub，别人都会看到。

---

## 五、耗时基线（手机实测，用于判断有没有退化）

| 操作 | 耗时 | 说明 |
|---|---|---|
| Node 启动 | ~250 ms | 每条命令的固定成本 |
| 索引 TTL 命中（30 秒内） | 95–130 ms | 只启动 + 读缓存 |
| 索引校验（超 30 秒，全库 stat） | 100–200 ms | 全库 stat，无变更 |
| **全量重建** | **450–550 ms** | 缓存丢了 / 版本不匹配 / `--fresh`（几百篇实测，随库规模线性增长） |
| `blockFind --outline` | 130–200 ms | 与 TTL 命中接近，计算 < 50 ms |
| `blockRef --start/--end` | 130–500 ms | 引用多时偏慢（要加载目标文件） |
| `blockNote --summary` | 190–400 ms | 遍历全部引用 |
| `blockNote` 整篇展开 | 830–1040 ms | |

**主要成本是 Node 启动和索引校验，不是算法。** 所以「优化某段计算」通常看不出差别，
真正能省时间的是**减少调用次数**——这正是「先看目录再精读」的意义。

---

## 六、索引机制

**文件**：`/root/.cache/bri/index.json`（可用 `--cache` 改），约几十 KB（随库规模增长）。

**结构**：

```json
{
  "version": 2,
  "builtAt": 1795141402468,
  "root": "/path/to/你的笔记库",
  "files": { "pages/某篇.md": [mtime, size] },
  "ids":   { "uuid": ["pages/某篇.md", "..."] },
  "refs":  { "uuid": [["pages/某篇.md", 30]] },
  "byFile": { ... }
}
```

- `files` 存 `[mtime, size]`，用于增量判断——**不存内容**，所以索引永远不会返回过期正文。
- `ids` 的值是**数组**（承载重复 UUID）。
- `INDEX_VERSION = 2`，改结构时必须 +1，否则旧缓存会被当成有效数据读。

**刷新规则**（`refreshIndex`）：

| 条件 | 行为 |
|---|---|
| TTL 内（默认 30 秒）且 `root` 未变 | 直接返回，不碰磁盘 |
| 超 TTL | 全库 stat，只重新解析变更文件 |
| `version` 不匹配 / `root` 变了 / 缓存损坏 | **全量重建** |
| `--fresh` | 跳过 TTL，强制校验 |

**索引范围**：`walkMarkdown` 先看 `root` 下有没有 `pages/` 或 `journals/`（目录名大小写不敏感），
有就只扫这些目录；一个都没有时退回扫 `root` 本身（递归，仍按 `SKIP_DIRS` 跳过）。
`SKIP_DIRS` 现在包含 `logseq` / `assets` / `dist` / `node_modules` / `.git` / `.obsidian` / `.recycle` / `.tine-trash` / `bak`，
所有以 `.` 开头的目录也一律跳过（`.github`、`.verysync` 因此自动排除）。

---

## 七、命令与代码位置对照

`bri.js` 的行号会随改动漂移，用**函数名**定位，不要记行号。

| 命令 | 分支起点 | 依赖的纯函数 |
|---|---|---|
| `index` | `case "index"` | `loadIndex`（带 `rebuild: true, fresh: true`） |
| `stats` | `case "stats"` | `loadIndex` |
| `blockRef <uuid>` | `case "blockRef"` 的 UUID 分支 | `resolveBlocks` → `resolveInternal` |
| `blockRef --file --start` | 同上的**按行分支**（在 UUID 校验之前） | `sliceLines` → `buildExpandedNoteWithBudget` |
| `blockNote` | `case "blockNote"` | `buildExpandedNoteWithBudget` |
| `blockNote --summary` | 同上的 summary 分支（在 `loadPartial` 之后） | `measureSubtree`、`getBlockTitle`、`blocksById` |
| `blockBacklinks` | `case "blockBacklinks"` | `index.refs` |
| `blockFind --query` | `case "blockFind"` 的搜索分支 | `searchBlocks`、`loadFull` |
| `blockFind --outline` | 同上的目录分支（在 `fileOpt` 之后） | `buildNoteOutline`、`renderOutline`、`outlineWasCollapsed` |
| `blockCheck` | `case "blockCheck"` | `auditReferences`、`loadFull` |
| `blockNewId` | `case "blockNewId"` | `generateBlockUuid`、`formatIdPropertyLine` |

**新增 `--xxx` 参数不用改解析器**：`parseArgs` 把所有 `--key value` / `--flag` 通用地塞进
`opts`，`str(opts.x)` / `num(opts.x)` 取值即可。

**三个「位置敏感」的插入点**（改错会报 `Cannot access 'x' before initialization`）：

1. `blockRef` 的按行分支必须在 `uuids` 校验**之前**，且 `loadIndex` 要上移到 `case` 开头。
2. `blockNote` 的 summary 分支必须在 `loadPartial` **之后**（要用 `graph`），
   在 `buildExpandedNoteWithBudget` **之前**。
3. `blockFind` 的 outline 分支在 `const fileOpt` **之后**，且变量名用 `outlineRel` /
   `outlineContent` / `outlineParsed`，避开后面 `if (fileOpt) { const rel = ... }` 的重名冲突。

---

## 八、陷阱（都踩过）

**`sliceLines` 返回两份引用，坐标系不同，别用错。** 0.5.7 起：

- `references` —— 行号是**切片相对坐标**（0 = `lines[0]`），喂给 `buildExpandedNoteWithBudget`；
- `absoluteReferences` —— 行号是**原文件绝对坐标**，用于展示「在原文件第几行」。

`buildExpandedNoteWithBudget` 按切片下标遍历（`for lineNumber = 0 .. lines.length`），
所以**绝不能**把 `absoluteReferences` 传进去。也**不要**再手动减 `slice.startLine`——
0.5.7 的 core 已经减过了，再减一次会变负。这是 0.5.6 的缺陷（见
[缺陷核查报告](0.5.6-缺陷核查报告.md) 第一节），0.5.7 已在 core 里修掉。

**`--outline` 不要复用搜块的 `limit` 默认值。** 搜块默认 20 条，目录有 163 条时会被截断，
目录就失去意义。目录用 `num(opts.limit) ?? 200`。

**`--outline-depth` 与 `--level` 语义相反，是两套匹配规则。**
`--headings --level 2` 是「**只要** `##`」（精确匹配，`===`），
`--outline --outline-depth 2` 是「**列到** `##`」（上限匹配，`<=`）。
0.5.7 之前两者共用 `headingLevel` 一个名字，换条路径就拿到不同集合且无提示，
上游为此专门把目录的参数改名 `outlineDepth`。CLI 用 `--outline-depth`，别退回 `--level`。

**`--ttl` 的单位已修，但别改回去。** help 写「秒」，所以解析时要 `num(opts.ttl) * 1000`
转成毫秒再传给 `ttlMs`。0.5.7 之前漏了这一步，`--ttl 30` 等于 30 毫秒，几乎必然触发全库校验。
注意 `DEFAULT_TTL_MS = 3e4` **本身就是毫秒**，不要跟着乘。

**`blocksById` 存在，可以直接用。** `parseMarkdown` 返回的对象里有
`blocksById: Map<uuid, number[]>`（值是该文件内的块下标数组），
`--summary` 分支靠它定位目标块，不用线性 `findIndex`。

**`resolveRel` 的路径回退顺序**：绝对路径 → 原样匹配 → 加 `pages/` 前缀 →
`endsWith("/" + p)`。最后一条会**误命中**：传 `下院篇.md` 时可能匹配到
`pages/3级 下院篇.md`（因为 `endsWith`）。要精确就传 `pages/` 开头的完整相对路径。

**`loadPartial` 只加载「起始文件 + 引用可达的文件」，深度受 `--depth` 限制。**
超出深度的嵌套引用展开不出来，但**不会报错**，表现为展开内容里还留着 `((uuid))`。
这是设计取舍（省 IO），不是 bug；判断依据是 `--depth` 默认 3。

**`blockCheck` 走 `loadFull`，要全量解析整库**（几百篇约 0.5 秒，上千篇几秒）。别在循环里调它。

**改 `INDEX_VERSION` 会让所有人的缓存失效，下一次调用多花 0.5 秒左右。** 只在
`files` / `ids` / `refs` / `byFile` 的结构真的变了时才改，改注释不算。

### 8.1 工作区挂载点：删了就锁死整个工作区

`.rikkahub-backup` 不是笔记库里的普通子目录，它是 RikkaHub 工作区的**独立 bind mount**。
它的存在是「备份免审批、改笔记需审批」这套机制的前提——审批判定靠
`WorkspaceBackend.isWritable()` 比较 `writableRoots` 与 `approvalRoots` 的最长匹配长度，
备份目录必须作为独立的 `writable=true` 挂载点出现，否则备份写入也要弹审批。

**踩过的坑（2026-12-08）**：在挂载点内部用 `rmdir -p` 清理测试目录：

```bash
rmdir -p "$VAULT/.rikkahub-backup/2026-12-08/040353/pages"   # ❌ 绝对不能这么写
```

`rmdir -p` 会**递归删除所有空的父目录**，一路删到 `.rikkahub-backup` 本身。
后果不是「备份目录没了」，而是**整个 Project 工作区直接不可用**：

```
me.rerere.workspace.WorkspaceMountUnavailableException:
Mounted directories are unavailable (missing, or storage permission not granted):
/storage/emulated/0/笔记同步/知识库/.rikkahub-backup
Fix or remove them in the workspace settings.
```

任何 `ls`、任何文件写入都抛这个异常，连用 `workspace_write_file` 重建目录都做不到——
因为校验发生在操作之前。

**原因**（`WorkspaceManager.kt`）：

```kotlin
private fun requireMountsAvailable(extraMounts: List<WorkspaceBindMount>) {
    val unavailable = extraMounts.filterNot { it.source.isDirectory }
    if (unavailable.isNotEmpty()) {
        throw WorkspaceMountUnavailableException(unavailable.map { it.target })
    }
}
```

`shellContext()`（第 271 行）和 `writeAbsoluteText` 路径（第 303 行）都先调它。
**只要有任何一个挂载源不是目录，整个工作区全部操作失败**，不只是那个目录。

**硬规则**：

| 禁止 | 替代做法 |
|---|---|
| `rmdir -p <挂载点>/...` | 只删具体的时间戳子目录：`rm -rf <挂载点>/2026-12-08` |
| `rm -rf <挂载点>` | 永远不删挂载点本身 |
| 在文件管理器里清空隐藏目录 | 挂载点里放一个 `.keep` 文件，别让它看起来是空目录 |

**清理备份的正确写法**：

```bash
# 只删过期的日期目录，绝不碰挂载点
find "$VAULT/.rikkahub-backup" -maxdepth 1 -type d -name '20*' -mtime +30 -exec rm -rf {} +
```

**恢复方式**（挂载源消失后只能手动修）：

1. 用文件管理器或 Termux 重建目录：`mkdir -p "<笔记库根>/.rikkahub-backup"`
2. 回到工作区设置 →「文件」，对那条报错的挂载重新保存一次
3. 确认 `mount | grep rikkahub-backup` 有输出

**验证挂载是否独立**（inode 必须与笔记库根不同）：

```bash
stat -c '%i %n' "$VAULT" "$VAULT/.rikkahub-backup"
# 两个数字不同 = 是独立挂载点
```

### 8.2 备份目录的布局约定

`.rikkahub-backup/` 下按「日期 / 时刻 / 原始相对路径」三层组织：

```
.rikkahub-backup/
└── 2026-12-08/
    └── 041414/
        ├── pages/
        │   └── 中国宗教史.md
        └── journals/
            └── 2026_12_08.md
```

- **日期** `YYYY-MM-DD`：按天浏览
- **时刻** `HHMMSS`：同一天多次修改互不覆盖；冲突时追加 `_1`、`_2`
- **原始相对路径**：保留 `pages/`、`journals/` 前缀，恢复时 `cp -a` 即可原样还原，
  也避免 `pages/A.md` 与 `journals/A.md` 同名冲突

一次操作改多个文件时**共用一个时刻目录**，恢复时可以整批回滚。

该目录不参与 `bri` 索引（`walkMarkdown` 只扫 `pages/` 与 `journals/`），
实测新建后 `files` / `blocksWithId` / `duplicateIds` 均无变化，不需要改代码。

### 8.3 行号：`split(\n)` 的末尾空串与输出锚点

**症状**：`bri` 报的「共 N 行」比实际多 1，AI 据此汇报行号时偏移一行；
`--start N` 读到不存在的行也不报错，静默返回空内容。

**根因一：`split('\n')` 的末尾空串**

JS 的 `split` 按分隔符切分，内容以换行结尾时必然多出一个空元素：

```javascript
'a\nb\n'.split('\n')   // => ['a', 'b', '']   长度 3，真实只有 2 行
'a\nb'.split('\n')     // => ['a', 'b']       长度 2，正确
```

所以**同一个笔记，末尾有无换行符会导致行数差 1**。实测当前网文笔记库：

```
末尾有换行: 493 篇（旧版会多报 1 行）
末尾无换行: 669 篇（旧版准确）
```

修复在 `src/core/blockLine.ts` 的 `splitLines`：切分后若末尾元素为空串就 `pop()`。
注意这会改变空文件的语义（`''` 从 `['']` 变成 `[]`），`sliceLines` 已有 `total === 0` 的保护，
但新增边界行为需同步到测试。

**根因二：输出里的分隔空行让模型数错**

旧版输出拼接是 `console.log(header + '\n\n' + lineResult.text)`，
`\n\n` 产生一个独立空行：

```
[1] pages/x.md 第 1–6 行（共 6 行）
[2] 本范围内 0 处引用，展开 0 处。
[3]                                     ← 空行
[4] - # 1 章节                          ← 模型从这行开始数会得到「第 1 行」
```

模型若把空行当成第 1 行，整体偏移 +1，于是把第 3 行的内容报成第 4 行。

修复：在内容前插入显式锚点，给出内容起点与行范围：

```
pages/x.md 第 1–5 行（共 5 行）
本范围内 0 处引用，展开 0 处。

── 第 1–5 行原文 ──
- # 1 章节
```

**两个修复必须一起做**：只修 `splitLines`，「共 N 行」准了但模型仍从空行起数；
只加锚点，行数声明仍然是错的。

**验证方法**：对同一篇笔记，`awk 'END{print NR}'` 得到的行数应与 `bri` 报的「共 N 行」一致。
抽样 60 篇实测全部一致。

`.rikkahub-backup/` 下按「日期 / 时刻 / 原始相对路径」三层组织：

```
.rikkahub-backup/
└── 2026-12-08/
    └── 041414/
        ├── pages/
        │   └── 中国宗教史.md
        └── journals/
            └── 2026_12_08.md
```

- **日期** `YYYY-MM-DD`：按天浏览
- **时刻** `HHMMSS`：同一天多次修改互不覆盖；冲突时追加 `_1`、`_2`
- **原始相对路径**：保留 `pages/`、`journals/` 前缀，恢复时 `cp -a` 即可原样还原，
  也避免 `pages/A.md` 与 `journals/A.md` 同名冲突

一次操作改多个文件时**共用一个时刻目录**，恢复时可以整批回滚。

该目录不参与 `bri` 索引（`walkMarkdown` 只扫 `pages/` 与 `journals/`），
实测新建后 `files` / `blocksWithId` / `duplicateIds` 均无变化，不需要改代码。

---

## 九、验收清单（照抄执行）

**先跑单元测试**（必须用 Node 20，见第三节 3.1）：

```bash
export PATH=/workspace/node20/bin:$PATH
cd /workspace/block-reference-interpreter-mobile/bri-src
npm install --no-save --no-audit --no-fund
npm test          # 期望 548 passed / 15 skipped
npm run typecheck # 期望 exit 0
```

**再跑真实笔记库验收**：

```bash
R="$VAULT"   # export VAULT=<你的笔记库根目录>
B="node /skills/block-reference-interpreter-mobile/scripts/bri.js"

$B help                                   # 帮助文本与实际能力一致
$B stats --root "$R"                      # 记下 files / blocksWithId 作为基线
$B blockFind --query "期待感" --root "$R"

# 行数必须与 awk 一致（8.3 的回归判据）
awk 'END{print NR}' "$R/pages/<你的笔记>.md"
$B blockFind --file "pages/<你的笔记>.md" --outline --root "$R" | head -1
# 两处报的「共 N 行」必须相同；末尾有无换行符都要一致
$B blockFind --file "pages/<你的笔记>.md" --headings --level 2 --root "$R" | head -1
$B blockRef --file "pages/<你的笔记>.md" --start <起> --end <止> --root "$R" | head -2
                                        # 记下「共 N 行 / M 处引用 / 展开 M 处」
$B blockNote "pages/<你的笔记>.md" --summary --root "$R" | head -3
$B blockNote "pages/<你的笔记>.md" --max 3000 --root "$R" | tail -2
$B blockRef <某个带 id:: 的 UUID> --root "$R" | head -1
$B blockBacklinks <某个带 id:: 的 UUID> --root "$R" | head -1
$B blockCheck "pages/<你的笔记>.md" --root "$R" | head -3
$B blockNewId --root "$R" | head -1
```

**「9 行 / 2 处引用」是最关键的一条**：它同时验证了行范围对齐和引用行号换算。
如果变成「共 9 行 / 0 处引用」或「共 100+ 行」，说明对应逻辑坏了。

### 9.1 0.5.7 专项验收（每次升级上游都要重跑）

```bash
# ① 起始行非 0 也要展开（0.5.6 的盲区：只有从第 0 行切才碰巧正常）
$B blockRef --file "pages/<你的笔记>.md" --start <起> --end <止> --root "$R" | head -2
# 预期：展开处数 == 头部报的引用处数，不能有「未展开」

# ② 越界必须报错，不能静默返回末行
$B blockRef --file "pages/<你的笔记>.md" --start 99999 --root "$R"
$B blockRef --file "pages/<你的笔记>.md" --start 99999 --end 99999 --root "$R"
# 预期：两条都报「起始行 99999 超出该笔记（共 N 行）」

# ③ 章节范围必须覆盖子树
$B blockFind --file "pages/<你的笔记>.md" --outline --root "$R" | grep <某个一级标题>
# 预期：行范围要覆盖该标题下的全部子节，不能只到第一个子节

# ④ 层级参数语义必须不同
$B blockFind --file "pages/<你的笔记>.md" --headings --level 2 --root "$R" | wc -l
$B blockFind --file "pages/<你的笔记>.md" --outline --outline-depth 2 --root "$R" | head -1
# 预期：两者条数明显不同。相同说明 --outline-depth 没接上

# ⑤ --ttl 单位（应命中缓存，不是重建）
rm -f /tmp/t.json
$B stats --root "$R" --cache /tmp/t.json | grep note     # 索引已重建
$B stats --root "$R" --cache /tmp/t.json --ttl 30 | grep note   # 索引命中缓存
```

### 9.2 全库压力测试（探针法，100% 通过才算完成）

```bash
# 先建探针（第四节）
node -e '
const fs=require("fs");
let s=fs.readFileSync("/skills/block-reference-interpreter-mobile/scripts/bri.js","utf8");
s=s.replace(/main\(\)\.catch\([\s\S]*$/,"");
s+="\nmodule.exports={parseMarkdown,buildNoteOutline,sliceLines,buildExpandedNoteWithBudget};\n";
fs.writeFileSync("/tmp/probe.js",s);
'
# 按行读展开率：必须 100%
node -e '
const fs=require("fs"), L=require("/tmp/probe.js");
const ROOT=process.env.VAULT;   // 先 export VAULT=<你的笔记库根目录>
const files=[]; for(const d of ["pages","journals"]) if(fs.existsSync(ROOT+"/"+d)) for(const f of fs.readdirSync(ROOT+"/"+d).filter(f=>f.endsWith(".md"))) files.push([d,f]);
let withRefs=0, ok=0;
for(const [d,f] of files){
  const p=L.parseMarkdown(d+"/"+f,fs.readFileSync(ROOT+"/"+d+"/"+f,"utf8"),{tabSize:4});
  for(const e of L.buildNoteOutline(p,{limit:500})){
    if(e.startLine===0) continue;
    const sl=L.sliceLines(p,e.startLine,e.endLine);
    if(sl.references.length===0) continue;
    withRefs++;
    if(L.buildExpandedNoteWithBudget({lines:sl.lines,references:sl.references},
       {includeHeader:false,resolve:()=>"X"}).expandedCount>0) ok++;
  }
}
console.log("含引用且起始行非 0:",withRefs,"展开成功:",ok, withRefs===ok?"✅":"❌");
'
# 章节范围短于子树：必须 0
node -e '
const fs=require("fs"), L=require("/tmp/probe.js");
const ROOT=process.env.VAULT;   // 先 export VAULT=<你的笔记库根目录>
const files2=[]; for(const d of ["pages","journals"]) if(fs.existsSync(ROOT+"/"+d)) for(const f of fs.readdirSync(ROOT+"/"+d).filter(f=>f.endsWith(".md"))) files2.push([d,f]);
let short=0;
for(const [d,f] of files2){
  const p=L.parseMarkdown(d+"/"+f,fs.readFileSync(ROOT+"/"+d+"/"+f,"utf8"),{tabSize:4});
  for(const e of L.buildNoteOutline(p,{limit:500})){
    const b=p.blocks.find(x=>x.startLine===e.startLine);
    if(b&&e.endLine<b.endLine) short++;
  }
}
console.log("范围短于子树:",short, short===0?"✅":"❌");
'
```

**0.5.7 同步后的实测结果**（可作为基线）：`含引用且起始行非 0: 969 / 展开成功: 969 ✅`，
`范围短于子树: 0 ✅`。

---

## 十、发版与同步

**没有发版流程。** 这个 skill 不分版本、不打标签，改动直接落盘生效。

**改代码的完整链路**（四步，顺序不能乱）：

```bash
cd /workspace/block-reference-interpreter-mobile

# 1. 改 bri-src/ 里的 TS 源码
# 2. 构建，产物直接写进仓库
cd bri-src && ./node_modules/.bin/esbuild cli.ts --bundle \
  --outfile=../Skills/block-reference-interpreter-mobile/scripts/bri.js \
  --format=cjs --platform=node --target=node18 --external:vscode
cd ..

# 3. 验收（第九节），通过后同步到运行时
cp -a Skills/. /skills/
chmod +x /skills/block-reference-interpreter-mobile/scripts/bri.js

# 4. 确认两边一致
diff Skills/block-reference-interpreter-mobile /skills/block-reference-interpreter-mobile
```

**两处位置**：

| 位置 | 说明 |
|---|---|
| `/skills/block-reference-interpreter-mobile/` | RikkaHub 运行时实际加载的位置 |
| `Skills/block-reference-interpreter-mobile/` | git 仓库（Project 工作区内） |

**换行符统一用 LF。** 仓库和运行时都用 LF，不要转 CRLF——早期版本因为 Windows 端
verysync 同步而转过 CRLF，导致 `git status` 满屏假改动，已废弃该做法。

**本文件（AGENTS.md）只放仓库，不进 `/skills/`。** 它是开发文档，不是 skill 运行时的一部分；
RikkaHub 会把 `/skills/block-reference-interpreter-mobile/` 整个目录当 skill 加载，塞进去的开发文档可能被模型误读。

**提交在 Project 工作区里做**（已装 git）：

```bash
cd /workspace/block-reference-interpreter-mobile
git add -A && git commit -m "..."
git push          # 需要先配 PAT 或 SSH key
```

**`SKILL.md` 的 frontmatter 有硬限制**（`SkillValidator.kt`）：

- `name` 必须等于目录名 `block-reference-interpreter-mobile`，不能有前后空白、不能以 `.` 开头、≤ 64 字符
- `description` 非空，≤ 1024 字符（`SkillsTools.kt` 的 `MAX_SKILL_DESCRIPTION_LENGTH`）
- YAML 里 `description` 的值**不能含 `: `**（冒号+空格会被当成键值分隔），
  也不要含 Tab

改 frontmatter 后如果 skill 从列表里消失了，先查这三条。

---

## 十一、待办（已知未修）

0.5.7 同步时，缺陷报告的 6 条上游缺陷全部由上游修复（详见 [缺陷核查报告](0.5.6-缺陷核查报告.md)），
CLI 侧的 `--ttl` 单位与 `--level` 语义也一并处理了。剩下这些：

1. **平台特有的索引刷新缺口**（缺陷报告第 7 条，上游永远修不了）。
   CLI 没有「文档保存」事件源，`--outline` / `--start` 分支不会主动刷新索引，
   新建的笔记在进索引前会报「未找到文件」。
   **建议折中**：只在 `!index.files[rel]` 时回落一次 `loadIndex(..., { fresh: true })`，
   不要无条件刷新（每次多 250–300 ms，等于把耗时翻倍）。**当前未实现。**
2. **测试覆盖不均衡**。`src/core/` 与 CLI 层有 548 个用例（Node 20 下跑，见第三节 3.1），
   但 `src/vscode/` 的渲染逻辑没有覆盖，只测了核心逻辑。
   按行读的引用换算、outline 折叠边界这些高风险点，单元测试 + 第九节清单双保险。
3. **`resolveRel` 的 `endsWith` 误命中**（第八节）。传 `下院篇.md` 可能匹配到
   `pages/3级 下院篇.md`。当前靠「传 `pages/` 开头的完整路径」规避，未改代码。

**升级上游时的检查项**（每次都要做）：

1. 换 `src/core/` 后，`cli.ts` 的 import 有没有失效（用 `esbuild` 构建一次就知道）
2. 新版本是否改了 `sliceLines` / `buildNoteOutline` 的返回结构（影响 CLI 三个分支）
3. 跑第九节验收清单，特别是「7 行 / 5 处引用 / 展开 5 处」
4. 用探针法跑全库压力测试（第四节），确认 0 失败
