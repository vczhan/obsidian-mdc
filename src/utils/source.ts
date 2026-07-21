import type { MarkdownPostProcessorContext, MarkdownSectionInformation } from "obsidian";
import { fenceInfoNear, getSourceMap } from "../parser/source-map";

/**
 * Source-file utilities.
 *
 * A code block's fence info string (`lang [filename] {lines} :directive`) is
 * recovered from two places, in order of reliability:
 *
 *   1. The section's source text and the block's `lineStart` — the complete info
 *      string, exactly as written.
 *   2. The `<code>` element's class list — Obsidian copies only the first
 *      whitespace-free token of the info string into a `language-...` class
 *      (`ts [file.ts] {2}` becomes just `language-ts`), so everything after a
 *      space is missing. This is the fallback for contexts that offer no section
 *      information, e.g. a note embedded in another note.
 *
 * Note: `getSectionInfo().text` returns the WHOLE document (not just the
 * block), and `lineStart` is the 0-based offset of the block within it.
 */

/** Get the section info for an element (tolerating null). */
export function getSection(
	el: HTMLElement,
	ctx: MarkdownPostProcessorContext,
): MarkdownSectionInformation | null {
	try {
		return ctx.getSectionInfo(el);
	} catch {
		return null;
	}
}

/**
 * Extract the info string from a `<code>` element's class list.
 *
 * Obsidian writes the first whitespace-free token of the info string into a
 * `language-...` class. A token that follows it and starts with `[`, `{` or `:`
 * is treated as a continuation of the info string, should a context ever keep
 * the whole string.
 *
 * Returns "" when no language class is present.
 */
export function getInfoFromClass(codeEl: HTMLElement): string {
	const cls = typeof codeEl.className === "string" ? codeEl.className : "";
	const tokens = cls.split(/\s+/);
	let info = "";
	let collecting = false;
	for (const tok of tokens) {
		if (tok.startsWith("language-")) {
			if (collecting) break; // a second language- token belongs to another block
			collecting = true;
			info = tok.slice("language-".length);
			continue;
		}
		if (collecting && (tok.startsWith("[") || tok.startsWith("{") || tok.startsWith(":"))) {
			// A continuation of the info string that got split by spaces.
			info += " " + tok;
			continue;
		}
		// Any other token ends the info string.
		if (collecting) break;
	}
	return info;
}

/**
 * Normalise a `<code>` element's class list to the pure language, e.g.
 * `language-js{2-4,6}` → `language-js`, so the class names a real language.
 *
 * Returns the language that was applied (or "" if none).
 */
export function fixCodeLanguageClass(codeEl: HTMLElement, language: string): string {
	if (!language) return "";
	const cleaned = codeEl.className
		.split(/\s+/)
		.filter((c) => !c.startsWith("language-"))
		.join(" ")
		.trim();
	codeEl.className = (cleaned + " language-" + language).trim();
	return language;
}

/**
 * The fence info string of the code block `pre`, read from the source of its
 * section. Returns "" when the section is unknown or the block has no fence.
 */
export function getInfoFromSection(pre: HTMLElement, ctx: MarkdownPostProcessorContext): string {
	const section = getSection(pre, ctx);
	if (!section) return "";
	const code = pre.querySelector(":scope > code");
	return fenceInfoNear(getSourceMap(section.text), section.lineStart, section.lineEnd, code?.textContent ?? "");
}
