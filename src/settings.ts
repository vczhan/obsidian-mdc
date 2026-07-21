import { App, PluginSettingTab, Setting } from "obsidian";
import type ObsidianMdcPlugin from "./main";
import { DEFAULT_TOC_DEPTH } from "./toc/model";

/** How the plugin decides whether to enhance a given note. */
export type ScopeMode = "all" | "folders" | "frontmatter";

export interface ObsidianMdcSettings {
	/** Scope mode (where the plugin is active). */
	scopeMode: ScopeMode;
	/** When scopeMode === "folders", only notes under these folders are enhanced. */
	scopeFolders: string;
	/** When scopeMode === "frontmatter", only notes with `comark: true` are enhanced. */
	scopeFrontmatterKey: string;

	/** Render the `[filename]` header on code blocks. */
	enableFilenameHeader: boolean;
	/** Show file-type icons next to filenames. */
	enableFileIcons: boolean;
	/** Highlight the lines listed in `{1,3-5}`. */
	enableLineHighlight: boolean;
	/** Show line numbers in the left gutter. */
	enableLineNumbers: boolean;
	/** Auto-indent (and split auto-paired brackets) on Enter inside code blocks. */
	enableCodeAutoIndent: boolean;
	/** What one auto-indent level inserts (spaces or a tab). */
	codeIndentUnit: "2" | "4" | "tab";
	/** Add a copy button to the top-right of each code block — in Live Preview, where Obsidian has none of its own. */
	enableCopyButton: boolean;
	/** Highlight diff `+` / `-` lines when language is "diff". */
	enableDiffHighlight: boolean;
	/** Enable `::code-group` tabs. */
	enableCodeGroup: boolean;
	/** Enable `::code-tree` file-tree view. */
	enableCodeTree: boolean;
	/** Enable `::code-collapse` foldable code blocks. */
	enableCodeCollapse: boolean;
	/** Enable `::steps` numbered step-by-step lists. */
	enableSteps: boolean;
	/** Render the `[TOC]` marker as a floating table of contents (Nuxt UI style). */
	enableToc: boolean;
	/** Deepest heading level the `[TOC]` panel lists (2–6). */
	tocMaxDepth: number;
}

export const DEFAULT_SETTINGS: ObsidianMdcSettings = {
	scopeMode: "all",
	scopeFolders: "",
	scopeFrontmatterKey: "comark",

	enableFilenameHeader: true,
	enableFileIcons: true,
	enableLineHighlight: true,
	enableLineNumbers: false,
	enableCodeAutoIndent: true,
	codeIndentUnit: "2",
	enableCopyButton: true,
	enableDiffHighlight: true,
	enableCodeGroup: true,
	enableCodeTree: true,
	enableCodeCollapse: true,
	enableSteps: true,
	enableToc: true,
	tocMaxDepth: DEFAULT_TOC_DEPTH,
};

export class ObsidianMdcSettingTab extends PluginSettingTab {
	plugin: ObsidianMdcPlugin;

