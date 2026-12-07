# AGENTS.md

手机端 `block-ref` skill：把 Tine / Logseq 笔记里的 `((uuid))` 展开成真实内容，供 RikkaHub 里的 AI 读笔记。

本文件只写**改代码之前必须知道、读一遍仓库也看不出来**的事。
面向用户的用法见 [SKILL.md](SKILL.md)；Tine 语法细节见 [references/grammar.md](references/grammar.md)。

---

## 零、先读这一节：当前的「双源」问题

**`scripts/bri.js` 是手改过的打包产物，无法从 `bri-src` 重建。**

| 事实 | 证据 |
|---|---|
| `bri-src` 是 **0.5.3** 基线，没有 `lineSlice.ts` / `noteOutline.ts` / `graphFiles.ts` / `pendingChanges.ts` | `ls bri-src/src/core/` |
| 用 `bri-src` 重建的产物是 **2500 行 / 77822 字节**，md5 `e293b473f64f899f9499cdaf4f76aaca` | 与 `.verysync/Archive/` 里的原版逐字节一致 |
| 当前部署的 `bri.js` 是 **2918 行 / 95228 字节** | 多出的 418 行就是三个新功能 |

**含义**：谁要是「从源码重新构建一次」，三个新功能会静默消失，而且构建成功、测试全绿、不报任何错。

两条出路，必须选一条并写进提交说明：

- **A（推荐，未做）** 把 `bri-src` 升到最新基线，再把手改内容回写成 TS。
  前提：先确认 [0.5.6-缺陷核查报告](../../0.5.6-缺陷核查报告.md) 里的问题一在插件端是否复现——
  如果复现，回写时要一并修掉，别把 bug 抄进源码。
- **B（现状）** 承认 `bri.js` 是「手改的产物」，以后只在 `bri.js` 上改，不再从 `bri-src` 构建。
  `bri-src` 降级为「查上游原始实现」的参考副本。

选 B 的话，`bri-src` 目录要么删掉，要么改名成 `_reference/`，避免下次有人误用。

### 0.1 当前状态：等 0.5.7

用户正在电脑上修缺陷报告里的问题，修完会发 **0.5.7**。拿到 0.5.7 之后才做出路 A，
**不要提前动手**。届时的操作顺序：

1. **先核对 0.5.7 修了哪些**：逐条对照缺陷报告的 7 条，确认哪些已修、哪些没修、
   修法是否与报告建议一致。**没修的要在这里补，不要以为上游都修了。**
2. **把 `bri-src` 整个换成 0.5.7 的源码**（含 `cli.ts` / `index-store.ts` 这两个本地私有文件，
   它们不在上游，要从旧 `bri-src` 保留）。
3. **把 `bri.js` 里手改的部分回写成 TS**。回写清单见下方 0.2。
4. **重新构建并逐字节对比**：`esbuild cli.ts --bundle --outfile=x.js --format=cjs
   --platform=node --target=node18 --external:vscode`，产物的功能行为必须与现在的 `bri.js` 一致
   （不必逐字节相同，但要跑通第九节验收清单且结果相同）。
5. 更新本文件第零节——把「双源」改成「单源」，删掉 A/B 两条出路。

### 0.2 回写清单（手改的 418 行都在这里）

`bri.js` 相对 0.5.3 产物多出的东西，回写成 TS 时逐项核对：

| 手改内容 | 在 `bri.js` 的位置 | 回写去处 |
|---|---|---|
| `computeSectionRanges` / `countReferencesInRange` / `buildNoteOutline` / `outlineWasCollapsed` / `renderOutline` | `// src/core/noteOutline.ts` 段 | 0.5.7 若已有同名文件，**优先用上游版本**，只补差异 |
| `alignToBlocks` / `sliceLines` | `// src/core/lineSlice.ts` 段 | 同上 |
| `blockRef` 的按行分支 | `case "blockRef"` 开头 | `cli.ts`（本地私有，每次都要自己写） |
| `blockNote` 的 summary 分支 | `case "blockNote"` 的 `loadPartial` 之后 | `cli.ts` |
| `blockFind` 的 outline 分支 | `case "blockFind"` 的 `fileOpt` 之后 | `cli.ts` |
| `printHelp()` 的三行新增 | 文件末尾附近 | `cli.ts` |
| `blockRef` 的错误提示改进 | `case "blockRef"` 的 UUID 校验处 | `cli.ts` |

