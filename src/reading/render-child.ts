import { MarkdownRenderChild } from "obsidian";

/**
 * Base class for our render-children.
 *
 * We attach a {@link MarkdownRenderChild} to the container element we mutate so
 * Obsidian manages the lifecycle: when the DOM is re-rendered (e.g. the user
 * edits the note), Obsidian calls `onunload`, letting us drop references and
 * detach event listeners.
 *
 * Subclasses override {@link render} to do their DOM work.
 */
export abstract class MdcRenderChild extends MarkdownRenderChild {
	protected disposers: Array<() => void> = [];

	constructor(containerEl: HTMLElement) {
		super(containerEl);
	}

	/** Subclasses override either {@link render} (synchronous) or {@link onload}
	 * (for timing-sensitive work like waiting on Prism). Default render is a
	 * no-op so subclasses that override onload don't need a stub. */
	render(): void {
		// no-op — overridden by subclasses, or onload is overridden instead.
	}

	onload(): void {
		// Guard the render so a single failing block never propagates an
		// exception into Obsidian's render pipeline (which would leave the
		// block half-rendered and silently skipped on retry).
		try {
			this.render();
		} catch (e) {
			console.warn("[obsidian-mdc] rendering a block failed:", e);
		}
	}

	onunload(): void {
		for (const dispose of this.disposers.splice(0)) {
			try {
				dispose();
			} catch {
				// ignore
			}
		}
	}

	/**
	 * Register a disposer to run on unload. Public on purpose: a container
	 * renderer attaches the clean-up of what it builds to the widget that owns
	 * it (`ContainerRenderEnv.owner`).
	 */
	registerDisposer(fn: () => void): void {
		this.disposers.push(fn);
	}
}
