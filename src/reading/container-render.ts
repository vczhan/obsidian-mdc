import { MarkdownRenderChild, MarkdownRenderer, type App, type MarkdownPostProcessorContext } from "obsidian";
import type { ObsidianMdcSettings } from "../settings";
import { parseMeta } from "../parser/meta";
import type { ContainerRegion } from "../parser/source-map";
import type { CodeBlockModel, ContainerModel } from "../container-model";
import { isCodeBlock } from "../utils/dom";
import { CodeBlockRenderer } from "./code-block";
import { MdcRenderChild } from "./render-child";

/**
 * Reading-View container rendering.
 *
 * A container is rendered by the post-processor of its *opener* section, straight
 * from the document source: the opener's line number locates the region, each
 * member code block is re-rendered from its verbatim fence, and the whole widget
 * is placed inside the opener's own section element — which Obsidian owns and
 * keeps, detaches and discards like any other section.
 *
 * Nothing is moved between sections and nothing waits on the DOM, so the result
 * does not depend on which sections are rendered or attached at the moment.
 * Member sections only hide their own copy of a block (see `main.ts`).
 */

/** A container member: the view-agnostic block model plus its verbatim source. */
export interface ContainerMemberBlock extends CodeBlockModel {
	/** Fence info string from the source. */
	info: string;
	/** Verbatim fence source. */
	source: string;
}

/** Everything a container renderer needs besides the region itself. */
export interface ContainerRenderEnv {
	app: App;
	settings: ObsidianMdcSettings;
	/** Post-processor context of the opener's section; owns the widget's lifecycle. */
	ctx: MarkdownPostProcessorContext;
	/** The component member blocks are parented to, and where a renderer registers the clean-up of what it builds (`registerDisposer`). */
	owner: MdcRenderChild;
}

export interface ContainerRenderInput {
	/** View-agnostic model, for the shared tab / tree builders. */
	model: ContainerModel;
	blocks: ContainerMemberBlock[];
	/** Raw source between the opener and the closer — the whole body, for content containers like `steps`. */
	body: string;
	/** The opener's section wrapper, already emptied — the widget is appended here. */
	host: HTMLElement;
	env: ContainerRenderEnv;
}

/** Member blocks of a region, with their fence metadata parsed from the source. */
export function memberBlocksOf(region: ContainerRegion): ContainerMemberBlock[] {
	return region.blocks.map((block) => {
		const meta = parseMeta(block.info);
		return {
			filename: meta.filename,
			language: meta.language,
			highlights: meta.highlights,
			info: block.info,
			source: block.source,
		};
	});
}

export function containerModelOf(region: ContainerRegion, blocks: ContainerMemberBlock[]): ContainerModel {
	return { name: region.open.name, props: region.open.props, blocks };
}

/**
 * Render one member block into `panel` from its verbatim fence source, using
 * Obsidian's own renderer so syntax highlighting and other plugins' post
 * processors apply exactly as they would to a standalone block, then enhance it
 * (line highlights, line numbers, header).
 *
 * The `<pre>` exists synchronously; only post-processing (Prism) is async, and
 * {@link CodeBlockRenderer} waits for that itself.
 */
export function renderMemberBlock(
	block: ContainerMemberBlock,
	panel: HTMLElement,
	env: ContainerRenderEnv,
	opts: { skipHeader?: boolean } = {},
): void {
	const holder = new MarkdownRenderChild(panel);
	env.owner.addChild(holder);
	try {
		MarkdownRenderer.render(env.app, block.source, panel, env.ctx.sourcePath, holder).catch((e) => {
			console.warn("[obsidian-mdc] code block render failed:", e);
		});
	} catch (e) {
		console.warn("[obsidian-mdc] code block render failed:", e);
		return;
	}
	const pre = panel.querySelector("pre");
	if (!pre || !isCodeBlock(pre)) return;
	// The stylesheet addresses `panel > pre`; drop the wrapper should the
	// renderer have added one, leaving any siblings alone.
	const wrapper = pre.parentElement;
	if (wrapper && wrapper !== panel) {
		panel.appendChild(pre);
		if (wrapper.parentElement === panel && wrapper.childNodes.length === 0) wrapper.remove();
	}
	holder.addChild(
		new CodeBlockRenderer(pre, env.settings, env.ctx, {
			skipHeader: !!opts.skipHeader,
			filename: block.filename,
			info: block.info,
		}),
	);
}

/**
 * Owns a container widget. Its container element is the opener's own section
 * element, so Obsidian unloads the widget — and it drops its registration — as
 * soon as that section is discarded, while merely being scrolled off-screen
 * (detached) keeps it alive.
 */
export class ContainerWidget extends MdcRenderChild {
	private readonly onDisposed: () => void;

	constructor(host: HTMLElement, onDisposed: () => void) {
		super(host);
		this.onDisposed = onDisposed;
	}

	onunload(): void {
		super.onunload();
		this.onDisposed();
	}
}
