import { getIcon } from "obsidian";
import { button, div, span } from "../utils/dom";
import { copyText } from "../utils/dom";
import { buildFileIcon } from "../icons/file-icons";
import type { ObsidianMdcSettings } from "../settings";

/**
 * Whether a code block gets a header at all: a filename label, or our copy
 * button (`withCopy` — Reading View leaves copying to Obsidian's own button).
 * A caller that inserts the header as a node of its own asks this first, so
 * that it inserts nothing for a block that has neither.
 */
export function hasCodeBlockHeader(filename: string, settings: ObsidianMdcSettings, withCopy: boolean): boolean {
	return (settings.enableFilenameHeader && !!filename) || (withCopy && settings.enableCopyButton);
}

/**
 * Shared DOM builder for a single code block's header bar.
 *
 * Used by both views:
 *   - Reading View: the header is prepended into the `<pre>` element.
 *   - Live Preview (CM6): the header is returned from a `WidgetType.toDOM`.
 *
 * The header optionally shows a filename + file-type icon (left) and a copy
 * button (right). When there is nothing to show, this returns null so callers
 * can skip inserting anything.
 *
 * @returns the header element, or null if nothing should be rendered.
 */
export function buildCodeBlockHeaderDom(
	filename: string,
	settings: ObsidianMdcSettings,
	opts: {
		/** Returns the code text to copy. Omit it and no copy button is built:
		 * Reading View leaves the copying to the button Obsidian adds to every
		 * `<pre>` itself (Live Preview has none, so it passes one). */
		getCopyText?: () => string;
	},
): HTMLElement | null {
	if (!hasCodeBlockHeader(filename, settings, opts.getCopyText !== undefined)) return null;

	const header = div("omdc-header");

	if (settings.enableFilenameHeader && !!filename) {
		const label = span("omdc-filename");
		if (settings.enableFileIcons) {
			const icon = buildFileIcon(filename);
			if (icon) label.appendChild(icon);
		}
		label.appendChild(span("omdc-filename-text", filename));
		header.appendChild(label);
	}

	if (settings.enableCopyButton && opts.getCopyText) {
		header.appendChild(buildCopyButtonDom(opts.getCopyText));
	}

	return header;
}

/** Build a copy button with success feedback. Self-contained (manages its own timer). */
function buildCopyButtonDom(getCopyText: () => string): HTMLButtonElement {
	const btn = button("omdc-copy-button", "Copy code");
	const icon = getIcon("copy");
	if (icon) btn.appendChild(icon);

	btn.addEventListener("click", async (evt: MouseEvent) => {
		evt.preventDefault();
		try {
			await copyText(getCopyText());
			btn.addClass("omdc-copy-button--ok");
			const okIcon = getIcon("check");
			if (okIcon) {
				btn.empty();
				btn.appendChild(okIcon);
			}
			window.setTimeout(() => {
				btn.removeClass("omdc-copy-button--ok");
				btn.empty();
				const c = getIcon("copy");
				if (c) btn.appendChild(c);
			}, 1200);
		} catch {
			/* clipboard unavailable — silently ignore */
		}
	});

	return btn;
}
