import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import type { Range, Text } from "@codemirror/state";
import { codeBlockPositionsField, positionsChanged, type CodeBlockPosition } from "./code-block-positions";
import { settingsFacet } from "./settings-field";
import type { ObsidianMdcSettings } from "../settings";
import { MARKER_KIND_TO_CLASS } from "../parser/line-markers";
import { buildDiffSignDom, type DiffSignKind } from "../widgets/diff-sign-dom";

/**
 * ViewPlugin — per-line decorations for code blocks: line highlighting, line
 * numbers, diff colours, and VitePress `// [!code ...]` markers.
 *
 * Emits three decoration kinds:
 *   - `Decoration.line` (one per affected line) carrying all merged classes
 *     (highlight / diff / error / warning / focus-dim) and the line-number
 *     `data-omdc-line` attribute.
 *   - `Decoration.replace` to hide each `// [!code ...]` marker's literal text.
 *   - a zero-width inline `Decoration.widget` with the `+` / `-` of a line
 *     marked `// [!code ++]` / `// [!code --]`. An element, not a `::before`:
 *     that pseudo-element is the line number whenever numbers are on.
 *
 * Only what the editor draws is decorated — its visible ranges, a small slice
 * of a long document — so a rebuild costs about what a screen holds.
 *
 * Rebuild triggers: document change, viewport change, settings field change,
 * or a change to the located blocks — which also covers CodeMirror finishing
 * a background parse, published as a transaction that changes no document.
 */
class LineDecorationsPlugin {
	decorations: DecorationSet;
	private lastSettings?: ObsidianMdcSettings;

	constructor(view: EditorView) {
		this.decorations = this.build(view);
		this.lastSettings = view.state.facet(settingsFacet);
	}

	update(update: ViewUpdate): void {
		if (
			update.docChanged ||
			update.viewportChanged ||
			this.settingsChanged(update) ||
			positionsChanged(update)
		) {
			this.decorations = this.build(update.view);
		}
	}

	private settingsChanged(update: ViewUpdate): boolean {
		const current = update.view.state.facet(settingsFacet);
		if (current !== this.lastSettings) {
			this.lastSettings = current;
			return true;
		}
		return false;
	}

	private build(view: EditorView): DecorationSet {
		const state = view.state;
		const settings = state.facet(settingsFacet);

		const positions = state.field(codeBlockPositionsField, false) ?? [];
		// What the editor draws. Lines outside it are decorated when they
		// scroll into it.
		const drawn = view.visibleRanges;
		if (positions.length === 0 || drawn.length === 0) return Decoration.none;

		const items: Range<Decoration>[] = [];
		for (const block of positions) {
			if (!drawn.some((range) => range.to > block.bodyFrom && range.from < block.bodyTo)) continue;
			this.decorateBlock(block, state.doc, settings, drawn, items);
		}

		// Use Decoration.set(sort=true) so CM6 handles the strict ordering
		// (line decos and inline decos have different startSides). try/catch
		// guards against any ordering edge case crashing the editor.
		try {
			return Decoration.set(items, true);
		} catch {
			return Decoration.none;
		}
	}

