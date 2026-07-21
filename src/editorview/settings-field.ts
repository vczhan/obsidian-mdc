import { Facet, StateEffect, StateField } from "@codemirror/state";
import type { App } from "obsidian";
import { editorInfoField } from "obsidian";
import type { ObsidianMdcSettings } from "../settings";
import { shouldProcessFile } from "../scope";
import { DEFAULT_TOC_DEPTH } from "../toc/model";

/**
 * Settings propagation into CM6 + scope gating.
 *
 * We expose the effective (scope-gated) settings through a **Facet**, which
 * plugins read via `state.facet(settingsFacet)`. A Facet has none of the
 * "Field is not present" ordering hazards a StateField has: it always resolves
 * to a value (the default when nothing provides it), regardless of extension
 * registration order. This is the CM6-idiomatic way to thread dynamic config.
 *
 * Behind the facet sits a single StateField that holds the effective settings
 * and recomputes them when a {@link setSettings} effect arrives (settings
 * changed) or the document changes (file path / frontmatter may have changed).
 */

/** Effect carrying a fresh raw settings snapshot. */
export const setSettings = StateEffect.define<ObsidianMdcSettings>();

/** A mutable holder for the current settings, read on StateField creation. */
export interface SettingsRef {
	value: ObsidianMdcSettings;
}

/** A settings object with every enhancement disabled (used when out of scope). */
const DISABLED_SETTINGS: ObsidianMdcSettings = {
	scopeMode: "all",
	scopeFolders: "",
	scopeFrontmatterKey: "comark",
	enableFilenameHeader: false,
	enableFileIcons: false,
	enableLineHighlight: false,
	enableLineNumbers: false,
	enableCodeAutoIndent: false,
	codeIndentUnit: "2",
	enableCopyButton: false,
	enableDiffHighlight: false,
	enableCodeGroup: false,
	enableCodeTree: false,
	enableCodeCollapse: false,
	enableSteps: false,
	enableToc: false,
	tocMaxDepth: DEFAULT_TOC_DEPTH,
};

/**
 * Facet exposing the effective settings to plugins. Default value is
 * DISABLED_SETTINGS so plugins always have a valid object to read even before
 * the providing StateField is attached.
 */
export const settingsFacet = Facet.define<ObsidianMdcSettings, ObsidianMdcSettings>({
	combine: (inputs) => inputs[inputs.length - 1] ?? DISABLED_SETTINGS,
});

/**
 * Initialise the settings StateField that provides {@link settingsFacet}.
 * Call exactly once from main.ts `onload`. Captures `app` and the settings ref
 * in closures.
 *
 * Returns the field to register (the facet is auto-provided via the field's
 * `provide`).
 */
export function initSettingsField(app: App, ref: SettingsRef): StateField<ObsidianMdcSettings> {
	return StateField.define<ObsidianMdcSettings>({
		create(state) {
			return computeEffective(state, ref.value, app);
		},
		update(value, tr) {
			let newRaw: ObsidianMdcSettings | undefined;
			for (const effect of tr.effects) {
				if (effect.is(setSettings)) newRaw = effect.value;
			}
			if (newRaw) {
				ref.value = newRaw;
				return computeEffective(tr.state, newRaw, app);
			}
			if (tr.docChanged) {
				const next = computeEffective(tr.state, ref.value, app);
				return next === value ? value : next;
			}
			return value;
		},
		provide(field) {
			return settingsFacet.from(field);
		},
	});
}

/**
 * Compute the effective settings: raw settings if the current file is in
 * scope, else DISABLED_SETTINGS.
 */
function computeEffective(
	state: import("@codemirror/state").EditorState,
	raw: ObsidianMdcSettings,
	app: App,
): ObsidianMdcSettings {
	let file: { path?: string } | undefined;
	try {
		const info = state.field(editorInfoField, false) as { file?: { path: string } } | undefined;
		file = info?.file as { path?: string } | undefined;
	} catch {
		file = undefined;
	}
	const sourcePath = file?.path ?? "";
	let frontmatter: Record<string, unknown> | null = null;
	try {
		if (file) {
			const cache = app.metadataCache.getFileCache(file as never);
			frontmatter = (cache?.frontmatter as Record<string, unknown> | null) ?? null;
		}
	} catch {
		frontmatter = null;
	}
	return shouldProcessFile(sourcePath, frontmatter, raw) ? raw : DISABLED_SETTINGS;
}
