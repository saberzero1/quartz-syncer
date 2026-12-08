import { Notice, Platform, Plugin } from "obsidian";
import QuartzSyncerSettings, {
	type GitRemoteSettings,
} from "src/models/settings";
import {
	createGitBackend,
	registerBundledGitBackend,
} from "src/git/GitBackendFactory";
import { BundledGitBackend } from "src/git/backends/BundledGitBackend";
import { SecretStorageService } from "src/utils/SecretStorageService";
import { QuartzSyncerSettingTab } from "src/views/QuartzSyncerSettingTab";
import { PublicationCenter } from "src/views/PublicationCenter/PublicationCenter";
import { ManualSetupModal } from "src/views/ManualSetupModal";
import { OnboardingWizard } from "src/views/OnboardingWizard/OnboardingWizard";
import {
	MigrationNotice,
	shouldShowMigrationNotice,
} from "src/views/MigrationNotice";
import { registerCliHandlers } from "src/cli/registerCliHandlers";
import type { CliHandler } from "src/cli/types";
import { DataStore, DATA_STORE_CACHE_VERSION } from "src/cache/DataStore";
import { Publisher } from "src/publisher/Publisher";
import { RemotePublishBackend } from "src/publisher/RemotePublishBackend";
import { LocalPublishBackend } from "src/publisher/LocalPublishBackend";
import {
	describeBlocker,
	isPublishConfigured,
	publishTargetIdentity,
	resolvePublishTarget,
} from "src/publisher/PublishTargetResolver";
import { applyPublishFlagToActiveFile } from "src/publishFile/publishFlag";
import { runPublishAllChangesCommand } from "src/commands/publishAllChanges";
import { SyncerPageCompiler } from "src/compiler/SyncerPageCompiler";
import { BackgroundEngine } from "src/services/BackgroundEngine";
import { ProcessRunner } from "src/process/ProcessRunner";
import { BinaryDetector } from "src/process/BinaryDetector";
import { GitRunner } from "src/process/runners/GitRunner";
import { NpmRunner } from "src/process/runners/NpmRunner";
import { QuartzRunner } from "src/process/runners/QuartzRunner";
import { StatusBar, type StatusBarState } from "src/views/StatusBar";
import { OperabilityFacadeImpl } from "src/operability/OperabilityFacade";
import { EventBuffer } from "src/operability/EventBuffer";
import { PublicationCenterManager } from "src/operability/PublicationCenterManager";
import { QuartzHubManager } from "src/operability/QuartzHubManager";
import {
	getAPI,
	type ExtendedMetadataCacheHandle,
} from "obsidian-extended-metadatacache";
import { StatusCacheService } from "src/services/StatusCacheService";
import { QuartzPluginRegistry } from "src/quartz/QuartzPluginRegistry";
import { HubDetectionCache } from "src/services/HubDetectionCache";
import { QuartzCompatibility } from "src/quartz/QuartzCompatibility";
import { CacheMaintenanceService } from "src/services/CacheMaintenanceService";
import {
	loadDeviceSettings,
	saveDeviceSettings,
	sharedSettingsDiffer,
} from "src/models/deviceSettings";
import {
	disablePerfMetrics,
	enablePerfMetrics,
} from "src/operability/PerfMetrics";

/**
 * QuartzSyncer plugin settings.
 * @remarks
 * This interface defines the default settings for the QuartzSyncer plugin.
 */
