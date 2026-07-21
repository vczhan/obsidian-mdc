/**
 * Highlights parser — expands `{1,3-5,8}` into a sorted unique array `[1,3,4,5,8]`.
 *
 * Mirrors comark / @nuxtjs/mdc `parseHighlightedLines`:
 * - comma-separated segments
 * - each segment may be a single number or `start-end` inclusive range
 * - results are de-duplicated and sorted ascending
 * - 1-based line numbers (matching comark)
 *
 * Returns an empty array when the input is empty or invalid.
 */
export function parseHighlights(raw: string | undefined | null): number[] {
	if (!raw) return [];

	const result = new Set<number>();
	const segments = raw.split(",");

	for (const segment of segments) {
		const trimmed = segment.trim();
		if (!trimmed) continue;

		const dashIndex = trimmed.indexOf("-");
		if (dashIndex === -1) {
			const n = parseInt(trimmed, 10);
			if (Number.isFinite(n) && n > 0) result.add(n);
		} else {
			const startStr = trimmed.slice(0, dashIndex);
			const endStr = trimmed.slice(dashIndex + 1);
			const start = parseInt(startStr, 10);
			const end = parseInt(endStr, 10);
			if (Number.isFinite(start) && Number.isFinite(end) && start > 0 && end > 0) {
				const lo = Math.min(start, end);
				const hi = Math.max(start, end);
				for (let i = lo; i <= hi; i++) result.add(i);
			}
		}
	}

	return Array.from(result).sort((a, b) => a - b);
}
