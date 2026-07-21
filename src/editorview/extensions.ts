import type { Extension } from "@codemirror/state";
import type { App } from "obsidian";
import { initSettingsField } from "./settings-field";
import type { SettingsRef } from "./settings-field";
import { codeBlockPositionsField } from "./code-block-positions";
import { headerDecorationsField } from "./header-decorations";
import { lineDecorationsPlugin } from "./line-decorations";
import { codeBlockAutoIndent } from "./auto-indent";
import { tocViewPlugin } from "./toc-plugin";

/**
 * Assemble the full set of Live Preview (CM6) extensions.
 *
 * Live Preview provides basic code-block enhancements (line highlighting, line
 * numbers, diff, filename header). Container widgets (code-group/tree/collapse)
 * are Reading-View only — they require cross-block DOM reorganisation that CM6
 * decorations don't model well, and the Reading View implementation is the
 * verified one.
 *
 * Must be called once per plugin load. The settings StateField is registered
 * first; it provides the {@link settingsFacet} that every decoration plugin
 * reads via `state.facet(settingsFacet)`.
 */
export function buildLivePreviewExtensions(app: App, settingsRef: SettingsRef): Extension[] {
	const settings = initSettingsField(app, settingsRef);

	return [
		settings,
		codeBlockPositionsField,
		headerDecorationsField,
		lineDecorationsPlugin,
		tocViewPlugin(app),
		codeBlockAutoIndent,
	];
}

// Re-export so main.ts can import SettingsRef from a single location.
export type { SettingsRef };
