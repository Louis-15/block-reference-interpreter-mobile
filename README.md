# block-reference-interpreter-mobile

手机端块引用解读工具。把 Tine / Logseq 笔记里的 `((uuid))` 块引用展开成真实内容，供 RikkaHub 里的 AI 读笔记。

这是 [block-reference-interpreter](https://github.com/Louis-15/block-reference-interpreter)（VS Code 插件）的手机端版本，基线 **v0.5.7**。

## 目录结构

```
.
├── AGENTS.md                                开发文档（改代码前必读）
├── rikkahub-system-prompt.md                RikkaHub 通用系统提示词（不含具体笔记库）
├── 网文理论大师-system-prompt.md            网文理论助手系统提示词（含具体笔记库配置）
└── Skills/
    └── block-reference-interpreter-mobile/ 纯 skill 目录，只放运行时需要的东西
        ├── SKILL.md                        技能说明与命令参考
        ├── references/grammar.md           Tine / Logseq 块语法细则
        └── scripts/bri.js                  CLI 实现（单文件 CommonJS）
```

`Skills/block-reference-interpreter-mobile/` 会被整体复制到 RikkaHub 的 `/skills/` 下加载，所以里面**不能放开发文档、测试脚本或临时文件**。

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

`bri.js` 由上游 v0.5.7 的 `bri-src/` 用 esbuild 构建，本地加了 journals 目录支持和 `assets` 排除。**源码 `bri-src/` 目前不在本仓库**，重新构建前请先看 `AGENTS.md` 第 0.0 节。

## 版本

`SKILL.md` 的 frontmatter 里有 `version` 字段，与上游 VS Code 插件版本号保持一致。
