/**
 * 索引文件：UUID → 文件、UUID → 引用位置、文件指纹。
 *
 * 只存「位置」，不存「内容」。索引过期最坏只是多扫一次文件，
 * 永远不会把旧内容当成新内容返回。
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

import { parseMarkdown } from './src/core/blockParser';

export const INDEX_VERSION = 2;

export interface FileContribution {
	ids: string[];
	refs: string[];
}

export interface IndexFile {
	version: number;
	builtAt: number;
	root: string;
	files: Record<string, [number, number]>;
	/** uuid → 定义它的文件（重复定义时会有多个） */
	ids: Record<string, string[]>;
	/** uuid → 引用它的位置 [文件, 行号] */
	refs: Record<string, Array<[string, number]>>;
	/** 每个文件贡献了哪些 id 和 ref，增量更新时用于精确移除 */
	byFile: Record<string, FileContribution>;
}

export interface WalkEntry {
	abs: string;
	rel: string;
}

const SKIP_DIRS = new Set([
	'logseq',
	'assets',
	'dist',
	'node_modules',
	'.git',
	'.obsidian',
	'.recycle',
	'.tine-trash',
	'bak',
]);

/**
 * 笔记正文所在的目录名（大小写不敏感）。
 *
 * Tine / Logseq 的正文分布在 pages/（常规笔记）与 journals/（日记）两处，
 * 后者同样有块、同样可以被 `((uuid))` 引用，漏掉会导致日记里的块「找不到」。
 */
export const NOTE_DIR_NAMES = ['pages', 'journals'];

/**
 * 只索引笔记正文目录。
 *
 * 传进来的 root 可能是笔记库根（含 pages/、journals/、assets/、logseq/），也可能直接是 pages/。
 * 前者只扫 pages/ 与 journals/，assets 里的插图和 logseq 里的回收站都不进索引；
 * 两者都不存在时退回扫 root 本身（仍按 SKIP_DIRS 与隐藏目录过滤），便于适配非标准布局。
 */
export function walkMarkdown(root: string): WalkEntry[] {
	const out: WalkEntry[] = [];
	const visit = (abs: string, rel: string): void => {
		let items: fs.Dirent[];
		try {
			items = fs.readdirSync(abs, { withFileTypes: true });
		} catch {
			return;
		}
		for (const e of items) {
			if (e.name.startsWith('.')) continue;
			const a = path.join(abs, e.name);
			const r = rel ? `${rel}/${e.name}` : e.name;
			if (e.isDirectory()) {
				if (!SKIP_DIRS.has(e.name)) visit(a, r);
			} else if (e.name.toLowerCase().endsWith('.md')) {
				out.push({ abs: a, rel: r });
			}
		}
	};

	let rootItems: fs.Dirent[];
	try {
		rootItems = fs.readdirSync(root, { withFileTypes: true });
	} catch {
		return out;
	}
	const noteDirs: string[] = [];
	for (const e of rootItems) {
		if (!e.isDirectory() || e.name.startsWith('.')) continue;
		if (NOTE_DIR_NAMES.includes(e.name.toLowerCase())) noteDirs.push(e.name);
	}
	if (noteDirs.length > 0) {
		for (const name of noteDirs) visit(path.join(root, name), name);
		return out;
	}
	visit(root, '');
	return out;
}

function emptyIndex(root: string): IndexFile {
	return {
		version: INDEX_VERSION,
		builtAt: 0,
		root,
		files: {},
		ids: {},
		refs: {},
		byFile: {},
	};
}

function addFile(index: IndexFile, entry: WalkEntry): void {
	let content: string;
	try {
		content = fs.readFileSync(entry.abs, 'utf8');
	} catch {
		return;
	}
	const parsed = parseMarkdown(entry.rel, content, { tabSize: 4 });

	const ids: string[] = [];
	for (const uuid of parsed.blocksById.keys()) {
		ids.push(uuid);
		const list = index.ids[uuid];
		if (list) {
			if (!list.includes(entry.rel)) list.push(entry.rel);
		} else {
			index.ids[uuid] = [entry.rel];
		}
	}

	const refs: string[] = [];
	for (const hit of parsed.references) {
		const list = index.refs[hit.uuid];
		if (list) {
			list.push([entry.rel, hit.line]);
		} else {
			index.refs[hit.uuid] = [[entry.rel, hit.line]];
		}
		if (!refs.includes(hit.uuid)) refs.push(hit.uuid);
	}

	index.byFile[entry.rel] = { ids, refs };
}

