import { App, MarkdownView, Plugin, TFile } from "obsidian";
import type { Editor, MarkdownPostProcessorContext, MarkdownSectionInformation } from "obsidian";
import { DEFAULT_SETTINGS, ObsidianMdcSettingTab, type ObsidianMdcSettings } from "./settings";
import { shouldProcess } from "./scope";
import { findBlockScope, isCodeBlock, isProcessed } from "./utils/dom";
import { getSection } from "./utils/source";
import {
	fenceLineNear,
	getSourceMap,
	regionAt,
	regionByOpener,
	type ContainerRegion,
	type SourceMap,
} from "./parser/source-map";
import { CodeBlockRenderer } from "./reading/code-block";
import { ContainerWidget, containerModelOf, memberBlocksOf } from "./reading/container-render";
import { ReadingTocManager } from "./reading/toc";
import { buildLivePreviewExtensions, type SettingsRef } from "./editorview/extensions";
import { setSettings } from "./editorview/settings-field";
import { registerBuiltinContainers } from "./containers";
import { getContainer } from "./containers/registry";
import { tocItemsFromHeadings } from "./toc/model";

/**
 * One rendered container. A record exists exactly while its widget does, so the
 * sections around a container can ask "has it been rendered?" — a member block
 * or a closer is only hidden when the answer is yes. Nothing else is ever
 * hidden, so a container that fails to render degrades to plain Markdown
 * rather than to missing content.
 */
interface ContainerRecord {
	/** Note the container is in. */
	sourcePath: string;
	/** Identifies the renderer (pane, hover preview) that drew the widget. */
	docId: string;
	/** Trimmed opener text, e.g. `::code-group`. */
	openerText: string;
	/** Position of the opener among all lines with the same text. */
	ordinal: number;
	/** The region the widget was built from. */
	signature: string;
	/** The opener's section element, which holds the widget. */
	host: HTMLElement;
	/** Context of the opener's section: `getSectionInfo` answers for its renderer, `addChild` owns the widget. */
	ctx: MarkdownPostProcessorContext;
	/** Rebuild the widget from another version of the document. */
	rebuild: (map: SourceMap, region: ContainerRegion) => void;
}

/** An element hidden because a container widget renders the same content. */
interface HiddenMember {
	el: HTMLElement;
	ctx: MarkdownPostProcessorContext;
	/**
	 * `"code"` — a fenced block, re-enhanced standalone when shown again.
	 * `"content"` — prose/heading inside a content container (`steps`); shown
	 * as-is, since the member section re-renders it the normal way.
	 */
	kind: "code" | "content";
}

/** A hidden `<pre>` — the code-member flavour of {@link HiddenMember}. */
type HiddenCodeMember = HiddenMember & { el: HTMLPreElement; kind: "code" };

/**
 * A section's place in its document: what Obsidian knows about the section,
 * and the document's source map. Enough to tell which container region any
 * line of the section falls into. Read once per section — asking Obsidian for
 * a section is a search through all of the renderer's sections.
 */
interface SectionAt {
	section: MarkdownSectionInformation;
	map: SourceMap;
}

/** How long editing must settle before containers are re-checked against the source. */
const SYNC_DEBOUNCE_MS = 250;

/**
 * Least time between two passes over the workspace layout. `layout-change`
 * fires continuously while a pane is dragged (Obsidian throttles it to 10 ms).
 */
const LAYOUT_THROTTLE_MS = 100;

/** The `[TOC]` declaration as a rendered paragraph: the whole paragraph is the marker. */
const TOC_MARKER_RE = /^\s*\[toc\]\s*$/i;

export default class ObsidianMdcPlugin extends Plugin {
	settings!: ObsidianMdcSettings;
	private settingsRef!: SettingsRef;
	/** One record per rendered container, across all notes and renderers. */
	private containers: ContainerRecord[] = [];
	/** The widget currently drawn in a section element. */
	private widgets = new WeakMap<HTMLElement, ContainerWidget>();
	private hiddenMembers: HiddenMember[] = [];
	private syncTimers = new Map<string, number>();
	private syncGenerations = new Map<string, number>();
	private layoutTimer: number | null = null;
	private layoutPending = false;
	private unloaded = false;
	/** Floating `[TOC]` panels of the open Reading Views. */
	private tocManager!: ReadingTocManager;

