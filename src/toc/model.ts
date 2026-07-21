/**
 * `[TOC]` model — marker detection and the table-of-contents item list.
 *
 * A note opts into the floating TOC by declaring `[TOC]` on a line of its own
 * (case-insensitive), conventionally at the top of the file. The marker is
 * syntax, not content: the marker scan skips frontmatter and fenced code, so a
 * literal `[TOC]` inside a code block never triggers anything.
 */

/** A heading as read from the source: level 1–6, raw text, 0-based line. */
export interface TocHeading {
	level: number;
	text: string;
	line: number;
}

/** One entry of the TOC panel. */
export type TocItem = TocHeading;

/** The deepest heading level a heading marker may declare. */
export const MIN_TOC_DEPTH = 2;
export const MAX_TOC_DEPTH = 6;
/** The deepest heading level the `[TOC]` panel lists by default (H2–H3). */
export const DEFAULT_TOC_DEPTH = 3;

/** A standalone, case-insensitive `[TOC]` line — the whole line is the marker. */
const TOC_MARKER = /^\s*\[toc\]\s*$/i;
const FENCE = /^\s{0,3}(`{3,}|~{3,})/;

/**
 * The line index of the first `[TOC]` marker in `text`, or -1 when the note
 * does not declare one. Frontmatter (a leading `---` block) and fenced code
 * regions are skipped.
 */
export function findTocMarkerLine(text: string): number {
	const lines = text.split(/\r?\n/);
	let inFrontmatter = false;
	let fence: { char: string; len: number } | null = null;
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		if (i === 0 && line.trim() === "---") {
			inFrontmatter = true;
			continue;
		}
		if (inFrontmatter) {
			if (line.trim() === "---") inFrontmatter = false;
			continue;
		}
		const fenceMatch = FENCE.exec(line);
		if (fenceMatch) {
			const char = fenceMatch[1][0];
			const len = fenceMatch[1].length;
			// A line of the same character and at least the same length closes
			// the fence; anything shorter (or another character) opens nested.
			if (fence && char === fence.char && len >= fence.len) fence = null;
			else if (!fence) fence = { char, len };
			continue;
		}
		if (!fence && TOC_MARKER.test(line)) return i;
	}
	return -1;
}

/** Clamp `depth` to the usable range (2–6). */
export function clampTocDepth(depth: number): number {
	return Math.min(MAX_TOC_DEPTH, Math.max(MIN_TOC_DEPTH, Math.round(depth)));
}

/**
 * The TOC items for a note: headings of level 2 up to `maxDepth`. A note that
 * only uses H1s gets its H1s, so the panel is never empty when headings exist.
 */
export function tocItemsFromHeadings(headings: TocHeading[], maxDepth: number): TocItem[] {
	const depth = clampTocDepth(maxDepth);
	const inRange = headings.filter((h) => h.level >= MIN_TOC_DEPTH && h.level <= depth);
	if (inRange.length > 0) return inRange;
	return headings.filter((h) => h.level === 1);
}

/**
 * The plain text a heading renders as — inline Markdown stripped (emphasis,
 * code, links keep their label, wikilinks keep their alias). Used to match a
 * heading from the metadata cache against its rendered element, for Reading
 * View scroll-spy.
 */
export function normalizeHeadingText(raw: string): string {
	return raw
		.replace(/\[\[([^\]|\n]*)(?:\|([^\]\n]*))?\]\]/g, (_m, target: string, alias?: string) => (alias ?? target ?? "").trim())
		.replace(/\[([^\]\n]*)\]\([^)\n]*\)/g, "$1")
		.replace(/[*_`~^=]/g, "")
		.replace(/\s+/g, " ")
		.trim();
}

/**
 * The items to highlight for a viewport: every heading that is on screen.
 * `positions` are the items' offsets along the scroll axis, in whatever unit
 * the caller has (pixels, or source lines). When no heading is on screen — a
 * long section — the last one at or above `readingLine` stands in, so the
 * highlight names the section being read rather than going blank or staying
 * on headings that have scrolled away.
 */
