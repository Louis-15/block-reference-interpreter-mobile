---
name: block-ref
description: 读写 Tine / Logseq 笔记里的块引用。笔记中出现 ((uuid)) 或 {{embed ((uuid))}} 时用它展开真实内容；新建可被引用的块、补 id::、按标题找块、查反向链接、校验引用时也用它。触发词：块引用、((uuid))、embed、id::、反向链接、引用这个块、补 ID。
compatibility: 需要工作区里有 Node.js 18+（`node -v` 能跑通）。没有的话先 `apt-get update && apt-get install -y --no-install-recommends nodejs`。
---

# 块引用解读

## 这个 skill 解决什么

Tine / Logseq 的 `((uuid))` 只是块 ID，本身不含任何语义。直接读 `.md` 文件只能看到一串 UUID，模型会因此漏掉被引用的上下文。

`bri.js` 在本地维护一份「UUID → 文件」「UUID → 引用位置」的索引，能把这些引用展开成真实内容。索引只存位置、不存内容，所以永远不会返回过期的正文。

## 索引范围：只有 pages/

**`--root` 传笔记库根目录**，不是 `pages/`。程序会自己找 `pages/` 子目录，**只索引其中的 Markdown**。

不索引的东西：

- `assets/`（插图、音频）
- `logseq/`（Tine 的元数据、回收站、备份）
- `journals/`、`.github/`、`.verysync/`、各种隐藏目录

这样做的原因：`assets/` 里有几万张图和几十 MB 的二进制文件，`logseq/` 里是回收站，扫进去既慢又没意义。

## 硬性规则

1. 读到 `((uuid))` 或 `{{embed ((uuid))}}`，**必须先用 `blockRef` 展开**。不要猜，不要跳过，不要仅凭上下文脑补。
2. 要理解一整篇笔记，**用 `blockNote`**，不要用普通文件读取——普通读取只能看到 UUID。
3. 想知道某条结论被谁引用，**用 `blockBacklinks`**。
4. 工具说「不存在」时，**如实告诉用户该引用无法解析**，不要编造内容。

## 命令

完整路径是 `node /skills/block-ref/scripts/bri.js`。下文用 `bri` 代指。

所有命令都要带 `--root <笔记库根目录>`，例如：

```
--root "/storage/emulated/0/扁舟听雨工作室/网文创作理论"
```

| 目的 | 命令 |
|---|---|
| 建 / 更新索引 | `bri index --root <root>` |
| 看索引状态 | `bri stats --root <root>` |
| 按 UUID 读块 | `bri blockRef <uuid...> [--compact] [--depth 2]` |
| 整篇展开 | `bri blockNote <文件> [--max 30000]` |
| 查反向链接 | `bri blockBacklinks <uuid>` |
| 搜块 / 列大纲 | `bri blockFind --query X [--file P --headings --level 2]` |
| 校验引用 | `bri blockCheck <文件>` |
| 生成新 ID | `bri blockNewId [--count 3]` |

文件参数可以写 `傲娇.md`、`pages/傲娇.md` 或绝对路径，程序都能解析。

## 索引怎么工作

- 索引默认存在 `~/.cache/bri/index.json`，约 390KB。
- **30 秒内**重复调用直接命中缓存，只花 Node 启动的时间（约 250ms）。
- **超过 30 秒**会自动 stat 全库，只重新解析变更过的文件（约 300ms）。
- 索引丢了、坏了、版本不对，都会自动全量重建（约 1.6 秒）。
- 用户说「我刚改过笔记」，或者怀疑索引落后，加 `--fresh` 强制校验。

不需要每次调用前手动跑 `index`，它会自己维护。

## 标准调用链

| 任务 | 调用链 |
|---|---|
| 把 1~N 个已有块引用到另一篇笔记 | `blockFind` → 拿 UUID → 写入 → `blockCheck` |
| 只查某个块被谁引用 | `blockBacklinks` |
| 读笔记并展开引用 | `blockNote` |
| 新建块并让它可被引用 | `blockNewId` → 写入 → `blockCheck` |

**不要做**：

- 不要用终端 `grep` 扫笔记找结构——`blockFind --headings` 一次就能列出大纲。
- 不要 `blockRef` 逐个读同一篇笔记里的引用——`blockNote` 一次展开整篇。
- 不要每次编辑后都跑 `blockCheck`——整篇写完跑一次就够。
- 不要为了「保险」重复读回文件比对内容。

## 读一篇笔记

```
bri blockNote "pages/傲娇.md" --root <root> --max 30000
```

如果输出末尾提示「预算不足，N 处引用未展开」，用 `blockRef` 逐个读那些 UUID，或者加大 `--max`。

## 查一个块被谁引用

```
bri blockBacklinks 318f2b8d-9d79-4c56-a5cb-0845ea5c7939 --root <root>
```

输出按文件分组，每条带行号和该行原文。回答「谁引用了它」时要把文件名和上下文带上，不要只报一个数字。

## 列一篇笔记的大纲

```
bri blockFind --file "pages/傲娇.md" --headings --level 2 --root <root>
```

返回按文件顺序编号的单行清单，带行号、标题、UUID 或 `no id` 标记：

```
1. 傲娇.md:19  ## 11.1 第一反应（娇）  [no id]  ‹ 11 行为模式概括
2. 傲娇.md:35  ## 11.2 第二反应（傲）  [no id]  ‹ 11 行为模式概括
```

要引用「某篇笔记的第 2 个二级标题」，先用这个命令定位，不要用终端扫文件。

## 新建一个之后会被引用的块

```
bri blockNewId --root <root>
```

输出三行：UUID、`id::` 行、引用文本。**不要自己编造 UUID。**

`id::` 行必须紧接块首行，比块的项目符号多两个空格缩进；Tab 保持 Tab：

```markdown
- 新块标题
  id:: <生成的 UUID>
  正文
```

`id::` 必须在正文和子块之前，写在后面 Logseq 不会识别。只给真正需要被引用的块加，不要批量加。

## 写完必须校验

```
bri blockCheck "pages/某笔记.md" --root <root>
```

- 有 **errors**（悬空引用、重复 UUID、`id::` 在正文后、畸形 `((...))`）→ 先修，再继续。
- 有 **warnings**（v8 运行时 ID、零缩进、代码围栏后的 `id::`、引用前缺空格）→ 在回复里告诉用户，不要静默忽略。
- 不要把 `((uuid))` 放进代码围栏或行内代码，否则会被当成示例而不是引用。

`blockCheck` 需要全量加载，比较慢（约 3 秒），整篇写完跑一次即可。

## 引用语法

- 行内引用：`((uuid))`
- 嵌入引用：`{{embed ((uuid))}}`
- **`((` 和 `{{embed` 前面必须是行首或空白字符**。紧贴文字、中文标点、括号的，Tine 里根本不显示成引用。

```markdown
- 参考 ((uuid))                    ✅ 前面是空格
- 参考： ((uuid))                   ✅ 中文标点后再加一个半角空格
- 参考：((uuid))                    ❌ 紧贴全角冒号，Tine 不认
- ((uuid))                         ✅ 行首
```

更多格式细节（块内软换行 vs 子块、`id::` 位置、常见错误）见 [语法细则](references/grammar.md)。
