import { MarkdownView } from "obsidian";
import type { App, HeadingCache, TFile } from "obsidian";
import type { ObsidianMdcSettings } from "../settings";
import { shouldProcessFile } from "../scope";
import {
	alignRenderedHeadings,
	findTocMarkerLine,
	normalizeHeadingText,
	tocHighlight,
	tocItemsFromHeadings,
	type TocItem,
} from "../toc/model";
import { buildTocPanelDom, type TocPanelDom } from "../widgets/toc-dom";

/**
 * Reading-View `[TOC]` — one floating panel (Nuxt UI's TableOfContents) per
 * open note that declares the marker.
 *
 * The panel mounts on `.markdown-reading-view` — the wrapper that never
 * scrolls — so it stays pinned to the top-right corner of the view while the
 * `.markdown-preview-view` inside scrolls the note.
 *
 * The items come from the metadata cache; their positions are measured from
 * the rendered headings. Obsidian detaches off-screen sections, so only a
 * run of the headings is ever in the DOM: the run is aligned back to the
 * items ({@link alignRenderedHeadings}) and the items outside it are
 * interpolated between their rendered neighbours — near enough for the spy
 * right after a jump into territory that has not rendered yet.
 */

/** Distance (px) below the scroll container top taken as the reading position — and where a jump puts a heading. */
const SPY_OFFSET = 72;
/** Rough height of one source line, for interpolating unrendered headings. */
const LINE_HEIGHT_ESTIMATE = 32;

interface ReadingTocState {
	view: MarkdownView;
	/** The element the panel is mounted on (`.markdown-reading-view`). */
	host: HTMLElement;
	/** The scrolling element (`.markdown-preview-view`), when present. */
	scroller: HTMLElement | null;
	panel: TocPanelDom;
	items: TocItem[];
	/** What the items were built from, to tell whether they are still current. */
	headings: HeadingCache[] | undefined;
	maxDepth: number;
	inScope: boolean;
	/** Lines of the note — to estimate the source line the viewport is scrolled to. */
	lineCount: number;
	/** Rendered heading element per item index, refreshed by the spy. */
	matched: Map<number, HTMLElement>;
	/** The item of each rendered heading, reused while the set of rendered headings is the same. */
	aligned: { els: HTMLElement[]; indexes: number[] } | null;
	frame: number | null;
	observer: ResizeObserver | null;
	onScroll: () => void;
}

export class ReadingTocManager {
	private states = new WeakMap<MarkdownView, ReadingTocState>();

	constructor(
		private app: App,
		private getSettings: () => ObsidianMdcSettings,
	) {}

	/**
	 * Mount, refresh or remove the panel of every open note. Follows the layout
	 * (panes opened or closed, Reading/Live Preview switched) and the settings;
	 * it fires many times while a pane is dragged, so a mounted panel is not
	 * re-checked against the document here — see {@link sync}.
	 */
	reconcile(): void {
		this.app.workspace.iterateAllLeaves((leaf) => {
			const view = leaf.view;
			if (view instanceof MarkdownView) this.sync(view, false);
		});
	}

	/** Refresh panels of the note whose metadata cache changed — its text may have. */
	notifyFile(path: string): void {
		this.app.workspace.iterateAllLeaves((leaf) => {
			const view = leaf.view;
			if (view instanceof MarkdownView && view.file?.path === path) this.sync(view, true);
		});
	}

	/** Remove every panel (plugin unload). */
	unload(): void {
		this.app.workspace.iterateAllLeaves((leaf) => {
			const view = leaf.view;
			if (view instanceof MarkdownView) this.unmount(view);
		});
	}

