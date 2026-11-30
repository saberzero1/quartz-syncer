export type ObsidianCommentMode = "remove" | "preserve";

/** Only explicit opt-in may include private comments in published Markdown. */
export function normalizeObsidianCommentMode(
	value: unknown,
): ObsidianCommentMode {
	return value === "preserve" ? "preserve" : "remove";
}

/**
 * Git authentication configuration.
 * Used as a data transfer type for git services.
 * Not stored directly in settings — constructed from flat keys via getGitSettingsWithSecret().
 */
export type GitAuthType = "none" | "basic" | "bearer";

export interface GitAuth {
	type: GitAuthType;
	/** Username for basic auth (e.g., GitHub username, 'oauth2' for GitLab) */
	username?: string;
	/** Secret token/password for authentication (from SecretStorageService, not persisted in settings) */
	secret?: string;
}

/**
 * Git provider hints for UI customization.
 * Used to provide provider-specific guidance in the settings UI.
 */
export type GitProviderHint =
	"github" | "gitlab" | "bitbucket" | "gitea" | "custom";

export type DiffViewStyle = "split" | "unified" | "auto";

type UpgradeCheckStrategy = "version" | "commit";

export type FrontmatterFormat = "yaml" | "json";

/**
 * Git remote settings as a data transfer type.
 * Used by SiteManager and related services.
 * Constructed from flat settings keys via getGitSettingsWithSecret().
 */
export interface GitRemoteSettings {
	/** Full remote URL (e.g., https://github.com/user/repo.git) */
	remoteUrl: string;
	/** Branch to sync with (e.g., main, master) */
	branch: string;
	/** CORS proxy URL for browser environments (optional) */
	corsProxyUrl?: string;
	/** Authentication configuration */
	auth: GitAuth;
	/** Permit an unbounded clone the size check would otherwise refuse */
	allowLargeFullClone?: boolean;
	/** Provider hint for UI customization (optional) */
	providerHint?: GitProviderHint;
}

/** Publishing destination. */
export type PublishTarget = "local" | "remote";

/**
 * QuartzSyncer plugin settings.
 * Saved to data.json. All keys are flat (top-level) for compatibility with the
 * Obsidian 1.13 declarative settings API (getSettingDefinitions).
 */
export default interface QuartzSyncerSettings {
	/** Settings schema version for data migrations */
	settingsSchemaVersion: number;

	/**
	 * Where publishing writes. Independent of `quartzRepoPath`, which also
	 * serves as the local checkout for Quartz site management regardless of
	 * this value.
	 */
	publishTarget: PublishTarget;

	/** Whether published Markdown includes all Obsidian %% comments. */
	obsidianCommentMode: ObsidianCommentMode;

	/** Git remote URL (e.g., https://github.com/username/quartz.git) */
	gitRemoteUrl: string;
	/** Git branch to sync with */
	gitBranch: string;
	/** CORS proxy URL for browser environments (optional) */
	gitCorsProxyUrl: string;
	/** Git authentication type */
	gitAuthType: GitAuthType;
	/** Git username for basic auth */
	gitAuthUsername: string;
	/** Git provider hint for UI customization */
	gitProviderHint: GitProviderHint;

	/** Vault path settings */
	vaultPath: string;

	/**
	 * @deprecated Use gitRemoteUrl instead. Kept for migration from pre-v4.
	 */
	githubRepo?: string;
	/**
	 * @deprecated Use gitAuthUsername instead. Kept for migration from pre-v4.
	 */
	githubUserName?: string;
	/**
	 * @deprecated Use SecretStorageService instead. Kept for migration from pre-v4.
	 */
	githubToken?: string;

	/**
	 * @deprecated Use flat git* keys instead. Kept for migration from schema v1.
	 */
	git?: GitRemoteSettings;

	/** Quartz settings */
	contentFolder: string;

	/** Frontmatter settings */
	publishFrontmatterKey: string;
	allNotesPublishableByDefault: boolean;
	showCreatedTimestamp: boolean;
	showUpdatedTimestamp: boolean;
	showPublishedTimestamp: boolean;
	usePermalink: boolean;

	includeAllFrontmatter: boolean;

	/**
	 * Output format for frontmatter in published notes.
	 * - "yaml": Output frontmatter as YAML (default, more readable)
	 * - "json": Output frontmatter as JSON (legacy behavior)
	 */
	frontmatterFormat: FrontmatterFormat;

	/**
	 * @privateRemarks
	 *
	 * These values are not configurable, but are the defaults in Quartz.
	 * They are included here in case the user wants to change them.
	 * Or to nake it easier to adapt the plugin to future changes in Quartz.
	 */
	createdTimestampKey: string;
	updatedTimestampKey: string;
	publishedTimestampKey: string;
	/**
	 * @deprecated Never read by any version. Dropped from `DEFAULT_SETTINGS` in
	 * 2.2 and deleted by the schema v6 migration; optional only so existing
	 * `data.json` records and migration code keep type-checking.
	 *
	 * Passed to Quartz as `TIMESTAMP_FORMAT` before v2. Quartz v5 renders dates
	 * from its own `locale` configuration, and frontmatter timestamps are
	 * written as ISO-8601 so Quartz can parse them.
	 */
	timestampFormat?: string;

