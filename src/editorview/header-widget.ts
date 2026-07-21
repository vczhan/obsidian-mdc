import { WidgetType, type EditorView } from "@codemirror/view";
import { buildCodeBlockHeaderDom } from "../widgets/code-block-header-dom";
import { codeBlockPositionsField } from "./code-block-positions";
import type { ObsidianMdcSettings } from "../settings";

/**
 * CM6 widget rendering a code block's header (filename + icon + copy button)
 * above the first line of the block.
 *
 * A widget is identified by which block it belongs to (its index among the
 * located blocks) and what it shows — not by document offsets. CodeMirror
 * then keeps the header's DOM while the block is typed in or shifted, and
 * the copy button still copies the right text, because it looks the block up
 * in the editor state at the moment of the click.
 */
export class HeaderWidget extends WidgetType {
	constructor(
		private readonly index: number,
		private readonly filename: string,
		private readonly settings: ObsidianMdcSettings,
	) {
		super();
	}

	eq(other: HeaderWidget): boolean {
		return (
			other.index === this.index &&
			other.filename === this.filename &&
			settingsEqual(other.settings, this.settings)
		);
	}

	toDOM(view: EditorView): HTMLElement {
		const header = buildCodeBlockHeaderDom(this.filename, this.settings, {
			getCopyText: () => {
				const block = view.state.field(codeBlockPositionsField, false)?.[this.index];
				return block ? view.state.doc.sliceString(block.bodyFrom, block.bodyTo) : "";
			},
		});
		// The field only decorates blocks with something to show, so this is
		// not reached; an empty node keeps the widget's slot if it ever is.
		return header ?? document.createElement("span");
	}
}

/**
 * Shallow settings equality for widget `eq()`. Only the keys that affect header
 * rendering are compared — this keeps widgets stable across unrelated changes.
 */
function settingsEqual(a: ObsidianMdcSettings, b: ObsidianMdcSettings): boolean {
	return (
		a.enableFilenameHeader === b.enableFilenameHeader &&
		a.enableFileIcons === b.enableFileIcons &&
		a.enableCopyButton === b.enableCopyButton
	);
}
