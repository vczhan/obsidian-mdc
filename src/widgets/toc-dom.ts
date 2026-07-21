import { moment } from "obsidian";
import { div, span } from "../utils/dom";
import type { TocItem } from "../toc/model";

/**
 * Shared DOM builder for the floating `[TOC]` panel — Nuxt UI v4's
 * ContentToc with the `circuit` highlight variant:
 *
 *   - a nested list (one indent step per heading depth);
 *   - a single absolutely-positioned rail element shaped by an SVG-path mask:
 *     the trace runs straight along top-level rows and bends onto the
 *     indented column for nested rows (the "circuit board" elbows);
 *   - a neutral line through the whole mask, plus an accent segment over it.
 *
 * One deliberate departure from Nuxt UI: row geometry is **measured**, not
 * derived from a fixed row height. Nuxt can do `activeIndex * 1.75rem`
 * because it controls every spacing token; in Obsidian themes and fonts
 * shift rows by a few pixels, and the fixed math drifts the rail off the
 * rows. The mask path and the accent segment are therefore built from the
 * links' measured positions (re-measured when the content box resizes).
 *
 * Highlight semantics: `setActive(indexes)` lights exactly those rows — the
 * caller passes every heading that is on screen — and the accent segment
 * covers them from the first to the last.
 */

/** SVG geometry (px): viewBox width, the two trace columns, elbow run. */
const RAIL_WIDTH = 12;
const COLUMN_ROOT = 0.5;
const COLUMN_NESTED = 10.5;
const ELBOW = 6;

interface TocNode {
	index: number;
	depth: number;
	children: TocNode[];
}

/** Nest flat items by heading level; `depths` records each row's tree depth. */
function buildTree(items: TocItem[]): { roots: TocNode[]; depths: number[] } {
	const roots: TocNode[] = [];
	const depths = new Array<number>(items.length).fill(0);
	const stack: TocNode[] = [];
	items.forEach((item, index) => {
		while (stack.length > 0 && items[stack[stack.length - 1].index].level >= item.level) stack.pop();
		const node: TocNode = { index, depth: stack.length, children: [] };
		depths[index] = node.depth;
		if (stack.length === 0) roots.push(node);
		else stack[stack.length - 1].children.push(node);
		stack.push(node);
	});
	return { roots, depths };
}

/** Measured geometry of one row, relative to the list content box. */
interface RowGeom {
	top: number;
	height: number;
}

function round(n: number): string {
	return String(Math.round(n * 100) / 100);
}

/**
 * The SVG path of the rail trace for measured rows — Nuxt UI's
 * `circuitMaskStyle`, generalized to per-row pixel geometry: straight along a
 * column, with an elbow bend where consecutive rows sit at different depths.
 */
export function buildCircuitMask(
	rows: RowGeom[],
	depths: number[],
): { svg: string; height: number } {
	let height = 0;
	for (const row of rows) height = Math.max(height, row.top + row.height);
	let path = "";
	let currentX = COLUMN_ROOT;
	let at = 0; // y where the previous segment ended
	rows.forEach((row, index) => {
		const targetX = depths[index] > 0 ? COLUMN_NESTED : COLUMN_ROOT;
		const rowTop = row.top;
		const rowBottom = row.top + row.height;
		const elbow = Math.min(ELBOW, row.height / 3);
		if (index === 0) {
			path += `M${targetX} ${round(rowTop)}`;
			currentX = targetX;
			at = rowTop;
		} else if (targetX !== currentX) {
			// Diagonal elbow: starts above the boundary (where the previous
			// segment ended) and lands below it, in the new column.
			path += ` L${targetX} ${round(rowTop + elbow)}`;
			currentX = targetX;
			at = rowTop + elbow;
		} else if (rowTop > at + 0.01) {
			// Keep the trace continuous across any inter-row gap.
			path += ` L${targetX} ${round(rowTop)}`;
			at = rowTop;
		}
		const bend = index < rows.length - 1 && depths[index + 1] !== depths[index] ? elbow : 0;
		path += ` L${currentX} ${round(rowBottom - bend)}`;
		at = rowBottom - bend;
	});
	const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${RAIL_WIDTH} ${round(height)}'><path d='${path}' stroke='black' stroke-width='1' fill='none'/></svg>`;
	return { svg, height };
}

export interface TocPanelDom {
	/** The panel root (`.omdc-toc`) — mount it on a non-scrolling ancestor. */
	el: HTMLElement;
	/** Highlight the rows at `indexes` (any order); an empty list clears everything. */
	setActive(indexes: readonly number[]): void;
	/** Disconnect the panel's observers (call when unmounting). */
	destroy(): void;
}

export interface TocPanelOptions {
	/** Invoked when an entry is clicked. */
	onJump: (item: TocItem, index: number) => void;
}

