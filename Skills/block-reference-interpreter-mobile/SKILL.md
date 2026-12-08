---
name: block-reference-interpreter-mobile
version: "0.5.7"
description: 读写 Tine / Logseq 笔记里的块引用。笔记中出现 ((uuid)) 或 {{embed ((uuid))}} 时用它展开真实内容；读长笔记要先看目录（blockFind --outline）再按行精读（blockRef --file --start/--end）；新建可被引用的块、补 id::、按标题找块、查反向链接、校验引用时也用它。触发词：块引用、((uuid))、embed、id::、反向链接、引用这个块、补 ID、笔记目录、大纲。
compatibility: 需要工作区里有 Node.js 18+（`node -v` 能跑通）。没有的话先 `apt-get update && apt-get install -y --no-install-recommends nodejs`。
---

# 块引用解读

## 这个 skill 解决什么

Tine / Logseq 的 `((uuid))` 只是块 ID，本身不含任何语义。直接读 `.md` 文件只能看到一串 UUID，模型会因此漏掉被引用的上下文。

`bri.js` 在本地维护一份「UUID → 文件」「UUID → 引用位置」的索引，能把这些引用展开成真实内容。索引只存位置、不存内容，所以永远不会返回过期的正文。

## 索引范围：pages/ 与 journals/

**`--root` 传笔记库根目录**，不是 `pages/`。程序会自己在根目录下找 `pages/` 和 `journals/` 两个子目录，**只索引这两个目录里的 Markdown**。

- 两个目录都存在时，两个都扫；只存在其中一个时，只扫那个。
- 目录名大小写不敏感（`Pages`、`Journals` 也认）。
- 根目录下这两个目录都没有时，退回扫描整个根目录（递归，仍跳过下面的排除项），便于适配非标准布局。

不索引的东西：

- `assets/`（插图、音频）
- `logseq/`（Tine 的元数据、回收站、备份）
- `.github/`、`.verysync/`、各种隐藏目录

这样做的原因：`assets/` 里有几万张图和几十 MB 的二进制文件，`logseq/` 里是回收站，扫进去既慢又没意义。

`journals/` 里也有块，也可以被 `((uuid))` 引用，所以必须一起索引——日记块常被 pages 里的笔记引用。

## 硬性规则

1. 读到 `((uuid))` 或 `{{embed ((uuid))}}`，**必须先用 `blockRef` 展开**。不要猜，不要跳过，不要仅凭上下文脑补。
2. **读长笔记前先看目录**：`blockFind --outline --file "pages/X.md"`，拿到每节的行范围与引用数，再用 `blockRef --file X --start N --end M` 精读那一节。
3. 想扫「这篇引用了些什么、各自多大」，用 `blockNote --summary`。它不做展开，体积通常远低于输出上限。
4. 只有**确实需要全貌**（通读、校对、做整体摘要）时，才用 `blockNote`（完整展开）。
5. 想知道某条结论被谁引用，**用 `blockBacklinks`**。
6. 工具说「不存在」时，**如实告诉用户该引用无法解析**，不要编造内容。

> ⚠️ **为什么不要一上来就 `blockNote`**：整篇展开后体积平均是原文的 2.5 倍。
> 一篇两三百行、二十多处引用的笔记，整篇展开轻易就是几万字符，一次顶到输出上限；
> 换成目录通常只要一两千字符，再按行读一节只要两三 KB。
> 「展开 ≈ 原文 2.5 倍、目录 ≈ 展开的 1/15」这个比例是稳定的，绝对值随库规模变。

## 命令

完整路径是 `node /skills/block-reference-interpreter-mobile/scripts/bri.js`。下文用 `bri` 代指。

所有命令都要带 `--root <笔记库根目录>`。**具体路径不写死在本 skill 里**——不同笔记库路径不同。

## 怎么确定 `--root`

按这个顺序，**前一步拿到就不再往下走**：

1. **系统提示词给了路径** → 直接用，不要自己去找。
2. **环境变量 `BRI_ROOT` 已设置** → 用 `$BRI_ROOT`。
3. **都没有 → 探测**（见下）。

### 探测方法

Tine / Logseq 笔记库的特征是根目录下有 `pages/` 和/或 `journals/`，通常还有 `logseq/`。

**用 `find` 递归找，不要只看下一层**——笔记库可能挂得比较深（例如 `/storage/emulated/0/笔记同步/知识库`，是两层）：

```bash
# 最可靠：挂载表里的 bind mount，就是用户主动挂进来的目录
awk '{print $5}' /proc/self/mountinfo | grep -E '^/storage/emulated/0/.+'

# 递归找带 pages/ 或 journals/ 的目录，反推出库根
find /workspace /storage/emulated/0 -maxdepth 4 -type d \
     \( -name pages -o -name journals \) 2>/dev/null \
  | while read -r d; do dirname "$d"; done | sort -u
```

### 探测到多个候选时

**不要自己挑一个。** 列出候选（带上各自的 `pages/` 篇数），问用户要哪一个。

### 探测到 0 个候选时

**停下来问用户**，不要拿 `--root` 的默认值（当前工作目录）硬跑。

### 拿到候选后必须验证

```bash
bri stats --root "<候选路径>"
```

看 `files` 是否大于 0，且与预期量级相符。**如果 `files` 只有个位数、`blocksWithId` 接近 0，说明这不是笔记库**——多半是扫到了代码目录。`--root` 缺省是当前工作目录，那里通常有 `README.md` 之类，会返回一个非零但毫无意义的结果，**这种失败是静默的，不会报错**。

