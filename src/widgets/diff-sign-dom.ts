/** Which of the two diff signs a line carries. */
export type DiffSignKind = "add" | "del";

/**
 * The `+` / `-` shown at the head of a line marked `// [!code ++]` /
 * `// [!code --]`.
 *
 * A decoration, not content: hidden from assistive technology and kept out of
 * selections. Styled by the shared `.omdc-diff-sign` rules — in flow next to
 * the code, or in the gap that follows the line-number gutter.
 */
export function buildDiffSignDom(kind: DiffSignKind): HTMLSpanElement {
	const sign = document.createElement("span");
	sign.className = "omdc-diff-sign";
	sign.textContent = kind === "add" ? "+" : "-";
	sign.setAttribute("aria-hidden", "true");
	return sign;
}
