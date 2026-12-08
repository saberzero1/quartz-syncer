import { Notice, Platform, type SettingDefinitionItem } from "obsidian";
import type QuartzSyncer from "src/main";
import { CacheCleanupModal } from "src/views/CacheCleanupModal";

async function clearCache(plugin: QuartzSyncer): Promise<void> {
	try {
		await plugin.dataStore?.dropAllFiles();
		// settings.cache and cacheTimestamp are a v1-era mirror nothing reloads
		// from, but OperabilitySnapshot still reports a file count off them, so
		// leaving them behind makes the snapshot contradict the cleared cache.
		plugin.settings.cache = "{}";
		plugin.settings.cacheTimestamp = 0;
		await plugin.saveSettings();
		new Notice("Quartz Syncer: cache cleared.");
	} catch (error) {
		new Notice(
			`Quartz Syncer: could not clear the cache. ${
				error instanceof Error ? error.message : String(error)
			}`,
		);
	}
}

export function performanceSettingDefinitions(
	plugin: QuartzSyncer,
): SettingDefinitionItem[] {
	const settings = plugin.settings;

	return [
		{
			type: "group",
			heading: "Performance",
			items: [
				{
					name: "Enable caching",
					desc: "Enable or disable the Quartz Syncer cache. This can improve performance by storing compiled files locally.",
					aliases: ["speed", "local storage"],
					control: {
						type: "toggle",
						key: "useCache",
						defaultValue: true,
					},
				},
				{
					name: "Clear cache",
					desc: "Discard this vault's cached compilation results. Notes are recompiled on the next publish or status check. Your notes and your published site are not affected.",
					aliases: ["reset", "stale", "corrupted", "recompile"],
					visible: () => settings.useCache,
					action: () => {
						void clearCache(plugin);
					},
				},
				{
					name: "Clean up caches from other vaults",
					desc: "Remove cached data left behind by vaults you no longer use or remotes you no longer publish to. You will be asked to review the databases and confirm first.",
					action: () => {
						new CacheCleanupModal(plugin).open();
					},
				},
			],
		},
		{
			type: "group",
			heading: "Publishing",
			items: [
				{
					name: "Automatically clean orphaned media",
					desc: "When enabled, media files no longer linked by any published note are automatically deleted from the remote repository after publishing.",
					aliases: ["cleanup", "media", "orphaned"],
					control: {
						type: "toggle",
						key: "autoCleanOrphanedMedia",
						defaultValue: false,
					},
				},
				{
					name: "Do not upload PDF files",
					desc: "When enabled, PDF files linked from published notes are not uploaded or updated in the Git repository. Existing PDFs are left untouched.",
					aliases: ["pdf", "documents", "media"],
					control: {
						type: "toggle",
						key: "excludePdfFiles",
						defaultValue: false,
					},
				},
				{
					name: "Allow large full clones",
					desc: "Quartz Syncer normally downloads only the file list from your repository, not its contents. Git servers that do not support this have to send the whole repository instead, which can exhaust memory on large repositories, so Quartz Syncer refuses. Enable this to download it anyway.",
					aliases: [
						"partial clone",
						"blobless",
						"filter",
						"large repository",
					],
					control: {
						type: "toggle",
						key: "allowLargeFullClone",
						defaultValue: false,
					},
				},
				{
					name: "Auto-publish notes with queries",
					desc: "When enabled, automatic publishing also includes notes containing Dataview or Datacore queries. These notes are recompiled on every run, because their output depends on the rest of the vault. Leave disabled to publish them manually.",
					aliases: [
						"dataview",
						"datacore",
						"dynamic",
						"auto-publish",
					],
					control: {
						type: "toggle",
						key: "autoPublishDynamicNotes",
						defaultValue: false,
					},
				},
			],
		},
		{
			type: "group",
			heading: "Background sync",
			items: [
				{
					name: "Remote fetch interval (seconds)",
					desc: "How often to fetch the remote repository state in the background. Lower values make the Publication Center open faster. Set to 0 to fetch on demand only.",
					aliases: ["fetch", "refresh", "remote", "git"],
					visible: () => settings.useCache,
					control: {
						type: "slider",
						key: "remoteFetchInterval",
						defaultValue: 60,
						min: 0,
						max: 300,
						step: 10,
					},
				},
			],
		},
		{
			type: "group",
			heading: "Auto-publish",
			visible: () => Platform.isDesktopApp,
			items: [
				{
					name: "Auto-publish interval (minutes)",
					desc: "Automatically publish pending changes on a timer. Set to 0 to disable. Desktop only.",
					aliases: ["timer", "automatic", "schedule"],
					control: {
						type: "slider",
						key: "autoPublishInterval",
						defaultValue: 0,
						min: 0,
						max: 120,
						step: 5,
					},
				},
			],
		},
	];
}