	async onload(): Promise<void> {
		await this.loadSettings();
		this.settingsRef = { value: this.settings };

		// Register built-in containers (code-group/tree/collapse) and wire the
		// registry into the parser. Future directives can call registerContainer
		// separately without touching the parser or this dispatcher.
		registerBuiltinContainers();

		this.registerMarkdownPostProcessor((el, ctx) => this.process(el, ctx));
		this.registerEditorExtension(buildLivePreviewExtensions(this.app, this.settingsRef));
		this.addSettingTab(new ObsidianMdcSettingTab(this.app, this));

		// The floating `[TOC]` panel is a view-level overlay: it follows the
		// layout (panes opened/closed, Reading/Live Preview switched) and the
		// note's metadata cache (headings edited).
		this.tocManager = new ReadingTocManager(this.app, () => this.settings);
		this.registerEvent(this.app.workspace.on("layout-change", () => this.onLayoutChange()));
		this.registerEvent(this.app.metadataCache.on("changed", (file) => this.tocManager.notifyFile(file.path)));
		// Enabling the plugin fires no layout-change for the views already open:
		// sync them once the workspace is laid out (immediately when it is).
		this.app.workspace.onLayoutReady(() => {
			// Obsidian runs this even for a plugin that was disabled in the meantime.
			if (!this.unloaded) this.onLayoutChange();
		});

		// Removing a block re-renders no section at all — Obsidian recycles every
		// unchanged one — so nothing would notice the widget is out of date. The
		// document itself is watched for that case.
		this.registerEvent(
			this.app.workspace.on("editor-change", (editor, info) => {
				const path = info?.file?.path;
				if (path) this.requestSync(path, () => editor.getValue());
			}),
		);
		this.registerEvent(
			this.app.vault.on("modify", (file) => {
				if (file instanceof TFile) this.requestSync(file.path, () => this.app.vault.cachedRead(file));
			}),
		);
	}

	async loadSettings(): Promise<void> {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
		this.settingsRef.value = this.settings;
		this.app.workspace.iterateAllLeaves((leaf) => {
			const view = leaf.view;
			if (!(view instanceof MarkdownView)) return;
			if (view.editor) {
				dispatchEditorEffect(view.editor, setSettings.of(this.settings));
			}
			// Containers are drawn by a post-processor, so a setting that switches
			// them on or off only shows once Reading View renders again.
			if (view.getMode() === "preview") view.previewMode.rerender(true);
		});
		// Reaches the editors that are not a workspace leaf of their own (a
		// note embedded in a canvas), which the loop above does not.
		this.app.workspace.updateOptions();
		this.tocManager.reconcile();
	}

	onunload(): void {
		this.unloaded = true;
		this.tocManager.unload();
		for (const timer of this.syncTimers.values()) window.clearTimeout(timer);
		this.syncTimers.clear();
		this.syncGenerations.clear();
		if (this.layoutTimer !== null) window.clearTimeout(this.layoutTimer);
	}

	/**
	 * Follow a layout change: sync the `[TOC]` panels, and drop hidden-member
	 * entries whose preview has been closed. Both look at every open note, and
	 * the event fires many times a second while a pane is dragged — so a pass
	 * runs at most every {@link LAYOUT_THROTTLE_MS}, and once more after the
	 * last change of a burst, so nothing rests on an event that was skipped.
	 */
	private onLayoutChange(): void {
		if (this.layoutTimer !== null) {
			this.layoutPending = true;
			return;
		}
		this.tocManager.reconcile();
		this.reconcileHidden();
		this.layoutTimer = window.setTimeout(() => {
			this.layoutTimer = null;
			if (this.layoutPending) {
				this.layoutPending = false;
				this.onLayoutChange();
			}
		}, LAYOUT_THROTTLE_MS);
	}

	/**
	 * Reading-View post-processor entry point.
	 *
	 * Obsidian renders a note section by section and calls this once per
	 * section, passing only that section. Each section therefore decides its
	 * role from the document source — never from the DOM around it, which may
	 * be unrendered, scrolled off-screen (detached) or rebuilt at any time:
	 *
	 *   - an opener section draws the whole container into itself, from source;
	 *   - a member section hides its own copy of a block the widget shows;
	 *   - a closer section hides its marker;
	 *   - every other code block is enhanced on its own.
	 */
	private process(el: HTMLElement, ctx: MarkdownPostProcessorContext): void {
		if (!shouldProcess(ctx, this.settings)) return;
		const at = this.sectionAt(el, ctx);
		this.processParagraphs(el, ctx, at);
		this.processCodeBlocks(el, ctx, at);
		this.processContentMembers(el, ctx, at);
	}

