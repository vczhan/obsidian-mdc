import { Annotation, EditorState, Prec, Transaction } from "@codemirror/state";
import type { ChangeSpec, Text, TransactionSpec } from "@codemirror/state";import { EditorView } from "@codemirror/view";
import { codeBlockPositionsField } from "./code-block-positions";
import { settingsFacet } from "./settings-field";

/** Characters whose (auto-paired) closer should push the next line one level in. */
const OPENERS = new Set(["{", "[", "("]);

/** Marks the transactions this module dispatches itself, so the filter leaves them alone. */
const ownKey = Annotation.define<boolean>();

/** What one indentation level inserts. */
function unitOf(settings: { codeIndentUnit: "2" | "4" | "tab" }): string {
	return settings.codeIndentUnit === "tab" ? "\t" : settings.codeIndentUnit === "4" ? "    " : "  ";
}

/**
 * Is the line `pos` is on part of the body of a fenced code block — between
 * its fence lines, not on one of them?
 *
 * The located blocks are consulted first. A line they do not cover is trusted
 * as outside when it sits within the located region (between two blocks is
 * prose, or a fence line). Only a position beyond the last located block is
 * ambiguous — the parser may simply not have reached that far yet (it starts
 * with the first 3000 characters and grows toward the viewport) — and for
 * those the fences are read off the text, which costs a walk from the top of
 * the note.
 */
function inCodeBody(state: EditorState, pos: number): boolean {
	const line = state.doc.lineAt(pos);
	const blocks = state.field(codeBlockPositionsField, false);
	if (blocks) {
		const block = blocks.find((b) => pos >= b.bodyFrom && pos <= b.bodyTo);
		if (block) return line.from >= block.bodyFrom && line.from < block.bodyTo;
		const last = blocks.length ? blocks[blocks.length - 1].to : -1;
		if (pos <= last) return false;
	}
	return enclosingFence(state.doc, line.number) !== null;
}

/** A fence line, after any blockquote markers: its mark and the rest of the line. */
function fenceOf(text: string): { mark: string; info: string } | null {
	for (let i = 0; i < 20; i++) {
		const quote = /^ {0,3}> ?/.exec(text);
		if (!quote) break;
		text = text.slice(quote[0].length);
	}
	const m = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(text);
	// The info string of a backtick fence may not contain a backtick.
	if (!m || (m[1][0] === "`" && m[2].includes("`"))) return null;
	return { mark: m[1], info: m[2] };
}

/**
 * The fence that opens the code block the given line is inside, or null when
 * the line is outside every block — on an opening or closing fence, or in
 * prose. Fences are paired from the top of the note, as CommonMark does: a
 * fence closes a block only when it uses the same character, is at least as
 * long, and carries no info string; anything else between the two is content.
 */
function enclosingFence(doc: Text, lineNumber: number): { line: number; mark: string } | null {
	let open: { line: number; mark: string } | null = null;
	for (let n = 1; n <= lineNumber; n++) {
		const fence = fenceOf(doc.line(n).text);
		if (!fence) continue;
		if (!open) {
			if (n === lineNumber) return null;
			open = { line: n, mark: fence.mark };
		} else if (fence.mark[0] === open.mark[0] && fence.mark.length >= open.mark.length && !fence.info.trim()) {
			if (n === lineNumber) return null;
			open = null;
		}
	}
	return open;
}

/**
 * What stands before the code on a line of a code block: its indentation —
 * and the `>` markers when the block sits in a callout or a quote, however
 * deeply indented the quote itself is. Every new line inside the block has to
 * start with it too, or it leaves the container.
 */
function linePrefix(text: string): string {
	return /^\s*(?:> ?)*\s*/.exec(text)![0];
}

/**
 * What Enter should do at `pos`, or null when Obsidian should handle it:
 *
 *   - the cursor between an opener and the closers that end the line (`{|}`,
 *     `foo({|})`): one insertion that splits the line in three, with the
 *     cursor indented on the middle line and the closers back at the
 *     original indent below;
 *   - the line ending with an opener, the cursor after it: a new line one
 *     level deeper.
 *
 * New lines open with the line's own {@link linePrefix}.
 */
