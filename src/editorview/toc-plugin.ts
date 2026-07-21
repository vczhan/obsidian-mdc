import { Decoration, EditorView, ViewPlugin } from "@codemirror/view";
import type { Extension, Text } from "@codemirror/state";
import type { DecorationSet, PluginValue, ViewUpdate } from "@codemirror/view";
import { editorInfoField } from "obsidian";
import type { App, TFile } from "obsidian";
import { settingsFacet } from "./settings-field";
import type { ObsidianMdcSettings } from "../settings";
import { findTocMarkerLine, tocHighlight, tocItemsFromHeadings, type TocItem } from "../toc/model";
import { buildTocPanelDom, type TocPanelDom } from "../widgets/toc-dom";

/**
 * Live Preview (and source mode) `[TOC]` — the same floating panel the Reading
 * View draws, mounted on `.markdown-source-view` (which never scrolls) while
 * the CM6 scroller inside moves the note.
 *
 * The panel itself lives outside CodeMirror's DOM — a sticky widget would be
 * unmounted with the viewport it decorates — and is instead rebuilt from the
 * document on changes. That means reading the whole document, so it waits for
 * editing to settle rather than running on every keystroke. The scroll-spy
 * maps the edges of the scroller to document lines through the height map
 * (`lineBlockAtHeight`), so it stays correct for headings outside the measured
 * viewport too. The marker line itself stays editable; a line decoration just
 * dims it while the panel is active.
 */

/** Distance (px) below the scroll container top taken as the reading position — and where a jump puts a heading. */
const SPY_OFFSET = 72;

/**
 * How long editing must settle before the document is read again for the
 * marker and the panel's items. The items come from the metadata cache, which
 * lags behind the text anyway.
 */
const REFRESH_DEBOUNCE_MS = 200;

class TocController implements PluginValue {
	decorations: DecorationSet = Decoration.none;

	private panel: TocPanelDom | null = null;
	private host: HTMLElement | null = null;
	private items: TocItem[] = [];
	private signature = "";
	/** Document offset the `[TOC]` marker's line begins at; -1 when the note has no marker. */
	private markerStart = -1;
	private frame: number | null = null;
	private refreshTimer: number | null = null;
	private lastSettings: ObsidianMdcSettings;
	private onScroll: () => void;

	constructor(
		private view: EditorView,
		private app: App,
	) {
		this.lastSettings = view.state.facet(settingsFacet);
		this.onScroll = () => this.scheduleSpy();
		this.refresh();
		this.decorations = this.buildDecorations();
	}

	update(update: ViewUpdate): void {
		const current = update.view.state.facet(settingsFacet);
		const settingsChanged = current !== this.lastSettings;
		if (settingsChanged) this.lastSettings = current;

		// A settings change is a single click: react at once. A document change
		// is usually one of many keystrokes — let them settle first.
		if (settingsChanged) this.refreshNow();
		else if (update.docChanged) {
			this.followMarker(update);
			this.scheduleRefresh();
		}
		if (update.docChanged || update.viewportChanged || update.geometryChanged || settingsChanged) {
			this.scheduleSpy();
		}
	}

	destroy(): void {
		this.cancelRefresh();
		this.teardown();
	}

	/** Re-read the document once editing settles. Until then the marker's line decoration follows its text on its own. */
	private scheduleRefresh(): void {
		this.cancelRefresh();
		this.refreshTimer = window.setTimeout(() => {
			this.refreshTimer = null;
			this.refreshNow();
		}, REFRESH_DEBOUNCE_MS);
	}

	/**
	 * Keep the marker's line decoration on the marker's line across an edit, or
	 * drop it when the edit deletes the marker. The refresh re-reads the note
	 * only once editing settles, so until then the decoration is moved here —
	 * and it must be: a decoration may not point into deleted text (select-all
	 * and delete, a cut across the marker, an undo), CodeMirror throws on it
	 * when it compares the old and new sets.
	 */
	private followMarker(update: ViewUpdate): void {
		if (this.markerStart < 0) return;
		let deleted = false;
		update.changes.iterChanges((fromA, toA) => {
			if (fromA < this.markerStart && toA > this.markerStart) deleted = true;
		});
		this.markerStart = deleted ? -1 : update.changes.mapPos(this.markerStart, 1);
		this.decorations = this.buildDecorations(update.state.doc);
	}

	private cancelRefresh(): void {
		if (this.refreshTimer !== null) window.clearTimeout(this.refreshTimer);
		this.refreshTimer = null;
	}

	/**
	 * Re-derive marker + items from the document, rebuild the panel on change,
	 * and put the marker's line decoration where the marker is now. This runs
	 * outside the editor's update cycle, so the view is asked to redraw.
	 */
	private refreshNow(): void {
		this.refresh();
		this.decorations = this.buildDecorations();
		this.view.requestMeasure();
	}

