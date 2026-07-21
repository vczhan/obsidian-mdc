/**
 * DOM helper utilities. All created elements use the `.omdc-` class namespace
 * to avoid clashing with other plugins or themes.
 */

/** Attribute used to mark an element as already processed (idempotency). */
const PROCESSED_ATTR = "data-omdc-processed";

/** Mark an element as processed. */
export function markProcessed(el: HTMLElement): void {
	el.setAttribute(PROCESSED_ATTR, "true");
}

/** Has this element been processed by us already? */
export function isProcessed(el: HTMLElement): boolean {
	return el.hasAttribute(PROCESSED_ATTR);
}

/** Does `el` look like an Obsidian-rendered fenced code block? */
export function isCodeBlock(el: Element): el is HTMLPreElement {
	return el.tagName === "PRE" && !!el.querySelector(":scope > code");
}


/**
 * Find the nearest ancestor (including self) that is a direct child of one of
 * Obsidian's content roots (`.markdown-preview-section`, `.markdown-rendered`).
 * This is the "block wrapper" — Obsidian wraps each block in a `div.el-p` /
 * `div.el-pre` / etc. that is a direct child of the content root.
 *
 * Obsidian renders a section before attaching it to the document, so an element
 * whose chain ends without reaching a content root belongs to a section that is
 * not attached (yet): the top of that chain is the block wrapper.
 */
export function findBlockScope(el: Element): Element | null {
	const scopeRoots = [".markdown-preview-section", ".markdown-rendered"];
	let node: Element | null = el;
	while (node?.parentElement) {
		const parent: HTMLElement = node.parentElement;
		if (scopeRoots.some((sel) => parent.matches?.(sel))) return node;
		node = parent;
	}
	return node && node !== el ? node : null;
}

/** Create a `<div>` with a class list and optional text. */
export function div(cls: string, text?: string): HTMLDivElement {
	const el = document.createElement("div");
	el.className = cls;
	if (text !== undefined) el.textContent = text;
	return el;
}

/** Create a `<button>` with a class list and aria-label. */
export function button(cls: string, ariaLabel: string): HTMLButtonElement {
	const el = document.createElement("button");
	el.className = cls;
	el.type = "button";
	el.setAttribute("aria-label", ariaLabel);
	return el;
}

/** Create a `<span>` with a class list and optional text. */
export function span(cls: string, text?: string): HTMLSpanElement {
	const el = document.createElement("span");
	el.className = cls;
	if (text !== undefined) el.textContent = text;
	return el;
}

/** Copy text to clipboard with a graceful fallback for sandboxed environments. */
export async function copyText(text: string): Promise<void> {
	try {
		await navigator.clipboard.writeText(text);
	} catch {
		// Fallback: hidden textarea + execCommand. Some Obsidian environments
		// (older mobile, iframe sandboxes) lack the async clipboard API.
		const ta = document.createElement("textarea");
		ta.value = text;
		ta.style.position = "fixed";
		ta.style.opacity = "0";
		document.body.appendChild(ta);
		ta.select();
		try {
			document.execCommand("copy");
		} finally {
			document.body.removeChild(ta);
		}
	}
}