	/** Performance settings */
	useCache: boolean;
	/** Automatically remove orphaned media after publishing */
	autoCleanOrphanedMedia: boolean;
	/** Include notes with Dataview or Datacore queries in automatic publishing */
	autoPublishDynamicNotes: boolean;
	/**
	 * @deprecated Deprecated in 2.0. Removed in 2.1.
	 */
	syncCache: boolean;
	/**
	 * @deprecated Deprecated in 2.0. Removed in 2.1.
	 */
	persistCache: boolean;
	cacheTimestamp: number;
	cache: string;

	/** Integration settings */
	/**
	 * Enable Auto Card Link integration.
	 * This will allow the plugin to use Auto Card Link queries in the published notes.
	 *
	 * Auto Card Link documentation: {@link https://github.com/nekoshita/obsidian-auto-card-link}
	 */
	useAutoCardLink: boolean;
	/**
	 * Enable Dataview integration.
	 * This will allow the plugin to use Dataview queries in the published notes.
	 *
	 * Dataview documentation: {@link https://blacksmithgu.github.io/obsidian-dataview/}
	 */
	useDataview: boolean;
	/**
	 * Enable Datacore integration.
	 * This will allow the plugin to use Datacore queries in the published notes.
	 *
	 * Datacore documentation: {@link https://blacksmithgu.github.io/datacore/}
	 */
	useDatacore: boolean;
	/**
	 * Enable Excalidraw integration.
	 * This will sync Excalidraw drawings (`.excalidraw.md` files) to Quartz as-is.
	 * Rendering is handled by the Quartz Excalidraw plugin.
	 *
	 * Excalidraw Obsidian plugin: {@link https://excalidraw-obsidian.online/wiki/welcome}
	 * Quartz Excalidraw plugin: {@link https://github.com/quartz-community/obsidian-plugin-excalidraw}
	 */
	useExcalidraw: boolean;
	/**
	 * Enable Fantasy Statblocks integration.
	 * This will allow the plugin to use Fantasy Statblocks queries in the published notes.
	 *
	 * Fantasy Statblocks documentation: {@link https://plugins.javalent.com/statblocks}
	 */
	useFantasyStatblocks: boolean;
	/**
	 * Enable Bases integration.
	 * This will allow the plugin to publish Obsidian Bases (.base files) to Quartz.
	 *
	 * Bases documentation: {@link https://help.obsidian.md/bases}
	 */
	useBases: boolean;
	/**
	 * Enable Canvas integration.
	 * This will allow the plugin to publish JSON Canvas (.canvas files) to Quartz.
	 *
	 * Canvas documentation: {@link https://jsoncanvas.org/}
	 */
	useCanvas: boolean;

	/** Manage integration styles in Quartz (writes SCSS files and updates custom.scss) */
	manageSyncerStyles: boolean;

	/** Plugin state variables */
	/**
	 * @deprecated Deprecated in 2.0. Removed in 2.1.
	 */
	noteSettingsIsInitialized: boolean;
	lastUsedSettingsTab: string;
	pluginVersion: string;

	/**
	 * @deprecated Deprecated in 2.0. Removed in 2.1.
	 */
	lastUpstreamCommitSha: string;

	/**
	 * @deprecated Deprecated in 2.0. Removed in 2.1.
	 */
	upgradeCheckStrategy: UpgradeCheckStrategy;

	/** UI settings */
	diffViewStyle: DiffViewStyle;
	diffContextLines: number;
	/**
	 * Download a repository whole even when it is large enough to be refused.
	 * Only consulted when the Git server cannot do a partial clone.
	 */
	allowLargeFullClone: boolean;

	/** Allow publishing arbitrary files outside the content folder */
	allowArbitraryFilePublishing: boolean;
	/** Select new and changed notes when the Publication Center opens */
	preselectChangedNotes: boolean;
	/** Ask before the "Publish all changes" command publishes */
	confirmPublishAllChanges: boolean;
	/** Vault paths to publish as custom files */
	arbitraryPublishPaths: string[];

	/** Auto-publish interval in minutes (0 = disabled, desktop only) */
	autoPublishInterval: number;
	/** Remote tree fetch interval in seconds (0 = fetch on demand) */
	remoteFetchInterval: number;
	/** Local Quartz repository path (desktop only) */
	quartzRepoPath: string;
	/** Enable system command execution (desktop only) */
	enableSystemCommands: boolean;

	/** Developer settings */
	ENABLE_DEVELOPER_TOOLS?: boolean;
	devPluginPath?: string;
}

/**
 * Settings that are persisted and typed but read by no runtime code.
 *
 * They remain on the interface until 2.1 so migrations and existing
 * `data.json` records keep type-checking. A settings page must never expose a
 * control for one: the v3 migration deletes these keys, so a toggle bound to
 * one silently does nothing and is wiped on the next load.
 */
export const DEPRECATED_SETTING_KEYS: readonly string[] = [
	"syncCache",
	"persistCache",
	"timestampFormat",
	"noteSettingsIsInitialized",
	"lastUpstreamCommitSha",
	"upgradeCheckStrategy",
];
