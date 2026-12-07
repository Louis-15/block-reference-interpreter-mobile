---
name: block-ref
description: 读写 Tine / Logseq 笔记里的块引用。笔记中出现 ((uuid)) 或 {{embed ((uuid))}} 时用它展开真实内容；读长笔记要先看目录（blockFind --outline）再按行精读（blockRef --file --start/--end）；新建可被引用的块、补 id::、按标题找块、查反向链接、校验引用时也用它。触发词：块引用、((uuid))、embed、id::、反向链接、引用这个块、补 ID、笔记目录、大纲。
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
2. **读长笔记前先看目录**：`blockFind --outline --file "pages/X.md"`，拿到每节的行范围与引用数，再用 `blockRef --file X --start N --end M` 精读那一节。
3. 想扫「这篇引用了些什么、各自多大」，用 `blockNote --summary`。它不做展开，体积通常远低于输出上限。
4. 只有**确实需要全貌**（通读、校对、做整体摘要）时，才用 `blockNote`（完整展开）。
5. 想知道某条结论被谁引用，**用 `blockBacklinks`**。
6. 工具说「不存在」时，**如实告诉用户该引用无法解析**，不要编造内容。

> ⚠️ **为什么不要一上来就 `blockNote`**：整篇展开后体积平均是原文的 2.5 倍。
> 本库实测：`pages/傲娇.md` 整篇展开 **60456 字符**，默认预算 6 万，一次就顶到上限；
> 换成目录只要 **2758 字符**（22 倍差距），再按行读一节只要 2.6 KB。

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
| **按行读一节** | `bri blockRef --file "pages/X.md" --start 91 --end 119` |
| 整篇展开 | `bri blockNote <文件> [--max 30000]` |
| **引用规模摘要** | `bri blockNote "pages/X.md" --summary` |
| 查反向链接 | `bri blockBacklinks <uuid>` |
| 搜块 | `bri blockFind --query X [--limit N]` |
| **笔记目录** | `bri blockFind --file "pages/X.md" --outline [--outline-depth 3]` |
| 列标题清单 | `bri blockFind --file P --headings --level 2` |
| 校验引用 | `bri blockCheck <文件>` |
| 生成新 ID | `bri blockNewId [--count 3]` |

> **`--outline-depth` 与 `--level` 语义相反，不要混用**：
> - `--level N`（配 `--headings`）= **只要**第 N 级（精确匹配）
> - `--outline-depth N`（配 `--outline`）= **列到**第 N 级（上限匹配）
>
> 例：笔记里有 `#`/`##`/`###`，`--level 2` 只返回 `##`，而 `--outline-depth 2` 返回 `#` 和 `##`。
> 看目录用 `--outline-depth`，找 UUID 用 `--level`。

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
| **读懂一篇长笔记的某一节** | `blockFind --outline` → `blockRef --start/--end` |
| **扫「这篇引用了什么」** | `blockNote --summary` |
| 把 1~N 个已有块引用到另一篇笔记 | `blockFind` → 拿 UUID → 写入 → `blockCheck` |
| 只查某个块被谁引用 | `blockBacklinks` |
| 确实需要整篇全貌 | `blockNote` |
| 新建块并让它可被引用 | `blockNewId` → 写入 → `blockCheck` |

**不要做**：

- 不要用终端 `grep` 扫笔记找结构——`blockFind --outline` 一次就能列出目录。
- **不要给 `bri` 的输出加 `| tail`、`| head`、`| grep` 之类的管道截断。** 被截掉的部分不会报错，
  你会以为那些章节/引用根本不存在，然后基于残缺的目录下结论。要限制条数用 `--limit N`。
- 不要一上来就对长笔记跑 `blockNote`——先看目录。整篇展开平均膨胀 2.5 倍，很可能读不全。
- 不要 `blockRef` 逐个读同一篇笔记里的引用——要全貌就用 `blockNote`，要一节就用 `--start/--end`。
- 不要每次编辑后都跑 `blockCheck`——整篇写完跑一次就够。
- 不要为了「保险」重复读回文件比对内容。

## 读一篇笔记（顺序很重要）

### 第一步：看目录

```
bri blockFind --file "pages/傲娇.md" --outline --root <root>
```