**回写时最容易踩的两件事：**

- **变量重命名要还原**：打包产物里 `path` 变成 `path3`、`fs` 变成 `fs2`、`index` 变成 `index2`
  （因为同名变量在不同模块重复出现）。回写 TS 时用原名。
  实测 `bri.js` 里有 `path3` × 35、`path2` × 11、`index2` × 7、`fs2` × 7。
- **缩进从 2 空格改成 Tab**：`bri.js` 是 2 空格，`src/**/*.ts` 是 Tab（见第二节）。

**按行读的行号换算**（第八节第一条）如果 0.5.7 没修，回写时必须保留手机版的修法：

```ts
const lineRefs = slice.references.map((hit) => ({ ...hit, line: hit.line - slice.startLine }));
```

---

## 一、三份文件的关系

```
上游 GitHub (Louis-15/block-reference-interpreter)
   v0.5.3 源码  ──┐
                  ├─→ bri-src/  (TS，本地加了 cli.ts + index-store.ts)
                  │      │
                  │      └─ esbuild ─→ 77822 字节（不含新功能）
                  │
                  └─ v0.5.6 源码 → 只取了 noteOutline.ts / lineSlice.ts 的逻辑

手工改写 ─────────────────────────→ bri.js 95228 字节（含三个新功能，**唯一真源**）
                                        │
                    ┌───────────────────┴───────────────────┐
                    ↓                                       ↓
        /skills/block-ref/scripts/              .webnovel-theory-skills-mobile/
        （RikkaHub 运行时，LF）                  skills/block-ref/scripts/（git 仓库，CRLF）
```

**CLI 层是本地私有，上游没有。** 0.5.6 的 GitHub 仓库里没有 `cli.ts`、也没有 `index-store.ts`
（`curl api.github.com/.../contents?ref=v0.5.6` 可验证）。上游只有 VS Code 插件入口
`src/extension.ts`。所以每次上游更新，**core 的逻辑可以照搬，CLI 的接线必须自己重写**。

---

## 二、硬约束

**`bri.js` 是 CommonJS 单文件，不是 ESM。** 顶部有 `#!/usr/bin/env node` 和 `"use strict"`，
用 `require("node:fs")`。往里面加代码时**不要写 import/export**，那会让整个文件语法错误。

**两种文件的缩进风格不同，别混：**

| 文件 | 风格 |
|---|---|
| `bri-src/**/*.ts` | **Tab** |
| `bri.js`（打包产物） | **2 空格** |
| `SKILL.md` / `AGENTS.md` | 无缩进要求，但表格要对齐 |

**`bri.js` 内部按 `// src/core/xxx.ts` 注释分段**，共 24 段。新增代码要放在对应段的末尾，
并保留这个注释头，否则下次对照上游源码时找不到位置。

**改完必须两处同步**：`/skills/block-ref/`（运行时，AI 实际读的）和
`.webnovel-theory-skills-mobile/skills/block-ref/`（git 仓库）。前者 LF，后者 CRLF。
只改一处会导致「AI 看到的行为和你提交的代码不一致」。

**不要动 `references/grammar.md`**，除非是语法事实错误。它是 SKILL.md 的附件，
被 `use_skill` 的 `path` 参数按需读取，改错会让 AI 读到错误的语法规则。

**AGENTS.md 不会被 `use_skill` 自动读。** RikkaHub 的 `use_skill` 只读 `SKILL.md`，
其他文件要模型显式传 `path`。所以本文件可以写长，不占对话上下文——**但也因此，
任何 AI 必须知道的事都得写进 SKILL.md，不能只写在这里。**

---

## 三、环境限制（实测，不要假设）

本机 proot 沙箱里：