export const DEFAULT_SETTINGS: QuartzSyncerSettings = {
	settingsSchemaVersion: 7,

	publishTarget: "remote",

	gitRemoteUrl: "",
	gitBranch: "v5",
	gitCorsProxyUrl: "",
	gitAuthType: "basic",
	gitAuthUsername: "",
	gitProviderHint: "github",

	vaultPath: "/",

	// Deprecated fields kept for migration
	githubRepo: undefined,
	githubUserName: undefined,
	githubToken: undefined,

	/** Quartz settings */
	contentFolder: "content",
	/** Frontmatter settings */
	publishFrontmatterKey: "publish",
	allNotesPublishableByDefault: false,
	showCreatedTimestamp: true,
	showUpdatedTimestamp: true,
	showPublishedTimestamp: false,
	usePermalink: false,

	includeAllFrontmatter: false,
	frontmatterFormat: "yaml",

	/**
	 * @privateRemarks
	 *
	 * These values are not configurable, but are the defaults in Quartz.
	 * They are included here in case the user wants to change them.
	 * Or to nake it easier to adapt the plugin to future changes in Quartz.
	 */
	createdTimestampKey: "created, created_at, date",
	updatedTimestampKey: "modified, lastmod, updated, last-modified",
	publishedTimestampKey: "published, publishDate, date",

	/** Performance settings */
	useCache: true,
	autoCleanOrphanedMedia: false,
	excludePdfFiles: false,
	autoPublishDynamicNotes: false,
	syncCache: true,
	persistCache: false,
	cacheTimestamp: 0,
	cache: "{}",

	/** Integration settings */
	/**
	 * Enable Auto Card Link integration.
	 * This will allow the plugin to use Auto Card Link queries in the published notes.
	 *
	 * Auto Card Link documentation: {@link https://github.com/nekoshita/obsidian-auto-card-link}
	 */
	useAutoCardLink: false,
	/**
	 * Enable Dataview integration.
	 * This will allow the plugin to use Dataview queries in the published notes.
	 *
	 * Dataview documentation: {@link https://blacksmithgu.github.io/obsidian-dataview/}
	 */
	useDataview: true,
	/**
	 * Enable Datacore integration.
	 * This will allow the plugin to use Excalidraw drawings in the published notes.
	 *
	 * Excalidraw documentation: {@link https://blacksmithgu.github.io/datacore/}
	 */
	useDatacore: false,
	/**
	 * Enable Excalidraw integration.
	 * This will sync Excalidraw drawings (`.excalidraw.md` files) to Quartz as-is.
	 * Rendering is handled by the Quartz Excalidraw plugin.
	 *
	 * Excalidraw Obsidian plugin: {@link https://excalidraw-obsidian.online/wiki/welcome}
	 * Quartz Excalidraw plugin: {@link https://github.com/quartz-community/obsidian-plugin-excalidraw}
	 */
	useExcalidraw: false,
	/**
	 * Enable Fantasy Statblocks integration.
	 * This will allow the plugin to use Fantasy Statblocks queries in the published notes.
	 *
	 * Fantasy Statblocks documentation: {@link https://plugins.javalent.com/statblocks}
	 */
	useFantasyStatblocks: false,
	/**
	 * Enable Bases integration.
	 * This will allow the plugin to publish Obsidian Bases (.base files) to Quartz.
	 *
	 * Bases documentation: {@link https://help.obsidian.md/bases}
	 */
	useBases: false,
	/**
	 * Enable Canvas integration.
	 * This will allow the plugin to publish JSON Canvas (.canvas files) to Quartz.
	 *
	 * Canvas documentation: {@link https://jsoncanvas.org/}
	 */
	useCanvas: false,

	manageSyncerStyles: true,

	/** Plugin state variables */
	lastUsedSettingsTab: "git",
	noteSettingsIsInitialized: false,
	pluginVersion: "",
	lastUpstreamCommitSha: "",
	upgradeCheckStrategy: "version",

	/** UI settings */
	diffViewStyle: "auto",
	diffContextLines: 3,
	allowLargeFullClone: false,
	allowArbitraryFilePublishing: false,
	arbitraryPublishPaths: [],
	preselectChangedNotes: false,
	confirmPublishAllChanges: true,

	/** Developer settings */
	autoPublishInterval: 0,
	remoteFetchInterval: 60,
	quartzRepoPath: "",
	enableSystemCommands: true,

	ENABLE_DEVELOPER_TOOLS: false,
};

/**
 * QuartzSyncer plugin main class.
 */
export default class QuartzSyncer extends Plugin {
	declare settings: QuartzSyncerSettings;
	appVersion!: string;
	secretStorageService!: SecretStorageService;
	dataStore!: DataStore;
	cliHandlers: Record<string, CliHandler> = {};
	private publisher: Publisher | null = null;
	private backgroundEngine: BackgroundEngine | null = null;
	private statusBarManager: StatusBar | null = null;
	private operabilityFacade: OperabilityFacadeImpl | null = null;
	private eventSink: EventBuffer | null = null;
	private publicationCenterManager: PublicationCenterManager | null = null;
	private quartzHubManager: QuartzHubManager | null = null;
	processRunner: ProcessRunner | null = null;
	binaryDetector: BinaryDetector | null = null;
	gitRunner: GitRunner | null = null;
	npmRunner: NpmRunner | null = null;
	quartzRunner: QuartzRunner | null = null;
	cacheHandle: ExtendedMetadataCacheHandle | null = null;
	statusCache = new StatusCacheService("", "");
	pluginRegistry = new QuartzPluginRegistry();
	hubDetectionCache = new HubDetectionCache();
	quartzCompatibility = new QuartzCompatibility(this);
	cacheMaintenance = new CacheMaintenanceService(this);
	private lastUseCache: boolean | null = null;

