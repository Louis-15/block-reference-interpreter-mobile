#!/usr/bin/env node
"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// cli.ts
var fs2 = __toESM(require("node:fs"));
var os = __toESM(require("node:os"));
var path2 = __toESM(require("node:path"));

// src/core/blockLine.ts
var HORIZONTAL_RULE_REGEX = /^[ \t]*(?:-[ \t]*){3,}$/;
var SOURCE_BLOCK_LINE_REGEX = /^([ \t]*)-(?:[ \t]+(.*)|[ \t]*)$/;
function measureIndentColumns(value, tabSize = 4) {
  let columns = 0;
  for (const char of value) {
    if (char === "	") {
      const toNextStop = tabSize - columns % tabSize;
      columns += toNextStop === 0 ? tabSize : toNextStop;
      continue;
    }
    columns += 1;
  }
  return columns;
}
function parseSourceBlockLine(line) {
  if (HORIZONTAL_RULE_REGEX.test(line)) {
    return null;
  }
  const match = line.match(SOURCE_BLOCK_LINE_REGEX);
  if (!match) {
    return null;
  }
  return {
    leadingWhitespace: match[1] ?? "",
    content: match[2] ?? ""
  };
}
var ATX_HEADING_REGEX = /^#{1,6}(?:[ \t]+|$)/;
function isAtxHeadingLine(line) {
  return ATX_HEADING_REGEX.test(line);
}
function splitLines(content) {
  const lines = content.split("\n").map((line) => line.endsWith("\r") ? line.slice(0, -1) : line);
  const first = lines[0];
  if (first !== void 0 && first.charCodeAt(0) === 65279) {
    lines[0] = first.slice(1);
  }
  return lines;
}
function lineIndentColumns(line, tabSize = 4) {
  const match = line.match(/^[ \t]*/);
  return match ? measureIndentColumns(match[0], tabSize) : 0;
}
function isBlankLine(line) {
  return line.trim().length === 0;
}

// src/core/fence.ts
var ROOT_FENCE_REGEX = /^([ \t]*)(`{3,}|~{3,})(.*)$/;
var LIST_ITEM_FENCE_REGEX = /^([ \t]*-[ \t]+(?:\[[ xX-]\][ \t]+)?)(`{3,}|~{3,})(.*)$/;
var CLOSING_FENCE_REMAINDER_REGEX = /^(`{3,}|~{3,})[ \t]*$/;
function getOpeningFenceState(line, tabSize = 4) {
  const listItemMatch = line.match(LIST_ITEM_FENCE_REGEX);
  if (listItemMatch) {
    const marker2 = listItemMatch[2] ?? "";
    const leading = (listItemMatch[1] ?? "").match(/^[ \t]*/)?.[0] ?? "";
    return {
      char: marker2[0],
      length: marker2.length,
      minClosingIndentColumns: measureIndentColumns(leading, tabSize),
      maxClosingIndentColumns: null
    };
  }
  const rootMatch = line.match(ROOT_FENCE_REGEX);
  if (!rootMatch) {
    return null;
  }
  const marker = rootMatch[2] ?? "";
  const indentColumns = measureIndentColumns(rootMatch[1] ?? "", tabSize);
  return {
    char: marker[0],
    length: marker.length,
    // 缩进不设上限：见文件头部关于 Logseq 列表内代码块的说明。
    minClosingIndentColumns: indentColumns,
    maxClosingIndentColumns: null
  };
}
function isClosingFence(line, state, tabSize = 4) {
  const indentation = line.match(/^[ \t]*/)?.[0] ?? "";
  const indentColumns = measureIndentColumns(indentation, tabSize);
  if (indentColumns < state.minClosingIndentColumns) {
    return false;
  }
  if (state.maxClosingIndentColumns !== null && indentColumns > state.maxClosingIndentColumns) {
    return false;
  }
  const remainder = line.slice(indentation.length);
  const markerMatch = remainder.match(CLOSING_FENCE_REMAINDER_REGEX);
  if (!markerMatch) {
    return false;
  }
  const marker = markerMatch[1] ?? "";
  return marker[0] === state.char && marker.length >= state.length;
}
function skipInlineCodeSpan(line, start) {
  let ticks = 0;
  while (start + ticks < line.length && line[start + ticks] === "`") {
    ticks++;
  }
  const delimiter = "`".repeat(ticks);
  const closingIndex = line.indexOf(delimiter, start + ticks);
  if (closingIndex === -1) {
    return start + ticks;
  }
  return closingIndex + ticks;
}

// src/core/preamble.ts
var PAGE_PROPERTY_REGEX = /^\s*[^-\s].*?::\s*.*$/;
function skipPreamble(lines) {
  const pageProperties = [];
  let lineNumber = 0;
  if (lines.length > 0 && (lines[0] ?? "").trim() === "---") {
    lineNumber = 1;
    while (lineNumber < lines.length) {
      const trimmed = (lines[lineNumber] ?? "").trim();
      lineNumber++;
      if (trimmed === "---" || trimmed === "...") {
        break;
      }
    }
  }
  while (lineNumber < lines.length) {
    const line = lines[lineNumber] ?? "";
    if (isBlankLine(line)) {
      lineNumber++;
      continue;
    }
    if (PAGE_PROPERTY_REGEX.test(line)) {
      pageProperties.push(line);
      lineNumber++;
      continue;
    }
    break;
  }
  return { startLine: lineNumber, pageProperties };
}

// src/core/refScanner.ts
var BLOCK_REF_PATTERN = /(?:\{\{\s*embed\s*(?:\(\(\s*([A-Za-z0-9_-]{36,})\s*\)\)|（（\s*([A-Za-z0-9_-]{36,})\s*））)\s*\}\})|(?:\(\(\s*([A-Za-z0-9_-]{36,})\s*\)\)|（（\s*([A-Za-z0-9_-]{36,})\s*））)/g;
function computeInlineCodeRanges(line) {
  const ranges = [];
  let index = 0;
  while (index < line.length) {
    if (line[index] === "`") {
      const end = skipInlineCodeSpan(line, index);
      ranges.push([index, end]);
      index = end;
      continue;
    }
    index++;
  }
  return ranges;
}
function isInsideRanges(ranges, position) {
  for (const [start, end] of ranges) {
    if (position >= start && position < end) {
      return true;
    }
  }
  return false;
}
function scanLine(line, lineNumber, out) {
  BLOCK_REF_PATTERN.lastIndex = 0;
  const inlineCodeRanges = computeInlineCodeRanges(line);
  let match;
  while ((match = BLOCK_REF_PATTERN.exec(line)) !== null) {
    if (isInsideRanges(inlineCodeRanges, match.index)) {
      continue;
    }
    const embedUuid = match[1] ?? match[2];
    const inlineUuid = match[3] ?? match[4];
    const rawUuid = embedUuid ?? inlineUuid;
    if (!rawUuid) {
      continue;
    }
    out.push({
      uuid: rawUuid.toLowerCase(),
      line: lineNumber,
      column: match.index,
      // 范围覆盖整个表达式：embed 时含 `{{embed ` 与 `}}`，
      // 这样行内渲染才能把外壳一起替换掉，不会留下 `{{embed 标题}}` 这种残骸。
      endColumn: match.index + match[0].length,
      kind: embedUuid ? "embed" : "inline"
    });
  }
}
function scanReferences(lines, tabSize = 4) {
  const hits = [];
  let inFrontmatter = lines.length > 0 && (lines[0] ?? "").trim() === "---";
  let fence = null;
  for (let lineNumber = 0; lineNumber < lines.length; lineNumber++) {
    const line = lines[lineNumber] ?? "";
    if (inFrontmatter) {
      const trimmed = line.trim();
      if (lineNumber > 0 && (trimmed === "---" || trimmed === "...")) {
        inFrontmatter = false;
      }
      continue;
    }
    if (fence) {
      if (isClosingFence(line, fence, tabSize)) {
        fence = null;
      }
      continue;
    }
    const openingFence = getOpeningFenceState(line, tabSize);
    if (openingFence) {
      fence = openingFence;
      continue;
    }
    scanLine(line, lineNumber, hits);
  }
  return hits;
}

// src/core/blockParser.ts
var BLOCK_ID_REGEX = /^\s*id::\s*([a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12})\s*$/i;
var BLOCK_PROPERTY_REGEX = /^\s*[A-Za-z0-9_./-]+::(?:\s|$)/;
function isBlockPropertyLine(line) {
  return BLOCK_PROPERTY_REGEX.test(line);
}
function parseMarkdown(path3, content, options = {}) {
  const tabSize = options.tabSize ?? 4;
  const lines = splitLines(content);
  const blocks = [];
  const stack = [];
  const blockAtStartLine = /* @__PURE__ */ new Map();
  const ownEndLines = [];
  const { startLine, pageProperties } = skipPreamble(lines);
  let lineNumber = startLine;
  let fence = null;
  let pendingBlanks = [];
  const appendToCurrent = (blockIndex, line, atLine) => {
    const block = blocks[blockIndex];
    if (!block) {
      return;
    }
    if (pendingBlanks.length > 0) {
      block.ownLines.push(...pendingBlanks);
      pendingBlanks = [];
    }
    block.ownLines.push(line);
    ownEndLines[blockIndex] = atLine;
  };
  const pushRootBlock = (line, atLine, indent) => {
    const index = blocks.length;
    blocks.push({
      startLine: atLine,
      endLine: atLine,
      indent,
      ownLines: [line],
      parent: -1,
      children: []
    });
    ownEndLines.push(atLine);
    stack.push(index);
    blockAtStartLine.set(atLine, index);
    pendingBlanks = [];
  };
  for (; lineNumber < lines.length; lineNumber++) {
    const line = lines[lineNumber] ?? "";
    const topIndex = stack.length > 0 ? stack[stack.length - 1] : -1;
    const top = topIndex >= 0 ? blocks[topIndex] : void 0;
    if (fence) {
      if (top) {
        appendToCurrent(topIndex, line, lineNumber);
      }
      if (isClosingFence(line, fence, tabSize)) {
        fence = null;
      }
      continue;
    }
    const blockLine = parseSourceBlockLine(line);
    if (blockLine) {
      const indent2 = measureIndentColumns(blockLine.leadingWhitespace, tabSize);
      while (stack.length > 0) {
        const stackTop = blocks[stack[stack.length - 1]];
        if (!stackTop || stackTop.indent < indent2) {
          break;
        }
        stack.pop();
      }
      const parent = stack.length > 0 ? stack[stack.length - 1] : -1;
      const index = blocks.length;
      blocks.push({
        startLine: lineNumber,
        endLine: lineNumber,
        indent: indent2,
        ownLines: [line],
        parent,
        children: []
      });
      ownEndLines.push(lineNumber);
      if (parent >= 0) {
        blocks[parent]?.children.push(index);
      }
      stack.push(index);
      blockAtStartLine.set(lineNumber, index);
      const openingFence2 = getOpeningFenceState(line, tabSize);
      if (openingFence2) {
        fence = openingFence2;
      }
      pendingBlanks = [];
      continue;
    }
    if (!top || topIndex < 0) {
      if (isBlankLine(line)) {
        continue;
      }
      pushRootBlock(line, lineNumber, lineIndentColumns(line, tabSize));
      continue;
    }
    if (isBlankLine(line)) {
      pendingBlanks.push(line);
      continue;
    }
    const indent = lineIndentColumns(line, tabSize);
    if (indent === 0 && isAtxHeadingLine(line)) {
      stack.length = 0;
      pushRootBlock(line, lineNumber, 0);
      continue;
    }
    const idMatch = line.match(BLOCK_ID_REGEX);
    if (idMatch && idMatch[1] && indent >= top.indent) {
      if (!top.id) {
        top.id = idMatch[1].toLowerCase();
      }
      appendToCurrent(topIndex, line, lineNumber);
      continue;
    }
    if (indent <= top.indent) {
      if (indent === top.indent && BLOCK_PROPERTY_REGEX.test(line)) {
        appendToCurrent(topIndex, line, lineNumber);
        continue;
      }
      pendingBlanks = [];
      continue;
    }
    appendToCurrent(topIndex, line, lineNumber);
    const openingFence = getOpeningFenceState(line, tabSize);
    if (openingFence) {
      fence = openingFence;
    }
  }
  for (let index = blocks.length - 1; index >= 0; index--) {
    const block = blocks[index];
    if (!block) {
      continue;
    }
    let end = ownEndLines[index] ?? block.startLine;
    for (const childIndex of block.children) {
      const child = blocks[childIndex];
      if (child && child.endLine > end) {
        end = child.endLine;
      }
    }
    block.endLine = end;
  }
  const blocksById = /* @__PURE__ */ new Map();
  for (let index = 0; index < blocks.length; index++) {
    const id = blocks[index]?.id;
    if (!id) {
      continue;
    }
    const existing = blocksById.get(id);
    if (existing) {
      existing.push(index);
    } else {
      blocksById.set(id, [index]);
    }
  }
  return {
    path: path3,
    lines,
    blocks,
    blockAtStartLine,
    blocksById,
    references: scanReferences(lines, tabSize),
    pageProperties
  };
}