function planEnter(doc: Text, pos: number, unit: string): { changes: ChangeSpec; cursor: number } | null {
	const line = doc.lineAt(pos);
	const before = line.text.slice(0, pos - line.from);
	const after = line.text.slice(pos - line.from);
	const prefix = linePrefix(line.text);
	const indented = prefix + unit;

	if (OPENERS.has(before.slice(-1)) && /^[}\])]+[ \t]*$/.test(after)) {
		return { changes: { from: pos, insert: "\n" + indented + "\n" + prefix }, cursor: pos + 1 + indented.length };
	}
	if (OPENERS.has(before.trimEnd().slice(-1)) && /^[ \t]*$/.test(after)) {
		return { changes: { from: pos, insert: "\n" + indented }, cursor: pos + 1 + indented.length };
	}
	return null;
}

/**
 * Handles Enter and Tab inside code blocks before any keymap sees them.
 *
 * Obsidian binds Enter itself (`preventDefault` included), and what it
 * dispatches is its own business — a transaction filter only sees the result,
 * in whatever shape that comes. Taking the key here makes the behaviour
 * independent of that: a `Prec.high` DOM handler runs before the keymaps
 * (CodeMirror's keymap support is itself a default-precedence key handler).
 * Anything that is not a plain Enter or Tab at a single cursor inside a code
 * block body falls through untouched.
 */
const keyHandler = Prec.high(
	EditorView.domEventHandlers({
		keydown(event, view) {
			if (event.defaultPrevented || event.isComposing || view.composing) return false;
			if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return false;
			if (event.key !== "Enter" && event.key !== "Tab") return false;
			const settings = view.state.facet(settingsFacet);
			if (!settings.enableCodeAutoIndent) return false;
			const selection = view.state.selection;
			if (selection.ranges.length !== 1 || !selection.main.empty) return false;
			const pos = selection.main.head;
			if (!inCodeBody(view.state, pos)) return false;

			const unit = unitOf(settings);
			const plan = event.key === "Enter" ? planEnter(view.state.doc, pos, unit) : { changes: { from: pos, insert: unit } as ChangeSpec, cursor: pos + unit.length };
			if (!plan) return false;
			view.dispatch({
				changes: plan.changes,
				selection: { anchor: plan.cursor },
				userEvent: event.key === "Enter" ? "input.type" : "input.indent",
				annotations: ownKey.of(true),
				scrollIntoView: true,
			});
			return true;
		},
	}),
);

/**
 * The same behaviour for Enter and Tab that arrive as transactions rather
 * than key presses — programmatic edits, mobile keyboards, or a key handler
 * registered at a higher precedence than {@link keyHandler}.
 *
 * Three transaction shapes are recognised, each only at a single cursor
 * inside a code block body:
 *
 *   - a pure newline insertion (Obsidian's own Enter: `newlineOnly()` is a
 *     `replaceSelection("\n")`), rewritten per {@link planEnter};
 *   - a whole-line replacement whose inserted text is `…{` + newline + `}…`:
 *     how a split pair arrives when Obsidian mirrors the note into another
 *     view of the same file (`MarkdownView.set` diffs the two texts and
 *     dispatches the changed lines with user event `set`);
 *   - an insertion of nothing but whitespace — Tab: Obsidian's Tab runs
 *     `indentMore`, which inserts its own unit (a tab character by default,
 *     four spaces with "indent using tabs" off). The configured unit is
 *     substituted, so Tab indents by the same width Enter does. A single
 *     space is typing, not indentation; pastes are left alone.
 *
 * The detection is deliberately text-level: it sees `{` / `[` / `(` before the
 * cursor and a closing run right after it, nothing more. It cannot tell a
 * brace inside a string literal from a real one — the cost of an occasional
 * unneeded indent is preferred over pulling in a tokenizer per language.
 */
