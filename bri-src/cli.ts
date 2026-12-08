#!/usr/bin/env node
/**
 * bri — block reference interpreter CLI
 *
 * 索引只存「位置」，不存「内容」：索引过期最坏多扫一次文件，
 * 不会把旧内容当成新内容返回。
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { GraphIndex } from './src/core/graphIndex';
import { resolveBlocks, resolveBlock } from './src/core/resolve';
import { buildExpandedNoteWithBudget } from './src/core/expandNote';
import { searchBlocks } from './src/core/blockSearch';
import { auditReferences } from './src/core/refAudit';
import { formatBlockRef, formatIdPropertyLine, generateBlockUuid } from './src/core/blockIdentity';
import { parseMarkdown } from './src/core/blockParser';
import { sliceLines } from './src/core/lineSlice';
import {
	buildNoteOutline,
	outlineWasCollapsed,
	renderOutline,
} from './src/core/noteOutline';
import { getBlockTitle, measureSubtree } from './src/core/render';
import {
	indexSizeKB,
	readIndex,
	refreshIndex,
	walkMarkdown,
	NOTE_DIR_NAMES,
	writeIndex,
	type IndexFile,
} from './index-store';

// ─────────────────────────── 参数 ───────────────────────────

interface Args {
	cmd: string;
	positional: string[];
	opts: Record<string, string | boolean>;
}

function parseArgs(argv: string[]): Args {
	const [cmd = 'help', ...rest] = argv;
	const positional: string[] = [];
	const opts: Record<string, string | boolean> = {};
	for (let i = 0; i < rest.length; i++) {
		const a = rest[i]!;
		if (!a.startsWith('--')) {
			positional.push(a);
			continue;
		}
		const key = a.slice(2);
		const next = rest[i + 1];
		if (next !== undefined && !next.startsWith('--')) {
			opts[key] = next;
			i++;
		} else {
			opts[key] = true;
		}
	}
	return { cmd, positional, opts };
}

const str = (v: string | boolean | undefined): string | undefined => (typeof v === 'string' ? v : undefined);

function num(v: string | boolean | undefined): number | undefined {
	const s = str(v);
	if (s === undefined) return undefined;
	const n = Number(s);
	return Number.isFinite(n) ? n : undefined;
}

// ─────────────────────────── 索引 ───────────────────────────

const DEFAULT_TTL_MS = 30_000;

function cachePathOf(opts: Record<string, string | boolean>): string {
	return path.resolve(str(opts.cache) ?? path.join(os.homedir(), '.cache', 'bri', 'index.json'));
}

function loadIndex(
	root: string,
	cachePath: string,
	opts: Record<string, string | boolean>,
): { index: IndexFile; note: string } {
	const prev = readIndex(cachePath);
	// --ttl 的单位是【秒】（help 与 README 都这么写），内部 ttlMs 是毫秒。
	// 不乘 1000 的话 `--ttl 30` 等于 30 毫秒，几乎必然触发全库校验。
	// 注意 DEFAULT_TTL_MS 本身已是毫秒，不要跟着乘。
	const ttlSeconds = num(opts.ttl);
	const result = refreshIndex(root, prev, {
		ttlMs: ttlSeconds !== undefined ? ttlSeconds * 1000 : DEFAULT_TTL_MS,
		force: !!opts.fresh || !!opts.rebuild,
	});
	if (!prev || result.changed > 0 || result.rebuilt) {
		writeIndex(cachePath, result.index);
	}
	const note = result.rebuilt
		? `索引已重建：${result.checked} 个文件，${result.elapsedMs}ms`
		: result.changed > 0
			? `索引已更新：${result.changed} 个文件变更，${result.elapsedMs}ms`
			: result.checked === 0
				? '索引命中缓存'
				: `索引已校验：${result.checked} 个文件无变更，${result.elapsedMs}ms`;
	return { index: result.index, note };
}

/** 只加载需要的文件：目标文件 + 引用链上的文件（按 maxDepth 截断）。 */
function loadPartial(root: string, index: IndexFile, startRels: string[], maxDepth: number): GraphIndex {
	const graph = new GraphIndex({ tabSize: 4 });
	const loaded = new Set<string>();
	let frontier = [...new Set(startRels)].filter((r) => r.length > 0);

	for (let depth = 0; depth <= maxDepth && frontier.length > 0; depth++) {
		const next: string[] = [];
		for (const rel of frontier) {
			if (loaded.has(rel)) continue;
			loaded.add(rel);
			let content: string;
			try {
				content = fs.readFileSync(path.join(root, rel), 'utf8');
			} catch {
				continue;
			}
			graph.updateFile(rel, content);
			if (depth === maxDepth) continue;
			const parsed = graph.getParsedFile(rel);
			if (!parsed) continue;
			for (const hit of parsed.references) {
				for (const target of index.ids[hit.uuid] ?? []) {
					if (!loaded.has(target)) next.push(target);
				}
			}
		}
		frontier = next;
	}

	return graph;
}

