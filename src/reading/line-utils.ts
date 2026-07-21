/**
 * Code-block line utilities.
 *
 * Obsidian / Prism render a code block as `<pre><code class="language-x">…</code></pre>`
 * where the inner HTML is a flat sequence of Prism token `<span>`s. Newlines
 * live *inside* text nodes, so a single `<span class="token string">` can span
 * several source lines (e.g. multi-line strings / comments).
 *
 * To style lines individually (highlight, line numbers, diff) we re-wrap the
 * code into one `<span class="omdc-line">` per source line *without* losing
 * Prism's colours. We do this with the classic "span balancing" algorithm:
 * walk the inner HTML, and at every `\n` close all currently-open spans then
 * re-open them on the next line. After this, no span crosses a `\n`, so we can
 * safely split on newlines and wrap each segment in a line container.
 */

import { MARKER_RE, markerWordToKind, MARKER_KIND_TO_CLASS, type LineMarkerKind } from "../parser/line-markers";
import { buildDiffSignDom } from "../widgets/diff-sign-dom";

/**
 * Rewrap the children of `codeEl` into one `<span class="omdc-line">` per
 * source line. Prism highlighting is preserved (spans that span multiple lines
 * are split and re-opened on each line they touch).
 *
 * Mutates `codeEl` in place. The caller should guard with a data attribute to
 * stay idempotent.
 */
export function wrapLines(codeEl: HTMLElement): HTMLElement[] {
	const html = codeEl.innerHTML;
	if (html === "" || html === "\n") {
		// Empty code block — emit a single empty line for uniform layout.
		codeEl.empty();
		const empty = document.createElement("span");
		empty.className = "omdc-line";
		codeEl.appendChild(empty);
		return [empty];
	}

	// Balance spans across newlines. Walk the HTML and at each `\n`, emit
	// `</span>` for every open span, the newline, then re-open them.
	const openTags: string[] = [];
	let balanced = "";
	let i = 0;
	while (i < html.length) {
		const ch = html[i];

		// Opening tag: <span ...> or <span>
		if (ch === "<" && (html.startsWith("<span", i))) {
			const gt = html.indexOf(">", i);
			if (gt !== -1) {
				const tag = html.slice(i, gt + 1);
				openTags.push(tag);
				balanced += tag;
				i = gt + 1;
				continue;
			}
		}

		// Closing tag </span>
		if (ch === "<" && html.startsWith("</span>", i)) {
			openTags.pop();
			balanced += "</span>";
			i += "</span>".length;
			continue;
		}

		// Newline: close all open spans, newline, reopen them.
		if (ch === "\n") {
			for (let k = openTags.length - 1; k >= 0; k--) balanced += "</span>";
			balanced += "\n";
			for (const tag of openTags) balanced += tag;
			i++;
			continue;
		}

		balanced += ch;
		i++;
	}

	// Now safe to split — no span crosses a newline.
	const segments = balanced.split("\n");
	// Obsidian's rendered `<code>` typically ends with a trailing "\n", which
	// split() turns into a final empty string. That empty segment is NOT a
	// real blank line — it's an artefact of the trailing newline — so drop it.
	// (Interior empty segments, i.e. genuine blank lines between code, are
	// kept and filled below.)
	if (segments.length > 1 && segments[segments.length - 1] === "") {
		segments.pop();
	}
	codeEl.empty();
	const lines: HTMLElement[] = [];
	for (const segment of segments) {
		const line = document.createElement("span");
		line.className = "omdc-line";
		// Segment is Prism-generated, already HTML-escaped markup — safe to inject.
		// A blank source line is left truly empty: the stylesheet gives a line
		// its height (`.omdc-line { min-height: 1lh }`). A zero-width space would
		// do the same visually, but being text it would be copied along with the
		// code.
		line.innerHTML = segment;
		codeEl.appendChild(line);
		lines.push(line);
	}
	return lines;
}

/**
 * Apply the highlight class to the given 1-based line numbers. Assumes the
 * code element has already been re-wrapped via {@link wrapLines}.
 */
export function highlightLines(lineEls: HTMLElement[], lines: number[]): void {
	const set = new Set(lines);
	lineEls.forEach((line, idx) => {
		if (set.has(idx + 1)) line.classList.add("omdc-line-highlighted");
	});
}

