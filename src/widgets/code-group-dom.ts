import { button, div, span } from "../utils/dom";
import { buildFileIcon } from "../icons/file-icons";
import type { ObsidianMdcSettings } from "../settings";
import type { ContainerModel } from "../container-model";

/**
 * DOM builder for a CodeGroup (tabbed) widget's tab bar.
 *
 * Renders a tab bar where each tab corresponds to a member block's filename.
 * The active tab is backed by a sliding pill (Nuxt UI's TabsIndicator), which
 * this keeps under the active tab. Clicking a tab invokes `onActivate(index)` —
 * the caller is responsible for showing the corresponding panel.
 *
 * @returns the container (`.omdc-code-group`) with its tab bar, and a
 * `destroy` to call when the widget is unloaded. Panels are managed by the
 * caller since they hold already-attached `<pre>` elements.
 */
export function buildCodeGroupDom(
	model: ContainerModel,
	settings: ObsidianMdcSettings,
	opts: {
		activeIndex: number;
		onActivate: (index: number) => void;
	},
): { container: HTMLElement; destroy: () => void } {
	const container = div("omdc-code-group");
	const tabBar = div("omdc-tab-bar");
	// NuxtUI-style sliding pill behind the active tab: an absolutely positioned
	// element that moves under the trigger on activation (200ms ease-out).
	const indicator = div("omdc-tab-indicator");
	tabBar.appendChild(indicator);
	container.appendChild(tabBar);

	const tabs: HTMLButtonElement[] = [];
	let active = opts.activeIndex;
	/**
	 * Put the pill under the active tab. `animate` only for a tab switch: when
	 * the bar merely got its layout (it was just attached, or came back on
	 * screen), the pill jumps into place instead of sliding in from nowhere.
	 */
	const placeIndicator = (animate = false): void => {
		const tab = tabs[active];
		if (!tab) return;
		// offsetLeft is relative to the tab bar (its offsetParent).
		if (!animate) indicator.style.transition = "none";
		indicator.style.width = `${tab.offsetWidth}px`;
		indicator.style.transform = `translateX(${tab.offsetLeft}px)`;
		if (!animate) {
			// Commit the jump before transitions are allowed again.
			void indicator.offsetWidth;
			indicator.style.transition = "";
		}
	};

	model.blocks.forEach((block, i) => {
		const label = block.filename || block.language || `Tab ${i + 1}`;
		const tab = button("omdc-tab", label);
		if (settings.enableFileIcons) {
			// The label is the filename when there is one, else the language — a
			// bare `vue` or `rust` tab gets its brand icon through the same
			// basename tables that serve filenames.
			const icon = buildFileIcon(label);
			if (icon) {
				icon.classList.add("omdc-tab-icon");
				tab.prepend(icon);
			}
		}
		tab.appendChild(span("omdc-tab-label", label));

		if (i === active) tab.addClass("omdc-tab--active");
		tab.addEventListener("click", (evt) => {
			evt.preventDefault();
			tabs.forEach((t, k) => t.toggleClass("omdc-tab--active", k === i));
			active = i;
			placeIndicator(true);
			opts.onActivate(i);
		});
		tabBar.appendChild(tab);
		tabs.push(tab);
	});

	// The pill is sized from layout, and there is none to read yet: Obsidian
	// renders a section before attaching it, and keeps off-screen sections
	// detached. Measured now, the tab is 0px wide. The bar is therefore watched
	// instead — it reports when it is first laid out, and again whenever its
	// layout changes (re-attached, font or pane width changed).
	const observer = typeof ResizeObserver === "function" ? new ResizeObserver(() => placeIndicator()) : null;
	observer?.observe(tabBar);
	placeIndicator();

	return {
		container,
		destroy: () => observer?.disconnect(),
	};
}
