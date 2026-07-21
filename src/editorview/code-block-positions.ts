import { syntaxTree } from "@codemirror/language";
import { StateField, type ChangeSet, type EditorState } from "@codemirror/state";
import type { SyntaxNode, SyntaxNodeRef } from "@lezer/common";
import { parseMeta } from "../parser/meta";
import { MARKER_RE, markerWordToKind, type LineMarkerKind } from "../parser/line-markers";

/**
 * StateField ① — locate every fenced code block in the document.
 *
 * Walks the Lezer markdown syntax tree for `FencedCode` nodes and records each
 * one's document range, parsed info-string metadata, VitePress line markers
 * (with their document offsets so they can be hidden), and line-number
 * directives. Other fields and the decoration plugins read this to avoid
 * re-scanning.
 *
 * The walk runs again on every edit, so it is kept proportionate to what an
 * edit can change: it does not enter the inline content of paragraphs and
 * headings, and a block the edit left where it was keeps what was parsed for
 * it before.
 */
export const codeBlockPositionsField = StateField.define<CodeBlockPosition[]>({
	create(state) {
		return scanCodeBlocks(state);
	},
	update(value, tr) {
		if (tr.docChanged) return scanCodeBlocks(tr.state, value, tr.changes);
		const before = syntaxTree(tr.startState);
		const after = syntaxTree(tr.state);
		// CodeMirror parses a long document in the background: each further
		// chunk of the tree can hold blocks the last scan did not see.
		if (before !== after) return scanCodeBlocks(tr.state);
		return value;
	},
});

/**
 * Whether a transaction changed the located blocks — moved them, added or
 * removed one, or re-parsed one. The field keeps its array when nothing
 * changed, so identity is the whole test.
 *
 * Takes a transaction or a view update — anything that carries the state
 * before and after.
 */
export function positionsChanged(update: { startState: EditorState; state: EditorState }): boolean {
	return update.startState.field(codeBlockPositionsField, false) !== update.state.field(codeBlockPositionsField, false);
}

/** A `// [!code ...]` marker's document range + its kind. */
export interface MarkerRange {
	/** Document start offset of the marker text (inclusive). */
	from: number;
	/** Document end offset of the marker text (exclusive). */
	to: number;
	kind: LineMarkerKind;
	/** 0-based line number the marker sits on. */
	line: number;
}

export interface CodeBlockPosition {
	from: number;
	to: number;
	/**
	 * Start of the block's body: the line after the opening fence. Exclusive
	 * of the fence lines, so an empty block has `bodyFrom === bodyTo`.
	 */
	bodyFrom: number;
	/**
	 * End of the body, exclusive. For a closed block this is the start of its
	 * closing fence; for one left open — whose last line is code — the end of
	 * that line.
	 */
	bodyTo: number;
	info: string;
	language: string;
	filename: string;
	highlights: number[];
	/** VitePress line markers, with absolute document ranges for hiding. */
	markers: MarkerRange[];
	/** 0-based line numbers carrying a `focus` marker. */
	focusLines: number[];
	/** Line-number override from `:line-numbers` directives (else undefined). */
	lineNumbers?: "on" | "off";
	lineNumberStart?: number;
}

/**
 * Nodes that hold only inline content, or nothing at all. A fenced code block
 * is never inside one, so the scan does not enter them. A node type missing
 * from this list is still entered — an unknown name costs a little time, but
 * can never hide a block.
 */
const NOT_AROUND_CODE: ReadonlySet<string> = new Set([
	// Blocks without block children.
	"Paragraph",
	"ATXHeading1",
	"ATXHeading2",
	"ATXHeading3",
	"ATXHeading4",
	"ATXHeading5",
	"ATXHeading6",
	"SetextHeading1",
	"SetextHeading2",
	"CodeBlock",
	"HTMLBlock",
	"LinkReference",
	"HorizontalRule",
	"Table",
	"TableHeader",
	"TableRow",
	"TableCell",
	"Task",
	// Inline content and the marks that delimit it.
	"Escape",
	"Entity",
	"CodeMark",
	"CodeInfo",
	"LinkMark",
	"EmphasisMark",
	"StrikethroughMark",
	"HeaderMark",
	"ListMark",
	"QuoteMark",
	"TaskMarker",
	"TableDelimiter",
	"Emphasis",
	"StrongEmphasis",
	"Link",
	"Image",
	"Autolink",
	"URL",
	"LinkLabel",
	"LinkTitle",
	"InlineCode",
	"Strikethrough",
	"HTMLTag",
	"Comment",
]);