/** 全量加载。只在 blockFind 全库搜索和 blockCheck 时用。 */
async function loadFull(root: string): Promise<GraphIndex> {
	const entries = walkMarkdown(root);
	const graph = new GraphIndex({ tabSize: 4 });
	const contents = new Map<string, string>();
	for (const e of entries) {
		try {
			contents.set(e.rel, fs.readFileSync(e.abs, 'utf8'));
		} catch {
			/* 跳过读失败的文件 */
		}
	}
	await graph.rebuild(
		entries.map((e) => e.rel),
		(rel) => Promise.resolve(contents.get(rel) ?? ''),
	);
	return graph;
}

function resolveRel(index: IndexFile, input: string): string {
	let p = input.replace(/\\/g, '/').replace(/^\.\//, '');
	if (path.isAbsolute(p)) {
		const rel = path.relative(index.root, p).replace(/\\/g, '/');
		if (!rel.startsWith('..')) return rel;
	}
	if (index.files[p]) return p;
	for (const dir of NOTE_DIR_NAMES) {
		const candidate = `${dir}/${p}`;
		if (index.files[candidate]) return candidate;
	}
	const hit = Object.keys(index.files).find((f) => f === p || f.endsWith(`/${p}`));
	return hit ?? p;
}

// ─────────────────────────── 命令 ───────────────────────────

function printHelp(): void {
	console.log(`bri — 块引用解读工具（Tine / Logseq）

用法:
  bri <命令> [参数] --root <笔记库根目录> [--cache <索引文件>] [--fresh]

命令:
  index                       重建索引
  stats                       索引与笔记库统计
  blockRef <uuid...>          按 UUID 读块及全部子块（--compact --depth N）
  blockRef --file X --start N --end M
                              按行读一节（范围内引用就地展开，--end 省略则读到末尾）
  blockNote <文件>            整篇展开块引用（--max N）
  blockNote <文件> --summary  引用规模摘要（不展开，通常远低于输出上限）
  blockBacklinks <uuid>       查谁引用了这个块
  blockFind --query X         搜块（--file P --limit N）
  blockFind --file X --outline
                              笔记目录（行范围 + 引用数，--outline-depth N）
  blockFind --file X --headings --level N
                              标题清单（只要第 N 级）
  blockCheck <文件>           审计 id:: 与引用
  blockNewId [--count N]      生成新的块 ID 与引用文本

层级参数（语义相反，不要混用）:
  --level N           配 --headings：**只要**第 N 级（精确匹配）
  --outline-depth N   配 --outline：**列到**第 N 级（上限匹配）

通用参数:
  --root <目录>   笔记库根目录（默认当前目录，或环境变量 BRI_ROOT）
  --cache <文件>  索引文件位置（默认 ~/.cache/bri/index.json）
  --ttl <秒>      索引缓存有效期，默认 30 秒
  --fresh         强制校验索引（跳过 TTL）
`);
}

async function main(): Promise<void> {
	const { cmd, positional, opts } = parseArgs(process.argv.slice(2));

	if (cmd === 'help' || cmd === '--help' || cmd === '-h') {
		printHelp();
		return;
	}

	const root = path.resolve(str(opts.root) ?? process.env.BRI_ROOT ?? process.cwd());
	const cachePath = cachePathOf(opts);

	switch (cmd) {
		case 'index': {
			const { index, note } = loadIndex(root, cachePath, { ...opts, rebuild: true, fresh: true });
			console.log(
				JSON.stringify(
					{
						note,
						root,
						cache: cachePath,
						files: Object.keys(index.files).length,
						ids: Object.keys(index.ids).length,
						refs: Object.keys(index.refs).length,
						indexKB: indexSizeKB(index),
						builtAt: new Date(index.builtAt).toISOString(),
					},
					null,
					2,
				),
			);
			return;
		}

		case 'stats': {
			const { index, note } = loadIndex(root, cachePath, opts);
			console.log(
				JSON.stringify(
					{
						note,
						root,
						files: Object.keys(index.files).length,
						blocksWithId: Object.keys(index.ids).length,
						referencedTargets: Object.keys(index.refs).length,
						referenceCount: Object.values(index.refs).reduce((n, list) => n + list.length, 0),
						duplicateIds: Object.values(index.ids).filter((list) => list.length > 1).length,
						danglingRefs: Object.keys(index.refs).filter((u) => !(u in index.ids)).length,
						indexKB: indexSizeKB(index),
						builtAt: new Date(index.builtAt).toISOString(),
					},
					null,
					2,
				),
			);
			return;
		}

		case 'blockRef': {
			let { index, note } = loadIndex(root, cachePath, opts);
			const maxDepth = num(opts.depth) ?? 3;

			// 按行读：与按 UUID 读是两条并列路径，先分流。
			// 必须在 uuids 校验之前，否则会被「需要一个 UUID」挡掉。
			if (str(opts.file) && opts.start !== undefined) {
				const lineRel = resolveRel(index, str(opts.file));
				if (!index.files[lineRel]) throw new Error(`未找到文件: ${lineRel}`);

				const lineContent = fs.readFileSync(path.join(root, lineRel), 'utf8');
				const lineParsed = parseMarkdown(lineRel, lineContent, { tabSize: 4 });

				// CLI 参数按 1-based 收，内部统一 0-based。
				const startLine = Math.max(0, (num(opts.start) ?? 1) - 1);

				// 越界必须在切之前拦下：只给 --start 时 endLine 会被填成末行，
				// 若不拦，一个明显错误的行号会被静默夹到最后一行。
				if (startLine >= lineParsed.lines.length) {
					throw new Error(
						`起始行 ${startLine + 1} 超出该笔记（共 ${lineParsed.lines.length} 行）`,
					);
				}

				const endValue = num(opts.end);
				const endLine =
					endValue !== undefined
						? Math.max(0, endValue - 1)
						: Math.max(0, lineParsed.lines.length - 1);

				const slice = sliceLines(lineParsed, startLine, endLine);
				if (slice.lines.length === 0) {
					throw new Error(`请求的行范围超出该笔记（共 ${lineParsed.lines.length} 行）`);
				}

				// slice.references 的行号已是【切片相对坐标】，可直接喂给展开器。
				// 不要再做 hit.line - slice.startLine，那会减两次。
				const lineStart = [lineRel];
				for (const hit of slice.references) {
					for (const target of index.ids[hit.uuid] ?? []) lineStart.push(target);
				}
				const lineGraph = loadPartial(root, index, lineStart, maxDepth);
				const lineBudget = num(opts.max) ?? 20000;

				const lineResult = buildExpandedNoteWithBudget(
					{ lines: slice.lines, references: slice.references },
					{
						includeHeader: false,
						maxChars: lineBudget,
						resolve: (uuid) =>
							resolveBlock(lineGraph, uuid, {
								includeChildren: true,
								maxDepth,
								maxChars: Math.min(lineBudget, 8000),
							}).text,
					},
				);

				// 展示行号用 absoluteReferences（原文件坐标）
				const header = [
					`${lineRel} 第 ${slice.startLine + 1}–${slice.endLine + 1} 行（共 ${slice.lines.length} 行）`,
					slice.expanded ? '（已对齐到完整块边界）' : '',
					`本范围内 ${slice.absoluteReferences.length} 处引用，展开 ${lineResult.expandedCount} 处。`,
				]
					.filter(Boolean)
					.join('\n');

				if (opts.verbose) console.error(`[${note}]`);
				console.log(
					`${header}\n\n── 第 ${slice.startLine + 1}–${slice.endLine + 1} 行原文 ──\n${lineResult.text}`,
				);

				if (lineResult.skipped.length > 0) {
					console.error(
						`\n[预算不足，${lineResult.skipped.length} 处引用未展开。缩小行范围，或用 blockRef 按 UUID 单独读。]`,
					);
				}
				return;
			}

			const uuids = positional.map((s) => s.replace(/^\(\(|\)\)$/g, '').trim().toLowerCase());
			if (uuids.length === 0) {
				if (str(opts.file)) {
					throw new Error(
						'按行读需要 --start：例如 blockRef --file "pages/示例笔记.md" --start 100 --end 120',
					);
				}
				throw new Error('需要至少一个 UUID，或用 --file + --start 按行读');
			}

			let rels: string[] = [];
			const missing: string[] = [];
			for (const u of uuids) {
				const list = index.ids[u];
				if (list && list.length > 0) rels.push(...list);
				else missing.push(u);
			}

			// 索引里没有，可能是刚新增的块：强制校验一次再查
			if (missing.length > 0 && !opts.fresh) {
				({ index, note } = loadIndex(root, cachePath, { ...opts, fresh: true }));
				rels = [];
				missing.length = 0;
				for (const u of uuids) {
					const list = index.ids[u];
					if (list && list.length > 0) rels.push(...list);
					else missing.push(u);
				}
			}

			const graph = loadPartial(root, index, rels, maxDepth);
			const results = resolveBlocks(graph, uuids, {
				includeChildren: !opts.compact,
				compact: !!opts.compact,
				maxDepth,
				maxChars: num(opts.max) ?? 60000,
			});

			if (opts.verbose) console.error(`[${note}]`);

			const sections: string[] = [];
			for (const r of results) {
				sections.push(r.text);
			}
			if (missing.length > 0) {
				sections.push(
					`以下 UUID 在笔记库中不存在（可能是过期引用）：\n${missing.map((u) => `- ${u}`).join('\n')}`,
				);
			}
			console.log(sections.join('\n\n'));
			return;
		}

		case 'blockNote': {
			const { index, note } = loadIndex(root, cachePath, opts);
			const rel = resolveRel(index, positional[0] ?? '');
			if (!index.files[rel]) throw new Error(`未找到文件: ${rel}`);

			const content = fs.readFileSync(path.join(root, rel), 'utf8');
			const parsed = parseMarkdown(rel, content, { tabSize: 4 });

			const start = [rel];
			for (const hit of parsed.references) {
				for (const target of index.ids[hit.uuid] ?? []) start.push(target);
			}
			const maxDepth = num(opts.depth) ?? 3;
			const graph = loadPartial(root, index, start, maxDepth);

			// summary 模式：只给「目标首行 + 子块数 + 字符数」，不做展开。
			// 因为不展开，所以体积通常远低于输出上限；真触顶时必须明说，
			// 否则 AI 会以为拿到了全部条目。
			if (opts.summary) {
				const parts: string[] = [
					`# ${rel}`,
					`${parsed.lines.length} 行原文，共 ${parsed.references.length} 处块引用。`,
				];

				if (parsed.references.length === 0) {
					parts.push('这篇笔记没有块引用。');
					console.log(parts.join('\n\n'));
					return;
				}

				parts.push(
					'每处引用只给目标块首行与规模。要读全文用 blockRef 传 UUID，或按行读用 --start/--end。',
				);

				const items: string[] = [];
				for (const hit of parsed.references) {
					const targets = index.ids[hit.uuid] ?? [];
					if (targets.length === 0) {
						items.push(`- 第 ${hit.line + 1} 行 \`${hit.uuid}\` → ⚠ 目标块不存在`);
						continue;
					}
					const targetRel = targets[0]!;
					const targetParsed = graph.getParsedFile(targetRel);
					if (!targetParsed) {
						items.push(`- 第 ${hit.line + 1} 行 \`${hit.uuid}\` → （块数据缺失）`);
						continue;
					}
					const blockIndex = (targetParsed.blocksById.get(hit.uuid) ?? [])[0];
					if (blockIndex === undefined) {
						items.push(`- 第 ${hit.line + 1} 行 \`${hit.uuid}\` → ⚠ 目标块不存在`);
						continue;
					}
					const block = targetParsed.blocks[blockIndex];
					const title = block ? getBlockTitle(block.ownLines[0] ?? '') : '';
					const size = block ? measureSubtree(targetParsed, blockIndex) : { lines: 0, chars: 0 };
					const childCount = block ? block.children.length : 0;
					const dup = targets.length > 1 ? `（另有 ${targets.length - 1} 处重复定义）` : '';
					items.push(
						`- 第 ${hit.line + 1} 行 \`${hit.uuid}\` → ${title} (${childCount} 子块, ${size.chars} 字符)${dup}`,
					);
				}

				parts.push(items.join('\n'));
				const body = parts.join('\n\n');

				// 与 VS Code 版对齐：maxOutputChars(20000) + tailReserveMargin(600)
				const cap = 20600;
				if (body.length > cap) {
					const kept = body.slice(0, cap);
					const lastBreak = kept.lastIndexOf('\n');
					const clipped = lastBreak > 0 ? kept.slice(0, lastBreak) : kept;
					const shown = clipped.split('\n').filter((l) => l.startsWith('- 第 ')).length;
					console.log(
						clipped +
							`\n\n⚠ 共 ${parsed.references.length} 处引用，只显示了 ${shown} 处（输出上限）。` +
							`要看完整清单，按行分段读这篇笔记，或用 blockRef 逐个读。`,
					);
					return;
				}

				if (opts.verbose) console.error(`[${note}]`);
				console.log(body);
				return;
			}

			const budget = num(opts.max) ?? 60000;
			const result = buildExpandedNoteWithBudget(
				{ lines: parsed.lines, references: parsed.references },
				{
					includeHeader: true,
					fileName: rel,
					maxChars: budget,
					resolve: (uuid) =>
						resolveBlock(graph, uuid, {
							includeChildren: true,
							maxDepth,
							maxChars: Math.min(budget, 8000),
						}).text,
				},
			);

			if (opts.verbose) console.error(`[${note}]`);
			console.log(result.text);
			if (result.skipped.length > 0) {
				console.error(
					`\n[预算不足，${result.skipped.length} 处引用未展开，行号：${result.skipped
						.map((s) => s.line + 1)
						.join(', ')}]`,
				);
			}
			return;
		}

		case 'blockBacklinks': {
			const { index, note } = loadIndex(root, cachePath, opts);
			const uuid = (positional[0] ?? '').replace(/^\(\(|\)\)$/g, '').trim().toLowerCase();
			const refs = index.refs[uuid] ?? [];
			if (opts.verbose) console.error(`[${note}]`);

			if (refs.length === 0) {
				console.log(`没有找到引用 ${uuid} 的地方。`);
				return;
			}

			const byFile = new Map<string, number[]>();
			for (const [rel, line] of refs) {
				const list = byFile.get(rel) ?? [];
				list.push(line);
				byFile.set(rel, list);
			}

			const out: string[] = [`${uuid} 被 ${refs.length} 处引用：`, ''];
			for (const [rel, lines] of byFile) {
				out.push(`## ${rel}（${lines.length} 处）`);
				let fileLines: string[] = [];
				try {
					fileLines = fs.readFileSync(path.join(root, rel), 'utf8').split('\n');
				} catch {
					/* 文件读不到就只报行号 */
				}
				for (const line of lines.sort((a, b) => a - b)) {
					const text = (fileLines[line] ?? '').trim().slice(0, 160);
					out.push(`- 第 ${line + 1} 行${text ? `：${text}` : ''}`);
				}
				out.push('');
			}
			console.log(out.join('\n'));
			return;
		}

		case 'blockFind': {
			const { index, note } = loadIndex(root, cachePath, opts);
			if (opts.verbose) console.error(`[${note}]`);
			const query = str(opts.query) ?? positional[0] ?? '';
			const limit = num(opts.limit) ?? 20;
			const headingsOnly = !!opts.headings;
			const headingLevel = num(opts.level);

			const fileOpt = str(opts.file);

			// 目录模式：必须指定 --file，与查询词无关。
			// 层级用 --outline-depth（上限匹配：列到第 N 级），
			// 不要复用 --level（那是 --headings 的精确匹配），两者语义相反。
			if (opts.outline) {
				if (!fileOpt) {
					throw new Error('目录模式需要 --file：例如 --file "pages/示例笔记.md" --outline');
				}
				const outlineRel = resolveRel(index, fileOpt);
				if (!index.files[outlineRel]) throw new Error(`未找到文件: ${outlineRel}`);

				const outlineContent = fs.readFileSync(path.join(root, outlineRel), 'utf8');
				const outlineParsed = parseMarkdown(outlineRel, outlineContent, { tabSize: 4 });

				// 目录默认 200 条：标题多的笔记按搜块的 20 条截断会失去意义。
				const outlineDepth = num(opts['outline-depth']);
				const outlineOptions = {
					limit: num(opts.limit) ?? 200,
					maxLevel:
						outlineDepth !== undefined && outlineDepth >= 1
							? Math.min(Math.trunc(outlineDepth), 6)
							: undefined,
				};

				const entries = buildNoteOutline(outlineParsed, outlineOptions);
				const collapsed = outlineWasCollapsed(outlineParsed, outlineOptions);

				if (entries.length === 0) {
					console.log('该笔记没有标题，也没有可列的块。');
					return;
				}

				const head = [
					`${outlineRel}：${entries.length} 条，${outlineParsed.lines.length} 行，共 ${outlineParsed.references.length} 处块引用。`,
					'格式：`起始行–结束行  # 层级 标题  引用数`。把行范围交给 blockRef --file --start/--end 即可精读那一节。',
				];
				if (collapsed) {
					head.push(
						'该笔记标题较多，只列到前几级。要看更深的层级，加 --outline-depth 3（或 4）。',
					);
				}
				if (opts.verbose) console.error(`[${note}]`);
				console.log(head.join('\n') + '\n\n' + renderOutline(entries));
				return;
			}

			let hits;
			if (fileOpt) {
				const rel = resolveRel(index, fileOpt);
				const graph = loadPartial(root, index, [rel], 0);
				hits = searchBlocks(graph, {
					query,
					filePath: rel,
					headingsOnly,
					headingLevel,
					limit,
				});
			} else {
				if (query.trim().length === 0) {
					throw new Error('全库搜索需要 --query；只列某篇笔记的大纲请加 --file');
				}
				const graph = await loadFull(root);
				hits = searchBlocks(graph, { query, headingsOnly, headingLevel, limit });
			}

			if (hits.length === 0) {
				console.log('没有匹配的块。');
				return;
			}

			hits.forEach((h, i) => {
				const id = h.uuid ? `id: ${h.uuid}` : h.invalidId ? `非法 id: ${h.invalidId}` : 'no id';
				const where = h.pathText ? `  ‹ ${h.pathText}` : '';
				console.log(`${i + 1}. ${h.path}:${h.startLine + 1}  ${h.title}  [${id}]${where}`);
			});
			return;
		}

		case 'blockCheck': {
			const { index, note } = loadIndex(root, cachePath, opts);
			const rel = resolveRel(index, positional[0] ?? '');
			if (!index.files[rel]) throw new Error(`未找到文件: ${rel}`);

			const graph = await loadFull(root);
			const parsed = graph.getParsedFile(rel);
			if (!parsed) throw new Error(`未找到文件: ${rel}`);

			const audit = auditReferences(parsed, graph, {});
			if (opts.verbose) console.error(`[${note}]`);
			console.log(JSON.stringify({ file: rel, ...audit }, null, 2));
			return;
		}

		case 'blockNewId': {
			const { index } = loadIndex(root, cachePath, opts);
			const count = Math.max(1, Math.min(num(opts.count) ?? 1, 20));
			const out: string[] = [];
			for (let i = 0; i < count; i++) {
				const uuid = generateBlockUuid({ isTaken: (u) => !!index.ids[u] });
				out.push(
					[
						`uuid: ${uuid}`,
						`id 行: ${formatIdPropertyLine(uuid, '  ')}`,
						`行内引用: ${formatBlockRef(uuid)}`,
						`嵌入引用: ${formatBlockRef(uuid, 'embed')}`,
					].join('\n'),
				);
			}
			console.log(out.join('\n\n'));
			return;
		}

		default:
			throw new Error(`未知命令：${cmd}（用 bri help 查看）`);
	}
}

main().catch((err) => {
	console.error(`错误：${err instanceof Error ? err.message : String(err)}`);
	process.exit(1);
});
