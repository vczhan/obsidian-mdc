/**
 * VitePress-style line markers — `// [!code ...]` annotations inside code.
 *
 * This module defines the SHARED marker vocabulary used by both views:
 *   - Reading View: `reading/line-utils.ts` scans DOM text nodes.
 *   - Live Preview: `editorview/code-block-positions.ts` scans document text.
 *
 * Both import {@link MARKER_RE} and {@link MARKER_KIND_TO_CLASS} from here so
 * the regex and the word→kind→class mapping live in exactly one place.
 */

/** Semantic kind for a marked line. */
export type LineMarkerKind =
	| "highlight"
	| "focus"
	| "diff-add"
	| "diff-del"
	| "error"
	| "warning";

/**
 * Regex matching a VitePress `// [!code word]` (or `# [!code word]`) marker.
 * Capture group 1 is the word. Shared by both views — keep in sync with
 * nothing (this is the single source of truth).
 */
export const MARKER_RE = /(?:\/\/|#)\s*\[!code\s+(highlight|focus|--|\+\+|error|warning)\]/g;

/** Word (from the regex capture) → semantic kind. */
export function markerWordToKind(word: string): LineMarkerKind {
	switch (word) {
		case "highlight":
			return "highlight";
		case "focus":
			return "focus";
		case "--":
			return "diff-del";
		case "++":
			return "diff-add";
		case "error":
			return "error";
		case "warning":
			return "warning";
		default:
			return "highlight";
	}
}

/** Semantic kind → CSS class applied to the line element. */
export const MARKER_KIND_TO_CLASS: Record<LineMarkerKind, string> = {
	highlight: "omdc-line-highlighted",
	focus: "omdc-line-focus",
	"diff-add": "omdc-diff-add",
	"diff-del": "omdc-diff-del",
	error: "omdc-line-error",
	warning: "omdc-line-warning",
};