// src/core/graphIndex.ts
var GraphIndex = class _GraphIndex {
  tabSize;
  /**
   * 并发读取的文件数上限。
   *
   * 为什么需要上限：`workspace.fs.readFile` 每个文件都是一次扩展宿主 →
   * 主进程的往返，一次 `Promise.all(上千个)` 会在 Windows 上撞 EMFILE，
   * 在远程工作区上也会把请求堆满。
   *
   * 为什么是 16：实测 1166 个文件，串行 366ms、并发 8 约 120ms、
   * 并发 16 约 100ms、并发 32 约 107ms —— 16 已到饱和点，再高只是徒增风险。
   */
  static READ_CONCURRENCY = 16;
  /** 文件路径 → 解析结果。 */
  files = /* @__PURE__ */ new Map();
  /** uuid → 块位置（数组承载重复 ID）。 */
  byId = /* @__PURE__ */ new Map();
  /** uuid → 引用位置。 */
  refsById = /* @__PURE__ */ new Map();
  /** 文件路径 → 该文件的引用命中（增量更新时用于精确移除旧数据）。 */
  refsByFile = /* @__PURE__ */ new Map();
  stats = {
    fileCount: 0,
    blockCount: 0,
    idBlockCount: 0,
    referenceCount: 0,
    duplicateIdCount: 0,
    readMs: 0,
    parseMs: 0,
    listMs: 0,
    elapsedMs: 0
  };
  constructor(options = {}) {
    this.tabSize = options.tabSize ?? 4;
  }
  /** 清空全部索引。 */
  clear() {
    this.files.clear();
    this.byId.clear();
    this.refsById.clear();
    this.refsByFile.clear();
    this.stats = {
      fileCount: 0,
      blockCount: 0,
      idBlockCount: 0,
      referenceCount: 0,
      duplicateIdCount: 0,
      readMs: 0,
      parseMs: 0,
      listMs: 0,
      elapsedMs: 0
    };
  }
  /**
   * 全量重建索引。
   *
   * @param filePaths 参与索引的文件路径列表
   * @param read 读取文件内容；由调用方决定用 node:fs 还是 vscode.workspace.fs
   * @param options.listMs 调用方枚举这些文件的耗时；本层无法自行测量，
   *   但 `elapsedMs` 要代表用户实际等待的时间，所以由调用方回填。
   */
  async rebuild(filePaths, read, options = {}) {
    const startedAt = performance.now();
    this.clear();
    const contents = await this.readConcurrently(filePaths, read);
    const readMs = performance.now() - startedAt;
    const parseStartedAt = performance.now();
    const prepared = new Array(filePaths.length);
    for (let index = 0; index < filePaths.length; index++) {
      const filePath = filePaths[index];
      const content = contents[index];
      if (filePath === void 0 || content === void 0) {
        continue;
      }
      prepared[index] = parseMarkdown(filePath, content, { tabSize: this.tabSize });
    }
    const parseMs = performance.now() - parseStartedAt;
    for (const parsed of prepared) {
      if (parsed) {
        this.commitParsedFile(parsed);
      }
    }
    this.recomputeStats(
      performance.now() - startedAt + (options.listMs ?? 0),
      readMs,
      parseMs,
      options.listMs ?? 0
    );
    return this.stats;
  }
  /**
   * 有界并发读取，结果按传入顺序返回。
   *
   * 单文件读失败时该位留空（undefined），不影响其余文件——
   * 一个被占用/权限异常的文件不能让整次索引失败。
   *
   * 顺序为什么重要：`byId` 用数组承载重复 ID，提交顺序直接决定
   * `lookupBlocks` 的候选顺序；`listFiles()` 的顺序也会进工具输出。
   * 若按完成顺序提交，两次重建的候选顺序会无端抖动。
   */
  async readConcurrently(filePaths, read) {
    const contents = new Array(filePaths.length);
    let nextIndex = 0;
    const worker = async () => {
      for (; ; ) {
        const index = nextIndex++;
        if (index >= filePaths.length) {
          return;
        }
        const filePath = filePaths[index];
        if (filePath === void 0) {
          continue;
        }
        try {
          contents[index] = await read(filePath);
        } catch {
        }
      }
    };
    const workerCount = Math.min(_GraphIndex.READ_CONCURRENCY, filePaths.length);
    await Promise.all(Array.from({ length: workerCount }, worker));
    return contents;
  }
  /**
   * 增量更新单个文件。
   *
   * 先精确移除该文件此前贡献的块与引用，再重新解析，
   * 避免「同一个 UUID 被记录了两次」导致重复 ID 误报。
   */
  updateFile(path3, content) {
    this.removeFile(path3);
    this.indexOne(path3, content);
    this.recomputeStats(this.stats.elapsedMs, this.stats.readMs, this.stats.parseMs, this.stats.listMs);
  }
  /** 从索引中移除一个文件贡献的全部数据。 */
  removeFile(path3) {
    const previous = this.files.get(path3);
    if (previous) {
      for (const uuid of previous.blocksById.keys()) {
        const locations = this.byId.get(uuid);
        if (!locations) {
          continue;
        }
        const remaining = locations.filter((location) => location.path !== path3);
        if (remaining.length > 0) {
          this.byId.set(uuid, remaining);
        } else {
          this.byId.delete(uuid);
        }
      }
      this.files.delete(path3);
    }
    const previousRefs = this.refsByFile.get(path3);
    if (previousRefs) {
      for (const uuid of new Set(previousRefs.map((hit) => hit.uuid))) {
        const records = this.refsById.get(uuid);
        if (!records) {
          continue;
        }
        const remaining = records.filter((record) => record.path !== path3);
        if (remaining.length > 0) {
          this.refsById.set(uuid, remaining);
        } else {
          this.refsById.delete(uuid);
        }
      }
      this.refsByFile.delete(path3);
    }
  }
  /** 解析并写入单个文件。 */
  indexOne(path3, content) {
    this.commitParsedFile(parseMarkdown(path3, content, { tabSize: this.tabSize }));
  }
  /**
   * 把一个已解析的文件写入索引。
   *
   * 与 `indexOne` 分开是为了让 `rebuild` 能把「解析」放进并发池、
   * 而把「写索引」留到按顺序提交阶段——写索引本身是纯内存操作，不需要并发。
   */
  commitParsedFile(parsed) {
    const path3 = parsed.path;
    this.files.set(path3, parsed);
    for (const [uuid, indexes] of parsed.blocksById) {
      const locations = this.byId.get(uuid) ?? [];
      for (const blockIndex of indexes) {
        locations.push({ path: path3, blockIndex });
      }
      this.byId.set(uuid, locations);
    }
    const hits = parsed.references;
    if (hits.length > 0) {
      this.refsByFile.set(path3, hits);
      for (const hit of hits) {
        const records = this.refsById.get(hit.uuid) ?? [];
        records.push({ path: path3, hit });
        this.refsById.set(hit.uuid, records);
      }
    }
  }
  /**
   * 重算统计信息。
   *
   * readMs / parseMs / listMs 由调用方提供：
   * - 全量重建时是本次实测值；
   * - 增量更新（updateFile / removeFile）不重新读取全库，沿用上一次全量重建的值，
   *   避免把「一次增量更新的耗时」误报成整库索引耗时。
   */
  recomputeStats(elapsedMs, readMs, parseMs, listMs) {
    let blockCount = 0;
    let idBlockCount = 0;
    let duplicateIdCount = 0;
    for (const parsed of this.files.values()) {
      blockCount += parsed.blocks.length;
      idBlockCount += parsed.blocksById.size;
    }
    for (const locations of this.byId.values()) {
      if (locations.length > 1) {
        duplicateIdCount++;
      }
    }
    let referenceCount = 0;
    for (const hits of this.refsByFile.values()) {
      referenceCount += hits.length;
    }
    this.stats = {
      fileCount: this.files.size,
      blockCount,
      idBlockCount,
      referenceCount,
      duplicateIdCount,
      readMs,
      parseMs,
      listMs,
      elapsedMs
    };
  }
  /** 查询一个 UUID 对应的全部块位置（可能有重复 ID）。 */
  lookup(uuid) {
    return this.byId.get(uuid.toLowerCase()) ?? [];
  }
  /**
   * 查询 UUID 对应的块，并把解析结果一并返回。
   *
   * 返回数组：正常情况长度为 1，重复 ID 时会有多个候选。
   */
  lookupBlocks(uuid) {
    const locations = this.lookup(uuid);
    const results = [];
    for (const location of locations) {
      const parsed = this.files.get(location.path);
      if (!parsed) {
        continue;
      }
      results.push({ location, parsed, blockIndex: location.blockIndex });
    }
    return results;
  }
  /** 查询哪些地方引用了该 UUID。 */
  findBacklinks(uuid) {
    const records = this.refsById.get(uuid.toLowerCase()) ?? [];
    const entries = [];
    for (const record of records) {
      const parsed = this.files.get(record.path);
      const lineText = parsed?.lines[record.hit.line] ?? "";
      const blockIndex = parsed ? findBlockAtLine(parsed, record.hit.line) : -1;
      entries.push({ path: record.path, hit: record.hit, lineText, blockIndex });
    }
    return entries;
  }
  /** 取某文件的解析结果。 */
  getParsedFile(path3) {
    return this.files.get(path3);
  }
  /** 列出全部已索引文件路径。 */
  listFiles() {
    return [...this.files.keys()];
  }
  /** 取当前统计信息。 */
  getStats() {
    return this.stats;
  }
};
function findBlockAtLine(parsed, lineNumber) {
  let best = -1;
  for (let index = 0; index < parsed.blocks.length; index++) {
    const block = parsed.blocks[index];
    if (!block) {
      continue;
    }
    if (lineNumber >= block.startLine && lineNumber <= block.endLine) {
      if (best === -1 || (parsed.blocks[best]?.indent ?? -1) <= block.indent) {
        best = index;
      }
    }
  }
  return best;
}

// src/core/hiddenProperties.ts
var DEFAULT_HIDDEN_PROPERTIES = [
  "id",
  "custom-id",
  "background-color",
  "heading",
  "collapsed",
  "created-at",
  "updated-at",
  "last-modified-at",
  "query-table",
  "query-properties",
  "query-sort-by",
  "query-sort-desc",
  "ls-type",
  "hl-type",
  "hl-page",
  "hl-stamp",
  "hl-color",
  "logseq.macro-name",
  "logseq.macro-arguments",
  "logseq.order-list-type",
  "logseq.tldraw.page",
  "logseq.tldraw.shape",
  "todo",
  "doing",
  "now",
  "later",
  "done",
  "card-last-interval",
  "card-repeats",
  "card-last-reviewed",
  "card-next-schedule",
  "card-ease-factor",
  "card-last-score"
];
function normalizePropertyKey(key) {
  return key.trim().toLowerCase().replace(/[\s_]/g, "-");
}
function buildHiddenPropertySet(keys) {
  return new Set(keys.map(normalizePropertyKey));
}