	/**
	 * A rendered element's section, with the document's source map — or null
	 * without source information: a note embedded in another note, or a
	 * preview that has been closed (Obsidian then forgets every section).
	 */
	private sectionAt(el: HTMLElement, ctx: MarkdownPostProcessorContext): SectionAt | null {
		const section = getSection(el, ctx);
		return section ? { section, map: getSourceMap(section.text) } : null;
	}

	/**
	 * Paragraphs that are syntax rather than content, in one pass over them:
	 *
	 *   - the `[TOC]` declaration is hidden when the note has headings to list
	 *     (the same condition under which the floating panel mounts). Live
	 *     Preview keeps the line visible — its CM extension dims it instead,
	 *     so it stays editable.
	 *   - a container opener draws the whole container into its own section,
	 *     from source; the closer, or a marker nested in the container, is
	 *     hidden while the container's widget exists.
	 */
	private processParagraphs(el: HTMLElement, ctx: MarkdownPostProcessorContext, at: SectionAt | null): void {
		// Markers only exist where the document has a container region.
		const markerSource = at !== null && at.map.regions.length > 0 ? at : null;
		const wantToc = this.settings.enableToc;
		if (markerSource === null && !wantToc) return;

		const declarations: HTMLParagraphElement[] = [];
		for (const p of el.querySelectorAll<HTMLParagraphElement>("p")) {
			const text = p.textContent ?? "";
			if (wantToc && TOC_MARKER_RE.test(text)) declarations.push(p);
			if (markerSource !== null) this.processMarker(p, text, markerSource, ctx);
		}
		if (declarations.length > 0 && tocItemsOf(this.app, ctx.sourcePath, this.settings).length > 0) {
			for (const p of declarations) p.style.display = "none";
		}
	}

	/**
	 * An opener paragraph — one whose text is only colons and a name: draw its
	 * container into it. The closer, or a marker nested in a container, is
	 * hidden while that container's widget exists.
	 */
	private processMarker(p: HTMLParagraphElement, text: string, at: SectionAt, ctx: MarkdownPostProcessorContext): void {
		const trimmed = text.trim();
		if (!trimmed.startsWith(":")) return;
		const line = paragraphLine(at, trimmed);
		if (line === -1) return; // rendered unlike it was written
		const region = regionAt(at.map, line);
		// No region: stray colons, or a container that is never closed.
		if (!region) return;
		if (region.openerLine === line) {
			this.renderRegion(region, at, p, ctx);
		} else if (this.recordsFor(ctx, region, at.map).length > 0) {
			// The closer, or a marker nested in the container: syntax, not content.
			p.style.display = "none";
		}
	}

	private renderRegion(region: ContainerRegion, at: SectionAt, opener: HTMLElement, ctx: MarkdownPostProcessorContext): void {
		const host = openerSection(ctx, opener);
		if (!host) return;

		const component = getContainer(region.open.name);
		const enabled = component !== undefined && (!component.settingKey || !!this.settings[component.settingKey]);
		const needsBlocks = component?.requiresBlocks ?? true;
		if (!component || !enabled || (needsBlocks && region.blocks.length === 0)) {
			// Switched off, or nothing to show: back to plain Markdown, and the
			// blocks it hid stand on their own again.
			this.disposeHost(host, ctx.sourcePath);
			return;
		}
		this.mount(region, at.map, host, ctx);
	}