| 工具 | 有吗 | 备注 |
|---|---|---|
| `node` | ✅ 18.19.1 | |
| `esbuild` | ✅ 0.20.1（`/usr/bin/esbuild`） | 能打包，但见下文 |
| `npm` / `npx` | ❌ | **装不了依赖，跑不了 `npm test`** |
| `git` | ❌ | 提交要用户在电脑上做 |
| `tsc` | ❌ | **做不了类型检查** |
| `vitest` | ❌ | **跑不了单元测试** |
| `python3` | ❌ | 别写 `.py` 脚本 |

`apt-get install` 会因内存不足被 OOM kill（实测 signal 9）。**不要试图装工具。**

**esbuild 能打包但没用**：`/usr/bin/esbuild cli.ts --bundle --outfile=... --format=cjs
--platform=node --target=node18 --external:vscode` 能成功，产物 77822 字节，
md5 与原版一致——但因为 `bri-src` 缺新模块，**打出来的就是没有新功能的旧版**。
只有完成「双源」问题里的出路 A 之后，这个命令才重新有意义。

**HOME 是 `/root`**，索引缓存默认在 `/root/.cache/bri/index.json`（约 390 KB），可写。

---

## 四、没有测试框架时怎么验证

**唯一的自动化手段是「探针法」**：把 `bri.js` 的 `main()` 剥掉，`require` 进来直接调纯函数。

```bash
cd /tmp && node -e '
const fs = require("fs");
let src = fs.readFileSync("/skills/block-ref/scripts/bri.js", "utf8");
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

**全库压力测试的写法**（一次进程跑完 1161 篇，比循环调 CLI 快 100 倍）：

```bash
node -e '
const fs = require("fs");
const L = require("/tmp/probe_lib.js");
const R = "/storage/emulated/0/扁舟听雨工作室/网文创作理论/pages";
const files = fs.readdirSync(R).filter(f => f.endsWith(".md"));
let fail = 0;
for (const f of files) {
  try {
    const p = L.parseMarkdown("pages/" + f, fs.readFileSync(R + "/" + f, "utf8"), { tabSize: 4 });
    L.buildNoteOutline(p, { limit: 200 });
  } catch (e) { fail++; console.log("FAIL", f, e.message); }
}
console.log("文件数", files.length, "失败", fail);
'
```

**验收底线**（每次改完都要跑）：

1. `node --check bri.js` —— 语法必须过
2. 探针法导出全部纯函数，不抛错
3. 全库遍历 1161 篇，失败数 0
4. 11 条命令逐个实跑（见第九节清单）
5. 用真实笔记核对输出：`pages/傲娇.md` 的 outline 应是 **78 条**、
   第 2624–2630 行应是 **7 行 / 5 处引用**

**临时脚本不要留在 skill 目录。** 放 `/tmp` 或 `/workspace/work`，跑完删掉。
写进 `.webnovel-theory-skills-mobile/` 的东西会被同步到用户所有设备。

---

## 五、耗时基线（手机实测，用于判断有没有退化）

| 操作 | 耗时 | 说明 |
|---|---|---|
| Node 启动 | ~250 ms | 每条命令的固定成本 |
| 索引 TTL 命中（30 秒内） | 350–450 ms | 只启动 + 读缓存 |
| 索引校验（超 30 秒，全库 stat） | 350–500 ms | 1161 个文件无变更 |
| **全量重建** | **2200–3200 ms** | 缓存丢了 / 版本不匹配 / `--fresh` |
| `blockFind --outline` | 394–446 ms | 与 TTL 命中接近，计算 < 50 ms |
| `blockRef --start/--end` | 450–1050 ms | 引用多时偏慢（要加载目标文件） |
| `blockNote --summary` | 810–870 ms | 遍历全部引用 |
| `blockNote` 整篇展开 | 830–1040 ms | |

**主要成本是 Node 启动和索引校验，不是算法。** 所以「优化某段计算」通常看不出差别，
真正能省时间的是**减少调用次数**——这正是「先看目录再精读」的意义。

---

## 六、索引机制

**文件**：`/root/.cache/bri/index.json`（可用 `--cache` 改），约 390 KB / 1161 篇。

**结构**：

```json
{
  "version": 1,
  "builtAt": 1795141402468,
  "root": "/storage/emulated/0/扁舟听雨工作室/网文创作理论",
  "files": { "pages/某篇.md": [mtime, size] },
  "ids":   { "uuid": ["pages/某篇.md", "..."] },
  "refs":  { "uuid": [["pages/某篇.md", 30]] },
  "byFile": { ... }
}
```

- `files` 存 `[mtime, size]`，用于增量判断——**不存内容**，所以索引永远不会返回过期正文。
- `ids` 的值是**数组**（承载重复 UUID）。
- `INDEX_VERSION = 1`，改结构时必须 +1，否则旧缓存会被当成有效数据读。

**刷新规则**（`refreshIndex`）：

| 条件 | 行为 |
|---|---|
| TTL 内（默认 30 秒）且 `root` 未变 | 直接返回，不碰磁盘 |
| 超 TTL | 全库 stat，只重新解析变更文件 |
| `version` 不匹配 / `root` 变了 / 缓存损坏 | **全量重建** |
| `--fresh` | 跳过 TTL，强制校验 |

**只扫 `pages/`**：`walkMarkdown` 先看 `root/pages` 是否存在，存在就只扫它，
否则扫 `root` 本身。`assets/`、`logseq/`、`journals/`、隐藏目录都不进索引。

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

**按行读时，`sliceLines` 返回的引用行号是「原文件绝对行号」，不是「切片内下标」。**
`buildExpandedNoteWithBudget` 是按切片下标遍历的，不换算的话**一处也展不开，且不报错**。
必须在调用前换算：

```js
const lineRefs = slice.references.map((hit) => ({ ...hit, line: hit.line - slice.startLine }));
```

这正是 0.5.6 插件版的缺陷（见 [缺陷核查报告](../../0.5.6-缺陷核查报告.md) 第一节），
手机版已修，但**没有回归测试**——探针法验证时务必覆盖「起始行非 0」的情形。

**`--outline` 不要复用搜块的 `limit` 默认值。** 搜块默认 20 条，目录有 163 条时会被截断，
目录就失去意义。目录用 `num(opts.limit) ?? 200`。

**`--level` 在两种模式下语义相反**：`--headings --level 2` 是「只要 `##`」，
`--outline --level 2` 是「列到 `##`（含 `#`）」。这不是笔误，是上游 `headingLevel`
参数的既有歧义。改文案时要拆开写，别让 AI 以为两者等价。