	/**
	 * Bring the panel of `view` in line with the note and the settings.
	 *
	 * `textChanged` says the note's text may have changed since the last look.
	 * Without it, a panel drawn from the same headings under the same settings
	 * is still right: a layout event moves panes, it does not edit documents.
	 * That matters because checking for the marker means copying and scanning
	 * the whole note — which `reconcile` would otherwise do for every open
	 * Reading View, as often as the layout changes.
	 */
	private sync(view: MarkdownView, textChanged: boolean): void {
		const settings = this.getSettings();
		const file = view.file;
		if (!file || !settings.enableToc || view.getMode() !== "preview") {
			this.unmount(view);
			return;
		}

		const inScope = shouldProcessFile(file.path, frontmatterOf(this.app, file), settings);
		const headings = this.app.metadataCache.getFileCache(file)?.headings;
		const existing = this.states.get(view);
		const current =
			existing &&
			!textChanged &&
			existing.inScope === inScope &&
			existing.maxDepth === settings.tocMaxDepth &&
			existing.headings === headings &&
			existing.panel.el.isConnected;
		if (current) return;

		if (!inScope || findTocMarkerLine(view.getViewData()) === -1) {
			this.unmount(view);
			return;
		}
		const items = tocItemsFromHeadings(
			(headings ?? []).map((h) => ({ level: h.level, text: h.heading, line: h.position.start.line })),
			settings.tocMaxDepth,
		);
		if (items.length === 0) {
			this.unmount(view);
			return;
		}
		// Obsidian can rebuild the view's DOM around a mounted panel; a panel
		// that lost its document connection is dead and is drawn again.
		this.unmount(view);
		this.mount(view, items, { headings, maxDepth: settings.tocMaxDepth, inScope });
	}

	private mount(
		view: MarkdownView,
		items: TocItem[],
		source: { headings: HeadingCache[] | undefined; maxDepth: number; inScope: boolean },
	): void {
		const contentEl = view.contentEl;
		const host = contentEl.querySelector<HTMLElement>(":scope > .markdown-reading-view") ?? contentEl;
		const scroller = host.querySelector<HTMLElement>(":scope > .markdown-preview-view");

		const panel = buildTocPanelDom(items, {
			onJump: (item, index) => this.jump(view, index, item),
		});
		host.addClass("omdc-toc-host");
		host.appendChild(panel.el);

		const state: ReadingTocState = {
			view,
			host,
			scroller: scroller ?? null,
			panel,
			items,
			headings: source.headings,
			maxDepth: source.maxDepth,
			inScope: source.inScope,
			lineCount: view.getViewData().split(/\r?\n/).length,
			matched: new Map(),
			aligned: null,
			frame: null,
			observer: null,
			onScroll: () => this.scheduleSpy(state),
		};
		if (scroller) {
			scroller.addEventListener("scroll", state.onScroll, { passive: true });
			// Sections render (and re-render) without a scroll event, growing the
			// sizer inside the scroller — watch it so the spy catches up.
			if (typeof ResizeObserver === "function") {
				state.observer = new ResizeObserver(() => this.scheduleSpy(state));
				state.observer.observe(scroller.querySelector<HTMLElement>(":scope > .markdown-preview-sizer") ?? scroller);
			}
		}
		this.states.set(view, state);
		this.scheduleSpy(state);
	}

	private unmount(view: MarkdownView): void {
		const state = this.states.get(view);
		if (!state) return;
		this.states.delete(view);
		if (state.frame !== null) cancelAnimationFrame(state.frame);
		state.observer?.disconnect();
		state.scroller?.removeEventListener("scroll", state.onScroll);
		state.panel.destroy();
		state.panel.el.remove();
		state.host.removeClass("omdc-toc-host");
	}

	private scheduleSpy(state: ReadingTocState): void {
		if (state.frame !== null) return;
		state.frame = requestAnimationFrame(() => {
			state.frame = null;
			this.applySpy(state);
		});
	}

	private applySpy(state: ReadingTocState): void {
		// Safety net for a missed layout-change: never keep the panel while the
		// view has switched to Live Preview (which runs its own panel).
		if (state.view.getMode() !== "preview") {
			this.unmount(state.view);
			return;
		}
		const scroller = state.scroller;
		if (!scroller) return;
		// Every heading on screen is highlighted; the rule itself is shared
		// with Live Preview (tocHighlight), which measures in source lines.
		const tops = this.headingTops(state);
		const viewTop = scroller.scrollTop;
		state.panel.setActive(tocHighlight(tops, viewTop, viewTop + scroller.clientHeight, viewTop + SPY_OFFSET));
	}