	/** The decorations of the block's lines that fall inside the drawn ranges. */
	private decorateBlock(
		block: CodeBlockPosition,
		doc: Text,
		settings: ObsidianMdcSettings,
		drawn: readonly { from: number; to: number }[],
		items: Range<Decoration>[],
	): void {
		// The body's lines, by document line number.
		const firstLine = doc.lineAt(block.bodyFrom).number;
		const lastLine = block.bodyTo > block.bodyFrom ? doc.lineAt(block.bodyTo - 1).number : firstLine - 1;
		if (lastLine < firstLine) return;

		const wantNumbers = resolveLineNumbers(settings, block.lineNumbers, block.lineNumberStart);
		// Gutter width for the stylesheet: 1ch per digit of the largest number.
		const gutterDigits = String(lastLine - firstLine + wantNumbers.start).length;
		const highlightSet = settings.enableLineHighlight ? new Set(block.highlights) : null;
		const wantDiff = settings.enableDiffHighlight && block.language === "diff";
		const focusSet = new Set(block.focusLines);
		const hasFocus = focusSet.size > 0;

		// Marker-derived classes and diff signs, by 0-based body line.
		const markerClassesByLine = new Map<number, string[]>();
		const signByLine = new Map<number, DiffSignKind>();
		for (const marker of block.markers) {
			const list = markerClassesByLine.get(marker.line) ?? [];
			list.push(MARKER_KIND_TO_CLASS[marker.kind]);
			markerClassesByLine.set(marker.line, list);
			// One sign per line, from its first diff marker.
			if (!signByLine.has(marker.line)) {
				if (marker.kind === "diff-add") signByLine.set(marker.line, "add");
				else if (marker.kind === "diff-del") signByLine.set(marker.line, "del");
			}
			// Hide the marker's literal text where the editor draws it.
			if (drawn.some((range) => range.to > marker.from && range.from < marker.to)) {
				items.push(Decoration.replace({}).range(marker.from, marker.to));
			}
		}

		for (const range of drawn) {
			if (range.to <= block.bodyFrom || range.from >= block.bodyTo) continue;
			const fromLine = Math.max(firstLine, doc.lineAt(Math.max(range.from, block.bodyFrom)).number);
			const toLine = Math.min(lastLine, doc.lineAt(Math.min(range.to - 1, block.bodyTo - 1)).number);
			for (let number = fromLine; number <= toLine; number++) {
				const line = doc.line(number);
				const i = number - firstLine;
				const classes: string[] = [];
				const attrs: Record<string, string> = {};

				if (highlightSet?.has(i + 1)) classes.push("omdc-line-highlighted");
				if (wantNumbers.on) {
					attrs["data-omdc-line"] = String(i + wantNumbers.start);
					attrs.style = `--omdc-gutter-digits: ${gutterDigits}`;
				}
				if (wantDiff) {
					const trimmed = line.text.trimStart();
					if (trimmed.startsWith("+")) classes.push("omdc-diff-add");
					else if (trimmed.startsWith("-")) classes.push("omdc-diff-del");
				}
				if (hasFocus && !focusSet.has(i)) classes.push("omdc-line-dimmed");
				const markerClasses = markerClassesByLine.get(i);
				if (markerClasses) classes.push(...markerClasses);
				// The sign is a widget, and the stylesheet widens the line's
				// gutter gap to hold it.
				const sign = signByLine.get(i);
				if (sign) classes.push("omdc-diff-marked");

				if (classes.length > 0) attrs.class = Array.from(new Set(classes)).join(" ");
				if (Object.keys(attrs).length > 0) {
					items.push(Decoration.line({ attributes: attrs }).range(line.from));
				}
				if (sign) {
					// side -1: before the cursor when both are at the line's start.
					items.push(Decoration.widget({ widget: new DiffSignWidget(sign), side: -1 }).range(line.from));
				}
			}
		}
	}
}

/** The `+` / `-` at the head of a line carrying a `// [!code --]` / `// [!code ++]` marker. */
class DiffSignWidget extends WidgetType {
	constructor(private readonly kind: DiffSignKind) {
		super();
	}

	eq(other: DiffSignWidget): boolean {
		return other.kind === this.kind;
	}

	toDOM(): HTMLElement {
		return buildDiffSignDom(this.kind);
	}
}

function resolveLineNumbers(
	settings: ObsidianMdcSettings,
	blockDirective: "on" | "off" | undefined,
	startOverride: number | undefined,
): { on: boolean; start: number } {
	const start = startOverride ?? 1;
	if (blockDirective === "on") return { on: true, start };
	if (blockDirective === "off") return { on: false, start };
	return { on: settings.enableLineNumbers, start };
}

export const lineDecorationsPlugin = ViewPlugin.fromClass(LineDecorationsPlugin, {
	decorations: (v) => v.decorations,
});