**`--ttl` 的单位是错的。** help 写「秒」，实际传给 `ttlMs`（毫秒）。
`--ttl 30` 等于 30 毫秒，几乎必然触发全库校验。这是上游 `cli.ts` 就有的 bug，
修的话要同时改 help 文案和 `num(opts.ttl) * 1000`，并注意默认值 `DEFAULT_TTL_MS = 3e4`
是毫秒、不要跟着乘。

**`blocksById` 存在，可以直接用。** `parseMarkdown` 返回的对象里有
`blocksById: Map<uuid, number[]>`（值是该文件内的块下标数组），
`--summary` 分支靠它定位目标块，不用线性 `findIndex`。

**`resolveRel` 的路径回退顺序**：绝对路径 → 原样匹配 → 加 `pages/` 前缀 →
`endsWith("/" + p)`。最后一条会**误命中**：传 `下院篇.md` 时可能匹配到
`pages/3级 下院篇.md`（因为 `endsWith`）。要精确就传 `pages/` 开头的完整相对路径。

**`loadPartial` 只加载「起始文件 + 引用可达的文件」，深度受 `--depth` 限制。**
超出深度的嵌套引用展开不出来，但**不会报错**，表现为展开内容里还留着 `((uuid))`。
这是设计取舍（省 IO），不是 bug；判断依据是 `--depth` 默认 3。

**`blockCheck` 走 `loadFull`，约 3 秒**（1161 篇全量解析）。别在循环里调它。

**改 `INDEX_VERSION` 会让所有人的缓存失效，下一次调用多花 2–3 秒。** 只在
`files` / `ids` / `refs` / `byFile` 的结构真的变了时才改，改注释不算。

---

## 九、验收清单（照抄执行）