	/** Content-space top position of every item; items without a rendered heading interpolated. */
	private headingTops(state: ReadingTocState): number[] {
		const items = state.items;
		const tops = new Array<number>(items.length).fill(Number.NaN);
		state.matched.clear();
		const scroller = state.scroller;
		if (!scroller) return tops;

		const levels = new Set(items.map((item) => item.level));
		const rendered: HTMLElement[] = [];
		for (const el of scroller.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6")) {
			if (el.classList.contains("inline-title")) continue; // the note's title, not one of its headings
			if (el.closest(".markdown-embed")) continue; // embedded note, not ours
			if (!levels.has(Number(el.tagName[1]))) continue; // outside the configured range
			if (el.offsetParent === null) continue; // folded away, or a widget's hidden copy
			rendered.push(el);
		}

		// Sections render and detach as the note scrolls, not on every scroll
		// event: the alignment holds for as long as the set of rendered headings does.
		const cached = state.aligned;
		let indexes: number[];
		if (cached && cached.els.length === rendered.length && cached.els.every((el, at) => el === rendered[at])) {
			indexes = cached.indexes;
		} else {
			const described = rendered.map((el) => ({ level: Number(el.tagName[1]), texts: headingTexts(el) }));
			indexes = alignRenderedHeadings(items, described, scrolledLine(state));
			state.aligned = { els: rendered, indexes };
		}

		// The content's y=0 sits at the scroller's viewport top MINUS scrollTop:
		// scrolled down, the origin is above the scroller, not below it.
		const scrollerTop = scroller.getBoundingClientRect().top - scroller.scrollTop;
		rendered.forEach((el, at) => {
			const index = indexes[at];
			if (index === -1) return;
			tops[index] = el.getBoundingClientRect().top - scrollerTop;
			state.matched.set(index, el);
		});

		for (let i = 0; i < items.length; i++) {
			if (!Number.isNaN(tops[i])) continue;
			let next = i;
			while (next < items.length && Number.isNaN(tops[next])) next++;
			if (i > 0 && next < items.length) {
				// Between two rendered neighbours: interpolate by source line.
				const a = items[i - 1];
				const b = items[next];
				const spanLines = Math.max(1, b.line - a.line);
				const t = (items[i].line - a.line) / spanLines;
				tops[i] = tops[i - 1] + t * (tops[next] - tops[i - 1]);
			} else if (next < items.length) {
				// Before the first rendered heading.
				tops[i] = tops[next] - (next - i) * LINE_HEIGHT_ESTIMATE;
			} else if (i > 0) {
				// After the last rendered heading.
				tops[i] = tops[i - 1] + LINE_HEIGHT_ESTIMATE;
			} else {
				tops[i] = Number.POSITIVE_INFINITY;
			}
		}
		return tops;
	}

	private jump(view: MarkdownView, index: number, item: TocItem): void {
		const state = this.states.get(view);
		if (state && state.scroller) {
			if (!state.matched.has(index)) this.headingTops(state);
			const el = state.matched.get(index);
			if (el) {
				const y =
					el.getBoundingClientRect().top - state.scroller.getBoundingClientRect().top + state.scroller.scrollTop;
				state.scroller.scrollTo({ top: Math.max(0, y - SPY_OFFSET), behavior: "smooth" });
				return;
			}
		}
		// The section may be detached: let Obsidian resolve the line — it
		// renders the section and scrolls there, in both modes.
		try {
			view.setEphemeralState({ line: item.line });
		} catch {
			// view closing
		}
	}
}

/**
 * What a rendered heading element is known by: the source text it declares
 * (`data-heading`) when it has one, then its rendered text.
 */
function headingTexts(el: HTMLElement): string[] {
	const declared = el.getAttribute("data-heading");
	const rendered = normalizeHeadingText(el.textContent ?? "");
	return declared !== null && declared.trim() !== "" ? [declared, rendered] : [rendered];
}

/**
 * The source line the top of the viewport is at, estimated from how far the
 * note is scrolled. Only used to tell repeated headings apart.
 */
function scrolledLine(state: ReadingTocState): number {
	const scroller = state.scroller;
	if (!scroller) return 0;
	const scrollable = scroller.scrollHeight - scroller.clientHeight;
	return scrollable > 0 ? (scroller.scrollTop / scrollable) * state.lineCount : 0;
}

function frontmatterOf(app: App, file: TFile): Record<string, unknown> | null {
	try {
		return (app.metadataCache.getFileCache(file)?.frontmatter as Record<string, unknown> | null) ?? null;
	} catch {
		return null;
	}
}