	/** Re-derive marker + items from the document and rebuild the panel on change. */
	private refresh(): void {
		const settings = this.view.state.facet(settingsFacet);
		const text = this.view.state.doc.toString();
		const markerLine = settings.enableToc ? findTocMarkerLine(text) : -1;
		const items = markerLine === -1 ? [] : this.itemsFor(settings);
		const signature = markerLine === -1 || items.length === 0 ? "" : JSON.stringify(items);

		// Unchanged and mounted: nothing to do. Unchanged but unmounted (an
		// earlier mount found no container yet) falls through and retries.
		if (signature !== "" && signature === this.signature && this.panel !== null) {
			this.markerStart = this.markerStartOf(markerLine);
			return;
		}
		this.teardown();
		this.markerStart = this.markerStartOf(markerLine);
		this.items = items;
		this.signature = signature;
		if (signature !== "") this.mount();
	}

	/** Where the marker's line begins (`markerLine` is 0-based); -1 for no marker. */
	private markerStartOf(markerLine: number): number {
		const doc = this.view.state.doc;
		return markerLine === -1 || markerLine >= doc.lines ? -1 : doc.line(markerLine + 1).from;
	}

	private mount(): void {
		const parent = this.view.dom.parentElement;
		if (!parent || !parent.instanceOf(HTMLElement) || parent === document.body) return;
		const panel = buildTocPanelDom(this.items, { onJump: (item) => this.jump(item) });
		parent.addClass("omdc-toc-host");
		parent.appendChild(panel.el);
		this.panel = panel;
		this.host = parent;
		this.view.scrollDOM.addEventListener("scroll", this.onScroll, { passive: true });
		this.scheduleSpy();
	}

	private teardown(): void {
		if (this.frame !== null) {
			cancelAnimationFrame(this.frame);
			this.frame = null;
		}
		this.view.scrollDOM.removeEventListener("scroll", this.onScroll);
		this.panel?.destroy();
		this.panel?.el.remove();
		this.panel = null;
		this.host?.removeClass("omdc-toc-host");
		this.host = null;
		this.items = [];
		this.signature = "";
	}

	private scheduleSpy(): void {
		if (!this.panel || this.frame !== null) return;
		this.frame = requestAnimationFrame(() => {
			this.frame = null;
			this.applySpy();
		});
	}

	private applySpy(): void {
		if (!this.panel) return;
		// Every heading on screen is highlighted — the rule is shared with
		// Reading View (tocHighlight), which measures in pixels. The top and
		// bottom of the scroller are mapped to document lines through CM's
		// height map, so headings off the measured viewport count too.
		const view = this.view;
		const scroller = view.scrollDOM;
		const doc = view.state.doc;
		const viewTop = scroller.scrollTop;
		const lineAtHeight = (height: number): number => doc.lineAt(view.lineBlockAtHeight(height).from).number - 1;
		const bottom = lineAtHeight(Math.max(viewTop, viewTop + scroller.clientHeight - 1));
		const lines = this.items.map((item) => item.line);
		this.panel.setActive(tocHighlight(lines, lineAtHeight(viewTop), bottom, lineAtHeight(viewTop + SPY_OFFSET)));
	}

	private jump(item: TocItem): void {
		const doc = this.view.state.doc;
		const line = doc.line(Math.min(doc.lines, item.line + 1));
		this.view.dispatch({
			effects: EditorView.scrollIntoView(line.from, { y: "start", yMargin: SPY_OFFSET }),
		});
	}

	private buildDecorations(doc: Text = this.view.state.doc): DecorationSet {
		if (this.markerStart < 0 || this.markerStart > doc.length) return Decoration.none;
		return Decoration.set([Decoration.line({ class: "omdc-toc-marker-line" }).range(doc.lineAt(this.markerStart).from)]);
	}

	private itemsFor(settings: ObsidianMdcSettings): TocItem[] {
		let file: TFile | undefined;
		try {
			const info = this.view.state.field(editorInfoField, false) as { file?: TFile } | undefined;
			file = info?.file;
		} catch {
			file = undefined;
		}
		if (!file) return [];
		const headings = this.app.metadataCache.getFileCache(file)?.headings ?? [];
		return tocItemsFromHeadings(
			headings.map((h) => ({ level: h.level, text: h.heading, line: h.position.start.line })),
			settings.tocMaxDepth,
		);
	}
}

/** The per-editor `[TOC]` extension. Call once; share the returned extension. */
export function tocViewPlugin(app: App): Extension {
	return ViewPlugin.fromClass(
		class implements PluginValue {
			private readonly controller: TocController;

			constructor(view: EditorView) {
				this.controller = new TocController(view, app);
			}

			get decorations(): DecorationSet {
				return this.controller.decorations;
			}

			update(update: ViewUpdate): void {
				this.controller.update(update);
			}

			destroy(): void {
				this.controller.destroy();
			}
		},
		{ decorations: (v) => v.decorations },
	);
}