function rewrite(tr: Transaction): Transaction | TransactionSpec {
	if (!tr.docChanged || tr.annotation(ownKey)) return tr;
	const settings = tr.startState.facet(settingsFacet);
	if (!settings.enableCodeAutoIndent) return tr;
	const state = tr.startState;
	const unit = unitOf(settings);
	// Carried over so undo grouping and the user-event marks survive; the
	// runtime always sets this field, only the public type hides it.
	const carried = (tr as { annotations?: readonly Annotation<never>[] }).annotations;
	const spec = (plan: { changes: ChangeSpec; cursor: number }): TransactionSpec => ({
		changes: plan.changes,
		selection: { anchor: plan.cursor },
		annotations: carried,
		scrollIntoView: true,
	});
	const pasted = tr.annotation(Transaction.userEvent)?.includes("paste");

	// Enter: a newline was inserted.
	const pos = plainNewlineInsertion(tr);
	if (pos !== null && inCodeBody(state, pos)) {
		const plan = planEnter(state.doc, pos, unit);
		if (plan) return spec(plan);
	}

	// Enter, mirrored: a whole line was replaced by its split version.
	const split = pasted ? null : bracketPairLineSplit(tr);
	if (split && inCodeBody(state, split.from)) {
		const prefix = linePrefix(state.doc.lineAt(split.from).text);
		return spec({
			changes: { from: split.from, to: split.to, insert: split.pre + "\n" + prefix + unit + "\n" + prefix + split.post },
			cursor: split.from + split.pre.length + 1 + prefix.length + unit.length,
		});
	}

	// Tab: whitespace was inserted. A single space is typing, not indentation;
	// a lone tab cannot be typed.
	const ws = plainWhitespaceInsertion(tr);
	if (ws && !pasted && ws.text !== unit && !(ws.text.length === 1 && ws.text !== "\t") && inCodeBody(state, ws.from)) {
		const sel = tr.selection?.main ?? state.selection.main;
		const step = (p: number) => (p <= ws.from ? p : p >= ws.to ? p - (ws.to - ws.from) + unit.length : ws.from + unit.length);
		return {
			changes: { from: ws.from, to: ws.to, insert: unit },
			selection: { anchor: step(sel.anchor), head: step(sel.head) },
			annotations: carried,
			scrollIntoView: true,
		};
	}

	return tr;
}

/**
 * The single change of a single-collapsed-cursor transaction, or null for
 * anything else (multi-cursor, several changes, a set selection, …). All the
 * shape matchers below are predicates over it.
 */
function singleChange(tr: Transaction): { fromA: number; toA: number; fromB: number; inserted: Text } | null {
	const sel = tr.selection ?? tr.startState.selection;
	if (!sel || sel.ranges.length !== 1 || !sel.main.empty) return null;
	let out: { fromA: number; toA: number; fromB: number; inserted: Text } | null = null;
	let count = 0;
	tr.changes.iterChanges((fromA, toA, fromB, _toB, inserted) => {
		count++;
		if (count === 1) out = { fromA, toA, fromB, inserted };
	});
	return count === 1 ? out : null;
}

/**
 * The insertion point of an Enter-shaped transaction: a pure insertion of a
 * newline, with nothing but optional preserved indentation on the new line.
 * Null for anything else (selected range, closing a fence, pastes, …).
 */
function plainNewlineInsertion(tr: Transaction): number | null {
	const c = singleChange(tr);
	if (!c || c.fromA !== c.toA) return null;
	const t = c.inserted;
	return t.lines === 2 && t.line(1).text === "" && /^[ \t]*$/.test(t.line(2).text) ? c.fromB : null;
}

/**
 * The mirrored split: one replacement whose inserted text is `…{` + newline
 * + `}…`, the first line ending on an opener and the second starting with its
 * closer(s). Null for anything else.
 */
function bracketPairLineSplit(tr: Transaction): { from: number; to: number; pre: string; post: string } | null {
	const c = singleChange(tr);
	if (!c || c.inserted.lines !== 2) return null;
	const pre = c.inserted.line(1).text;
	const post = c.inserted.line(2).text;
	return OPENERS.has(pre.slice(-1)) && /^[}\])]/.test(post) ? { from: c.fromA, to: c.toA, pre, post } : null;
}

/**
 * A Tab-shaped transaction: a pure insertion of nothing but spaces and/or tabs
 * on a single line. Null for anything else.
 */
function plainWhitespaceInsertion(tr: Transaction): { from: number; to: number; text: string } | null {
	const c = singleChange(tr);
	if (!c || c.inserted.lines !== 1 || c.fromB !== c.fromA || !/^[ \t]+$/.test(c.inserted.toString())) return null;
	return { from: c.fromA, to: c.toA, text: c.inserted.toString() };
}

export const codeBlockAutoIndent = [keyHandler, EditorState.transactionFilter.of(rewrite)];