function removeFileEntries(index: IndexFile, rel: string): void {
	const rec = index.byFile[rel];
	if (!rec) return;

	for (const uuid of rec.ids) {
		const list = index.ids[uuid];
		if (!list) continue;
		const rest = list.filter((p) => p !== rel);
		if (rest.length > 0) index.ids[uuid] = rest;
		else delete index.ids[uuid];
	}

	for (const uuid of rec.refs) {
		const list = index.refs[uuid];
		if (!list) continue;
		const rest = list.filter(([p]) => p !== rel);
		if (rest.length > 0) index.refs[uuid] = rest;
		else delete index.refs[uuid];
	}

	delete index.byFile[rel];
}

export interface RefreshResult {
	index: IndexFile;
	/** 参与 stat 的文件数 */
	checked: number;
	/** 新增 + 变更 + 删除的文件数 */
	changed: number;
	/** 是否全量重建 */
	rebuilt: boolean;
	elapsedMs: number;
}

/**
 * 刷新索引。
 *
 * - TTL 内且 root 未变：直接返回，不碰磁盘
 * - 否则 stat 全库，只重解析变更的文件
 * - 索引缺失 / 版本不符 / root 变了：全量重建
 */
export function refreshIndex(
	root: string,
	prev: IndexFile | null,
	options: { ttlMs?: number; force?: boolean } = {},
): RefreshResult {
	const startedAt = Date.now();
	const ttlMs = options.ttlMs ?? 30_000;
	const force = options.force ?? false;

	if (!force && prev && prev.version === INDEX_VERSION && prev.root === root && Date.now() - prev.builtAt < ttlMs) {
		return { index: prev, checked: 0, changed: 0, rebuilt: false, elapsedMs: 0 };
	}

	const entries = walkMarkdown(root);

	const current: Record<string, [number, number]> = {};
	for (const e of entries) {
		try {
			const st = fs.statSync(e.abs);
			current[e.rel] = [Math.floor(st.mtimeMs), st.size];
		} catch {
			/* 读不到就当作不存在 */
		}
	}

	if (!prev || prev.version !== INDEX_VERSION || prev.root !== root) {
		const index = emptyIndex(root);
		for (const e of entries) addFile(index, e);
		index.files = current;
		index.builtAt = Date.now();
		return {
			index,
			checked: entries.length,
			changed: entries.length,
			rebuilt: true,
			elapsedMs: Date.now() - startedAt,
		};
	}

	const index = prev;
	let changed = 0;

	for (const rel of Object.keys(index.files)) {
		if (!(rel in current)) {
			removeFileEntries(index, rel);
			delete index.files[rel];
			changed++;
		}
	}

	for (const e of entries) {
		const old = index.files[e.rel];
		const cur = current[e.rel];
		if (!cur) continue;
		if (!old || old[0] !== cur[0] || old[1] !== cur[1]) {
			removeFileEntries(index, e.rel);
			addFile(index, e);
			index.files[e.rel] = cur;
			changed++;
		}
	}

	index.builtAt = Date.now();
	return { index, checked: entries.length, changed, rebuilt: false, elapsedMs: Date.now() - startedAt };
}

export function readIndex(cachePath: string): IndexFile | null {
	try {
		const data = JSON.parse(fs.readFileSync(cachePath, 'utf8')) as IndexFile;
		if (data?.version !== INDEX_VERSION || typeof data.root !== 'string') return null;
		return data;
	} catch {
		return null;
	}
}

export function writeIndex(cachePath: string, index: IndexFile): void {
	try {
		fs.mkdirSync(path.dirname(cachePath), { recursive: true });
		const tmp = `${cachePath}.tmp.${process.pid}`;
		fs.writeFileSync(tmp, JSON.stringify(index));
		fs.renameSync(tmp, cachePath);
	} catch {
		/* 缓存写失败不影响查询，下次重建即可 */
	}
}

export function indexSizeKB(index: IndexFile): number {
	return +(Buffer.byteLength(JSON.stringify(index)) / 1024).toFixed(0);
}