/** Prepend a line-number gutter span to each line. */
export function addLineNumbers(lineEls: HTMLElement[], startAt = 1): void {
	// The gutter is exactly as wide as the largest number needs: the stylesheet
	// sizes it from this digit count, so a short block does not carry a column
	// that is mostly empty.
	const digits = String(Math.max(lineEls.length - 1 + startAt, 0)).length;
	lineEls[0]?.parentElement?.style.setProperty("--omdc-gutter-digits", String(digits));
	lineEls.forEach((line, idx) => {
		const gutter = document.createElement("span");
		gutter.className = "omdc-line-number";
		gutter.textContent = String(idx + startAt);
		line.prepend(gutter);
	});
}

/**
 * Apply diff classes based on the first non-whitespace character of each line.
 * Leading `+` → added, leading `-` → removed.
 *
 * The line-number gutter is skipped when reading the line: it is decoration,
 * and with numbers on the line's text would start with a digit.
 *
 * Only the class is added: these lines carry their own sign in the code,
 * which is the one shown. (Lines marked `// [!code --]` have none and get one
 * from {@link applyLineMarkers}.)
 */
export function applyDiffStyles(lineEls: HTMLElement[]): void {
	lineEls.forEach((line) => {
		let text = "";
		for (const node of Array.from(line.childNodes)) {
			if (node.nodeType === 1 && (node as HTMLElement).hasClass("omdc-line-number")) continue;
			text += node.textContent ?? "";
		}
		const trimmed = text.trimStart();
		if (trimmed.startsWith("+")) line.classList.add("omdc-diff-add");
		else if (trimmed.startsWith("-")) line.classList.add("omdc-diff-del");
	});
}

/**
 * Apply VitePress `// [!code ...]` line markers to already-wrapped lines.
 *
 * For each line we:
 *   1. Scan its text content for markers (post-Prism, the marker text lives in
 *      some text node within the line's token spans).
 *   2. Remove the marker text from the DOM (so users never see the annotation).
 *   3. Add the corresponding CSS class to the line.
 *
 * Returns the set of 0-based line indices that carry a `focus` marker, so the
 * caller can dim every non-focused line.
 */
export function applyLineMarkers(lineEls: HTMLElement[]): { focusLines: Set<number> } {
	const focusLines = new Set<number>();

	lineEls.forEach((line, idx) => {
		// Collect all markers on this line by scanning text nodes.
		const foundKinds: LineMarkerKind[] = [];
		const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
		const textNodes: Text[] = [];
		let node = walker.nextNode();
		while (node) {
			textNodes.push(node as Text);
			node = walker.nextNode();
		}

		for (const textNode of textNodes) {
			const original = textNode.nodeValue ?? "";
			MARKER_RE.lastIndex = 0;
			let m: RegExpExecArray | null;
			let hasMarker = false;
			while ((m = MARKER_RE.exec(original)) !== null) {
				const kind = markerWordToKind(m[1]);
				foundKinds.push(kind);
				if (kind === "focus") focusLines.add(idx);
				hasMarker = true;
			}
			if (hasMarker) {
				// Strip the marker text from this text node.
				MARKER_RE.lastIndex = 0;
				const cleaned = original.replace(MARKER_RE, "").replace(/\s+$/, "");
				textNode.nodeValue = cleaned;
			}
		}

		// Apply classes (de-duplicated).
		for (const kind of new Set(foundKinds)) line.classList.add(MARKER_KIND_TO_CLASS[kind]);

		// A diff marker leaves no sign in the text — unlike `diff` code, whose
		// lines start with their own — so the sign is added as an element at
		// the head of the line. Line numbers are prepended after this and so
		// end up in front of it: `4  -  msg: 'Removed'`.
		const diffKind = foundKinds.find(isDiffKind);
		if (diffKind) line.prepend(buildDiffSignDom(diffKind === "diff-add" ? "add" : "del"));
	});

	return { focusLines };
}

function isDiffKind(kind: LineMarkerKind): kind is "diff-add" | "diff-del" {
	return kind === "diff-add" || kind === "diff-del";
}

/**
 * Dim every line not in `focusLines` (VitePress `// [!code focus]` semantics).
 */
export function dimNonFocusLines(lineEls: HTMLElement[], focusLines: Set<number>): void {
	if (focusLines.size === 0) return; // nothing focused → no dimming
	lineEls.forEach((line, idx) => {
		if (!focusLines.has(idx)) line.classList.add("omdc-line-dimmed");
	});
}