// src/core/render.ts
var PROPERTY_LINE_REGEX = /^\s*([A-Za-z0-9_./-]+)::(?:\s|$)/;
function isHiddenPropertyLine(line, hidden) {
  const match = line.match(PROPERTY_LINE_REGEX);
  if (!match || !match[1]) {
    return false;
  }
  return hidden.has(normalizePropertyKey(match[1]));
}
function normalizeContinuation(line, baseIndentColumns, tabSize) {
  const match = line.match(/^[ \t]*/);
  const leading = match ? match[0] : "";
  const rest = line.slice(leading.length);
  const columns = measureIndentColumns(leading, tabSize);
  if (columns <= baseIndentColumns) {
    return rest;
  }
  return " ".repeat(columns - baseIndentColumns) + rest;
}
function getBlockTitle(blockLine) {
  const info = parseSourceBlockLine(blockLine);
  if (info) {
    return info.content.trim();
  }
  return blockLine.trim();
}
function stripHeadingMarks(title) {
  return title.replace(/^#{1,6}[ \t]+/, "");
}
function emitBlock(parsed, blockIndex, depth, isRoot, options, out, size) {
  const block = parsed.blocks[blockIndex];
  if (!block) {
    return;
  }
  if (size) {
    size.lines += block.ownLines.length;
    for (const line of block.ownLines) {
      size.chars += line.length;
    }
  }
  const prefix = " ".repeat(depth * options.indentUnit);
  const rawTitle = getBlockTitle(block.ownLines[0] ?? "");
  const title = options.stripHeadingMarks ? stripHeadingMarks(rawTitle) : rawTitle;
  out.push((isRoot ? prefix + title : `${prefix}- ${title}`).trimEnd());
  if (!options.compact) {
    for (let index = 1; index < block.ownLines.length; index++) {
      const line = block.ownLines[index] ?? "";
      if (isHiddenPropertyLine(line, options.hidden)) {
        continue;
      }
      if (line.trim() === "") {
        out.push("");
        continue;
      }
      out.push(prefix + normalizeContinuation(line, block.indent, options.tabSize));
    }
  }
  if (!options.includeChildren) {
    return;
  }
  for (const childIndex of block.children) {
    emitBlock(parsed, childIndex, depth + 1, false, options, out, size);
  }
}
function resolveRenderOptions(options) {
  return {
    includeChildren: options.includeChildren ?? true,
    compact: options.compact ?? false,
    tabSize: options.tabSize ?? 4,
    indentUnit: options.indentUnit ?? 2,
    hidden: buildHiddenPropertySet(options.hideProperties ?? DEFAULT_HIDDEN_PROPERTIES),
    stripHeadingMarks: options.stripHeadingMarks ?? false
  };
}
function renderBlockTreeWithSize(parsed, blockIndex, options = {}) {
  const resolved = resolveRenderOptions(options);
  const out = [];
  const size = { lines: 0, chars: 0 };
  emitBlock(parsed, blockIndex, 0, true, resolved, out, size);
  while (out.length > 0 && (out[out.length - 1] ?? "").trim() === "") {
    out.pop();
  }
  return { text: out.join("\n"), size };
}
function measureSubtree(parsed, blockIndex) {
  let lines = 0;
  let chars = 0;
  const walk = (index) => {
    const block = parsed.blocks[index];
    if (!block) {
      return;
    }
    lines += block.ownLines.length;
    for (const line of block.ownLines) {
      chars += line.length;
    }
    for (const childIndex of block.children) {
      walk(childIndex);
    }
  };
  walk(blockIndex);
  return { lines, chars };
}

// src/core/i18n.ts
function interpolate(message, args) {
  if (args.length === 0) {
    return message;
  }
  return message.replace(/\{(\d+)\}/g, (placeholder, index) => {
    const value = args[Number(index)];
    return value === void 0 ? placeholder : String(value);
  });
}
var passthrough = (message, ...args) => interpolate(message, args);
var current = passthrough;
function t(message, ...args) {
  return current(message, ...args);
}

// src/core/resolve.ts
var DEFAULT_MAX_DEPTH = 3;
var DEFAULT_MAX_CHARS = 2e4;
function shortenPath(path3) {
  const normalized = path3.replace(/\\/g, "/");
  const parts = normalized.split("/");
  if (parts.length <= 2) {
    return normalized;
  }
  return parts.slice(-2).join("/");
}
function renderCandidate(result, options, heading) {
  const block = result.parsed.blocks[result.blockIndex];
  if (!block) {
    return `${heading}
${t("(block data missing)")}`;
  }
  const { text, size } = renderBlockTreeWithSize(result.parsed, result.blockIndex, options);
  const lines = [
    heading,
    t("Source: `{0}` lines {1}\u2013{2}", shortenPath(result.location.path), block.startLine + 1, block.endLine + 1),
    t("Size: {0} lines / {1} characters", size.lines, size.chars),
    "",
    text
  ];
  return lines.join("\n");
}
function collectReferencesWithin(index, result) {
  const block = result.parsed.blocks[result.blockIndex];
  if (!block) {
    return [];
  }
  const references = result.parsed.references;
  let low = 0;
  let high = references.length;
  while (low < high) {
    const mid = low + high >>> 1;
    const hit = references[mid];
    if (hit !== void 0 && hit.line < block.startLine) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }
  const collected = [];
  const seen = /* @__PURE__ */ new Set();
  for (let index2 = low; index2 < references.length; index2++) {
    const hit = references[index2];
    if (!hit || hit.line > block.endLine) {
      break;
    }
    const key = `${hit.uuid}@${hit.line}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    collected.push({ uuid: hit.uuid, line: hit.line });
  }
  return collected;
}
function resolveInternal(index, uuid, depth, options, visited, budget) {
  const normalized = uuid.toLowerCase();
  const maxDepth = options.maxDepth ?? DEFAULT_MAX_DEPTH;
  if (budget.remaining <= 0) {
    return { uuid: normalized, text: "", truncated: true, notFound: false, duplicateCount: 0 };
  }
  if (visited.has(normalized)) {
    return {
      uuid: normalized,
      text: t(
        "### Block `{0}`\n(circular reference: this block is already in the current expansion path, skipped)",
        normalized
      ),
      truncated: false,
      notFound: false,
      duplicateCount: 0
    };
  }
  const candidates = index.lookupBlocks(normalized);
  if (candidates.length === 0) {
    return {
      uuid: normalized,
      text: t(
        "### Block `{0}`\n\u26A0 No block found for this UUID. Possible reasons: the block was deleted, the reference comes from another graph, or the block never had a saved ID.",
        normalized
      ),
      truncated: false,
      notFound: true,
      duplicateCount: 0
    };
  }
  const duplicateCount = candidates.length > 1 ? candidates.length : 0;
  const sections = [];
  if (duplicateCount > 0) {
    sections.push(
      t(
        "### Block `{0}`\n\u26A0 This UUID is defined in {1} places; all candidates are listed below. This usually means the note was copied and pasted \u2014 use the content to judge which one you need.",
        normalized,
        duplicateCount
      )
    );
  }
  const nextVisited = new Set(visited);
  nextVisited.add(normalized);
  for (let candidateIndex = 0; candidateIndex < candidates.length; candidateIndex++) {
    const candidate = candidates[candidateIndex];
    if (!candidate) {
      continue;
    }
    const heading = duplicateCount > 0 ? t("#### Candidate {0} / {1}", candidateIndex + 1, candidates.length) : t("### Block `{0}`", normalized);
    const rendered = renderCandidate(candidate, options, heading);
    if (rendered.length > budget.remaining) {
      sections.push(
        rendered.slice(0, Math.max(budget.remaining, 0)) + "\n" + t("(content too large, truncated)")
      );
      budget.remaining = 0;
      continue;
    }
    budget.remaining -= rendered.length;
    sections.push(rendered);
    if (depth >= maxDepth) {
      continue;
    }
    const nested = collectReferencesWithin(index, candidate);
    if (nested.length === 0) {
      continue;
    }
    const nestedSections = [];
    for (const reference of nested) {
      if (budget.remaining <= 0) {
        break;
      }
      const child = resolveInternal(index, reference.uuid, depth + 1, options, nextVisited, budget);
      if (!child.text) {
        continue;
      }
      nestedSections.push(
        t("##### \u21B3 Expansion of the reference at line {0} `{1}`", reference.line + 1, reference.uuid),
        child.text
      );
    }
    if (nestedSections.length > 0) {
      sections.push("", t("**The following blocks are also referenced inside this block subtree:**"), "", ...nestedSections);
    }
  }
  const text = sections.join("\n\n");
  return {
    uuid: normalized,
    text,
    truncated: budget.remaining <= 0,
    notFound: false,
    duplicateCount
  };
}
function resolveBlock(index, uuid, options = {}) {
  const budget = { remaining: options.maxChars ?? DEFAULT_MAX_CHARS };
  return resolveInternal(index, uuid, 0, options, /* @__PURE__ */ new Set(), budget);
}
function resolveBlocks(index, uuids, options = {}) {
  const budget = { remaining: options.maxChars ?? DEFAULT_MAX_CHARS };
  const results = [];
  for (const uuid of uuids) {
    if (budget.remaining <= 0) {
      results.push({
        uuid: uuid.toLowerCase(),
        text: t("(output budget for this call is exhausted; this UUID was not resolved)"),
        truncated: true,
        notFound: false,
        duplicateCount: 0
      });
      continue;
    }
    results.push(resolveInternal(index, uuid, 0, options, /* @__PURE__ */ new Set(), budget));
  }
  return results;
}

// src/core/expandNote.ts
function expandStartMarker(uuid) {
  return t("\u2500\u2500 Block reference (({0})) expanded \u2500\u2500", uuid);
}
function expandEndMarker() {
  return t("\u2500\u2500 End of expansion \u2500\u2500");
}
function buildExpandedNoteWithBudget(input, options) {
  const hitsByLine = /* @__PURE__ */ new Map();
  for (const hit of input.references) {
    const existing = hitsByLine.get(hit.line);
    if (existing) {
      existing.push(hit);
    } else {
      hitsByLine.set(hit.line, [hit]);
    }
  }
  const out = [];
  let usedChars = 0;
  let expandedCount = 0;
  let sourceTruncatedAt = -1;
  const skipped = [];
  const push = (line) => {
    out.push(line);
    usedChars += line.length + 1;
  };
  if (options.includeHeader) {
    const name = options.fileName ?? t("current note");
    push(t("<!-- Generated by Block Reference Interpreter: AI-readable version of {0} -->", name));
    push("");
    push(
      t(
        "**Note**: every `((uuid))` block reference in the original text is expanded in place below; the original lines are left unchanged. {0} references in total.",
        input.references.length
      )
    );
    push("");
    push("---");
    push("");
  }
  for (let lineNumber = 0; lineNumber < input.lines.length; lineNumber++) {
    const sourceLine = input.lines[lineNumber] ?? "";
    if (options.maxChars !== void 0 && usedChars + sourceLine.length > options.maxChars) {
      sourceTruncatedAt = lineNumber;
      for (let rest = lineNumber; rest < input.lines.length; rest++) {
        for (const hit of hitsByLine.get(rest) ?? []) {
          if (!skipped.some((entry) => entry.uuid === hit.uuid && entry.line === hit.line)) {
            skipped.push({ uuid: hit.uuid, line: hit.line });
          }
        }
      }
      break;
    }
    push(sourceLine);
    const hits = hitsByLine.get(lineNumber);
    if (!hits || hits.length === 0) {
      continue;
    }
    const expanded = /* @__PURE__ */ new Set();
    for (const hit of hits) {
      if (expanded.has(hit.uuid)) {
        continue;
      }
      expanded.add(hit.uuid);
      if (options.maxChars !== void 0 && usedChars >= options.maxChars && expandedCount > 0) {
        skipped.push({ uuid: hit.uuid, line: hit.line });
        continue;
      }
      const content = options.resolve(hit.uuid);
      if (!content) {
        continue;
      }
      if (options.maxChars !== void 0 && expandedCount > 0 && usedChars + content.length > options.maxChars) {
        skipped.push({ uuid: hit.uuid, line: hit.line });
        continue;
      }
      push("");
      push(expandStartMarker(hit.uuid));
      push(content);
      push(expandEndMarker());
      push("");
      expandedCount++;
    }
  }
  if (skipped.length > 0) {
    const previewCount = 10;
    const shownLines = skipped.slice(0, previewCount).map((entry) => entry.line + 1).join(", ");
    const moreSuffix = skipped.length > previewCount ? t(" ({0} in total)", skipped.length) : "";
    push("---");
    push("");
    push(
      t(
        "**\u26A0 Output budget reached; the following block references were not expanded** (lines: {0}{1}).",
        shownLines,
        moreSuffix
      )
    );
    push(
      t(
        "To read them, call the `blockRef` tool with each UUID, or use `mode:list` first to get the full list."
      )
    );
    push("");
  }
  if (sourceTruncatedAt >= 0) {
    push(
      t(
        "**\u26A0 The original text was also truncated at line {0}** (output budget exceeded).",
        sourceTruncatedAt + 1
      )
    );
    push(
      t(
        "For the complete text, use `mode:list` to see only the reference list, then read specific blocks with `blockRef`."
      )
    );
    push("");
  }
  return { text: out.join("\n"), expandedCount, skipped };
}

// src/core/refText.ts
function stripReferenceMarks(text) {
  return text.replace(/\{\{\s*embed\s*\(\(\s*[^\s()]{20,}\s*\)\)\s*\}\}/gi, "").replace(/\(\(\s*[^\s()]{20,}\s*\)\)/g, "").trim();
}

// src/core/blockPath.ts
function buildBlockAncestorTitles(parsed, blockIndex, options = {}) {
  const stripHeading = options.stripHeading !== false;
  const titles = [];
  const visited = /* @__PURE__ */ new Set();
  let current2 = options.includeSelf ? blockIndex : parsed.blocks[blockIndex]?.parent ?? -1;
  while (current2 >= 0 && !visited.has(current2)) {
    visited.add(current2);
    const block = parsed.blocks[current2];
    if (!block) {
      break;
    }
    const raw = getBlockTitle(block.ownLines[0] ?? "");
    const withoutRefs = stripReferenceMarks(raw);
    const title = stripHeading ? stripHeadingMarks(withoutRefs) : withoutRefs;
    if (title.length > 0) {
      titles.unshift(title);
    }
    current2 = block.parent;
  }
  if (options.maxDepth !== void 0 && options.maxDepth > 0 && titles.length > options.maxDepth) {
    return titles.slice(titles.length - options.maxDepth);
  }
  return titles;
}
function buildBlockPath(parsed, blockIndex, options = {}) {
  const titles = buildBlockAncestorTitles(parsed, blockIndex, {
    includeSelf: options.includeSelf,
    maxDepth: options.maxDepth,
    stripHeading: options.stripHeading
  });
  return titles.join(options.separator ?? " \u203A ");
}

// src/core/blockIdentity.ts
var import_node_crypto = require("node:crypto");
var UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
var ID_PROPERTY_PATTERN = /^([ \t]*)id::[ \t]*(.*?)[ \t]*$/i;
function isUuid(value) {
  return UUID_PATTERN.test(value.trim());
}
function toCanonicalUuid(value) {
  const trimmed = value.trim();
  return UUID_PATTERN.test(trimmed) ? trimmed.toLowerCase() : null;
}
function uuidVersion(value) {
  const canonical = toCanonicalUuid(value);
  if (!canonical) {
    return null;
  }
  return Number.parseInt(canonical.charAt(14), 16);
}
function generateBlockUuid(options = {}) {
  const isTaken = options.isTaken ?? (() => false);
  const generate = options.generate ?? import_node_crypto.randomUUID;
  const maxAttempts = options.maxAttempts ?? 64;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const candidate = generate().trim().toLowerCase();
    if (!UUID_PATTERN.test(candidate)) {
      continue;
    }
    if (!isTaken(candidate)) {
      return candidate;
    }
  }
  throw new Error(`\u8FDE\u7EED ${maxAttempts} \u6B21\u672A\u80FD\u751F\u6210\u552F\u4E00 UUID`);
}
function formatIdPropertyLine(uuid, indent = "") {
  return `${indent}id:: ${uuid.trim()}`;
}
function formatBlockRef(value, kind = "inline") {
  const id = value.trim();
  return kind === "embed" ? `{{embed ((${id}))}}` : `((${id}))`;
}
function parseIdPropertyLine(line) {
  const match = line.match(ID_PROPERTY_PATTERN);
  if (!match) {
    return null;
  }
  return {
    raw: line,
    indent: match[1] ?? "",
    value: (match[2] ?? "").trim()
  };
}

// src/core/idInsertionLocate.ts
function locateOwnLines(parsed, block) {
  const first = block.ownLines[0];
  if (first === void 0) {
    return [];
  }
  if (block.ownLines.length === 1) {
    return [{ line: block.startLine, text: first }];
  }
  const result = [];
  let cursor = block.startLine;
  for (const text of block.ownLines) {
    let found = -1;
    for (let line = cursor; line <= block.endLine; line++) {
      if ((parsed.lines[line] ?? "") === text) {
        found = line;
        break;
      }
    }
    if (found === -1) {
      return [];
    }
    result.push({ line: found, text });
    cursor = found + 1;
  }
  return result;
}
function computePropertyGroup(block, located) {
  let endLine = block.startLine;
  let indent = null;
  const lines = /* @__PURE__ */ new Set();
  for (let index = 1; index < located.length; index++) {
    const entry = located[index];
    if (!entry) {
      break;
    }
    if (isBlankLine(entry.text)) {
      break;
    }
    if (!isBlockPropertyLine(entry.text)) {
      break;
    }
    endLine = entry.line;
    indent ??= entry.text.match(/^[ \t]*/)?.[0] ?? "";
    lines.add(entry.line);
  }
  return { endLine, indent, lines };
}
function findBlockOwnEndLine(parsed, block) {
  let end = block.endLine;
  for (const childIndex of block.children) {
    const child = parsed.blocks[childIndex];
    if (child && child.startLine > block.startLine) {
      end = Math.min(end, child.startLine - 1);
    }
  }
  return end;
}

// src/core/blockSearch.ts
function splitTerms(query) {
  return query.trim().toLowerCase().split(/\s+/).filter((term) => term.length > 0);
}
function countSubtree(parsed, blockIndex) {
  let count = 0;
  const stack = [...parsed.blocks[blockIndex]?.children ?? []];
  while (stack.length > 0) {
    const index = stack.pop();
    if (index === void 0) {
      continue;
    }
    count++;
    stack.push(...parsed.blocks[index]?.children ?? []);
  }
  return count;
}
function findAnyId(block) {
  for (let index = 1; index < block.ownLines.length; index++) {
    const parsed = parseIdPropertyLine(block.ownLines[index] ?? "");
    if (parsed && parsed.value.length > 0) {
      return parsed.value;
    }
  }
  return void 0;
}
function scoreCandidate(titleLower, allInTitle, allInContent, terms) {
  if (terms.length === 0) {
    return 0;
  }
  const joined = terms.join(" ");
  if (allInTitle) {
    if (titleLower.trim() === joined) {
      return 100;
    }
    if (titleLower.trim().startsWith(joined)) {
      return 80;
    }
    return 60;
  }
  if (allInContent) {
    return 30;
  }
  return 0;
}
function headingLevelOf(title) {
  const match = /^(#{1,6})\s/.exec(title.trim());
  return match?.[1]?.length ?? 0;
}
function searchBlocks(index, options) {
  const terms = splitTerms(options.query);
  if (terms.length === 0 && !options.filePath) {
    return [];
  }
  const limit = Math.max(1, Math.min(options.limit ?? 10, 200));
  const paths = options.filePath ? [options.filePath] : [.../* @__PURE__ */ new Set([...index.listFiles(), ...options.overrides?.keys() ?? []])];
  const candidates = [];
  for (const path3 of paths) {
    const parsed = options.overrides?.get(path3) ?? index.getParsedFile(path3);
    if (!parsed) {
      continue;
    }
    for (let blockIndex = 0; blockIndex < parsed.blocks.length; blockIndex++) {
      const block = parsed.blocks[blockIndex];
      if (!block) {
        continue;
      }
      const title = getBlockTitle(block.ownLines[0] ?? "");
      const titleLower = title.toLowerCase();
      if (options.headingsOnly === true) {
        const level = headingLevelOf(title);
        if (level === 0) {
          continue;
        }
        if (options.headingLevel !== void 0 && level !== options.headingLevel) {
          continue;
        }
      }
      const allInTitle = terms.length === 0 || terms.every((term) => titleLower.includes(term));
      const contentText = options.includeContent === true && terms.length > 0 ? block.ownLines.join("\n").toLowerCase() : "";
      const allInContent = terms.length > 0 && options.includeContent === true && terms.every((term) => contentText.includes(term));
      if (!allInTitle && !allInContent) {
        continue;
      }
      let contentLine;
      let matchedIn = "title";
      if (!allInTitle) {
        matchedIn = "content";
        const located = locateOwnLines(parsed, block);
        contentLine = located.find(
          (entry, index2) => index2 > 0 && terms.every((term) => entry.text.toLowerCase().includes(term))
        )?.line;
      }
      const anyId = findAnyId(block);
      const uuid = block.id;
      const invalidId = anyId && !uuid ? anyId : void 0;
      candidates.push({
        path: path3,
        blockIndex,
        startLine: block.startLine,
        title,
        uuid,
        invalidId,
        needsId: anyId === void 0,
        pathText: buildBlockPath(parsed, blockIndex, {
          maxDepth: options.pathDepth ?? 3
        }),
        subtreeSize: countSubtree(parsed, blockIndex),
        matchedIn,
        contentLine,
        score: scoreCandidate(titleLower, allInTitle, allInContent, terms)
      });
    }
  }
  candidates.sort(
    (a, b) => b.score - a.score || a.path.localeCompare(b.path) || a.startLine - b.startLine
  );
  return candidates.slice(0, limit);
}

// src/core/idInsertionPatch.ts
function buildInsertPatch(lines, insertAfterLine, propertyLine) {
  return buildInsertLinesPatch(lines, insertAfterLine, [propertyLine]);
}
function buildInsertLinesPatch(lines, insertAfterLine, insertLines) {
  if (insertLines.length === 0) {
    const unchanged = lines[insertAfterLine] ?? "";
    return { oldText: unchanged, newText: unchanged };
  }
  const inserted = insertLines.join("\n");
  const fullText = lines.join("\n");
  let start = insertAfterLine;
  let end = insertAfterLine;
  let oldText = lines[insertAfterLine] ?? "";
  let occurrences = countLineBlockOccurrences(fullText, oldText);
  while (occurrences > 1) {
    if (start > 0) {
      start--;
    } else if (end < lines.length - 1) {
      end++;
    } else {
      break;
    }
    oldText = lines.slice(start, end + 1).join("\n");
    occurrences = countLineBlockOccurrences(fullText, oldText);
  }
  const before = lines.slice(start, insertAfterLine + 1).join("\n");
  const hasAfter = end > insertAfterLine;
  const after = hasAfter ? lines.slice(insertAfterLine + 1, end + 1).join("\n") : "";
  const newText = hasAfter ? `${before}
${inserted}
${after}` : `${before}
${inserted}`;
  return { oldText, newText };
}
function countLineBlockOccurrences(fullText, oldText) {
  if (oldText.length === 0) {
    return 0;
  }
  let count = 0;
  let from = 0;
  while (from <= fullText.length - oldText.length) {
    const found = fullText.indexOf(oldText, from);
    if (found === -1) {
      break;
    }
    const beforeOk = found === 0 || fullText[found - 1] === "\n";
    const after = found + oldText.length;
    const afterOk = after === fullText.length || fullText[after] === "\n";
    if (beforeOk && afterOk) {
      count++;
    }
    from = found + Math.max(1, oldText.length);
  }
  return count;
}

// src/core/idInsertion.ts
function buildIdInsertionPlan(parsed, blockIndex, options = {}) {
  const block = parsed.blocks[blockIndex];
  if (!block) {
    return { kind: "reject", reason: "no-block" };
  }
  const firstLine = parsed.lines[block.startLine] ?? "";
  const tabSize = options.tabSize ?? 4;
  const eol = options.eol ?? "\n";
  const located = locateOwnLines(parsed, block);
  if (located.length === 0) {
    return {
      kind: "reject",
      reason: "not-indexed",
      detail: "\u5757\u81EA\u8EAB\u884C\u4E0E\u539F\u6587\u65E0\u6CD5\u5BF9\u9F50"
    };
  }
  const propertyGroup = computePropertyGroup(block, located);
  const existingIds = collectExistingIds(located, propertyGroup, tabSize);
  if (existingIds.length > 0) {
    return { kind: "existing", ids: existingIds };
  }
  const blockLine = parseSourceBlockLine(firstLine);
  if (!blockLine) {
    return {
      kind: "reject",
      reason: block.parent === -1 ? "implicit" : "not-list-block"
    };
  }
  let uuid;
  if (options.uuid !== void 0) {
    const canonical = toCanonicalUuid(options.uuid);
    if (!canonical) {
      return { kind: "reject", reason: "invalid-uuid", detail: options.uuid };
    }
    uuid = canonical;
  } else {
    try {
      uuid = generateBlockUuid({
        isTaken: options.isUuidTaken,
        generate: options.generateUuid,
        maxAttempts: options.maxUuidAttempts
      });
    } catch (error) {
      return {
        kind: "reject",
        reason: "duplicate",
        detail: error instanceof Error ? error.message : String(error)
      };
    }
  }
  const firstLineFence = getOpeningFenceState(firstLine, tabSize);
  if (firstLineFence) {
    return planBlockEnd(parsed, block, blockLine, firstLineFence, uuid, eol, tabSize);
  }
  return planPropertyGroup(parsed, blockLine, propertyGroup, uuid, eol);
}
function collectExistingIds(located, propertyGroup, tabSize) {
  const ids = [];
  let fence = null;
  for (let index = 0; index < located.length; index++) {
    const entry = located[index];
    if (!entry) {
      continue;
    }
    if (index === 0) {
      fence = getOpeningFenceState(entry.text, tabSize);
      continue;
    }
    if (fence) {
      if (isClosingFence(entry.text, fence, tabSize)) {
        fence = null;
      }
      continue;
    }
    const opening = getOpeningFenceState(entry.text, tabSize);
    if (opening) {
      fence = opening;
      continue;
    }
    const parsedId = parseIdPropertyLine(entry.text);
    if (!parsedId) {
      continue;
    }
    ids.push({
      value: parsedId.value,
      line: entry.line,
      inPropertyGroup: propertyGroup.lines.has(entry.line),
      validUuid: isUuid(parsedId.value),
      warnings: []
    });
  }
  const multiple = ids.length > 1;
  for (const id of ids) {
    if (!id.validUuid) {
      id.warnings.push("invalid-id");
    }
    if (!id.inPropertyGroup) {
      id.warnings.push("id-not-in-property-group");
    }
    if (multiple) {
      id.warnings.push("multiple-ids");
    }
  }
  return ids;
}
function planPropertyGroup(parsed, blockLine, propertyGroup, uuid, eol) {
  const insertAfterLine = propertyGroup.endLine;
  const indent = propertyGroup.indent ?? `${blockLine.leadingWhitespace}  `;
  const propertyLine = formatIdPropertyLine(uuid, indent);
  const patch = buildInsertPatch(parsed.lines, insertAfterLine, propertyLine);
  return {
    kind: "insert",
    uuid,
    line: insertAfterLine + 1,
    propertyLine,
    insertText: propertyLine + eol,
    eol,
    position: "property-group",
    logseqCompatible: true,
    oldText: patch.oldText,
    newText: patch.newText
  };
}
function planBlockEnd(parsed, block, blockLine, fence, uuid, eol, tabSize) {
  const ownEndLine = findBlockOwnEndLine(parsed, block);
  let closed = false;
  for (let line = block.startLine + 1; line <= ownEndLine; line++) {
    if (isClosingFence(parsed.lines[line] ?? "", fence, tabSize)) {
      closed = true;
      break;
    }
  }
  if (!closed) {
    return { kind: "reject", reason: "unclosed-fence" };
  }
  const insertAfterLine = ownEndLine;
  const indent = `${blockLine.leadingWhitespace}  `;
  const propertyLine = formatIdPropertyLine(uuid, indent);
  const patch = buildInsertPatch(parsed.lines, insertAfterLine, propertyLine);
  return {
    kind: "insert",
    uuid,
    line: insertAfterLine + 1,
    propertyLine,
    insertText: propertyLine + eol,
    eol,
    position: "block-end",
    logseqCompatible: false,
    oldText: patch.oldText,
    newText: patch.newText
  };
}

// src/core/refAuditIds.ts
function hasZeroIndentId(parsed, block, id) {
  const blockIndent = parsed.lines[block.startLine]?.match(/^[ \t]*/)?.[0] ?? "";
  const idIndent = parsed.lines[id.line]?.match(/^[ \t]*/)?.[0] ?? "";
  return blockIndent.length === 0 && idIndent.length === 0;
}
function auditBlockIds(parsed, result, tabSize) {
  for (let blockIndex = 0; blockIndex < parsed.blocks.length; blockIndex++) {
    const block = parsed.blocks[blockIndex];
    if (!block) {
      continue;
    }
    const plan = buildIdInsertionPlan(parsed, blockIndex, {
      uuid: "00000000-0000-4000-8000-000000000000",
      tabSize
    });
    if (plan.kind !== "existing") {
      continue;
    }
    const firstLine = parsed.lines[block.startLine] ?? "";
    const fenceBlock = getOpeningFenceState(firstLine, tabSize) !== null;
    for (const id of plan.ids) {
      if (id.warnings.includes("multiple-ids")) {
        result.errors.push({
          severity: "error",
          code: "multiple-ids",
          message: t(
            "Block at line {0} has multiple id:: properties; it is ambiguous which one is authoritative.",
            block.startLine + 1
          ),
          line: block.startLine
        });
      }
      if (id.warnings.includes("invalid-id")) {
        result.warnings.push({
          severity: "warning",
          code: "invalid-id",
          message: t(
            "Block at line {0} has an id:: value that is not a standard UUID: `{1}`.",
            block.startLine + 1,
            id.value
          ),
          line: id.line
        });
      }
      if (id.warnings.includes("id-not-in-property-group")) {
        if (fenceBlock) {
          result.warnings.push({
            severity: "warning",
            code: "block-end-id",
            message: t(
              "Block at line {0} has its id:: after the code fence. Tine accepts this, but Logseq may not.",
              block.startLine + 1
            ),
            line: id.line
          });
        } else {
          result.errors.push({
            severity: "error",
            code: "id-not-in-property-group",
            message: t(
              "Block at line {0} has its id:: after body text or child blocks. Move it directly under the block first line.",
              block.startLine + 1
            ),
            line: id.line
          });
        }
      }
      if (uuidVersion(id.value) === 8) {
        result.warnings.push({
          severity: "warning",
          code: "runtime-v8-id",
          message: t(
            "Block at line {0} uses a v8-style UUID (`{1}`). It may be a Tine runtime ID rather than a persistent one.",
            block.startLine + 1,
            id.value
          ),
          line: id.line
        });
      }
      if (hasZeroIndentId(parsed, block, id)) {
        result.warnings.push({
          severity: "warning",
          code: "zero-indent-id",
          message: t(
            "Block at line {0} uses a zero-indent id:: (same indentation as the block bullet). Tine accepts it, but it is easy to break when the block moves.",
            block.startLine + 1
          ),
          line: id.line
        });
      }
    }
  }
}

// src/core/refAuditScan.ts
var STRICT_REFERENCE_PATTERN = /\(\(\s*([^()\n]*?)\s*\)\)|（（\s*([^（）\n]*?)\s*））/g;
function computeInlineCodeRanges2(line) {
  const ranges = [];
  let index = 0;
  while (index < line.length) {
    if (line[index] === "`") {
      const end = skipInlineCodeSpan(line, index);
      ranges.push([index, end]);
      index = end;
      continue;
    }
    index++;
  }
  return ranges;
}
function isInsideRanges2(ranges, position) {
  for (const [start, end] of ranges) {
    if (position >= start && position < end) {
      return true;
    }
  }
  return false;
}
function scanStrictReferences(lines, tabSize) {
  const references = [];
  let inFrontmatter = lines.length > 0 && (lines[0] ?? "").trim() === "---";
  let fence = null;
  for (let lineNumber = 0; lineNumber < lines.length; lineNumber++) {
    const line = lines[lineNumber] ?? "";
    if (inFrontmatter) {
      const trimmed = line.trim();
      if (lineNumber > 0 && (trimmed === "---" || trimmed === "...")) {
        inFrontmatter = false;
      }
      continue;
    }
    if (fence) {
      if (isClosingFence(line, fence, tabSize)) {
        fence = null;
      }
      continue;
    }
    const opening = getOpeningFenceState(line, tabSize);
    if (opening) {
      fence = opening;
      continue;
    }
    const inlineCodeRanges = computeInlineCodeRanges2(line);
    STRICT_REFERENCE_PATTERN.lastIndex = 0;
    let match;
    while ((match = STRICT_REFERENCE_PATTERN.exec(line)) !== null) {
      if (isInsideRanges2(inlineCodeRanges, match.index)) {
        continue;
      }
      const value = (match[1] ?? match[2] ?? "").trim();
      const before = line[match.index - 1];
      const after = line[match.index + match[0].length];
      const macro = /\{\{\s*embed\s*$/i.exec(line.slice(0, match.index));
      const prefixIndex = macro ? match.index - macro[0].length : match.index;
      const prefixChar = prefixIndex > 0 ? line[prefixIndex - 1] : void 0;
      references.push({
        line: lineNumber,
        column: match.index,
        endColumn: match.index + match[0].length,
        value,
        wrapped: before === "(" || before === "\uFF08" || after === ")" || after === "\uFF09",
        // `prefixChar` 为 undefined 表示整行以引用开头，属于合法写法。
        tightPrefix: prefixChar !== void 0 && !/\s/.test(prefixChar)
      });
    }
  }
  return references;
}

// src/core/refAudit.ts
function buildOwnLineIndex(parsed) {
  const lines = /* @__PURE__ */ new Set();
  for (const block of parsed.blocks) {
    lines.add(block.startLine);
    for (const entry of locateOwnLines(parsed, block)) {
      lines.add(entry.line);
    }
  }
  return lines;
}
function buildDefinitionMap(parsed, index) {
  const map = /* @__PURE__ */ new Map();
  const addFile2 = (path3, file) => {
    for (const [uuid, blockIndexes] of file.blocksById) {
      const list = map.get(uuid) ?? [];
      for (const blockIndex of blockIndexes) {
        const block = file.blocks[blockIndex];
        if (!block) {
          continue;
        }
        const firstLine = file.lines[block.startLine] ?? "";
        list.push({
          path: path3,
          blockIndex,
          startLine: block.startLine,
          implicit: parseSourceBlockLine(firstLine) === null,
          fenceBlock: getOpeningFenceState(firstLine) !== null
        });
      }
      map.set(uuid, list);
    }
  };
  addFile2(parsed.path, parsed);
  for (const path3 of index.listFiles()) {
    if (path3 === parsed.path) {
      continue;
    }
    const file = index.getParsedFile(path3);
    if (file) {
      addFile2(path3, file);
    }
  }
  return map;
}
function auditReferences(parsed, index, options = {}) {
  const tabSize = options.tabSize ?? 4;
  const result = {
    errors: [],
    warnings: [],
    referenceCount: 0,
    idCount: parsed.blocksById.size,
    malformedCount: 0,
    ok: true
  };
  const definitions = buildDefinitionMap(parsed, index);
  const references = scanStrictReferences(parsed.lines, tabSize);
  const ownLines = buildOwnLineIndex(parsed);
  const filter = options.blockIds && options.blockIds.length > 0 ? new Set(
    options.blockIds.map((value) => toCanonicalUuid(value)).filter((value) => value !== null)
  ) : void 0;
  for (const reference of references) {
    if (reference.wrapped) {
      result.malformedCount++;
      result.errors.push({
        severity: "error",
        code: "malformed-reference",
        message: t(
          "Line {0} contains a malformed block reference `{1}`: it is wrapped in extra parentheses.",
          reference.line + 1,
          `((${reference.value}))`
        ),
        line: reference.line
      });
      continue;
    }
    const canonical = toCanonicalUuid(reference.value);
    if (!canonical) {
      result.malformedCount++;
      result.errors.push({
        severity: "error",
        code: "malformed-reference",
        message: t(
          "Line {0} contains a malformed block reference `(({1}))`; the value is not a standard UUID.",
          reference.line + 1,
          reference.value
        ),
        line: reference.line
      });
      continue;
    }
    result.referenceCount++;
    if (reference.tightPrefix) {
      result.warnings.push({
        severity: "warning",
        code: "reference-tight-prefix",
        message: t(
          "Line {0}: the block reference `(({1}))` is not preceded by whitespace. Tine / Logseq only recognize a reference at the start of a line or right after a space (`{{embed ...}}` included), so this one will not render. Insert a space before it.",
          reference.line + 1,
          canonical
        ),
        line: reference.line,
        uuid: canonical
      });
    }
    if (filter && !filter.has(canonical)) {
      continue;
    }
    if (!ownLines.has(reference.line)) {
      result.warnings.push({
        severity: "warning",
        code: "reference-outside-block",
        message: t(
          "Line {0} is a reference outside any block. Tine / Logseq only treat `- ...` lines as blocks, so this reference has no block context. Prefix the line with `- ` if it should be a block.",
          reference.line + 1
        ),
        line: reference.line,
        uuid: canonical
      });
    }
    const targets = definitions.get(canonical) ?? [];
    if (targets.length === 0) {
      result.errors.push({
        severity: "error",
        code: "dangling-reference",
        message: t(
          "Line {0} references `{1}`, but no block defines that UUID.",
          reference.line + 1,
          canonical
        ),
        line: reference.line,
        uuid: canonical
      });
      continue;
    }
    if (targets.length > 1) {
      const locations = targets.map((target2) => `${target2.path}:${target2.startLine + 1}`).join(", ");
      result.errors.push({
        severity: "error",
        code: "duplicate-uuid",
        message: t(
          "UUID `{0}` is defined in {1} places ({2}); the reference is ambiguous.",
          canonical,
          targets.length,
          locations
        ),
        line: reference.line,
        uuid: canonical
      });
      continue;
    }
    const target = targets[0];
    if (!target) {
      continue;
    }
    if (target.implicit) {
      result.errors.push({
        severity: "error",
        code: "implicit-block-reference",
        message: t(
          "UUID `{0}` points to a page-leading implicit block without a `- ` prefix ({1}:{2}); Logseq does not treat it as a normal block.",
          canonical,
          target.path,
          target.startLine + 1
        ),
        line: reference.line,
        path: target.path,
        uuid: canonical
      });
    }
    if (target.fenceBlock) {
      result.warnings.push({
        severity: "warning",
        code: "block-end-id",
        message: t(
          "UUID `{0}` points to a block whose first line is a code fence ({1}:{2}); its id:: sits at the block end and Logseq may not parse it.",
          canonical,
          target.path,
          target.startLine + 1
        ),
        line: reference.line,
        path: target.path,
        uuid: canonical
      });
    }
    if (uuidVersion(canonical) === 8) {
      result.warnings.push({
        severity: "warning",
        code: "runtime-v8-id",
        message: t(
          "UUID `{0}` has the v8 shape, which looks like a Tine runtime ID rather than a persistent ID.",
          canonical
        ),
        line: reference.line,
        uuid: canonical
      });
    }
  }
  auditBlockIds(parsed, result, tabSize);
  result.ok = result.errors.length === 0;
  return result;
}

// src/core/lineSlice.ts
function alignToBlocks(parsed, startLine, endLine) {
  let alignedStart = startLine;
  let ownerOfStart = -1;
  for (let index = 0; index < parsed.blocks.length; index++) {
    const block = parsed.blocks[index];
    if (!block) {
      continue;
    }
    if (startLine >= block.startLine && startLine <= block.endLine) {
      if (ownerOfStart === -1 || block.indent >= (parsed.blocks[ownerOfStart]?.indent ?? -1)) {
        ownerOfStart = index;
      }
    }
  }
  if (ownerOfStart >= 0) {
    const owner = parsed.blocks[ownerOfStart];
    if (owner && owner.startLine < alignedStart) {
      alignedStart = owner.startLine;
    }
  }
  let alignedEnd = endLine;
  let ownerOfEnd = -1;
  for (let index = 0; index < parsed.blocks.length; index++) {
    const block = parsed.blocks[index];
    if (!block) {
      continue;
    }
    if (endLine >= block.startLine && endLine <= block.endLine) {
      if (ownerOfEnd === -1 || block.indent >= (parsed.blocks[ownerOfEnd]?.indent ?? -1)) {
        ownerOfEnd = index;
      }
    }
  }
  if (ownerOfEnd >= 0) {
    const owner = parsed.blocks[ownerOfEnd];
    if (owner && owner.endLine > alignedEnd) {
      alignedEnd = owner.endLine;
    }
  }
  const blockIndexes = [];
  for (let index = 0; index < parsed.blocks.length; index++) {
    const block = parsed.blocks[index];
    if (!block) {
      continue;
    }
    if (block.endLine < alignedStart || block.startLine > alignedEnd) {
      continue;
    }
    blockIndexes.push(index);
  }
  return { startLine: alignedStart, endLine: alignedEnd, blockIndexes };
}
function sliceLines(parsed, startLine, endLine, options = {}) {
  const total = parsed.lines.length;
  let from = Math.max(0, Math.min(startLine, endLine));
  let to = Math.min(total - 1, Math.max(startLine, endLine));
  if (from > to || total === 0) {
    return {
      startLine: 0,
      endLine: -1,
      expanded: false,
      lines: [],
      references: [],
      absoluteReferences: [],
      blockIndexes: []
    };
  }
  const expand = options.expandToBlockBoundary ?? true;
  let blockIndexes = [];
  const requestedFrom = from;
  const requestedTo = to;
  if (expand) {
    const aligned = alignToBlocks(parsed, from, to);
    from = Math.max(0, Math.min(aligned.startLine, total - 1));
    to = Math.min(total - 1, Math.max(aligned.endLine, from));
    blockIndexes = aligned.blockIndexes;
  } else {
    for (let index = 0; index < parsed.blocks.length; index++) {
      const block = parsed.blocks[index];
      if (!block) {
        continue;
      }
      if (block.endLine < from || block.startLine > to) {
        continue;
      }
      blockIndexes.push(index);
    }
  }
  const absoluteReferences = parsed.references.filter((hit) => hit.line >= from && hit.line <= to);
  const references = absoluteReferences.map((hit) => ({
    ...hit,
    line: hit.line - from
  }));
  return {
    startLine: from,
    endLine: to,
    expanded: from !== requestedFrom || to !== requestedTo,
    lines: parsed.lines.slice(from, to + 1),
    references,
    absoluteReferences,
    blockIndexes
  };
}

// src/core/noteOutline.ts
function computeSectionRanges(parsed) {
  const ranges = /* @__PURE__ */ new Map();
  const blocks = parsed.blocks;
  const nextAtLevel = new Array(7).fill(-1);
  for (let index = blocks.length - 1; index >= 0; index--) {
    const block = blocks[index];
    if (!block) {
      continue;
    }
    const title = getBlockTitle(block.ownLines[0] ?? "");
    const level = headingLevelOf(title);
    if (level === 0) {
      continue;
    }
    let endLine = parsed.lines.length - 1;
    for (let inner = 1; inner <= level; inner++) {
      const boundary = nextAtLevel[inner];
      if (boundary !== void 0 && boundary >= 0) {
        const boundaryBlock = blocks[boundary];
        if (boundaryBlock && boundaryBlock.startLine - 1 < endLine) {
          endLine = boundaryBlock.startLine - 1;
        }
      }
    }
    if (endLine < block.endLine) {
      endLine = block.endLine;
    }
    ranges.set(index, endLine);
    nextAtLevel[level] = index;
  }
  return ranges;
}
function countReferencesInRange(parsed, startLine, endLine) {
  const references = parsed.references;
  let low = 0;
  let high = references.length;
  while (low < high) {
    const mid = low + high >>> 1;
    const hit = references[mid];
    if (hit !== void 0 && hit.line < startLine) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }
  let total = 0;
  const distinct = /* @__PURE__ */ new Set();
  for (let index = low; index < references.length; index++) {
    const hit = references[index];
    if (!hit || hit.line > endLine) {
      break;
    }
    total++;
    distinct.add(hit.uuid);
  }
  return { total, distinct: distinct.size };
}
function buildNoteOutline(parsed, options = {}) {
  const limit = Math.max(1, Math.min(options.limit ?? 200, 500));
  const includeDescendants = options.includeDescendants ?? true;
  const ranges = computeSectionRanges(parsed);
  const headings = [];
  for (let index = 0; index < parsed.blocks.length; index++) {
    const block = parsed.blocks[index];
    if (!block) {
      continue;
    }
    const level = headingLevelOf(getBlockTitle(block.ownLines[0] ?? ""));
    if (level > 0) {
      headings.push({ blockIndex: index, level });
    }
  }
  const entries = [];
  const pushEntry = (blockIndex, level, kind) => {
    const block = parsed.blocks[blockIndex];
    if (!block) {
      return;
    }
    const rawTitle = getBlockTitle(block.ownLines[0] ?? "");
    const title = level > 0 ? stripHeadingMarks(rawTitle) : rawTitle;
    const endLine = includeDescendants ? ranges.get(blockIndex) ?? block.endLine : block.endLine;
    const { total, distinct } = countReferencesInRange(parsed, block.startLine, endLine);
    entries.push({
      level,
      startLine: block.startLine,
      endLine,
      title: title.trim(),
      referenceCount: total,
      distinctReferenceCount: distinct,
      childCount: block.children.length,
      kind
    });
  };
  if (headings.length === 0) {
    if (options.fallbackToBlocks ?? true) {
      for (let index = 0; index < parsed.blocks.length; index++) {
        pushEntry(index, 0, "block");
      }
    }
    return entries.slice(0, limit);
  }
  const collapseThreshold = options.collapseThreshold ?? 40;
  const collapseLevel = options.collapseLevel ?? 2;
  const autoCollapse = headings.length > collapseThreshold;
  const effectiveMaxLevel = options.maxLevel ?? (autoCollapse ? collapseLevel : Number.POSITIVE_INFINITY);
  for (const heading of headings) {
    if (heading.level <= effectiveMaxLevel) {
      pushEntry(heading.blockIndex, heading.level, "heading");
    }
  }
  if (entries.length === 0 && options.maxLevel === void 0 && headings.length > 0) {
    const shallowest = Math.min(...headings.map((heading) => heading.level));
    for (const heading of headings) {
      if (heading.level === shallowest) {
        pushEntry(heading.blockIndex, heading.level, "heading");
      }
    }
  }
  return entries.slice(0, limit);
}
function outlineWasCollapsed(parsed, options = {}) {
  if (options.maxLevel !== void 0) {
    return false;
  }
  const collapseThreshold = options.collapseThreshold ?? 40;
  const collapseLevel = options.collapseLevel ?? 2;
  let total = 0;
  let deeperThanCollapse = 0;
  for (const block of parsed.blocks) {
    const level = headingLevelOf(getBlockTitle(block.ownLines[0] ?? ""));
    if (level === 0) {
      continue;
    }
    total++;
    if (level > collapseLevel) {
      deeperThanCollapse++;
    }
  }
  return total > collapseThreshold && deeperThanCollapse > 0;
}
function renderOutline(entries, options = {}) {
  const indent = options.indent ?? true;
  const lines = [];
  for (const entry of entries) {
    const range = `${entry.startLine + 1}\u2013${entry.endLine + 1}`;
    const prefix = indent && entry.level > 1 ? "  ".repeat(entry.level - 1) : "";
    const marks = entry.level > 0 ? "#".repeat(entry.level) + " " : "";
    let meta = "";
    if (entry.distinctReferenceCount > 0) {
      meta = entry.referenceCount === entry.distinctReferenceCount ? `  ${entry.referenceCount} \u5904\u5F15\u7528` : `  ${entry.referenceCount} \u5904\u5F15\u7528\uFF08${entry.distinctReferenceCount} \u4E2A\u4E0D\u540C\u5757\uFF09`;
    }
    lines.push(`${range.padStart(11)}  ${prefix}${marks}${entry.title}${meta}`);
  }
  return lines.join("\n");
}

// index-store.ts
var fs = __toESM(require("node:fs"));
var path = __toESM(require("node:path"));
var INDEX_VERSION = 2;
var NOTE_DIR_NAMES = ["pages", "journals"];
var SKIP_DIRS = /* @__PURE__ */ new Set([
  "logseq",
  "assets",
  "dist",
  "node_modules",
  ".git",
  ".obsidian",
  ".recycle",
  ".tine-trash",
  "bak"
]);
function walkMarkdown(root) {
  const out = [];
  function visit(abs, rel) {
    let items;
    try {
      items = fs.readdirSync(abs, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of items) {
      if (e.name.startsWith("."))
        continue;
      const a = path.join(abs, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name))
          visit(a, r);
      } else if (e.name.toLowerCase().endsWith(".md")) {
        out.push({ abs: a, rel: r });
      }
    }
  }
  let rootItems;
  try {
    rootItems = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return out;
  }
  const noteDirs = [];
  for (const e of rootItems) {
    if (!e.isDirectory() || e.name.startsWith("."))
      continue;
    if (NOTE_DIR_NAMES.includes(e.name.toLowerCase()))
      noteDirs.push(e.name);
  }
  if (noteDirs.length > 0) {
    for (const name of noteDirs)
      visit(path.join(root, name), name);
    return out;
  }
  visit(root, "");
  return out;
}
function emptyIndex(root) {
  return {
    version: INDEX_VERSION,
    builtAt: 0,
    root,
    files: {},
    ids: {},
    refs: {},
    byFile: {}
  };
}
function addFile(index, entry) {
  let content;
  try {
    content = fs.readFileSync(entry.abs, "utf8");
  } catch {
    return;
  }
  const parsed = parseMarkdown(entry.rel, content, { tabSize: 4 });
  const ids = [];
  for (const uuid of parsed.blocksById.keys()) {
    ids.push(uuid);
    const list = index.ids[uuid];
    if (list) {
      if (!list.includes(entry.rel))
        list.push(entry.rel);
    } else {
      index.ids[uuid] = [entry.rel];
    }
  }
  const refs = [];
  for (const hit of parsed.references) {
    const list = index.refs[hit.uuid];
    if (list) {
      list.push([entry.rel, hit.line]);
    } else {
      index.refs[hit.uuid] = [[entry.rel, hit.line]];
    }
    if (!refs.includes(hit.uuid))
      refs.push(hit.uuid);
  }
  index.byFile[entry.rel] = { ids, refs };
}
function removeFileEntries(index, rel) {
  const rec = index.byFile[rel];
  if (!rec)
    return;
  for (const uuid of rec.ids) {
    const list = index.ids[uuid];
    if (!list)
      continue;
    const rest = list.filter((p) => p !== rel);
    if (rest.length > 0)
      index.ids[uuid] = rest;
    else
      delete index.ids[uuid];
  }
  for (const uuid of rec.refs) {
    const list = index.refs[uuid];
    if (!list)
      continue;
    const rest = list.filter(([p]) => p !== rel);
    if (rest.length > 0)
      index.refs[uuid] = rest;
    else
      delete index.refs[uuid];
  }
  delete index.byFile[rel];
}
function refreshIndex(root, prev, options = {}) {
  const startedAt = Date.now();
  const ttlMs = options.ttlMs ?? 3e4;
  const force = options.force ?? false;
  if (!force && prev && prev.version === INDEX_VERSION && prev.root === root && Date.now() - prev.builtAt < ttlMs) {
    return { index: prev, checked: 0, changed: 0, rebuilt: false, elapsedMs: 0 };
  }
  const entries = walkMarkdown(root);
  const current2 = {};
  for (const e of entries) {
    try {
      const st = fs.statSync(e.abs);
      current2[e.rel] = [Math.floor(st.mtimeMs), st.size];
    } catch {
    }
  }
  if (!prev || prev.version !== INDEX_VERSION || prev.root !== root) {
    const index2 = emptyIndex(root);
    for (const e of entries)
      addFile(index2, e);
    index2.files = current2;
    index2.builtAt = Date.now();
    return {
      index: index2,
      checked: entries.length,
      changed: entries.length,
      rebuilt: true,
      elapsedMs: Date.now() - startedAt
    };
  }
  const index = prev;
  let changed = 0;
  for (const rel of Object.keys(index.files)) {
    if (!(rel in current2)) {
      removeFileEntries(index, rel);
      delete index.files[rel];
      changed++;
    }
  }
  for (const e of entries) {
    const old = index.files[e.rel];
    const cur = current2[e.rel];
    if (!cur)
      continue;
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
function readIndex(cachePath) {
  try {
    const data = JSON.parse(fs.readFileSync(cachePath, "utf8"));
    if (data?.version !== INDEX_VERSION || typeof data.root !== "string")
      return null;
    return data;
  } catch {
    return null;
  }
}
function writeIndex(cachePath, index) {
  try {
    fs.mkdirSync(path.dirname(cachePath), { recursive: true });
    const tmp = `${cachePath}.tmp.${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(index));
    fs.renameSync(tmp, cachePath);
  } catch {
  }
}
function indexSizeKB(index) {
  return +(Buffer.byteLength(JSON.stringify(index)) / 1024).toFixed(0);
}

// cli.ts
function parseArgs(argv) {
  const [cmd = "help", ...rest] = argv;
  const positional = [];
  const opts = {};
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (!a.startsWith("--")) {
      positional.push(a);
      continue;
    }
    const key = a.slice(2);
    const next = rest[i + 1];
    if (next !== void 0 && !next.startsWith("--")) {
      opts[key] = next;
      i++;
    } else {
      opts[key] = true;
    }
  }
  return { cmd, positional, opts };
}
var str = (v) => typeof v === "string" ? v : void 0;
function num(v) {
  const s = str(v);
  if (s === void 0)
    return void 0;
  const n = Number(s);
  return Number.isFinite(n) ? n : void 0;
}
var DEFAULT_TTL_MS = 3e4;
function cachePathOf(opts) {
  return path2.resolve(str(opts.cache) ?? path2.join(os.homedir(), ".cache", "bri", "index.json"));
}
function loadIndex(root, cachePath, opts) {
  const prev = readIndex(cachePath);
  const ttlSeconds = num(opts.ttl);
  const result = refreshIndex(root, prev, {
    ttlMs: ttlSeconds !== void 0 ? ttlSeconds * 1e3 : DEFAULT_TTL_MS,
    force: !!opts.fresh || !!opts.rebuild
  });
  if (!prev || result.changed > 0 || result.rebuilt) {
    writeIndex(cachePath, result.index);
  }
  const note = result.rebuilt ? `\u7D22\u5F15\u5DF2\u91CD\u5EFA\uFF1A${result.checked} \u4E2A\u6587\u4EF6\uFF0C${result.elapsedMs}ms` : result.changed > 0 ? `\u7D22\u5F15\u5DF2\u66F4\u65B0\uFF1A${result.changed} \u4E2A\u6587\u4EF6\u53D8\u66F4\uFF0C${result.elapsedMs}ms` : result.checked === 0 ? "\u7D22\u5F15\u547D\u4E2D\u7F13\u5B58" : `\u7D22\u5F15\u5DF2\u6821\u9A8C\uFF1A${result.checked} \u4E2A\u6587\u4EF6\u65E0\u53D8\u66F4\uFF0C${result.elapsedMs}ms`;
  return { index: result.index, note };
}
function loadPartial(root, index, startRels, maxDepth) {
  const graph = new GraphIndex({ tabSize: 4 });
  const loaded = /* @__PURE__ */ new Set();
  let frontier = [...new Set(startRels)].filter((r) => r.length > 0);
  for (let depth = 0; depth <= maxDepth && frontier.length > 0; depth++) {
    const next = [];
    for (const rel of frontier) {
      if (loaded.has(rel))
        continue;
      loaded.add(rel);
      let content;
      try {
        content = fs2.readFileSync(path2.join(root, rel), "utf8");
      } catch {
        continue;
      }
      graph.updateFile(rel, content);
      if (depth === maxDepth)
        continue;
      const parsed = graph.getParsedFile(rel);
      if (!parsed)
        continue;
      for (const hit of parsed.references) {
        for (const target of index.ids[hit.uuid] ?? []) {
          if (!loaded.has(target))
            next.push(target);
        }
      }
    }
    frontier = next;
  }
  return graph;
}
async function loadFull(root) {
  const entries = walkMarkdown(root);
  const graph = new GraphIndex({ tabSize: 4 });
  const contents = /* @__PURE__ */ new Map();
  for (const e of entries) {
    try {
      contents.set(e.rel, fs2.readFileSync(e.abs, "utf8"));
    } catch {
    }
  }
  await graph.rebuild(
    entries.map((e) => e.rel),
    (rel) => Promise.resolve(contents.get(rel) ?? "")
  );
  return graph;
}
function resolveRel(index, input) {
  let p = input.replace(/\\/g, "/").replace(/^\.\//, "");
  if (path2.isAbsolute(p)) {
    const rel = path2.relative(index.root, p).replace(/\\/g, "/");
    if (!rel.startsWith(".."))
      return rel;
  }
  if (index.files[p])
    return p;
  for (const dir of NOTE_DIR_NAMES) {
    const candidate = `${dir}/${p}`;
    if (index.files[candidate])
      return candidate;
  }
  const hit = Object.keys(index.files).find((f) => f === p || f.endsWith(`/${p}`));
  return hit ?? p;
}
function printHelp() {
  console.log(`bri \u2014 \u5757\u5F15\u7528\u89E3\u8BFB\u5DE5\u5177\uFF08Tine / Logseq\uFF09

\u7528\u6CD5:
  bri <\u547D\u4EE4> [\u53C2\u6570] --root <\u7B14\u8BB0\u5E93\u6839\u76EE\u5F55> [--cache <\u7D22\u5F15\u6587\u4EF6>] [--fresh]

\u547D\u4EE4:
  index                       \u91CD\u5EFA\u7D22\u5F15
  stats                       \u7D22\u5F15\u4E0E\u7B14\u8BB0\u5E93\u7EDF\u8BA1
  blockRef <uuid...>          \u6309 UUID \u8BFB\u5757\u53CA\u5168\u90E8\u5B50\u5757\uFF08--compact --depth N\uFF09
  blockRef --file X --start N --end M
                              \u6309\u884C\u8BFB\u4E00\u8282\uFF08\u8303\u56F4\u5185\u5F15\u7528\u5C31\u5730\u5C55\u5F00\uFF0C--end \u7701\u7565\u5219\u8BFB\u5230\u672B\u5C3E\uFF09
  blockNote <\u6587\u4EF6>            \u6574\u7BC7\u5C55\u5F00\u5757\u5F15\u7528\uFF08--max N\uFF09
  blockNote <\u6587\u4EF6> --summary  \u5F15\u7528\u89C4\u6A21\u6458\u8981\uFF08\u4E0D\u5C55\u5F00\uFF0C\u901A\u5E38\u8FDC\u4F4E\u4E8E\u8F93\u51FA\u4E0A\u9650\uFF09
  blockBacklinks <uuid>       \u67E5\u8C01\u5F15\u7528\u4E86\u8FD9\u4E2A\u5757
  blockFind --query X         \u641C\u5757\uFF08--file P --limit N\uFF09
  blockFind --file X --outline
                              \u7B14\u8BB0\u76EE\u5F55\uFF08\u884C\u8303\u56F4 + \u5F15\u7528\u6570\uFF0C--outline-depth N\uFF09
  blockFind --file X --headings --level N
                              \u6807\u9898\u6E05\u5355\uFF08\u53EA\u8981\u7B2C N \u7EA7\uFF09
  blockCheck <\u6587\u4EF6>           \u5BA1\u8BA1 id:: \u4E0E\u5F15\u7528
  blockNewId [--count N]      \u751F\u6210\u65B0\u7684\u5757 ID \u4E0E\u5F15\u7528\u6587\u672C

\u5C42\u7EA7\u53C2\u6570\uFF08\u8BED\u4E49\u76F8\u53CD\uFF0C\u4E0D\u8981\u6DF7\u7528\uFF09:
  --level N           \u914D --headings\uFF1A**\u53EA\u8981**\u7B2C N \u7EA7\uFF08\u7CBE\u786E\u5339\u914D\uFF09
  --outline-depth N   \u914D --outline\uFF1A**\u5217\u5230**\u7B2C N \u7EA7\uFF08\u4E0A\u9650\u5339\u914D\uFF09

\u901A\u7528\u53C2\u6570:
  --root <\u76EE\u5F55>   \u7B14\u8BB0\u5E93\u6839\u76EE\u5F55\uFF08\u9ED8\u8BA4\u5F53\u524D\u76EE\u5F55\uFF0C\u6216\u73AF\u5883\u53D8\u91CF BRI_ROOT\uFF09
  --cache <\u6587\u4EF6>  \u7D22\u5F15\u6587\u4EF6\u4F4D\u7F6E\uFF08\u9ED8\u8BA4 ~/.cache/bri/index.json\uFF09
  --ttl <\u79D2>      \u7D22\u5F15\u7F13\u5B58\u6709\u6548\u671F\uFF0C\u9ED8\u8BA4 30 \u79D2
  --fresh         \u5F3A\u5236\u6821\u9A8C\u7D22\u5F15\uFF08\u8DF3\u8FC7 TTL\uFF09
`);
}
async function main() {
  const { cmd, positional, opts } = parseArgs(process.argv.slice(2));
  if (cmd === "help" || cmd === "--help" || cmd === "-h") {
    printHelp();
    return;
  }
  const root = path2.resolve(str(opts.root) ?? process.env.BRI_ROOT ?? process.cwd());
  const cachePath = cachePathOf(opts);
  switch (cmd) {
    case "index": {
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
            builtAt: new Date(index.builtAt).toISOString()
          },
          null,
          2
        )
      );
      return;
    }
    case "stats": {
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
            builtAt: new Date(index.builtAt).toISOString()
          },
          null,
          2
        )
      );
      return;
    }
    case "blockRef": {
      let { index, note } = loadIndex(root, cachePath, opts);
      const maxDepth = num(opts.depth) ?? 3;
      if (str(opts.file) && opts.start !== void 0) {
        const lineRel = resolveRel(index, str(opts.file));
        if (!index.files[lineRel])
          throw new Error(`\u672A\u627E\u5230\u6587\u4EF6: ${lineRel}`);
        const lineContent = fs2.readFileSync(path2.join(root, lineRel), "utf8");
        const lineParsed = parseMarkdown(lineRel, lineContent, { tabSize: 4 });
        const startLine = Math.max(0, (num(opts.start) ?? 1) - 1);
        if (startLine >= lineParsed.lines.length) {
          throw new Error(
            `\u8D77\u59CB\u884C ${startLine + 1} \u8D85\u51FA\u8BE5\u7B14\u8BB0\uFF08\u5171 ${lineParsed.lines.length} \u884C\uFF09`
          );
        }
        const endValue = num(opts.end);
        const endLine = endValue !== void 0 ? Math.max(0, endValue - 1) : Math.max(0, lineParsed.lines.length - 1);
        const slice = sliceLines(lineParsed, startLine, endLine);
        if (slice.lines.length === 0) {
          throw new Error(`\u8BF7\u6C42\u7684\u884C\u8303\u56F4\u8D85\u51FA\u8BE5\u7B14\u8BB0\uFF08\u5171 ${lineParsed.lines.length} \u884C\uFF09`);
        }
        const lineStart = [lineRel];
        for (const hit of slice.references) {
          for (const target of index.ids[hit.uuid] ?? [])
            lineStart.push(target);
        }
        const lineGraph = loadPartial(root, index, lineStart, maxDepth);
        const lineBudget = num(opts.max) ?? 2e4;
        const lineResult = buildExpandedNoteWithBudget(
          { lines: slice.lines, references: slice.references },
          {
            includeHeader: false,
            maxChars: lineBudget,
            resolve: (uuid) => resolveBlock(lineGraph, uuid, {
              includeChildren: true,
              maxDepth,
              maxChars: Math.min(lineBudget, 8e3)
            }).text
          }
        );
        const header = [
          `${lineRel} \u7B2C ${slice.startLine + 1}\u2013${slice.endLine + 1} \u884C\uFF08\u5171 ${slice.lines.length} \u884C\uFF09`,
          slice.expanded ? "\uFF08\u5DF2\u5BF9\u9F50\u5230\u5B8C\u6574\u5757\u8FB9\u754C\uFF09" : "",
          `\u672C\u8303\u56F4\u5185 ${slice.absoluteReferences.length} \u5904\u5F15\u7528\uFF0C\u5C55\u5F00 ${lineResult.expandedCount} \u5904\u3002`
        ].filter(Boolean).join("\n");
        if (opts.verbose)
          console.error(`[${note}]`);
        console.log(header + "\n\n" + lineResult.text);
        if (lineResult.skipped.length > 0) {
          console.error(
            `
[\u9884\u7B97\u4E0D\u8DB3\uFF0C${lineResult.skipped.length} \u5904\u5F15\u7528\u672A\u5C55\u5F00\u3002\u7F29\u5C0F\u884C\u8303\u56F4\uFF0C\u6216\u7528 blockRef \u6309 UUID \u5355\u72EC\u8BFB\u3002]`
          );
        }
        return;
      }
      const uuids = positional.map((s) => s.replace(/^\(\(|\)\)$/g, "").trim().toLowerCase());
      if (uuids.length === 0) {
        if (str(opts.file)) {
          throw new Error(
            '\u6309\u884C\u8BFB\u9700\u8981 --start\uFF1A\u4F8B\u5982 blockRef --file "pages/\u67D0\u7B14\u8BB0.md" --start 100 --end 120'
          );
        }
        throw new Error("\u9700\u8981\u81F3\u5C11\u4E00\u4E2A UUID\uFF0C\u6216\u7528 --file + --start \u6309\u884C\u8BFB");
      }
      let rels = [];
      const missing = [];
      for (const u of uuids) {
        const list = index.ids[u];
        if (list && list.length > 0)
          rels.push(...list);
        else
          missing.push(u);
      }
      if (missing.length > 0 && !opts.fresh) {
        ({ index, note } = loadIndex(root, cachePath, { ...opts, fresh: true }));
        rels = [];
        missing.length = 0;
        for (const u of uuids) {
          const list = index.ids[u];
          if (list && list.length > 0)
            rels.push(...list);
          else
            missing.push(u);
        }
      }
      const graph = loadPartial(root, index, rels, maxDepth);
      const results = resolveBlocks(graph, uuids, {
        includeChildren: !opts.compact,
        compact: !!opts.compact,
        maxDepth,
        maxChars: num(opts.max) ?? 6e4
      });
      if (opts.verbose)
        console.error(`[${note}]`);
      const sections = [];
      for (const r of results) {
        sections.push(r.text);
      }
      if (missing.length > 0) {
        sections.push(
          `\u4EE5\u4E0B UUID \u5728\u7B14\u8BB0\u5E93\u4E2D\u4E0D\u5B58\u5728\uFF08\u53EF\u80FD\u662F\u8FC7\u671F\u5F15\u7528\uFF09\uFF1A
${missing.map((u) => `- ${u}`).join("\n")}`
        );
      }
      console.log(sections.join("\n\n"));
      return;
    }
    case "blockNote": {
      const { index, note } = loadIndex(root, cachePath, opts);
      const rel = resolveRel(index, positional[0] ?? "");
      if (!index.files[rel])
        throw new Error(`\u672A\u627E\u5230\u6587\u4EF6: ${rel}`);
      const content = fs2.readFileSync(path2.join(root, rel), "utf8");
      const parsed = parseMarkdown(rel, content, { tabSize: 4 });
      const start = [rel];
      for (const hit of parsed.references) {
        for (const target of index.ids[hit.uuid] ?? [])
          start.push(target);
      }
      const maxDepth = num(opts.depth) ?? 3;
      const graph = loadPartial(root, index, start, maxDepth);
      if (opts.summary) {
        const parts = [
          `# ${rel}`,
          `${parsed.lines.length} \u884C\u539F\u6587\uFF0C\u5171 ${parsed.references.length} \u5904\u5757\u5F15\u7528\u3002`
        ];
        if (parsed.references.length === 0) {
          parts.push("\u8FD9\u7BC7\u7B14\u8BB0\u6CA1\u6709\u5757\u5F15\u7528\u3002");
          console.log(parts.join("\n\n"));
          return;
        }
        parts.push(
          "\u6BCF\u5904\u5F15\u7528\u53EA\u7ED9\u76EE\u6807\u5757\u9996\u884C\u4E0E\u89C4\u6A21\u3002\u8981\u8BFB\u5168\u6587\u7528 blockRef \u4F20 UUID\uFF0C\u6216\u6309\u884C\u8BFB\u7528 --start/--end\u3002"
        );
        const items = [];
        for (const hit of parsed.references) {
          const targets = index.ids[hit.uuid] ?? [];
          if (targets.length === 0) {
            items.push(`- \u7B2C ${hit.line + 1} \u884C \`${hit.uuid}\` \u2192 \u26A0 \u76EE\u6807\u5757\u4E0D\u5B58\u5728`);
            continue;
          }
          const targetRel = targets[0];
          const targetParsed = graph.getParsedFile(targetRel);
          if (!targetParsed) {
            items.push(`- \u7B2C ${hit.line + 1} \u884C \`${hit.uuid}\` \u2192 \uFF08\u5757\u6570\u636E\u7F3A\u5931\uFF09`);
            continue;
          }
          const blockIndex = (targetParsed.blocksById.get(hit.uuid) ?? [])[0];
          if (blockIndex === void 0) {
            items.push(`- \u7B2C ${hit.line + 1} \u884C \`${hit.uuid}\` \u2192 \u26A0 \u76EE\u6807\u5757\u4E0D\u5B58\u5728`);
            continue;
          }
          const block = targetParsed.blocks[blockIndex];
          const title = block ? getBlockTitle(block.ownLines[0] ?? "") : "";
          const size = block ? measureSubtree(targetParsed, blockIndex) : { lines: 0, chars: 0 };
          const childCount = block ? block.children.length : 0;
          const dup = targets.length > 1 ? `\uFF08\u53E6\u6709 ${targets.length - 1} \u5904\u91CD\u590D\u5B9A\u4E49\uFF09` : "";
          items.push(
            `- \u7B2C ${hit.line + 1} \u884C \`${hit.uuid}\` \u2192 ${title} (${childCount} \u5B50\u5757, ${size.chars} \u5B57\u7B26)${dup}`
          );
        }
        parts.push(items.join("\n"));
        const body = parts.join("\n\n");
        const cap = 20600;
        if (body.length > cap) {
          const kept = body.slice(0, cap);
          const lastBreak = kept.lastIndexOf("\n");
          const clipped = lastBreak > 0 ? kept.slice(0, lastBreak) : kept;
          const shown = clipped.split("\n").filter((l) => l.startsWith("- \u7B2C ")).length;
          console.log(
            clipped + `

\u26A0 \u5171 ${parsed.references.length} \u5904\u5F15\u7528\uFF0C\u53EA\u663E\u793A\u4E86 ${shown} \u5904\uFF08\u8F93\u51FA\u4E0A\u9650\uFF09\u3002\u8981\u770B\u5B8C\u6574\u6E05\u5355\uFF0C\u6309\u884C\u5206\u6BB5\u8BFB\u8FD9\u7BC7\u7B14\u8BB0\uFF0C\u6216\u7528 blockRef \u9010\u4E2A\u8BFB\u3002`
          );
          return;
        }
        if (opts.verbose)
          console.error(`[${note}]`);
        console.log(body);
        return;
      }
      const budget = num(opts.max) ?? 6e4;
      const result = buildExpandedNoteWithBudget(
        { lines: parsed.lines, references: parsed.references },
        {
          includeHeader: true,
          fileName: rel,
          maxChars: budget,
          resolve: (uuid) => resolveBlock(graph, uuid, {
            includeChildren: true,
            maxDepth,
            maxChars: Math.min(budget, 8e3)
          }).text
        }
      );
      if (opts.verbose)
        console.error(`[${note}]`);
      console.log(result.text);
      if (result.skipped.length > 0) {
        console.error(
          `
[\u9884\u7B97\u4E0D\u8DB3\uFF0C${result.skipped.length} \u5904\u5F15\u7528\u672A\u5C55\u5F00\uFF0C\u884C\u53F7\uFF1A${result.skipped.map((s) => s.line + 1).join(", ")}]`
        );
      }
      return;
    }
    case "blockBacklinks": {
      const { index, note } = loadIndex(root, cachePath, opts);
      const uuid = (positional[0] ?? "").replace(/^\(\(|\)\)$/g, "").trim().toLowerCase();
      const refs = index.refs[uuid] ?? [];
      if (opts.verbose)
        console.error(`[${note}]`);
      if (refs.length === 0) {
        console.log(`\u6CA1\u6709\u627E\u5230\u5F15\u7528 ${uuid} \u7684\u5730\u65B9\u3002`);
        return;
      }
      const byFile = /* @__PURE__ */ new Map();
      for (const [rel, line] of refs) {
        const list = byFile.get(rel) ?? [];
        list.push(line);
        byFile.set(rel, list);
      }
      const out = [`${uuid} \u88AB ${refs.length} \u5904\u5F15\u7528\uFF1A`, ""];
      for (const [rel, lines] of byFile) {
        out.push(`## ${rel}\uFF08${lines.length} \u5904\uFF09`);
        let fileLines = [];
        try {
          fileLines = fs2.readFileSync(path2.join(root, rel), "utf8").split("\n");
        } catch {
        }
        for (const line of lines.sort((a, b) => a - b)) {
          const text = (fileLines[line] ?? "").trim().slice(0, 160);
          out.push(`- \u7B2C ${line + 1} \u884C${text ? `\uFF1A${text}` : ""}`);
        }
        out.push("");
      }
      console.log(out.join("\n"));
      return;
    }
    case "blockFind": {
      const { index, note } = loadIndex(root, cachePath, opts);
      if (opts.verbose)
        console.error(`[${note}]`);
      const query = str(opts.query) ?? positional[0] ?? "";
      const limit = num(opts.limit) ?? 20;
      const headingsOnly = !!opts.headings;
      const headingLevel = num(opts.level);
      const fileOpt = str(opts.file);
      if (opts.outline) {
        if (!fileOpt) {
          throw new Error('\u76EE\u5F55\u6A21\u5F0F\u9700\u8981 --file\uFF1A\u4F8B\u5982 --file "pages/\u67D0\u7B14\u8BB0.md" --outline');
        }
        const outlineRel = resolveRel(index, fileOpt);
        if (!index.files[outlineRel])
          throw new Error(`\u672A\u627E\u5230\u6587\u4EF6: ${outlineRel}`);
        const outlineContent = fs2.readFileSync(path2.join(root, outlineRel), "utf8");
        const outlineParsed = parseMarkdown(outlineRel, outlineContent, { tabSize: 4 });
        const outlineDepth = num(opts["outline-depth"]);
        const outlineOptions = {
          limit: num(opts.limit) ?? 200,
          maxLevel: outlineDepth !== void 0 && outlineDepth >= 1 ? Math.min(Math.trunc(outlineDepth), 6) : void 0
        };
        const entries = buildNoteOutline(outlineParsed, outlineOptions);
        const collapsed = outlineWasCollapsed(outlineParsed, outlineOptions);
        if (entries.length === 0) {
          console.log("\u8BE5\u7B14\u8BB0\u6CA1\u6709\u6807\u9898\uFF0C\u4E5F\u6CA1\u6709\u53EF\u5217\u7684\u5757\u3002");
          return;
        }
        const head = [
          `${outlineRel}\uFF1A${entries.length} \u6761\uFF0C${outlineParsed.lines.length} \u884C\uFF0C\u5171 ${outlineParsed.references.length} \u5904\u5757\u5F15\u7528\u3002`,
          "\u683C\u5F0F\uFF1A`\u8D77\u59CB\u884C\u2013\u7ED3\u675F\u884C  # \u5C42\u7EA7 \u6807\u9898  \u5F15\u7528\u6570`\u3002\u628A\u884C\u8303\u56F4\u4EA4\u7ED9 blockRef --file --start/--end \u5373\u53EF\u7CBE\u8BFB\u90A3\u4E00\u8282\u3002"
        ];
        if (collapsed) {
          head.push(
            "\u8BE5\u7B14\u8BB0\u6807\u9898\u8F83\u591A\uFF0C\u53EA\u5217\u5230\u524D\u51E0\u7EA7\u3002\u8981\u770B\u66F4\u6DF1\u7684\u5C42\u7EA7\uFF0C\u52A0 --outline-depth 3\uFF08\u6216 4\uFF09\u3002"
          );
        }
        if (opts.verbose)
          console.error(`[${note}]`);
        console.log(head.join("\n") + "\n\n" + renderOutline(entries));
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
          limit
        });
      } else {
        if (query.trim().length === 0) {
          throw new Error("\u5168\u5E93\u641C\u7D22\u9700\u8981 --query\uFF1B\u53EA\u5217\u67D0\u7BC7\u7B14\u8BB0\u7684\u5927\u7EB2\u8BF7\u52A0 --file");
        }
        const graph = await loadFull(root);
        hits = searchBlocks(graph, { query, headingsOnly, headingLevel, limit });
      }
      if (hits.length === 0) {
        console.log("\u6CA1\u6709\u5339\u914D\u7684\u5757\u3002");
        return;
      }
      hits.forEach((h, i) => {
        const id = h.uuid ? `id: ${h.uuid}` : h.invalidId ? `\u975E\u6CD5 id: ${h.invalidId}` : "no id";
        const where = h.pathText ? `  \u2039 ${h.pathText}` : "";
        console.log(`${i + 1}. ${h.path}:${h.startLine + 1}  ${h.title}  [${id}]${where}`);
      });
      return;
    }
    case "blockCheck": {
      const { index, note } = loadIndex(root, cachePath, opts);
      const rel = resolveRel(index, positional[0] ?? "");
      if (!index.files[rel])
        throw new Error(`\u672A\u627E\u5230\u6587\u4EF6: ${rel}`);
      const graph = await loadFull(root);
      const parsed = graph.getParsedFile(rel);
      if (!parsed)
        throw new Error(`\u672A\u627E\u5230\u6587\u4EF6: ${rel}`);
      const audit = auditReferences(parsed, graph, {});
      if (opts.verbose)
        console.error(`[${note}]`);
      console.log(JSON.stringify({ file: rel, ...audit }, null, 2));
      return;
    }
    case "blockNewId": {
      const { index } = loadIndex(root, cachePath, opts);
      const count = Math.max(1, Math.min(num(opts.count) ?? 1, 20));
      const out = [];
      for (let i = 0; i < count; i++) {
        const uuid = generateBlockUuid({ isTaken: (u) => !!index.ids[u] });
        out.push(
          [
            `uuid: ${uuid}`,
            `id \u884C: ${formatIdPropertyLine(uuid, "  ")}`,
            `\u884C\u5185\u5F15\u7528: ${formatBlockRef(uuid)}`,
            `\u5D4C\u5165\u5F15\u7528: ${formatBlockRef(uuid, "embed")}`
          ].join("\n")
        );
      }
      console.log(out.join("\n\n"));
      return;
    }
    default:
      throw new Error(`\u672A\u77E5\u547D\u4EE4\uFF1A${cmd}\uFF08\u7528 bri help \u67E5\u770B\uFF09`);
  }
}
main().catch((err) => {
  console.error(`\u9519\u8BEF\uFF1A${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