/** The panel title, localized for the current Obsidian language. */
export function tocPanelTitle(): string {
	try {
		const locale = moment.locale();
		if (locale && /^zh/i.test(locale)) return "本页目录";
	} catch {
		// no locale information — fall through
	}
	return "On this page";
}

export function buildTocPanelDom(items: TocItem[], opts: TocPanelOptions): TocPanelDom {
	const el = div("omdc-toc");
	el.setAttribute("aria-label", "Table of contents");
	el.appendChild(div("omdc-toc-title", tocPanelTitle()));

	const nav = div("omdc-toc-nav");
	const content = div("omdc-toc-content");

	// The rail: the neutral line and the accent segment share the trace mask.
	const indicator = div("omdc-toc-indicator");
	const line = div("omdc-toc-indicator-line");
	const active = div("omdc-toc-indicator-active");
	indicator.appendChild(line);
	indicator.appendChild(active);
	content.appendChild(indicator);

	const links: HTMLAnchorElement[] = [];
	const renderList = (nodes: TocNode[], parent: HTMLElement): void => {
		const list = document.createElement("ul");
		list.className = parent === content ? "omdc-toc-list" : "omdc-toc-children";
		for (const node of nodes) {
			const item = items[node.index];
			const li = document.createElement("li");
			li.className = "omdc-toc-item";

			const link = document.createElement("a");
			link.className = "omdc-toc-link";
			link.href = "#";
			link.setAttribute("aria-label", item.text);
			link.appendChild(span("omdc-toc-text", item.text));
			link.addEventListener("click", (evt) => {
				evt.preventDefault();
				opts.onJump(item, node.index);
			});

			li.appendChild(link);
			links[node.index] = link;
			if (node.children.length > 0) renderList(node.children, li);
			list.appendChild(li);
		}
		parent.appendChild(list);
	};
	const tree = buildTree(items);
	renderList(tree.roots, content);

	nav.appendChild(content);
	el.appendChild(nav);

	const depths = tree.depths;

	// ── Measured geometry ────────────────────────────────────────────
	// Row positions are only readable once the panel is attached and laid
	// out, and they change when fonts or the content box change: measure on
	// demand and re-measure when the ResizeObserver says so.
	let rows: RowGeom[] | null = null;
	let dirty = true;
	let lit: number[] = [];

	/** Read the row positions; false while there is nothing to read (not laid out yet). */
	const measureGeometry = (): boolean => {
		rows = null;
		if (!content.isConnected) return false;
		const contentRect = content.getBoundingClientRect();
		if (contentRect.width === 0 && contentRect.height === 0) return false;
		const geoms = links.map((link) => {
			const rect = link.getBoundingClientRect();
			return { top: rect.top - contentRect.top, height: rect.height };
		});
		const mask = buildCircuitMask(geoms, depths);
		rows = geoms;
		indicator.style.height = `${mask.height}px`;
		const url = `url("data:image/svg+xml,${encodeURIComponent(mask.svg)}")`;
		indicator.style.maskImage = url;
		indicator.style.webkitMaskImage = url;
		return true;
	};

	const observer =
		typeof ResizeObserver === "function"
			? new ResizeObserver(() => {
					dirty = true;
					refresh();
				})
			: null;
	observer?.observe(content);

	const refresh = (): void => {
		// A failed measurement stays pending: the next highlight retries it.
		if (dirty && measureGeometry()) dirty = false;
		applyHighlight();
	};

	const applyHighlight = (): void => {
		const on = new Set(lit);
		links.forEach((link, i) => link.toggleClass("omdc-toc-link--active", on.has(i)));
		if (!rows || lit.length === 0) {
			active.style.top = "0px";
			active.style.height = "0px";
			return;
		}
		const first = lit[0];
		const last = lit[lit.length - 1];
		const top = rows[first].top;
		const bottom = rows[last].top + rows[last].height;
		active.style.top = `${top}px`;
		active.style.height = `${bottom - top}px`;
		// Keep the lit rows visible when the list overflows — scroll the nav
		// box only, never the note behind the panel. They are brought fully
		// into view when they fit, centred when they do not.
		const box = nav.getBoundingClientRect();
		const head = links[first].getBoundingClientRect().top;
		const tail = links[last].getBoundingClientRect().bottom;
		if (head < box.top || tail > box.bottom) {
			const span = tail - head;
			nav.scrollTop += span <= box.height ? head - (head < box.top ? box.top : box.bottom - span) : head - box.top - (box.height - span) / 2;
		}
	};

	return {
		el,
		setActive(indexes: readonly number[]): void {
			// Sorted, so the first and last bounds span them all; unknown indexes ignored.
			lit = indexes.filter((i) => i >= 0 && i < items.length).sort((a, b) => a - b);
			refresh();
		},
		destroy(): void {
			observer?.disconnect();
		},
	};
}