	async onload() {
		this.appVersion = this.manifest.version;

		const rawData = (await this.loadData()) as Record<
			string,
			unknown
		> | null;
		const previousVersion =
			typeof rawData?.pluginVersion === "string"
				? rawData.pluginVersion
				: "";
		await this.loadSettings();

		if (__DEV__ || this.settings.ENABLE_DEVELOPER_TOOLS === true) {
			this.eventSink = new EventBuffer(500);
			if (__DEV__) enablePerfMetrics();
		}

		if (shouldShowMigrationNotice(previousVersion, this.appVersion)) {
			new MigrationNotice(this.app).open();
		}

		this.dataStore = new DataStore(
			this.app.appId,
			this.manifest.id,
			`${this.appVersion}-${DATA_STORE_CACHE_VERSION}`,
			this.app.vault.getName(),
			() => this.settings,
		);

		void this.dataStore.dropOutdatedCache().catch((error) => {
			console.debug("Failed to prune outdated caches:", error);
		});

		this.statusCache = new StatusCacheService(
			this.app.appId,
			this.manifest.id,
		);
		this.syncStatusCacheDestination();
		void this.statusCache.loadPersistedSnapshot();
		this.pluginRegistry.enablePersistence(this.app.appId, this.manifest.id);
		this.hubDetectionCache.enablePersistence(
			this.app.appId,
			this.manifest.id,
		);
		void this.hubDetectionCache.loadPersisted();
		registerBundledGitBackend(BundledGitBackend);

		this.cacheHandle = getAPI(this.app);

		console.debug("Initializing QuartzSyncer plugin v" + this.appVersion);
		this.addSettingTab(new QuartzSyncerSettingTab(this.app, this));

		this.addCommands();
		this.cliHandlers = registerCliHandlers(this);
		this.addRibbonIcon("leaf", "Quartz Syncer Publication Center", () => {
			this.publicationCenterManager?.open() ??
				new PublicationCenter(this.app, this).open();
		});

		const startupTarget = resolvePublishTarget(this.settings);

		if (!startupTarget.effective) {
			const notice = new Notice("", 0);
			const fragment = notice.messageEl.createDiv();
			fragment.createSpan({
				text: `Quartz Syncer: ${describeBlocker(
					startupTarget.blocker ?? "none-configured",
					this.settings,
				)} `,
			});
			const setupLink = fragment.createEl("a", {
				text: Platform.isDesktopApp
					? "Open setup wizard"
					: "Open manual setup",
				href: "#",
			});
			setupLink.addEventListener("click", (e) => {
				e.preventDefault();
				notice.hide();
				if (Platform.isDesktopApp) {
					new OnboardingWizard(this.app, this).open();
				} else {
					new ManualSetupModal(this.app, this).open();
				}
			});
			fragment.createSpan({ text: " to get started." });
			const dismissLink = fragment.createEl("a", {
				text: "×",
				href: "#",
				cls: "quartz-syncer-notice-dismiss",
			});
			dismissLink.addEventListener("click", (e) => {
				e.preventDefault();
				notice.hide();
			});
		}

		const statusBarEl = this.addStatusBarItem();
		this.statusBarManager = new StatusBar(
			statusBarEl,
			(state: StatusBarState) => {
				if (state === "unconfigured") {
					if (Platform.isDesktopApp) {
						new OnboardingWizard(this.app, this).open();
					} else {
						new ManualSetupModal(this.app, this).open();
					}
				} else if (state === "error") {
					new Notice("Quartz Syncer: error");
				} else {
					this.publicationCenterManager?.open() ??
						new PublicationCenter(this.app, this).open();
				}
			},
		);
		this.statusBarManager.setState(
			isPublishConfigured(this.settings) ? "ready" : "unconfigured",
		);
		this.backgroundEngine = new BackgroundEngine(
			this.app,
			this,
			(state, count, summary) => {
				this.statusBarManager?.setState(state, count);
				if (summary !== undefined) {
					this.statusBarManager?.setSummary(summary);
				}
			},
			this.eventSink ?? undefined,
		);
		this.backgroundEngine.start();

		if (Platform.isDesktopApp) {
			this.processRunner = new ProcessRunner();
			this.binaryDetector = new BinaryDetector(this.processRunner);
			this.gitRunner = new GitRunner(this.processRunner);
			this.npmRunner = new NpmRunner(this.processRunner);
			this.quartzRunner = new QuartzRunner(
				this.processRunner,
				() => this.settings.quartzRepoPath || undefined,
			);
		}

		if (Platform.isDesktopApp) {
			this.quartzHubManager = new QuartzHubManager(this.app, this);
		}

		if (Platform.isDesktopApp && this.settings.autoPublishInterval > 0) {
			this.backgroundEngine.startAutoPublish(
				this.settings.autoPublishInterval,
			);
		}

		if (this.eventSink) {
			this.publicationCenterManager = new PublicationCenterManager(
				this.app,
				this,
			);
			this.operabilityFacade = new OperabilityFacadeImpl(
				this,
				this.eventSink,
			);
			window.__QS__ = this.operabilityFacade;
		}
	}