> **实测过的坑**：工作区根目录 `/workspace` 里放着一个 skill 仓库时，`bri stats --root /workspace` 会返回 `files: 7, blocksWithId: 1, duplicateIds: 1`——不报错，看起来像成功了，但那 7 个文件全是 `AGENTS.md`、`SKILL.md` 之类的文档。**判据是 `blocksWithId`：真笔记库通常有几十到几百个带 `id::` 的块，代码目录几乎为 0。**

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

文件参数可以写 `示例笔记.md`、`pages/示例笔记.md` 或绝对路径，程序都能解析。

## 索引怎么工作

- 索引默认存在 `~/.cache/bri/index.json`，大小随库规模增长（几百篇的库约几十 KB）。
- **30 秒内**重复调用直接命中缓存，只花 Node 启动的时间（约 0.1～0.3 秒）。
- **超过 30 秒**会自动 stat 全库，只重新解析变更过的文件。
- 索引丢了、坏了、版本不对，都会自动全量重建。全量重建耗时与库规模成正比，几百篇的库不到 1 秒，上千篇要几秒。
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
bri blockFind --file "pages/示例笔记.md" --outline --root <root>
```

输出格式是 `起始行–结束行  层级 标题  引用数`：

```
pages/示例笔记.md：12 条，180 行，共 6 处块引用。
格式：`起始行–结束行  # 层级 标题  引用数`。把行范围交给 blockRef --file --start/--end 即可精读那一节。

       1–24  # 1 概述  2 处引用
       4–11    ## 1.1 背景
      12–18    ## 1.2 目标
      25–60  # 2 方法  4 处引用
      30–41    ## 2.1 步骤  3 处引用
```

（以上为示意数据，真实输出以你的笔记库为准。）

要点：

- **行号是 1-based**，直接照抄目录里的数字，不要自己减 1。
- **父章节的引用数包含子章节**（上例「1 概述」的 2 处含 1.1、1.2 的引用）。
- 没有标题的笔记会自动退化为「块首行清单」，同样带行范围与引用数。
- **标题超过 40 个时会自动只列前几级**，并提示「只列到前几级」。要看更深的层级加 `--outline-depth 3`（或 4）。
  注意 `--outline-depth N` 的含义是「列到第 N 级」，不是「只看第 N 级」。
- 目录输出通常几百到几千字符。标题特别多的笔记会明显变大，此时会自动只列前几级。

### 第二步：精读那一节

```
bri blockRef --file "pages/示例笔记.md" --start 30 --end 41 --root <root>
```

只返回那几行，范围内的块引用会就地展开：

```
pages/示例笔记.md 第 30–41 行（共 12 行）
本范围内 3 处引用，展开 3 处。

	- ## 2.1 步骤
	...
```

注意：

- 范围会**自动对齐到完整块边界**，所以返回的行数可能比请求的多一点，头部会标「（已对齐到完整块边界）」。
- 如果头部出现「预算不足，N 处引用未展开」，说明这一节太大，**缩小行范围**重读，不要加大 `--max`。

### 什么时候才用整篇展开

只有确实需要全貌时：

```
bri blockNote "pages/示例笔记.md" --root <root> --max 30000
```

如果输出末尾提示「预算不足，N 处引用未展开」，说明这篇笔记不适合整篇展开——改用目录 + 按行读。

## 扫「这篇引用了什么」

```
bri blockNote "pages/示例笔记.md" --summary --root <root>
```

每处引用只给一行「行号 + UUID + 目标首行 + 子块数 + 字符数」，不做展开，**通常远低于输出上限**（约 100 字符/处）。若某篇引用多到触顶，结果会明确说明只显示了前多少条：

```
# pages/示例笔记.md

180 行原文，共 6 处块引用。

- 第 13 行 `0a1b2c3d-0000-4000-8000-000000000001` → ## 1.2 目标 (0 子块, 52 字符)
- 第 37 行 `0a1b2c3d-0000-4000-8000-000000000002` → ## 2.1 步骤 (3 子块, 310 字符)
```

（UUID 为示意，真实值由你的笔记库决定。）

每处约 100 字符。据此判断「哪个引用值得深入读」，再拿 UUID 去 `blockRef`。

## 查一个块被谁引用

```
bri blockBacklinks 0a1b2c3d-0000-4000-8000-000000000001 --root <root>
```

输出按文件分组，每条带行号和该行原文。回答「谁引用了它」时要把文件名和上下文带上，不要只报一个数字。

## 列一篇笔记的大纲

```
bri blockFind --file "pages/示例笔记.md" --headings --level 2 --root <root>
```

返回按文件顺序编号的单行清单，带行号、标题、UUID 或 `no id` 标记：

```
1. 示例笔记.md:4   ## 1.1 背景  [no id]  ‹ 1 概述
2. 示例笔记.md:12  ## 1.2 目标  [no id]  ‹ 1 概述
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
bri blockCheck "pages/示例笔记.md" --root <root>
```

- 有 **errors**（悬空引用、重复 UUID、`id::` 在正文后、畸形 `((...))`）→ 先修，再继续。
- 有 **warnings**（v8 运行时 ID、零缩进、代码围栏后的 `id::`、引用前缺空格）→ 在回复里告诉用户，不要静默忽略。
- 不要把 `((uuid))` 放进代码围栏或行内代码，否则会被当成示例而不是引用。

`blockCheck` 需要全量加载整个库，比单篇命令慢得多（几百篇的库约 0.5 秒，上千篇要几秒），整篇写完跑一次即可。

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
bri blockFind --file "pages/示例笔记.md" --outline --root <root>

# 精读其中一节
bri blockRef --file "pages/示例笔记.md" --start 30 --end 41 --root <root>

# 扫一遍「这篇引用了什么、各自多大」
bri blockNote "pages/示例笔记.md" --summary --root <root>
```

更多格式细节（块内软换行 vs 子块、`id::` 位置、常见错误）见 [语法细则](references/grammar.md)。
