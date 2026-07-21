import { button, div, span } from "../utils/dom";
import { buildFileIcon } from "../icons/file-icons";
import { getIcon } from "obsidian";
import type { ObsidianMdcSettings } from "../settings";
import type { ContainerModel } from "../container-model";

/**
 * Shared DOM builder for a CodeTree (file-tree + code view) widget's sidebar.
 *
 * Renders a hierarchical file tree: filenames containing path separators (`/`)
 * are split into segments and shared prefixes are merged into nested folders.
 * For example, given:
 *   server/api/test.ts
 *   nitro.config.ts
 *   vite.config.ts
 * the tree is:
 *   server/
 *     api/
 *       test.ts        ← leaf (clickable)
 *   nitro.config.ts    ← leaf (clickable)
 *   vite.config.ts     ← leaf (clickable)
 *
 * Selecting a leaf invokes `onSelect(index)` (the index of the block in the
 * container model). Folders are non-selectable labels.
 */
export function buildCodeTreeDom(
	model: ContainerModel,
	settings: ObsidianMdcSettings,
	opts: {
		activeIndex: number;
		onSelect: (index: number) => void;
	},
): HTMLElement {
	const tree = div("omdc-tree");

	// Build a path tree from the blocks' filenames.
	type TreeNode = {
		name: string;
		children: Map<string, TreeNode>;
		/** Block index when this node is a leaf (file), else -1. */
		blockIndex: number;
	};
	const root: TreeNode = { name: "", children: new Map(), blockIndex: -1 };

	model.blocks.forEach((block, idx) => {
		const filename = block.filename || block.language || `File ${idx + 1}`;
		const segments = filename.split("/").filter((s) => s.length > 0);
		let node = root;
		segments.forEach((seg, i) => {
			const isLeaf = i === segments.length - 1;
			if (!node.children.has(seg)) {
				node.children.set(seg, { name: seg, children: new Map(), blockIndex: -1 });
			}
			node = node.children.get(seg)!;
			if (isLeaf) node.blockIndex = idx;
		});
	});

	// Render the tree recursively into `parent`. Indentation comes from each
	// children wrapper, not from an inline offset.
	const renderItem = (node: TreeNode, parent: HTMLElement): void => {
		// Sort: folders first (have children), then files (leaves), alphabetically.
		const entries = Array.from(node.children.values()).sort((a, b) => {
			const aFolder = a.children.size > 0;
			const bFolder = b.children.size > 0;
			if (aFolder !== bFolder) return aFolder ? -1 : 1;
			return a.name.localeCompare(b.name);
		});
		for (const child of entries) {
			const isFolder = child.children.size > 0;
			if (isFolder) {
				// Folder header (clickable to collapse/expand). Indentation comes
				// from the children wrapper's guide line, not from inline padding.
				// The chevron trails the label (Nuxt UI style) and rotates when
				// the folder is collapsed.
				const folder = div("omdc-tree-folder");
				const folderIcon = getIcon("folder");
				if (folderIcon) {
					folderIcon.classList.add("omdc-tree-folder-icon");
					folder.appendChild(folderIcon);
				}
				folder.appendChild(span("omdc-tree-folder-name", child.name));
				const chevron = getIcon("chevron-down");
				if (chevron) {
					chevron.classList.add("omdc-tree-folder-chevron");
					folder.appendChild(chevron);
				}
				// Children container (toggled by clicking the folder).
				const childrenWrap = div("omdc-tree-children");
				folder.addEventListener("click", (evt) => {
					evt.preventDefault();
					const collapsed = folder.hasClass("omdc-tree-folder--collapsed");
					folder.toggleClass("omdc-tree-folder--collapsed", !collapsed);
				});
				parent.appendChild(folder);
				parent.appendChild(childrenWrap);
				renderItem(child, childrenWrap);
			} else {
				// File leaf (clickable).
				const item = button("omdc-tree-item", child.name);
				// Stash the block index so the caller's onSelect can target this
				// item precisely (tree items are rendered in depth-first, alpha-
				// betical order, NOT source order — matching by DOM index would
				// mis-highlight when filenames aren't already alpha-sorted).
				item.dataset.omdcIndex = String(child.blockIndex);
				if (settings.enableFileIcons) {
					const icon = buildFileIcon(child.name);
					if (icon) {
						icon.classList.add("omdc-tree-icon");
						item.prepend(icon);
					}
				}
				item.appendChild(span("omdc-tree-item-label", child.name));
				// Tooltip with the full path of the underlying block.
				const fullFile = model.blocks[child.blockIndex]?.filename ?? child.name;
				item.setAttribute("title", fullFile);

				if (child.blockIndex === opts.activeIndex) item.addClass("omdc-tree-item--active");
				item.addEventListener("click", (evt) => {
					evt.preventDefault();
					opts.onSelect(child.blockIndex);
				});
				parent.appendChild(item);
			}
		}
	};

	renderItem(root, tree);
	return tree;
}