	/** Draw a container's widget into its opener's section element. */
	private mount(region: ContainerRegion, map: SourceMap, host: HTMLElement, ctx: MarkdownPostProcessorContext): void {
		const component = getContainer(region.open.name);
		if (!component) return;
		// Rendering the same section again replaces its previous widget.
		this.disposeHost(host, ctx.sourcePath, false);

		const record: ContainerRecord = {
			sourcePath: ctx.sourcePath,
			docId: ctx.docId,
			openerText: map.lines[region.openerLine].trim(),
			ordinal: region.ordinal,
			signature: region.signature,
			host,
			ctx,
			rebuild: (nextMap, nextRegion) => this.mount(nextRegion, nextMap, host, ctx),
		};

		const widget = new ContainerWidget(host, () => this.forget(record));
		const blocks = memberBlocksOf(region);
		host.empty();
		host.addClass("omdc-host");
		host.setAttribute("data-omdc-container-text", record.openerText);

		let handled = false;
		try {
			handled = component.render({
				model: containerModelOf(region, blocks),
				blocks,
				body: map.lines.slice(region.openerLine + 1, region.closerLine).join("\n"),
				host,
				env: { app: this.app, settings: this.settings, ctx, owner: widget },
			});
		} catch (e) {
			console.warn("[obsidian-mdc] container render failed:", e);
		}
		if (!handled) {
			// Back to plain Markdown. The widget that hid the container's
			// members is gone with the old one, so they are shown again.
			this.restoreOpener(host, record.openerText);
			this.reconcileHidden(ctx.sourcePath);
			return;
		}

		this.widgets.set(host, widget);
		this.containers.push(record);
		ctx.addChild(widget);
		this.reconcileHidden(ctx.sourcePath);
	}

	/** Unload the widget drawn in `host` and forget its container. */
	private disposeHost(host: HTMLElement, sourcePath: string, reconcile = true): void {
		const widget = this.widgets.get(host);
		if (!widget) return;
		this.widgets.delete(host);
		widget.unload(); // forgets the container
		host.removeClass("omdc-host");
		host.removeAttribute("data-omdc-container-text");
		if (reconcile) this.reconcileHidden(sourcePath);
	}

	/** Put the opener back as plain text after a widget could not be built. */
	private restoreOpener(host: HTMLElement, text: string): void {
		host.empty();
		host.removeClass("omdc-host");
		host.removeAttribute("data-omdc-container-text");
		host.createEl("p", { text });
	}

	private forget(record: ContainerRecord): void {
		const index = this.containers.indexOf(record);
		if (index !== -1) this.containers.splice(index, 1);
	}

	/**
	 * The widgets a renderer has drawn for `region` — at most one, but only
	 * while its section is alive.
	 */
	private recordsFor(ctx: MarkdownPostProcessorContext, region: ContainerRegion, map: SourceMap): ContainerRecord[] {
		const openerText = map.lines[region.openerLine].trim();
		return this.liveRecords(ctx.sourcePath, ctx.docId).filter(
			(record) => record.openerText === openerText && record.ordinal === region.ordinal,
		);
	}

	/** Live containers of one note — all renderers, or one when `docId` is given. */
	private liveRecords(sourcePath: string, docId?: string): ContainerRecord[] {
		this.containers = this.containers.filter(
			(record) =>
				record.sourcePath !== sourcePath ||
				(docId !== undefined && record.docId !== docId) ||
				// Obsidian discards a section's element when it is rebuilt; a widget
				// whose section is gone can no longer be reached through its renderer.
				isLive(record),
		);
		return this.containers.filter(
			(record) => record.sourcePath === sourcePath && (docId === undefined || record.docId === docId),
		);
	}

	private processCodeBlocks(el: HTMLElement, ctx: MarkdownPostProcessorContext, at: SectionAt | null): void {
		for (const pre of Array.from(el.querySelectorAll<HTMLPreElement>("pre"))) {
			if (!isCodeBlock(pre) || isProcessed(pre) || pre.closest(".omdc-host")) continue;

			// A member of a container. Once that container's widget exists it
			// shows this block itself, so this copy is hidden — and the widget
			// must show the block as it is now.
			const region = at ? regionAt(at.map, fenceLine(at, pre)) : null;
			if (at && region) {
				const records = this.recordsFor(ctx, region, at.map);
				if (records.length > 0) {
					hideMember(pre, ctx, "code", this.hiddenMembers);
					for (const record of records) {
						if (record.signature !== region.signature) record.rebuild(at.map, region);
					}
					continue;
				}
			}

			ctx.addChild(new CodeBlockRenderer(pre, this.settings, ctx));
		}
	}