function scanCodeBlocks(state: EditorState, previous?: CodeBlockPosition[], changes?: ChangeSet): CodeBlockPosition[] {
	const positions: CodeBlockPosition[] = [];

	// The blocks an edit left alone — same text, so what was parsed for them
	// still holds — keyed by the span they occupy now. An edit above a block
	// shifts it; its offsets are translated along with it.
	const untouched = new Map<string, CodeBlockPosition>();
	if (previous && changes && !changes.empty) {
		for (const block of previous) {
			if (changes.touchesRange(block.from, block.to)) continue;
			const shifted = translate(block, changes);
			untouched.set(`${shifted.from}/${shifted.to}`, shifted);
		}
	}

	syntaxTree(state).iterate({
		enter(node: SyntaxNodeRef) {
			if (node.name !== "FencedCode") return !NOT_AROUND_CODE.has(node.name);

			const from = node.from;
			const to = node.to;
			const kept = untouched.get(`${from}/${to}`);
			if (kept) {
				positions.push(kept);
				return false;
			}

			let info = "";
			const tree = node.node;
			const infoChild = tree.getChild("CodeInfo");
			if (infoChild) {
				info = state.doc.sliceString(infoChild.from, infoChild.to).trim();
			}

			const openerLine = state.doc.lineAt(from);
			const lastLine = state.doc.lineAt(to);
			// A closed block ends on its closing fence, which is not part of its
			// body; one left open ends on its last line of code, which is.
			const closed = fenceMarks(tree) >= 2;
			const bodyFrom = closed
				? openerLine.to + 1 <= to
					? openerLine.to + 1
					: from
				: Math.min(openerLine.to + 1, state.doc.length);
			const bodyTo = closed ? (lastLine.from > bodyFrom ? lastLine.from : bodyFrom) : Math.max(bodyFrom, to);

			const meta = parseMeta(info);
			const { markers, focusLines } = scanMarkers(state, bodyFrom, bodyTo);

			positions.push({
				from,
				to,
				bodyFrom,
				bodyTo,
				info,
				language: meta.language,
				filename: meta.filename,
				highlights: meta.highlights,
				markers,
				focusLines: Array.from(focusLines),
				lineNumbers: meta.lineNumbers,
				lineNumberStart: meta.lineNumberStart,
			});
			return false;
		},
	});

	return positions;
}

/**
 * A block no change touched, at its offsets in the document after `changes`.
 * The same object when nothing moved, a translated copy otherwise.
 */
function translate(block: CodeBlockPosition, changes: ChangeSet): CodeBlockPosition {
	const from = changes.mapPos(block.from, -1);
	const to = changes.mapPos(block.to, 1);
	if (from === block.from && to === block.to) return block;
	const map = (pos: number, assoc: number) => changes.mapPos(pos, assoc);
	return {
		...block,
		from,
		to,
		bodyFrom: map(block.bodyFrom, -1),
		bodyTo: map(block.bodyTo, 1),
		markers: block.markers.map((marker) => ({ ...marker, from: map(marker.from, -1), to: map(marker.to, 1) })),
	};
}

/**
 * How many fence lines a block has. Lezer marks the opening fence with a
 * `CodeMark`, and adds a second one for the closing fence — which a block left
 * open never gets, even when its last line happens to look like one.
 */
function fenceMarks(block: SyntaxNode): number {
	let marks = 0;
	for (let child = block.firstChild; child; child = child.nextSibling) {
		if (child.name === "CodeMark") marks++;
	}
	return marks;
}

/**
 * Scan the body text of a code block for `// [!code ...]` markers, recording
 * each marker's absolute document range (so the line-decorations plugin can
 * hide them via Decoration.replace) and the focus line set.
 */
function scanMarkers(state: EditorState, bodyFrom: number, bodyTo: number): {
	markers: MarkerRange[];
	focusLines: Set<number>;
} {
	const markers: MarkerRange[] = [];
	const focusLines = new Set<number>();
	if (bodyTo <= bodyFrom) return { markers, focusLines };

	const text = state.doc.sliceString(bodyFrom, bodyTo);
	// Walk line by line so we know each marker's line number.
	let lineStart = 0;
	let lineNo = 0;
	for (let i = 0; i <= text.length; i++) {
		if (i === text.length || text[i] === "\n") {
			const lineText = text.slice(lineStart, i);
			MARKER_RE.lastIndex = 0;
			let m: RegExpExecArray | null;
			while ((m = MARKER_RE.exec(lineText)) !== null) {
				const kind = markerWordToKind(m[1]);
				const absFrom = bodyFrom + lineStart + m.index;
				const absTo = absFrom + m[0].length;
				markers.push({ from: absFrom, to: absTo, kind, line: lineNo });
				if (kind === "focus") focusLines.add(lineNo);
			}
			lineStart = i + 1;
			lineNo++;
		}
	}
	return { markers, focusLines };
}