	onunload() {
		disablePerfMetrics();
		this.operabilityFacade?.shutdown();
		window.__QS__ = undefined;
		this.operabilityFacade = null;
		this.eventSink = null;
		this.publicationCenterManager = null;
		this.quartzHubManager = null;
		this.publisher?.stopPeriodicFetch();
		this.backgroundEngine?.stopAutoPublish();
		this.backgroundEngine?.stop();
		this.backgroundEngine = null;
		this.cacheHandle?.release();
		this.cacheHandle = null;
		this.quartzRunner?.stopServe();
		this.publisher = null;
		this.processRunner = null;
		this.binaryDetector = null;
		this.gitRunner = null;
		this.npmRunner = null;
		this.quartzRunner = null;
		ProcessRunner.shutdown();
		super.onunload();
	}

	async loadSettings(): Promise<void> {
		const persisted = ((await this.loadData()) ?? {}) as Record<
			string,
			unknown
		>;

		// Writing back unconditionally made every startup overwrite data.json,
		// so a device starting with an older synced copy pushed it over the
		// newer one (#136). Only a migration or an upgrade needs a write.
		if (this.readSettings(persisted)) {
			await this.saveSettings();
		}

		this.secretStorageService = new SecretStorageService(this.app);

		await this.secretStorageService.migrateFromSettings(this.settings, () =>
			this.saveSettings(),
		);
	}

	/**
	 * Called by Obsidian when data.json changes on disk, usually because
	 * Obsidian Sync delivered another device's settings. Takes over the shared
	 * settings and keeps this device's own (`DEVICE_SETTING_KEYS`).
	 * Nothing is written back, so two devices never answer each other's
	 * change with a change of their own.
	 */
	async onExternalSettingsChange(): Promise<void> {
		const persisted = ((await this.loadData()) ?? {}) as Record<
			string,
			unknown
		>;
		const current = this.settings;

		this.readSettings(persisted);
		// Compilers and services hold the settings object itself.
		this.settings = Object.assign(current, this.settings);
		this.applySettingsChange();
	}

	/**
	 * Builds {@link settings} from a data.json record: defaults, migrations,
	 * then this device's own values.
	 *
	 * @returns Whether data.json needs writing back (a shared value changed).
	 */
	private readSettings(persisted: Record<string, unknown>): boolean {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, persisted);

		this.migrateGitHubSettings();
		this.migrateNestedGitSettings();
		this.migrateRemovedThemesTab();
		this.migrateTimestampKeyDefaults();
		this.migrateDeprecatedSettingsV3();
		this.migrateDeprecatedSettingsV4();
		this.migratePublishTargetV5(persisted);
		this.migrateDeprecatedSettingsV6();
		this.migrateSettingsV7();
		this.settings.pluginVersion = this.appVersion;

		const device = loadDeviceSettings(this.app);

		if (device) {
			Object.assign(this.settings, device);
		} else {
			// First start on this device since device settings were split off:
			// adopt what data.json holds, as every earlier version did.
			saveDeviceSettings(this.app, this.settings);
		}