	constructor(app: App, plugin: ObsidianMdcPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		// ── Scope ────────────────────────────────────────────────────────
		new Setting(containerEl).setName("Scope").setHeading();

		new Setting(containerEl)
			.setName("Scope mode")
			.setDesc("Where the plugin should enhance code blocks.")
			.addDropdown((dd) =>
				dd
					.addOption("all", "All notes (recommended)")
					.addOption("folders", "Specific folders only")
					.addOption("frontmatter", "Notes with a frontmatter flag")
					.setValue(this.plugin.settings.scopeMode)
					.onChange(async (v) => {
						this.plugin.settings.scopeMode = v as ScopeMode;
						await this.plugin.saveSettings();
						this.display();
					}),
			);

		if (this.plugin.settings.scopeMode === "folders") {
			new Setting(containerEl)
				.setName("Folders")
				.setDesc("Comma-separated folder paths, e.g. `docs, src/examples`. Notes at or under these paths are enhanced.")
				.addText((t) =>
					t
						.setPlaceholder("docs, examples")
						.setValue(this.plugin.settings.scopeFolders)
						.onChange(async (v) => {
							this.plugin.settings.scopeFolders = v;
							await this.plugin.saveSettings();
						}),
				);
		}

		if (this.plugin.settings.scopeMode === "frontmatter") {
			new Setting(containerEl)
				.setName("Frontmatter key")
				.setDesc("Notes whose frontmatter has this key set to `true` will be enhanced.")
				.addText((t) =>
					t
						.setPlaceholder("comark")
						.setValue(this.plugin.settings.scopeFrontmatterKey)
						.onChange(async (v) => {
							this.plugin.settings.scopeFrontmatterKey = v.trim() || "comark";
							await this.plugin.saveSettings();
						}),
				);
		}

		// ── Single code block ────────────────────────────────────────────
		new Setting(containerEl).setName("Code blocks").setHeading();

		new Setting(containerEl)
			.setName("Filename header")
			.setDesc('Show the `[filename]` above the code block.')
			.addToggle((t) => t.setValue(this.plugin.settings.enableFilenameHeader).onChange((v) => this.updateSetting("enableFilenameHeader", v)));
		new Setting(containerEl)
			.setName("File-type icons")
			.setDesc("Show an icon next to the filename, based on extension.")
			.addToggle((t) => t.setValue(this.plugin.settings.enableFileIcons).onChange((v) => this.updateSetting("enableFileIcons", v)));
		new Setting(containerEl)
			.setName("Line highlighting")
			.setDesc('Apply background highlight to lines in `{1,3-5}`.')
			.addToggle((t) => t.setValue(this.plugin.settings.enableLineHighlight).onChange((v) => this.updateSetting("enableLineHighlight", v)));
		new Setting(containerEl)
			.setName("Line numbers")
			.setDesc("Show line numbers in the left gutter.")
			.addToggle((t) => t.setValue(this.plugin.settings.enableLineNumbers).onChange((v) => this.updateSetting("enableLineNumbers", v)));
		new Setting(containerEl)
			.setName("Auto-indent on Enter")
			.setDesc('Inside code blocks, pressing Enter after {, [ or ( indents the new line and moves the auto-paired closing bracket onto its own line. Without this, Obsidian starts the new line at column 0. Indent width follows the setting below.')
			.addToggle((t) => t.setValue(this.plugin.settings.enableCodeAutoIndent).onChange((v) => this.updateSetting("enableCodeAutoIndent", v)));
		new Setting(containerEl)
			.setName("Indent width")
			.setDesc("What one auto-indent level inserts. Obsidian itself only offers tabs or 4 spaces — pick 2 spaces here for the common JS/Vue style.")
			.addDropdown((dd) =>
				dd
					.addOption("2", "2 spaces")
					.addOption("4", "4 spaces")
					.addOption("tab", "Tab")
					.setValue(this.plugin.settings.codeIndentUnit)
					.onChange(async (v) => {
						await this.updateSetting("codeIndentUnit", v as "2" | "4" | "tab");
					}),
			);
		new Setting(containerEl)
			.setName("Copy button (Live Preview)")
			.setDesc("Show a copy button at the top-right of code blocks in Live Preview, where Obsidian has none of its own. Reading View uses Obsidian's own button, so there this has no effect.")
			.addToggle((t) => t.setValue(this.plugin.settings.enableCopyButton).onChange((v) => this.updateSetting("enableCopyButton", v)));
		new Setting(containerEl)
			.setName("Diff highlighting")
			.setDesc('For `diff` code blocks, colour `+` lines green and `-` lines red.')
			.addToggle((t) => t.setValue(this.plugin.settings.enableDiffHighlight).onChange((v) => this.updateSetting("enableDiffHighlight", v)));

		// ── Containers ───────────────────────────────────────────────────
		new Setting(containerEl).setName("Containers").setHeading();

		new Setting(containerEl)
			.setName("CodeGroup tabs")
			.setDesc("Render `::code-group` as switchable tabs.")
			.addToggle((t) => t.setValue(this.plugin.settings.enableCodeGroup).onChange((v) => this.updateSetting("enableCodeGroup", v)));
		new Setting(containerEl)
			.setName("CodeTree")
			.setDesc("Render `::code-tree` as a file tree + code view.")
			.addToggle((t) => t.setValue(this.plugin.settings.enableCodeTree).onChange((v) => this.updateSetting("enableCodeTree", v)));
		new Setting(containerEl)
			.setName("CodeCollapse")
			.setDesc("Render `::code-collapse` as a collapsible code preview (Nuxt UI's ProseCodeCollapse).")
			.addToggle((t) => t.setValue(this.plugin.settings.enableCodeCollapse).onChange((v) => this.updateSetting("enableCodeCollapse", v)));
		new Setting(containerEl)
			.setName("Steps")
			.setDesc("Render `::steps` as a numbered step-by-step list.")
			.addToggle((t) => t.setValue(this.plugin.settings.enableSteps).onChange((v) => this.updateSetting("enableSteps", v)));

		// ── Table of contents ────────────────────────────────────────────
		new Setting(containerEl).setName("Table of contents").setHeading();

		new Setting(containerEl)
			.setName("TOC panel")
			.setDesc(
				"Notes that declare `[TOC]` on a line of their own (conventionally at the top) get a floating \"On this page\" navigation with scroll tracking, in both Reading View and Live Preview. The marker is hidden in Reading View.",
			)
			.addToggle((t) => t.setValue(this.plugin.settings.enableToc).onChange((v) => this.updateSetting("enableToc", v)));
		new Setting(containerEl)
			.setName("Deepest heading level")
			.setDesc("Only list headings between level 2 and this level (H1s are used when a note has no deeper headings).")
			.addDropdown((dd) =>
				dd
					.addOption("2", "H2")
					.addOption("3", "H2–H3")
					.addOption("4", "H2–H4")
					.addOption("5", "H2–H5")
					.addOption("6", "H2–H6")
					.setValue(String(this.plugin.settings.tocMaxDepth))
					.onChange(async (v) => {
						await this.updateSetting("tocMaxDepth", Number.parseInt(v, 10));
					}),
			);
	}

	private async updateSetting<K extends keyof ObsidianMdcSettings>(key: K, value: ObsidianMdcSettings[K]): Promise<void> {
		this.plugin.settings[key] = value;
		await this.plugin.saveSettings();
	}
}