输出格式是 `起始行–结束行  层级 标题  引用数`：

```
pages/傲娇.md：78 条，2660 行，共 34 处块引用。
格式：`起始行–结束行  # 层级 标题  引用数`。把行范围交给 blockRef --file --start/--end 即可精读那一节。

       5–53  # 11 行为模式概括
      19–34    ## 11.1 第一反应（娇）
  2615–2660  # 71 举例                    26 处引用
  2616–2619    ## 71.1 嘴硬否定型          3 处引用
  2624–2630    ## 71.3 毒舌讽刺型          5 处引用
```

要点：

- **行号是 1-based**，直接照抄目录里的数字，不要自己减 1。
- **父章节的引用数包含子章节**（上例「71 举例」的 26 处含 71.1~71.11）。
- 没有标题的笔记会自动退化为「块首行清单」，同样带行范围与引用数。
- **标题超过 40 个时会自动只列前几级**，并提示「只列到前几级」。要看更深的层级加 `--outline-depth 3`（或 4）。
  注意 `--outline-depth N` 的含义是「列到第 N 级」，不是「只看第 N 级」。
- 本库实测：目录中位数 **186 字符**，平均 **349 字符**，最大一篇 4383 字符。

### 第二步：精读那一节

```
bri blockRef --file "pages/傲娇.md" --start 2624 --end 2630 --root <root>
```

只返回那几行，范围内的块引用会就地展开：

```
pages/傲娇.md 第 2624–2630 行（共 7 行）
本范围内 5 处引用，展开 5 处。

	- ## 71.3 毒舌讽刺型
	...
```

注意：

- 范围会**自动对齐到完整块边界**，所以返回的行数可能比请求的多一点，头部会标「（已对齐到完整块边界）」。
- 如果头部出现「预算不足，N 处引用未展开」，说明这一节太大，**缩小行范围**重读，不要加大 `--max`。

### 什么时候才用整篇展开

只有确实需要全貌时：

```
bri blockNote "pages/傲娇.md" --root <root> --max 30000
```

如果输出末尾提示「预算不足，N 处引用未展开」，说明这篇笔记不适合整篇展开——改用目录 + 按行读。

## 扫「这篇引用了什么」

```
bri blockNote "pages/傲娇.md" --summary --root <root>
```

每处引用只给一行「行号 + UUID + 目标首行 + 子块数 + 字符数」，不做展开，**通常远低于输出上限**（约 100 字符/处）。若某篇引用多到触顶，结果会明确说明只显示了前多少条：

```
# pages/傲娇.md

2660 行原文，共 34 处块引用。

- 第 479 行 `68010957-...` → # 12 收到情感表达 (6 子块, 8554 字符)
- 第 847 行 `6780f128-...` → # 1 催眠 (2 子块, 402 字符)
```

本库实测：34 处引用只占 **4046 字符**。据此判断「哪个引用值得深入读」，再拿 UUID 去 `blockRef`。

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
2. 傲娇.md:35  ## 11.2 第二反应（傲）——掩盖第一反应  [no id]  ‹ 11 行为模式概括
```

要引用「某篇笔记的第 2 个二级标题」，先用这个命令定位，不要用终端扫文件。

### `--headings` 和 `--outline` 该用哪个

| | `--headings` | `--outline` |
|---|---|---|
| 输出内容 | 标题 + 行号 + UUID | 标题 + **行范围** + **引用数** |
| 用途 | **要引用某个标题块**（需要它的 UUID） | **要读某一节**（需要行范围） |
| 能否直接拿去精读 | ❌ 只有起始行号 | ✅ 有起止行号 |
| 默认条数 | 20 | 200 |

读笔记用 `--outline`；写引用、找 UUID 用 `--headings`。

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

## 三个新命令的最小示例

```
# 看目录（几百字符，看清整篇结构）
bri blockFind --file "pages/傲娇.md" --outline --root <root>

# 精读其中一节
bri blockRef --file "pages/傲娇.md" --start 2624 --end 2630 --root <root>

# 扫一遍「这篇引用了什么、各自多大」
bri blockNote "pages/傲娇.md" --summary --root <root>
```

更多格式细节（块内软换行 vs 子块、`id::` 位置、常见错误）见 [语法细则](references/grammar.md)。
