import { matchBlockClose, matchContainer, type ContainerOpen } from "./container";

/**
 * Source map for resolving containers.
 *
 * Obsidian renders a note one section at a time and hands a post-processor only
 * the section being rendered, so "which container does this block belong to?"
 * cannot be answered from the DOM: sibling sections may not be rendered yet, or
 * may be detached because they are off-screen. It is answered here from the
 * document source instead — an index of every fenced code block, plus the closed
 * `::name ... ::` regions — which is deterministic and independent of render
 * order and timing.
 */

/** A fenced code block inside a container region. */
export interface ContainerBlock {
	/** Line of the opening fence. */
	lineStart: number;
	/** Line of the closing fence. */
	lineEnd: number;
	/** Fence info string exactly as written in the source (language, filename, highlights, directives). */
	info: string;
	/** Verbatim source of the block, opening fence through closing fence. */
	source: string;
}

/** A closed, top-level `::name ... ::` region. */
export interface ContainerRegion {
	openerLine: number;
	closerLine: number;
	open: ContainerOpen;
	/** Fenced code blocks between the markers, in source order. */
	blocks: ContainerBlock[];
	/** Opener text and body source — changes whenever the region's content changes. */
	signature: string;
	/** Position of the opener among all lines with identical trimmed text. */
	ordinal: number;
}

export interface SourceMap {
	lines: string[];
	/** For each line: the opening-fence line of the fenced block it belongs to (a fence maps to itself), else -1. */
	fenceOf: number[];
	/** Info string of each opening fence, indexed by its line. */
	fenceInfo: string[];
	/** Closing-fence line of each opening fence, indexed by its line. */
	fenceClose: number[];
	/** Lines before this index are YAML frontmatter; 0 when the note has none. */
	frontmatterEnd: number;
	/** Closed top-level regions, in source order. */
	regions: ContainerRegion[];
}

const FENCE_OPEN_RE = /^[ \t]*([`~]{3,})(.*)$/;
const FENCE_CLOSE_RE = /^[ \t]*([`~]{3,})[ \t]*$/;
/** Blockquote prefixes, so `> ```js` is still recognised as a fence. */
const QUOTE_PREFIX_RE = /^(?:[ \t]*>[ \t]?)+/;
const INDENTED_CODE_RE = /^(?: {4}|\t)/;
const BLOCKQUOTE_RE = /^[ \t]*>/;

function unquote(line: string): string {
	return line.replace(QUOTE_PREFIX_RE, "");
}

function frontmatterEnd(lines: string[]): number {
	if (lines[0]?.trim() !== "---") return 0;
	for (let i = 1; i < lines.length; i++) {
		if (lines[i].trim() === "---") return i + 1;
	}
	return 0;
}

function indexFences(
	lines: string[],
	frontmatterEnd: number,
): Pick<SourceMap, "fenceOf" | "fenceInfo" | "fenceClose"> {
	const count = lines.length;
	const fenceOf = new Array<number>(count).fill(-1);
	const fenceInfo = new Array<string>(count).fill("");
	const fenceClose = new Array<number>(count).fill(-1);
	let open = -1;
	let marker = "";
	for (let i = frontmatterEnd; i < count; i++) {
		const body = unquote(lines[i]);
		if (open >= 0) {
			fenceOf[i] = open;
			const close = body.match(FENCE_CLOSE_RE);
			if (close && close[1][0] === marker[0] && close[1].length >= marker.length) {
				fenceClose[open] = i;
				open = -1;
			}
			continue;
		}
		const openMatch = body.match(FENCE_OPEN_RE);
		// A backtick fence's info string may not contain backticks.
		if (openMatch && !(openMatch[1][0] === "`" && openMatch[2].includes("`"))) {
			open = i;
			marker = openMatch[1];
			fenceOf[i] = i;
			fenceInfo[i] = openMatch[2].trim();
		}
	}
	// An unclosed fence runs to the end of the note.
	if (open >= 0) fenceClose[open] = count - 1;
	return { fenceOf, fenceInfo, fenceClose };
}

interface Span {
	openerLine: number;
	closerLine: number;
	open: ContainerOpen;
}

/**
 * Closed top-level container regions.
 *
 * Markers inside fenced code are literal and ignored. A region left open is not a
 * container, and everything after it is free. A closed region nested inside
 * another closed region is not rendered on its own — its blocks belong to the
 * outer one — because containers do not nest.
 */
function matchRegions(lines: string[], fenceOf: number[], frontmatterEnd: number): Span[] {
	const closed: Span[] = [];
	const open: Span[] = [];
	for (let i = frontmatterEnd; i < lines.length; i++) {
		if (fenceOf[i] >= 0) continue;
		// Four spaces of indentation outside a blockquote is an indented code block, not a marker.
		if (INDENTED_CODE_RE.test(lines[i]) && !BLOCKQUOTE_RE.test(lines[i])) continue;
		const trimmed = lines[i].trim();
		const opener = matchContainer(trimmed);
		if (opener) {
			open.push({ openerLine: i, closerLine: -1, open: opener });
			continue;
		}
		const closer = matchBlockClose(trimmed);
		if (!closer || open.length === 0) continue;
		const top = open[open.length - 1];
		if (top.open.colons <= closer.colons) {
			top.closerLine = i;
			closed.push(open.pop() as Span);
		}
	}

	// Regions close in nesting order; walk them in source order so that each
	// one meets the region it sits in.
	const topLevel: Span[] = [];
	const enclosing: Span[] = [];
	for (const span of [...closed].sort((a, b) => a.openerLine - b.openerLine)) {
		while (enclosing.length > 0 && enclosing[enclosing.length - 1].closerLine < span.openerLine) {
			enclosing.pop();
		}
		if (enclosing.length === 0) topLevel.push(span);
		enclosing.push(span);
	}
	return topLevel;
}