export function tocHighlight(
	positions: readonly number[],
	viewTop: number,
	viewBottom: number,
	readingLine: number,
): number[] {
	const visible: number[] = [];
	let current = -1;
	for (let i = 0; i < positions.length; i++) {
		const at = positions[i];
		if (at <= readingLine) current = i;
		if (at >= viewTop && at <= viewBottom) visible.push(i);
	}
	if (visible.length > 0) return visible;
	return current === -1 ? [] : [current];
}

/** A heading as rendered in the note — what {@link alignRenderedHeadings} matches on. */
export interface RenderedHeading {
	level: number;
	/**
	 * What the heading is known by, most reliable first: the source text its
	 * element declares (`data-heading`) when it has one, then its rendered text.
	 */
	texts: readonly string[];
}

/** The forms a text may be written or rendered in: as is, and stripped of inline Markdown. */
function headingKeys(text: string): Set<string> {
	const trimmed = text.trim();
	return new Set([trimmed, normalizeHeadingText(trimmed)]);
}

/**
 * The item of each rendered heading, in document order (-1 where none is
 * left to assign).
 *
 * Only part of a note is rendered at a time, so the rendered headings are a
 * run of its items. The run starts where the most rendered headings agree
 * with the item at their place — by level and text — and ties (a note with
 * repeated headings) go to the start nearest `anchorLine`, the source line
 * the viewport is scrolled to. Within the run, a rendered heading skips over
 * items up to the nearest one it agrees with — headings nothing rendered,
 * such as those inside a folded callout — and keeps its place when it agrees
 * with none nearby, so a heading rendered unlike its source (math, embeds)
 * does not shift the headings after it.
 */
export function alignRenderedHeadings(
	items: readonly TocHeading[],
	rendered: readonly RenderedHeading[],
	anchorLine: number,
): number[] {
	if (rendered.length === 0 || items.length === 0) return rendered.map(() => -1);

	/** How many unrendered items a rendered heading looks past for its own. */
	const LOOKAHEAD = 16;

	const itemKeys = items.map((item) => headingKeys(item.text));
	const renderedKeys = rendered.map((heading) => heading.texts.map(headingKeys));
	/**
	 * How confidently `item` is the one rendered at `at`: 1 by the heading's
	 * first text, less by a later one (its rendered text may match another
	 * heading that was written differently), 0 not at all.
	 */
	const agreement = (item: number, at: number): number => {
		if (items[item].level !== rendered[at].level) return 0;
		const keys = itemKeys[item];
		for (let text = 0; text < renderedKeys[at].length; text++) {
			if ([...renderedKeys[at][text]].some((key) => keys.has(key))) return text === 0 ? 1 : 0.5;
		}
		return 0;
	};
	/** The nearest item from `from` on that the rendered heading `at` agrees; -1 within reach of none. */
	const nearestAgreeing = (from: number, at: number): number => {
		const limit = Math.min(items.length, from + LOOKAHEAD);
		for (let item = from; item < limit; item++) if (agreement(item, at) > 0) return item;
		return -1;
	};

	/** Assign items to the rendered headings, walking from `start`. */
	const walk = (start: number): { indexes: number[]; score: number } => {
		const indexes: number[] = [];
		let score = 0;
		let item = start;
		for (let at = 0; at < rendered.length; at++) {
			if (item >= items.length) {
				indexes.push(-1);
				continue;
			}
			const own = nearestAgreeing(item, at);
			if (own !== -1) {
				item = own;
				score += agreement(item, at);
			}
			indexes.push(item);
			item++;
		}
		return { indexes, score };
	};

	// The run starts at the item of the first rendered heading, so only starts
	// it agrees with can score full marks. When it agrees with none (it is
	// rendered unlike its source), every start is considered.
	let starts: number[] = [];
	for (let start = 0; start < items.length; start++) {
		if (agreement(start, 0) > 0) starts.push(start);
	}
	if (starts.length === 0) starts = items.map((_item, start) => start);

	let best = walk(starts[0]);
	let bestStart = starts[0];
	for (const start of starts.slice(1)) {
		const next = walk(start);
		const nearer = Math.abs(items[start].line - anchorLine) < Math.abs(items[bestStart].line - anchorLine);
		if (next.score > best.score || (next.score === best.score && nearer)) {
			best = next;
			bestStart = start;
		}
	}
	return best.indexes;
}
