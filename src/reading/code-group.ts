import type { ContainerRenderInput } from "./container-render";
import { renderMemberBlock } from "./container-render";
import { div } from "../utils/dom";
import { buildCodeGroupDom } from "../widgets/code-group-dom";
import { defaultActiveIndex } from "../container-model";

/**
 * Render a `::code-group` container as a tabbed widget (Reading View).
 *
 * Delegates tab-bar construction to the shared {@link buildCodeGroupDom}. The
 * panels (each holding a `<pre>`) are Reading-View-specific DOM and managed
 * here.
 *
 * Returns true if a widget was built.
 */
export function renderCodeGroup(input: ContainerRenderInput): boolean {
	const { model, blocks, host, env } = input;
	if (blocks.length === 0) return false;

	const active0 = defaultActiveIndex(model);

	const panels = div("omdc-panels");
	const panelEls = blocks.map(() => {
		const panel = div("omdc-panel");
		panels.appendChild(panel);
		return panel;
	});

	// Tab bar — shared builder. It marks the active tab itself; onActivate only
	// switches the panel. The pill under the active tab is placed from layout,
	// so the builder keeps watching the tab bar until the widget is unloaded.
	const tabs = buildCodeGroupDom(model, env.settings, {
		activeIndex: active0,
		onActivate: (index) => {
			panelEls.forEach((panel, i) => panel.toggleClass("omdc-panel--active", i === index));
		},
	});
	env.owner.registerDisposer(tabs.destroy);
	tabs.container.appendChild(panels);
	panelEls.forEach((panel, i) => panel.toggleClass("omdc-panel--active", i === active0));
	// The widget must be in place before its blocks are rendered: rendering a
	// block runs the markdown post-processors, this plugin's included, which
	// must find the block inside the container.
	host.appendChild(tabs.container);

	// Each panel holds one member block, rendered from its source. The tab bar
	// already shows the filename, so the block skips its header.
	blocks.forEach((block, i) => renderMemberBlock(block, panelEls[i], env, { skipHeader: true }));
	return true;
}
