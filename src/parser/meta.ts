import { parseHighlights } from "./highlights";

/**
 * Parsed code-block meta string.
 *
 * Mirrors comark / @nuxtjs/mdc `parseThematicBlock` output, extended with
 * VitePress-style `:` directives (`:line-numbers`, `:no-line-numbers`):
 * ```ts
 * ```ts:line-numbers=2 [file.ts] {2}
 * ```
 * becomes:
 * ```json
 * {
 *   "language": "ts",
 *   "filename": "file.ts",
 *   "highlights": [2],
 *   "meta": "",
 *   "lineNumbers": "on",
 *   "lineNumberStart": 2
 * }
 * ```
 */
export interface CodeMeta {
	/** Language token, e.g. "ts". May be empty string when absent. */
	language: string;
	/** Filename / title extracted from the first `[...]` group (escapes resolved). */
	filename: string;
	/** 1-based line numbers to highlight. */
	highlights: number[];
	/** Remaining meta info after stripping language/filename/highlights/directives. */
	meta: string;
	/** Line-number override: "on" | "off" | undefined (use global setting). */
	lineNumbers?: "on" | "off";
	/** Line-number start value when :line-numbers=N (default 1). */
	lineNumberStart?: number;
}

/**
 * Regex meta-characters that comark treats as escapable inside `[filename]`.
 * A preceding backslash before any of these is consumed (kept literally).
 * Matches the comark implementation: `\\([[\]{}().*+?^$|])` → `$1`.
 */
const ESCAPABLE = /\\([[\]{}().*+?^$|])/g;

/** Unescape comark filename escapes: `\\]` → `]`, `\\{` → `{`, etc. */
function unescapeFilename(raw: string): string {
	return raw.replace(ESCAPABLE, "$1");
}

/** Known VitePress `:` directives we extract from the meta. */
const DIRECTIVE_RE = /:(no-line-numbers|line-numbers)(?:=(\d+))?/g;

/**
 * Pull VitePress directives out of a meta fragment, returning the parsed
 * override and the leftover meta string (directives removed).
 */
function extractDirectives(meta: string): {
	lineNumbers?: "on" | "off";
	lineNumberStart?: number;
	rest: string;
} {
	let lineNumbers: "on" | "off" | undefined;
	let lineNumberStart: number | undefined;
	DIRECTIVE_RE.lastIndex = 0;
	const rest = meta.replace(DIRECTIVE_RE, (_match, name: string, num: string) => {
		if (name === "no-line-numbers") {
			lineNumbers = "off";
		} else {
			lineNumbers = "on";
			if (num) lineNumberStart = parseInt(num, 10);
		}
		return "";
	});
	return { lineNumbers, lineNumberStart, rest: rest.replace(/\s+/g, " ").trim() };
}

/**
 * Find the first bracketed `[...]` span in `info`, honouring comark escapes:
 * inside the brackets, `\]` does not terminate the span.
 */
function findFilenameSpan(info: string): { inner: string; start: number; end: number } | null {
	const start = info.indexOf("[");
	if (start === -1) return null;
	let i = start + 1;
	while (i < info.length) {
		const ch = info[i];
		if (ch === "\\") {
			i += 2;
			continue;
		}
		if (ch === "]") {
			return { inner: info.slice(start + 1, i), start, end: i + 1 };
		}
		i++;
	}
	return null;
}

/**
 * Extract the language token from a stripped info fragment.
 *
 * Language is the leading run up to the first whitespace OR the first `:`
 * (since VitePress attaches `:line-numbers` directly to the language, e.g.
 * `ts:line-numbers`). A bare `:` is not part of any real language name.
 */
function extractLanguage(stripped: string): string {
	if (!stripped) return "";
	// Cut at the first whitespace or colon, whichever comes first.
	const end = stripped.search(/[\s:]/);
	return end === -1 ? stripped : stripped.slice(0, end);
}

/**
 * Parse the info string of a fenced code block (everything after the opening
 * fence marker, e.g. `ts [nuxt.config.ts] {2} :line-numbers=2`).
 *
 * Order of `lang`/`[filename]`/`{highlights}` does not matter (comark strips
 * `[...]` and `{...}` first, then takes the leading run as the language).
 * VitePress `:` directives are extracted from the remaining meta.
 */
export function parseMeta(info: string): CodeMeta {
	let language = "";
	let filename = "";
	let highlights: number[] = [];
	let meta = "";
	let lineNumbers: "on" | "off" | undefined;
	let lineNumberStart: number | undefined;

	if (info) {
		// Pull the first [...] span as filename, honouring `\]` escapes.
		const span = findFilenameSpan(info);
		if (span) {
			filename = unescapeFilename(span.inner.trim());
		}

		// Pull the first {...} group as highlights.
		const highlightsMatch = info.match(/\{([^}]*)\}/);
		if (highlightsMatch) {
			highlights = parseHighlights(highlightsMatch[1]);
		}

		// Remove filename span + highlights span, then split into language + meta.
		let stripped = info;
		if (span) {
			stripped = stripped.slice(0, span.start) + " " + stripped.slice(span.end);
		}
		stripped = stripped.replace(/\{[^}]*\}/, " ").trim();

		if (stripped.length > 0) {
			language = extractLanguage(stripped);
			// Everything after the language token is meta.
			const afterLang = language ? stripped.slice(language.length) : stripped;
			const direct = extractDirectives(afterLang);
			lineNumbers = direct.lineNumbers;
			lineNumberStart = direct.lineNumberStart;
			meta = direct.rest;
		}
	}

	return { language, filename, highlights, meta, lineNumbers, lineNumberStart };
}

/**
 * Extract the file extension (without the dot) from a filename, lower-cased.
 * Returns empty string if none. Handles dotted names like `.editorconfig`
 * (no extension) and `archive.tar.gz` (last segment only).
 */
export function getExtension(filename: string): string {
	if (!filename) return "";
	// Take the basename first to avoid matching path dots.
	const base = filename.slice(filename.lastIndexOf("/") + 1);
	const dot = base.lastIndexOf(".");
	if (dot <= 0) return ""; // hidden files like `.eslintrc` have no ext here
	return base.slice(dot + 1).toLowerCase();
}
