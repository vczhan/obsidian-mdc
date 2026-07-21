import type { MarkdownPostProcessorContext } from "obsidian";
import { parseMeta, type CodeMeta } from "../parser/meta";
import { getInfoFromClass, getInfoFromSection, fixCodeLanguageClass } from "../utils/source";
import { isProcessed, markProcessed } from "../utils/dom";
import { wrapLines, highlightLines, addLineNumbers, applyDiffStyles, applyLineMarkers, dimNonFocusLines } from "./line-utils";
import { buildCodeBlockHeaderDom } from "../widgets/code-block-header-dom";
import type { ObsidianMdcSettings } from "../settings";
import { MdcRenderChild } from "./render-child";

/**
 * Enhance a single `<pre><code>` block (Reading View): filename header (with
 * optional icon), line highlighting, line numbers, diff colours, and VitePress
 * `// [!code ...]` line markers.
 *
 * Timing: Obsidian highlights code blocks with Prism asynchronously, adding
 * the `is-loaded` class to `<code>` when done. If we restructure the `<code>`
 * DOM before Prism runs, Prism overwrites our structure (collapsing it to one
 * line). So we WAIT for `is-loaded` before touching the code element, then
 * guard against re-entry with a data attribute.
 */
export class CodeBlockRenderer extends MdcRenderChild {
	/**
	 * @param options `skipHeader` leaves out the filename header (a container's
	 * chrome already shows it); `info` and `filename` carry the block's fence
	 * metadata when the block was rendered outside its own section.
	 */
	constructor(
		containerEl: HTMLPreElement,
		private readonly settings: ObsidianMdcSettings,
		private readonly ctx: MarkdownPostProcessorContext,
		private readonly options: { skipHeader?: boolean; filename?: string; info?: string } = {},
	) {
		super(containerEl);
	}

	onload(): void {
		try {
			this.tryRender();
		} catch (e) {
			console.warn("[obsidian-mdc] code block render failed:", e);
		}
	}

	private tryRender(): void {
		const pre = this.containerEl as HTMLPreElement;
		if (isProcessed(pre)) return;
		const code = pre.querySelector(":scope > code") as HTMLElement | null;
		if (!code) return;

		// Fence info string, most complete source first: supplied by the caller
		// (container members, whose block is not rendered in its own section),
		// then this section's source, then the class list — which holds only
		// the first token of the info string.
		const info = this.options.info || getInfoFromSection(pre, this.ctx) || getInfoFromClass(code);
		const meta = parseMeta(info);
		// Filename resolution order: info string (parsed above) > caller-supplied
		// (containers already resolved it) > none.
		if (!meta.filename && this.options.filename) {
			meta.filename = this.options.filename;
		}

		// Rewrite the class to the pure language so Prism recognises it.
		if (meta.language) {
			fixCodeLanguageClass(code, meta.language);
		}

		if (code.classList.contains("is-loaded")) {
			this.renderNow(pre, code, meta);
			return;
		}

		// Obsidian's highlighter only runs on a `<code>` that carries a
		// `language-` class, and that is what adds `is-loaded`. A bare ``` fence
		// has none: Prism never touches it, so there is nothing to wait for —
		// and left on the observer below, the block would only be enhanced by
		// the fallback timeout, two seconds late.
		if (!/(?:^|\s)language-/.test(code.className)) {
			this.renderUntouchedByPrism(pre, code, meta);
			return;
		}

		// Wait until Obsidian's Prism highlighter has finished (is-loaded) before
		// restructuring the code element. Prism runs asynchronously after the
		// post-processor; if we restructure before it finishes, Prism overwrites
		// our work. We observe the `<code>` class for the `is-loaded` marker
		// rather than polling on a timer — zero idle CPU, fires exactly when ready.
		const observer = new MutationObserver(() => {
			const currentCode = pre.querySelector(":scope > code") as HTMLElement | null;
			if (!currentCode) {
				observer.disconnect();
				return;
			}
			if (currentCode.classList.contains("is-loaded")) {
				observer.disconnect();
				if (!isProcessed(pre)) this.renderNow(pre, currentCode, meta);
			}
		});
		// Safety net in case the marker never arrives — render anyway after 2s.
		const fallback = window.setTimeout(() => {
			observer.disconnect();
			const currentCode = pre.querySelector(":scope > code") as HTMLElement | null;
			if (currentCode && !isProcessed(pre)) this.renderNow(pre, currentCode, meta);
		}, 2000);
		observer.observe(code, { attributes: true, attributeFilter: ["class"] });
		this.registerDisposer(() => {
			observer.disconnect();
			window.clearTimeout(fallback);
		});
	}

	/**
	 * Render a block Prism will not touch — once the post-processors of its
	 * section have all run. They are called synchronously, so a microtask comes
	 * right after them: the other plugins have then seen the code as Obsidian
	 * rendered it, just as they do for highlighted blocks (which are enhanced
	 * even later, after Prism).
	 */
	private renderUntouchedByPrism(pre: HTMLPreElement, code: HTMLElement, meta: CodeMeta): void {
		let cancelled = false;
		this.registerDisposer(() => {
			cancelled = true;
		});
		queueMicrotask(() => {
			if (!cancelled) this.renderNow(pre, code, meta);
		});
	}

	private renderNow(pre: HTMLPreElement, code: HTMLElement, meta: CodeMeta): void {
		if (isProcessed(pre)) return;
		pre.addClass("omdc-code-block");

		// 1. Wrap lines (enables all per-line features).
		const lineEls = wrapLines(code);

		// 2. VitePress `// [!code ...]` markers.
		const { focusLines } = applyLineMarkers(lineEls);
		dimNonFocusLines(lineEls, focusLines);

		// 3. Info-string line highlights ({1,3-5}).
		if (this.settings.enableLineHighlight && meta.highlights.length > 0) {
			highlightLines(lineEls, meta.highlights);
		}

		// 4. Line numbers — global default overridable per block by directive.
		// The omdc-gutter-on class tells the diff signs to position themselves
		// in the gutter's widened gap instead of taking flow space.
		const wantNumbers = this.resolveLineNumbers(meta);
		if (wantNumbers.on) {
			addLineNumbers(lineEls, wantNumbers.start);
			code.addClass("omdc-gutter-on");
		}

		// 5. Diff highlighting (language=diff, leading +/-).
		if (this.settings.enableDiffHighlight && meta.language === "diff") {
			applyDiffStyles(lineEls);
		}

		// 6. Header bar (filename + icon) — shared builder. Skipped when the
		// caller provides its own chrome (e.g. a code-group's tab bar already
		// shows the filename). No copy button is rendered here: Obsidian adds
		// one to every `<pre>` itself, and a second one would duplicate it.
		if (!this.options.skipHeader) {
			const header = buildCodeBlockHeaderDom(meta.filename, this.settings, {});
			if (header) {
				pre.prepend(header);
			}
		}

		// Mark processed ONLY after all steps succeeded.
		markProcessed(pre);
	}

	/** Resolve the effective line-number setting, blending global + per-block. */
	private resolveLineNumbers(meta: CodeMeta): { on: boolean; start: number } {
		const start = meta.lineNumberStart ?? 1;
		if (meta.lineNumbers === "on") return { on: true, start };
		if (meta.lineNumbers === "off") return { on: false, start };
		return { on: this.settings.enableLineNumbers, start };
	}
}
