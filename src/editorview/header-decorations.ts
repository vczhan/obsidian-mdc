import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";
import { StateField, type EditorState, type Range } from "@codemirror/state";
import { codeBlockPositionsField, positionsChanged } from "./code-block-positions";
import { HeaderWidget } from "./header-widget";
import { settingsFacet } from "./settings-field";
import { hasCodeBlockHeader } from "../widgets/code-block-header-dom";

/**
 * StateField — inserts a {@link HeaderWidget} at the start of every code block
 * (filename + icon + copy button).
 *
 * A block widget changes document geometry, so its set covers the whole
 * document — never a matter of what is on screen — and is rebuilt only when a
 * block moves or its header changes: a document change, the located blocks
 * changing (which includes CodeMirror finishing a background parse), or a
 * settings change.
 *
 * The widget is `block: true` so it sits on its own line above the code block.
 * CodeMirror takes block widgets from a StateField only: a ViewPlugin's
 * decorations are applied per viewport and may not change the line structure,
 * so one that supplies a block widget makes the view throw.
 */
export const headerDecorationsField = StateField.define<DecorationSet>({
	create(state): DecorationSet {
		return buildHeaderDecorations(state);
	},
	update(value, tr): DecorationSet {
		if (
			tr.docChanged ||
			tr.startState.facet(settingsFacet) !== tr.state.facet(settingsFacet) ||
			positionsChanged(tr)
		) {
			return buildHeaderDecorations(tr.state);
		}
		return value;
	},
	provide: (field) => EditorView.decorations.from(field),
});

function buildHeaderDecorations(state: EditorState): DecorationSet {
	const settings = state.facet(settingsFacet);
	// Skip when neither header feature is enabled.
	if (!settings.enableFilenameHeader && !settings.enableCopyButton) return Decoration.none;

	const positions = state.field(codeBlockPositionsField, false) ?? [];
	if (positions.length === 0) return Decoration.none;

	const decos: Range<Decoration>[] = [];
	for (const [index, block] of positions.entries()) {
		// Live Preview has no copy button of its own, so the header carries one.
		if (!hasCodeBlockHeader(block.filename, settings, true)) continue;
		decos.push(
			Decoration.widget({
				widget: new HeaderWidget(index, block.filename, settings),
				side: -1, // place above the block
				block: true,
			}).range(block.from, block.from),
		);
	}
	try {
		return Decoration.set(decos, true);
	} catch {
		return Decoration.none;
	}
}