		return sharedSettingsDiffer(
			persisted,
			this.settings as unknown as Record<string, unknown>,
		);
	}

	// Detects the persisted value from the raw record rather than this.settings,
	// because DEFAULT_SETTINGS is merged in before migrations run, so an
	// un-migrated record already reports the current schema version.
	private migratePublishTargetV5(persisted: Record<string, unknown>): void {
		const stored = persisted["publishTarget"];

		if (stored === "local" || stored === "remote") {
			this.settings.publishTarget = stored;
		} else {
			this.settings.publishTarget = this.settings.quartzRepoPath
				? "local"
				: "remote";
		}

		this.settings.settingsSchemaVersion = 5;
	}

	private migrateGitHubSettings(): void {
		type LegacyGitHubSettings = {
			githubRepo?: string;
			githubUserName?: string;
			githubToken?: string;
		};
		const legacySettings = this.settings as LegacyGitHubSettings;

		const hasLegacySettings =
			legacySettings.githubRepo ||
			legacySettings.githubUserName ||
			legacySettings.githubToken;

		const hasNewSettings = this.settings.gitRemoteUrl;

		if (hasLegacySettings && !hasNewSettings) {
			console.debug(
				"Migrating legacy GitHub settings to flat Git settings",
			);

			const githubRepo = legacySettings.githubRepo || "quartz";
			const githubUserName = legacySettings.githubUserName || "";
			const githubToken = legacySettings.githubToken || "";

			this.settings.gitRemoteUrl = githubUserName
				? `https://github.com/${githubUserName}/${githubRepo}.git`
				: "";
			this.settings.gitBranch = "v4";
			this.settings.gitCorsProxyUrl = "";
			this.settings.gitAuthType = "basic";
			this.settings.gitAuthUsername = githubUserName;
			this.settings.gitProviderHint = "github";

			if (githubToken) {
				(this.settings as unknown as Record<string, unknown>)[
					"_pendingTokenMigration"
				] = githubToken;
			}

			if (this.settings.lastUsedSettingsTab === "github") {
				this.settings.lastUsedSettingsTab = "git";
			}

			legacySettings.githubRepo = undefined;
			legacySettings.githubUserName = undefined;
			legacySettings.githubToken = undefined;
		}
	}

	private migrateNestedGitSettings(): void {
		const raw = this.settings as unknown as Record<string, unknown>;

		if (raw["git"] && typeof raw["git"] === "object") {
			console.debug("Migrating nested git settings to flat keys");

			const git = raw["git"] as Record<string, unknown>;
			const auth = (git["auth"] as Record<string, unknown>) || {};

			this.settings.gitRemoteUrl = (git["remoteUrl"] as string) || "";
			this.settings.gitBranch = (git["branch"] as string) || "v4";

			this.settings.gitCorsProxyUrl =
				(git["corsProxyUrl"] as string) || "";

			this.settings.gitAuthType =
				(auth["type"] as QuartzSyncerSettings["gitAuthType"]) ||
				"basic";
			this.settings.gitAuthUsername = (auth["username"] as string) || "";

			this.settings.gitProviderHint =
				(git[
					"providerHint"
				] as QuartzSyncerSettings["gitProviderHint"]) || "github";

			delete raw["git"];
			this.settings.settingsSchemaVersion = 2;
		}
	}

	private migrateTimestampKeyDefaults(): void {
		const oldCreated = ["", "created"];
		const oldUpdated = ["", "modified"];
		const oldPublished = ["", "published"];

		if (oldCreated.includes(this.settings.createdTimestampKey)) {
			this.settings.createdTimestampKey = "created, created_at, date";
		}

		if (oldUpdated.includes(this.settings.updatedTimestampKey)) {
			this.settings.updatedTimestampKey =
				"modified, lastmod, updated, last-modified";
		}

		if (oldPublished.includes(this.settings.publishedTimestampKey)) {
			this.settings.publishedTimestampKey =
				"published, publishDate, date";
		}
	}

	private migrateRemovedThemesTab(): void {
		const legacy = this.settings as unknown as Record<string, unknown>;

		if ("useThemes" in legacy) {
			delete legacy.useThemes;
		}

		if (this.settings.lastUsedSettingsTab === "themes") {
			this.settings.lastUsedSettingsTab = "git";
		}
	}

	private migrateDeprecatedSettingsV3(): void {
		if (this.settings.settingsSchemaVersion >= 3) return;

		const raw = this.settings as unknown as Record<string, unknown>;

		delete raw["syncCache"];
		delete raw["persistCache"];
		delete raw["noteSettingsIsInitialized"];
		delete raw["lastUpstreamCommitSha"];
		delete raw["upgradeCheckStrategy"];

		this.settings.settingsSchemaVersion = 3;
	}

	private migrateDeprecatedSettingsV4(): void {
		if (this.settings.settingsSchemaVersion >= 4) return;

		const raw = this.settings as unknown as Record<string, unknown>;

		if (typeof raw["autoCleanOrphanedMedia"] !== "boolean") {
			this.settings.autoCleanOrphanedMedia = false;
		}
		if (typeof raw["allowArbitraryFilePublishing"] !== "boolean") {
			this.settings.allowArbitraryFilePublishing = false;
		}
		if (!Array.isArray(raw["arbitraryPublishPaths"])) {
			this.settings.arbitraryPublishPaths = [];
		}

		this.settings.settingsSchemaVersion = 4;
	}

	// Unguarded, like migratePublishTargetV5: deleting a key is idempotent, and a
	// `>= 6` guard would read the merged-in default rather than the persisted
	// version and so skip records that still carry the key.
	private migrateDeprecatedSettingsV6(): void {
		const raw = this.settings as unknown as Record<string, unknown>;

		delete raw["timestampFormat"];

		this.settings.settingsSchemaVersion = 6;
	}

	private migrateSettingsV7(): void {
		const raw = this.settings as unknown as Record<string, unknown>;
		if (typeof raw["excludePdfFiles"] !== "boolean") {
			this.settings.excludePdfFiles = false;
		}
		this.settings.settingsSchemaVersion = 7;
	}

	private syncStatusCacheDestination(): void {
		this.statusCache?.setDestination(
			publishTargetIdentity(
				this.settings,
				resolvePublishTarget(this.settings).effective,
			),
		);
	}

	async saveSettings(): Promise<void> {
		saveDeviceSettings(this.app, this.settings);
		// Device keys are still written, for versions that read them from
		// data.json and as the starting point for a device seen for the first
		// time, but a device with its own values ignores them.
		await this.saveData(this.settings);
		this.applySettingsChange();
	}

	private applySettingsChange(): void {
		this.invalidateCachedInstances();
		this.syncStatusCacheDestination();
		this.statusCache?.invalidate();
		this.hubDetectionCache.clear();
		this.quartzCompatibility.invalidate();
		this.clearCacheOnDisable();
	}

	private clearCacheOnDisable(): void {
		const wasEnabled = this.lastUseCache;
		this.lastUseCache = this.settings.useCache;

		if (wasEnabled !== true || this.settings.useCache) return;

		// Cache validity keys on plugin version and mtime, not on compilation
		// settings, so entries left behind here would be served again if the
		// cache is re-enabled after unrelated settings changed.
		void this.dataStore?.dropAllFiles().catch((error) => {
			console.debug("Failed to clear cache after disabling it:", error);
		});
	}

	getSecretStorageService(): SecretStorageService {
		return this.secretStorageService;
	}

	pauseAutoPublish(): void {
		this.backgroundEngine?.pauseAutoPublish();
	}

	resumeAutoPublish(): void {
		this.backgroundEngine?.resumeAutoPublish();
	}

	private invalidateCachedInstances(): void {
		if (this.publisher) {
			this.publisher.stopPeriodicFetch();
			this.publisher = null;
		}
	}

	getGitSettingsWithSecret(): GitRemoteSettings {
		return {
			remoteUrl: this.settings.gitRemoteUrl,
			branch: this.settings.gitBranch,
			corsProxyUrl: this.settings.gitCorsProxyUrl || undefined,
			auth: {
				type: this.settings.gitAuthType,
				username: this.settings.gitAuthUsername || undefined,
				secret: this.secretStorageService.getToken() || undefined,
			},
			allowLargeFullClone: this.settings.allowLargeFullClone,
			providerHint: this.settings.gitProviderHint || undefined,
		};
	}

	getPublisher(): Publisher | null {
		if (this.publisher) return this.publisher;

		const compiler = new SyncerPageCompiler(
			this.app,
			this.app.vault,
			this.settings,
			this.app.metadataCache,
			this.dataStore,
		);

		const target = resolvePublishTarget(this.settings).effective;

		if (target === "local") {
			const backend = new LocalPublishBackend(
				this.settings.quartzRepoPath,
			);

			this.publisher = new Publisher(
				this.app,
				this,
				backend,
				compiler,
				this.dataStore,
				this.backgroundEngine?.compilationQueue,
				this.eventSink ?? undefined,
			);

			return this.publisher;
		}

		if (target === "remote") {
			// From the same settings the CLI and the connection test use. Built
			// by hand here, it left out "Allow large full clones", so publishing
			// kept refusing a repository the user had allowed.
			const gitSettings = this.getGitSettingsWithSecret();
			const gitBackend = createGitBackend(
				{
					remoteUrl: gitSettings.remoteUrl,
					branch: gitSettings.branch,
					corsProxyUrl: gitSettings.corsProxyUrl,
					allowLargeFullClone: gitSettings.allowLargeFullClone,
					auth: gitSettings.auth,
				},
				this.app,
			);

			const backend = new RemotePublishBackend(
				gitBackend,
				this.settings.gitBranch,
			);
			backend.enableTreePersistence(
				this.app.appId,
				this.manifest.id,
				this.settings.gitRemoteUrl,
			);

			this.publisher = new Publisher(
				this.app,
				this,
				backend,
				compiler,
				this.dataStore,
				this.backgroundEngine?.compilationQueue,
				this.eventSink ?? undefined,
			);

			if (this.settings.remoteFetchInterval > 0) {
				this.publisher.startPeriodicFetch(
					this.settings.remoteFetchInterval,
				);
			}

			return this.publisher;
		}

		return null;
	}

	getEventSink(): EventBuffer | null {
		return this.eventSink;
	}

	getBackgroundEngine(): BackgroundEngine | null {
		return this.backgroundEngine;
	}

	getStatusBar(): StatusBar | null {
		return this.statusBarManager;
	}

	getPublicationCenterManager(): PublicationCenterManager | null {
		return this.publicationCenterManager;
	}

	getQuartzHubManager(): QuartzHubManager | null {
		return this.quartzHubManager;
	}

	getEngineStatus(): {
		running: boolean;
		pending: number;
		autoPublish: boolean;
	} {
		return {
			running: this.backgroundEngine?.isRunning ?? false,
			pending: this.backgroundEngine?.pendingCount ?? 0,
			autoPublish: this.backgroundEngine?.isAutoPublishActive ?? false,
		};
	}

	private addCommands(): void {
		this.addCommand({
			id: "open-publish-modal",
			name: "Open Publication Center",
			callback: () => {
				this.publicationCenterManager?.open() ??
					new PublicationCenter(this.app, this).open();
			},
		});

		if (Platform.isDesktopApp) {
			this.addCommand({
				id: "setup-wizard",
				name: "Setup wizard",
				callback: () => {
					new OnboardingWizard(this.app, this).open();
				},
			});
			this.addCommand({
				id: "open-hub",
				name: "Open Quartz Hub",
				callback: () => {
					this.quartzHubManager?.open();
				},
			});
		}

		this.addCommand({
			id: "manual-setup",
			name: "Manual setup",
			callback: () => {
				new ManualSetupModal(this.app, this).open();
			},
		});

		this.addCommand({
			id: "publish-all-changes",
			name: "Publish all changes",
			callback: () => {
				void runPublishAllChangesCommand(this);
			},
		});

		this.addCommand({
			id: "publish-status",
			name: "Show publish status",
			callback: () => {
				this.publicationCenterManager?.open() ??
					new PublicationCenter(this.app, this).open();
			},
		});

		this.addCommand({
			id: "mark-note-for-publish",
			name: "Add publication flag",
			callback: () => {
				void applyPublishFlagToActiveFile(
					this.app,
					this.settings.publishFrontmatterKey,
					"publish",
				);
			},
		});

		this.addCommand({
			id: "unmark-note-for-publish",
			name: "Remove publication flag",
			callback: () => {
				void applyPublishFlagToActiveFile(
					this.app,
					this.settings.publishFrontmatterKey,
					"unpublish",
				);
			},
		});

		this.addCommand({
			id: "mark-toggle-publish-status",
			name: "Toggle publication flag",
			callback: () => {
				void applyPublishFlagToActiveFile(
					this.app,
					this.settings.publishFrontmatterKey,
					"toggle",
				);
			},
		});
	}
}