```bash
R="/storage/emulated/0/扁舟听雨工作室/网文创作理论"
B="node /skills/block-ref/scripts/bri.js"

$B help                                   # 帮助文本与实际能力一致
$B stats --root "$R"                      # files 1161 / blocksWithId 1274 左右
$B blockFind --query "期待感" --root "$R"
$B blockFind --file "pages/傲娇.md" --outline --root "$R" | head -1   # 应报 78 条
$B blockFind --file "pages/傲娇.md" --headings --level 2 --root "$R" | head -1
$B blockRef --file "pages/傲娇.md" --start 2624 --end 2630 --root "$R" | head -2
                                        # 应报「共 7 行 / 5 处引用 / 展开 5 处」
$B blockNote "pages/傲娇.md" --summary --root "$R" | head -3
$B blockNote "pages/傲娇.md" --max 3000 --root "$R" | tail -2
$B blockRef 68010957-e4fe-4dbb-a8ec-cfb59db6e682 --root "$R" | head -1
$B blockBacklinks 68010957-e4fe-4dbb-a8ec-cfb59db6e682 --root "$R" | head -1
$B blockCheck "pages/傲娇.md" --root "$R" | head -3
$B blockNewId --root "$R" | head -1
```

**「7 行 / 5 处引用」是最关键的一条**：它同时验证了行范围对齐和引用行号换算。
如果变成「共 7 行 / 0 处引用」或「共 100+ 行」，说明对应逻辑坏了。

---

## 十、发版与同步

**没有发版流程。** 这个 skill 不分版本、不打标签，改动直接落盘生效。

**两处同步**（每次改完都要做，CRLF/LF 不能混）：

```bash
R="/storage/emulated/0/扁舟听雨工作室/网文创作理论"
# 运行时（LF）
cp /workspace/work/bri.js     /skills/block-ref/scripts/bri.js
cp /workspace/work/SKILL.md   /skills/block-ref/SKILL.md
# git 仓库（CRLF）
node -e '
const fs=require("fs");
const toCRLF=s=>s.replace(/\r\n/g,"\n").replace(/\n/g,"\r\n");
const p=process.argv[1];
fs.writeFileSync(p, toCRLF(fs.readFileSync(p,"utf8")));
' "$R/.webnovel-theory-skills-mobile/skills/block-ref/scripts/bri.js"
```

**提交由用户在电脑上做**（手机没有 git）。改完告诉用户「哪些文件变了、变了什么」，
不要假装已经提交。

**`SKILL.md` 的 frontmatter 有硬限制**（`SkillValidator.kt`）：

- `name` 必须等于目录名 `block-ref`，不能有前后空白、不能以 `.` 开头、≤ 64 字符
- `description` 非空，≤ 1024 字符（`SkillsTools.kt` 的 `MAX_SKILL_DESCRIPTION_LENGTH`）
- YAML 里 `description` 的值**不能含 `: `**（冒号+空格会被当成键值分隔），
  也不要含 Tab

改 frontmatter 后如果 skill 从列表里消失了，先查这三条。

---

## 十一、待办（已知未修）

按优先级：

1. **「双源」问题**（第零节）—— 最高优先级，因为它是隐性炸弹。**等 0.5.7 到了再做，见 0.1 的操作顺序。**
2. **目录行范围可能短于子树**：`noteOutline.ts` 的兜底是
   `if (endLine < block.startLine) endLine = block.endLine`，应改成
   `endLine < block.endLine`。本库 4 个条目受影响（0.03%），见缺陷报告第三节。
   **若 0.5.7 已修，本项自动关闭；若没修，回写时补上。**
3. **全三级标题折叠为空**：`buildNoteOutline` 在 `headings.length > 40` 且全部为 `###` 时
   返回空数组。本库暂无实例，但代码没保证。修法见缺陷报告第四节。
4. **`--ttl` 单位**（第八节）。
5. **`--level` 语义歧义**（第八节）。
6. **无回归测试**：按行读的引用换算、outline 的折叠边界，都只有手工验证。

修任何一条之前，先读 [0.5.6-缺陷核查报告](../../0.5.6-缺陷核查报告.md) 的对应章节，
那里有复现步骤和修复建议。

**0.5.7 到达后，逐条核对上表 2–5 是否已被上游修复**，把结果写回本文件，
别默认「用户说修了就等于全修了」——报告里有些条目我当时标的是「低」，
上游可能选择不修。