	/**
	 * Sections holding prose, headings or lists *inside a content container*
	 * (`steps`): the widget renders the whole body from source, so those
	 * sections hide their own copies while the widget exists — the same
	 * contract the code-block members have. Nothing is hidden without a live
	 * record, so a container that fails to render degrades to plain Markdown.
	 */
	private processContentMembers(el: HTMLElement, ctx: MarkdownPostProcessorContext, at: SectionAt | null): void {
		// Only the body of a content container is hidden; a document without
		// one has nothing to look for here.
		if (at === null || !at.map.regions.some((region) => getContainer(region.open.name)?.consumesContent)) return;

		for (const child of Array.from(el.children)) {
			if (!child.instanceOf(HTMLElement)) continue;
			if (child.tagName === "PRE") continue; // handled by processCodeBlocks
			// Container markers are handled by processParagraphs.
			if (child.tagName === "P" && (child.textContent ?? "").trim().startsWith(":")) continue;
			// Content the widget already rendered (nested MarkdownRenderer call).
			if (child.closest(".omdc-host")) continue;

			const line = firstLine(at);
			const region = line === -1 ? null : regionAt(at.map, line);
			if (!region || region.openerLine === line || region.closerLine === line) continue;
			if (!getContainer(region.open.name)?.consumesContent) continue;
			const records = this.recordsFor(ctx, region, at.map);
			if (records.length === 0) continue;

			hideMember(child, ctx, "content", this.hiddenMembers);
			for (const record of records) {
				if (record.signature !== region.signature) record.rebuild(at.map, region);
			}
		}
	}

	/**
	 * Enforce the one thing member sections rely on: a hidden block belongs to a
	 * container whose widget exists in its own renderer. When the widget is
	 * gone — the container was unbalanced, renamed or switched off — the blocks
	 * it hid are shown and enhanced on their own again.
	 *
	 * For `sourcePath`, only that note is looked at. Without it, every entry
	 * is: the pass also drops the entries of previews that have been closed,
	 * which nothing else would ever ask about again.
	 */
	private reconcileHidden(sourcePath?: string): void {
		const everyNote = sourcePath === undefined;
		this.hiddenMembers = this.hiddenMembers.filter((member) => {
			if (everyNote) {
				// A preview that closed took its sections with it; its hidden copies are gone too.
				if (!belongsToRenderer(member.ctx, member.el)) return false;
			} else if (member.ctx.sourcePath !== sourcePath) {
				return true;
			}

			let records: ContainerRecord[] = [];
			let consumes = false;
			const at = this.sectionAt(member.el, member.ctx);
			if (at !== null) {
				const line = member.kind === "content" ? firstLine(at) : fenceLine(at, member.el as HTMLPreElement);
				const region = line === -1 ? null : regionAt(at.map, line);
				if (region) {
					records = this.recordsFor(member.ctx, region, at.map);
					consumes = !!getContainer(region.open.name)?.consumesContent;
				}
			}
			if (records.length > 0 && (member.kind === "code" || consumes)) return true;
			// The widget is gone: show the copy again.
			member.el.style.display = "";
			if (member.kind === "code") this.showStandalone(member as HiddenCodeMember);
			return false;
		});
	}

	private showStandalone(member: HiddenCodeMember): void {
		member.el.style.display = "";
		const pre = member.el as HTMLPreElement;
		if (isProcessed(pre)) return;
		try {
			member.ctx.addChild(new CodeBlockRenderer(pre, this.settings, member.ctx));
		} catch (e) {
			console.warn("[obsidian-mdc] code block render failed:", e);
		}
	}

	/** Re-check the containers of a note against `getText()` once editing settles. */
	private requestSync(path: string, getText: () => string | Promise<string>): void {
		const pending = this.syncTimers.get(path);
		if (pending !== undefined) window.clearTimeout(pending);
		const timer = window.setTimeout(() => {
			this.syncTimers.delete(path);
			void this.syncDocument(path, getText);
		}, SYNC_DEBOUNCE_MS);
		this.syncTimers.set(path, timer);
	}

	private async syncDocument(path: string, getText: () => string | Promise<string>): Promise<void> {
		// Most notes hold nothing this sync could update — no live container,
		// nothing hidden — and every non-markdown file is one of them. That is
		// checked before the text is read: reading and parsing a note is the
		// whole cost, and it would be paid for every edit pause in every note.
		if (this.liveRecords(path).length === 0 && !this.hasHiddenMembers(path)) return;

		const generation = (this.syncGenerations.get(path) ?? 0) + 1;
		this.syncGenerations.set(path, generation);
		let text: string;
		try {
			text = await getText();
		} catch (e) {
			console.warn("[obsidian-mdc] could not read document for sync:", e);
			return;
		}
		// A newer sync was requested while reading: let that one apply instead.
		if (this.syncGenerations.get(path) !== generation) return;

		const map = getSourceMap(text);
		for (const record of this.liveRecords(path)) {
			const region = regionByOpener(map, record.openerText, record.ordinal);
			// No region: the opener is gone or unclosed now. Its section re-renders
			// on its own when the renderer catches up; leave the widget alone.
			if (region && region.signature !== record.signature) record.rebuild(map, region);
		}
		this.reconcileHidden(path);
	}