/** Index of the region containing `line`, or -1. Regions are sorted and do not overlap. */
function regionIndexAt(regions: ContainerRegion[], line: number): number {
	let low = 0;
	let high = regions.length - 1;
	let found = -1;
	while (low <= high) {
		const mid = (low + high) >> 1;
		if (regions[mid].openerLine <= line) {
			found = mid;
			low = mid + 1;
		} else {
			high = mid - 1;
		}
	}
	return found >= 0 && line <= regions[found].closerLine ? found : -1;
}

/** Position of `openerLine` among all lines (outside code) with identical trimmed text. */
function openerOrdinal(lines: string[], fenceOf: number[], frontmatterEnd: number, openerLine: number): number {
	const text = lines[openerLine].trim();
	let ordinal = 0;
	for (let i = frontmatterEnd; i < openerLine; i++) {
		if (fenceOf[i] < 0 && lines[i].trim() === text) ordinal++;
	}
	return ordinal;
}

export function buildSourceMap(text: string): SourceMap {
	// Notes can arrive with Windows or old Mac line endings; work on `\n` only.
	const lines = text.split(/\r\n?|\n/);
	const fmEnd = frontmatterEnd(lines);
	const fences = indexFences(lines, fmEnd);
	const regions: ContainerRegion[] = matchRegions(lines, fences.fenceOf, fmEnd).map((span) => ({
		...span,
		blocks: [],
		signature: "",
		ordinal: 0,
	}));

	for (let line = fmEnd; line < lines.length; line++) {
		if (fences.fenceOf[line] !== line) continue;
		const index = regionIndexAt(regions, line);
		if (index === -1) continue;
		const end = fences.fenceClose[line];
		regions[index].blocks.push({
			lineStart: line,
			lineEnd: end,
			info: fences.fenceInfo[line],
			source: lines.slice(line, end + 1).join("\n"),
		});
	}

	for (const region of regions) {
		region.ordinal = openerOrdinal(lines, fences.fenceOf, fmEnd, region.openerLine);
		// The whole body, not just the fenced blocks: content containers (steps)
		// render arbitrary Markdown, so any line inside shifts their signature.
		region.signature = JSON.stringify([
			lines[region.openerLine].trim(),
			lines.slice(region.openerLine + 1, region.closerLine).join("\n"),
		]);
	}

	return {
		lines,
		fenceOf: fences.fenceOf,
		fenceInfo: fences.fenceInfo,
		fenceClose: fences.fenceClose,
		frontmatterEnd: fmEnd,
		regions,
	};
}

/* A handful of notes are rendered at once (panes, hover previews); re-parsing the
   same text for every section is wasted work, so keep the most recent ones. */
const cache = new Map<string, SourceMap>();
const CACHE_LIMIT = 8;

/** {@link buildSourceMap}, memoised per document text. */
export function getSourceMap(text: string): SourceMap {
	const hit = cache.get(text);
	if (hit) {
		cache.delete(text);
		cache.set(text, hit);
		return hit;
	}
	const map = buildSourceMap(text);
	cache.set(text, map);
	if (cache.size > CACHE_LIMIT) {
		const oldest = cache.keys().next().value;
		if (oldest !== undefined) cache.delete(oldest);
	}
	return map;
}

/** The top-level region containing `line`, if any. */
export function regionAt(map: SourceMap, line: number): ContainerRegion | null {
	const index = regionIndexAt(map.regions, line);
	return index === -1 ? null : map.regions[index];
}

/**
 * The region whose opener is the `ordinal`-th line (outside code) equal to
 * `openerText`. Identifies a container across edits, where line numbers shift
 * but the opener text and its position among identical openers do not.
 */
export function regionByOpener(map: SourceMap, openerText: string, ordinal: number): ContainerRegion | null {
	let seen = 0;
	for (let i = map.frontmatterEnd; i < map.lines.length; i++) {
		if (map.fenceOf[i] >= 0 || map.lines[i].trim() !== openerText) continue;
		if (seen === ordinal) {
			const region = regionAt(map, i);
			return region !== null && region.openerLine === i ? region : null;
		}
		seen++;
	}
	return null;
}

/**
 * Line of the fence that opened the code block rendered into a section spanning
 * lines `[from, to]`, or -1 when the section holds no fence (an indented code
 * block). Several fences can sit in one section (a list, a blockquote), so when
 * there is more than one candidate the block whose source matches `rendered`
 * (the `<code>` element's text) wins.
 */
export function fenceLineNear(map: SourceMap, from: number, to: number, rendered = ""): number {
	const candidates: number[] = [];
	for (let i = Math.max(from, 0); i <= Math.min(to, map.lines.length - 1); i++) {
		if (map.fenceOf[i] === i) candidates.push(i);
	}
	if (candidates.length === 0) {
		// A block nested in a list or blockquote starts its section above the fence.
		for (let i = Math.min(from, map.lines.length) - 1; i >= Math.max(0, from - 5); i--) {
			if (map.fenceOf[i] === i && map.fenceClose[i] >= from) candidates.push(i);
		}
	}
	if (candidates.length <= 1) return candidates[0] ?? -1;
	const wanted = rendered.replace(/\n+$/, "");
	return candidates.find((line) => map.lines.slice(line + 1, map.fenceClose[line]).join("\n") === wanted) ?? candidates[0];
}

/** The info string of the fence found by {@link fenceLineNear}, or "". */
export function fenceInfoNear(map: SourceMap, from: number, to: number, rendered = ""): string {
	const line = fenceLineNear(map, from, to, rendered);
	return line === -1 ? "" : map.fenceInfo[line];
}