	private hasHiddenMembers(path: string): boolean {
		return this.hiddenMembers.some((member) => member.ctx.sourcePath === path);
	}
}

/** The note's TOC items, from its metadata cache headings. */
function tocItemsOf(app: App, sourcePath: string, settings: ObsidianMdcSettings): ReturnType<typeof tocItemsFromHeadings> {
	const headings = app.metadataCache.getCache(sourcePath)?.headings ?? [];
	return tocItemsFromHeadings(
		headings.map((h) => ({ level: h.level, text: h.heading, line: h.position.start.line })),
		settings.tocMaxDepth,
	);
}

/**
 * The section element an opener paragraph lives in — the element a container is
 * drawn into.
 *
 * Obsidian hands that section to the post-processor as its root (`ctx.el`).
 * Sections are rendered before they are attached to the document, so for versions
 * without `ctx.el` the detached top of the opener's ancestor chain stands in
 * (see {@link findBlockScope}).
 *
 * Only a section that holds nothing but the opener can host the widget. An
 * opener inside a list or a blockquote has more around it: it is left as text
 * and its blocks are enhanced on their own.
 */
function openerSection(ctx: MarkdownPostProcessorContext, opener: HTMLElement): HTMLElement | null {
	const root = (ctx as { el?: HTMLElement }).el;
	const section =
		root && root !== opener && root.nodeType === 1 && root.contains(opener) ? root : findBlockScope(opener);
	if (!section || !section.instanceOf(HTMLElement)) return null;
	if (section.children.length !== 1 || section.firstElementChild !== opener) return null;
	return section;
}

function isLive(record: ContainerRecord): boolean {
	return belongsToRenderer(record.ctx, record.host);
}

/**
 * Whether the renderer that drew `ctx` still knows `el`. Obsidian forgets
 * every section of a preview when it closes, so a context of a closed preview
 * answers false for anything.
 */
function belongsToRenderer(ctx: MarkdownPostProcessorContext, el: HTMLElement): boolean {
	try {
		return ctx.getSectionInfo(el) !== null;
	} catch {
		return false;
	}
}

/** Hide a member element on behalf of its container's widget. */
function hideMember(el: HTMLElement, ctx: MarkdownPostProcessorContext, kind: "code" | "content", hidden: HiddenMember[]): void {
	el.style.display = "none";
	if (!hidden.some((member) => member.el === el)) hidden.push({ el, ctx, kind });
}

/**
 * Dispatch a CodeMirror StateEffect on an Obsidian editor's underlying EditorView.
 */
function dispatchEditorEffect(editor: Editor, effect: unknown): void {
	const cm = (editor as unknown as { cm?: { dispatch?: (spec: unknown) => void } }).cm;
	if (cm && typeof cm.dispatch === "function") {
		cm.dispatch({ effects: effect });
	}
}

/** The line of the section that holds a marker paragraph rendered as `text`, or -1. */
function paragraphLine(at: SectionAt, text: string): number {
	const last = Math.min(at.section.lineEnd, at.map.lines.length - 1);
	for (let line = Math.max(0, at.section.lineStart); line <= last; line++) {
		if (at.map.lines[line].trim() === text) return line;
	}
	return -1;
}

/**
 * The section's first non-empty line, or -1. Used for content members, whose
 * rendered text does not map to the source line verbatim (headings carry
 * `###`, lists their markers), so unlike {@link paragraphLine} any line of the
 * section answers: it only matters *which region* the line falls into.
 */
function firstLine(at: SectionAt): number {
	const last = Math.min(at.section.lineEnd, at.map.lines.length - 1);
	for (let line = Math.max(0, at.section.lineStart); line <= last; line++) {
		if (at.map.lines[line].trim() === "") continue;
		return line;
	}
	return -1;
}

/** The source line of the fence that opened the code block rendered into `pre`, or -1. */
function fenceLine(at: SectionAt, pre: HTMLPreElement): number {
	const code = pre.querySelector(":scope > code");
	return fenceLineNear(at.map, at.section.lineStart, at.section.lineEnd, code?.textContent ?? "");
}
