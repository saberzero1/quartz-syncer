import { readFileSync } from "fs";
import { resolve } from "path";
import type { App, PluginManifest } from "obsidian";
import QuartzSyncer from "src/main";
import { SecretStorageService } from "src/utils/SecretStorageService";

function loadFixture(name: string): Record<string, unknown> {
	const raw = readFileSync(
		resolve(__dirname, `../fixtures/settings/${name}.json`),
		"utf-8",
	);
	return JSON.parse(raw) as Record<string, unknown>;
}

function createPlugin(savedData: Record<string, unknown>): QuartzSyncer {
	const plugin = new QuartzSyncer(
		{} as App,
		{} as PluginManifest,
	) as QuartzSyncer;
	plugin.loadData = vi.fn().mockResolvedValue(savedData);
	plugin.saveData = vi.fn().mockResolvedValue(undefined);
	return plugin;
}

describe("publishTarget migration to schema v5", () => {
	it("derives local for an existing local-repo user", async () => {
		const plugin = createPlugin({ quartzRepoPath: "/home/user/quartz" });
		await plugin.loadSettings();

		expect(plugin.settings.publishTarget).toBe("local");
	});

	it("derives remote when no local path was configured", async () => {
		const plugin = createPlugin({
			gitRemoteUrl: "https://github.com/user/repo.git",
		});
		await plugin.loadSettings();

		expect(plugin.settings.publishTarget).toBe("remote");
	});

	it("preserves an explicitly persisted choice", async () => {
		const plugin = createPlugin({
			quartzRepoPath: "/home/user/quartz",
			gitRemoteUrl: "https://github.com/user/repo.git",
			publishTarget: "remote",
		});
		await plugin.loadSettings();

		expect(plugin.settings.publishTarget).toBe("remote");
	});

	it("re-derives an unrecognized persisted value", async () => {
		const plugin = createPlugin({
			quartzRepoPath: "/home/user/quartz",
			publishTarget: "sideways",
		});
		await plugin.loadSettings();

		expect(plugin.settings.publishTarget).toBe("local");
	});

	it("still derives when the record already claims schema 5", async () => {
		const plugin = createPlugin({
			settingsSchemaVersion: 5,
			quartzRepoPath: "/home/user/quartz",
		});
		await plugin.loadSettings();

		expect(plugin.settings.publishTarget).toBe("local");
	});

	it("never clears the local path it migrated from", async () => {
		const plugin = createPlugin({ quartzRepoPath: "/home/user/quartz" });
		await plugin.loadSettings();

		expect(plugin.settings.quartzRepoPath).toBe("/home/user/quartz");
	});
});

describe("DEFAULT_SETTINGS completeness", () => {
	it("provides a default for every key in QuartzSyncerSettings", async () => {
		const plugin = createPlugin({});
		await plugin.loadSettings();

		const settings = plugin.settings;
		expect(settings.settingsSchemaVersion).toBe(6);
		expect(settings.publishTarget).toBe("remote");
		expect(settings.gitRemoteUrl).toBe("");
		expect(settings.gitBranch).toBe("v5");
		expect(settings.gitAuthType).toBe("basic");
		expect(settings.publishFrontmatterKey).toBe("publish");
		expect(settings.contentFolder).toBe("content");
		expect(settings.useCache).toBe(true);
		expect(settings.allNotesPublishableByDefault).toBe(false);
		expect(typeof settings.diffViewStyle).toBe("string");
		expect(typeof settings.createdTimestampKey).toBe("string");
		expect(typeof settings.updatedTimestampKey).toBe("string");
		expect(typeof settings.publishedTimestampKey).toBe("string");
	});

	it("keeps every current settings key backed by a default", async () => {
		// Cleared by the v0 migration, and pluginVersion is derived from the
		// manifest at load time rather than from DEFAULT_SETTINGS.
		const notDefaulted = new Set([
			"githubRepo",
			"githubUserName",
			"githubToken",
			"pluginVersion",
		]);

		const plugin = createPlugin({});
		await plugin.loadSettings();

		const missing = Object.entries(plugin.settings)
			.filter(
				([key, value]) => value === undefined && !notDefaulted.has(key),
			)
			.map(([key]) => key);

		expect(missing).toEqual([]);
	});
});

describe("publish-all-changes settings", () => {
	it("defaults to no preselection and a confirmation, keeping prior behaviour", async () => {
		const plugin = createPlugin({});
		await plugin.loadSettings();

		expect(plugin.settings.preselectChangedNotes).toBe(false);
		expect(plugin.settings.confirmPublishAllChanges).toBe(true);
	});

	// New keys need no schema bump: DEFAULT_SETTINGS is merged under every
	// persisted record, so a record from before they existed gains them.
	it("adds them to a schema 6 record saved before they existed", async () => {
		const plugin = createPlugin({
			settingsSchemaVersion: 6,
			gitRemoteUrl: "https://github.com/user/repo.git",
		});
		await plugin.loadSettings();

		expect(plugin.settings.settingsSchemaVersion).toBe(6);
		expect(plugin.settings.preselectChangedNotes).toBe(false);
		expect(plugin.settings.confirmPublishAllChanges).toBe(true);
	});

	it("keeps persisted values through migration", async () => {
		const plugin = createPlugin({
			settingsSchemaVersion: 6,
			preselectChangedNotes: true,
			confirmPublishAllChanges: false,
		});
		await plugin.loadSettings();

		expect(plugin.settings.preselectChangedNotes).toBe(true);
		expect(plugin.settings.confirmPublishAllChanges).toBe(false);
	});
});

describe("settings migration", () => {
	it("migrates schema v0 (GitHub fields) to flat git keys", async () => {
		const fixture = loadFixture("schema-v0");
		const plugin = createPlugin(fixture);
		await plugin.loadSettings();

		expect(plugin.settings.gitRemoteUrl).toBe(
			"https://github.com/testuser/quartz.git",
		);
		expect(plugin.settings.gitAuthUsername).toBe("testuser");
		expect(plugin.settings.gitBranch).toBe("v4");
		expect(plugin.settings.gitProviderHint).toBe("github");
		const legacy = plugin.settings as unknown as Record<string, unknown>;
		expect(legacy["githubRepo"]).toBeUndefined();
		expect(legacy["githubUserName"]).toBeUndefined();
		expect(legacy["githubToken"]).toBeUndefined();
	});

	it("migrates schema v1 (nested git object) to flat keys", async () => {
		const fixture = loadFixture("schema-v1");
		const plugin = createPlugin(fixture);
		await plugin.loadSettings();

		expect(plugin.settings.gitRemoteUrl).toBe(
			"https://github.com/testuser/quartz.git",
		);
		expect(plugin.settings.gitBranch).toBe("v4");
		expect(plugin.settings.gitAuthType).toBe("basic");
		expect(plugin.settings.gitAuthUsername).toBe("testuser");
		expect(plugin.settings.settingsSchemaVersion).toBe(6);
		expect(
			(plugin.settings as unknown as Record<string, unknown>)["git"],
		).toBeUndefined();
	});

	it("passes schema v2 through unchanged", async () => {
		const fixture = loadFixture("schema-v2");
		const plugin = createPlugin(fixture);
		await plugin.loadSettings();

		expect(plugin.settings.gitRemoteUrl).toBe(
			"https://github.com/testuser/quartz.git",
		);
		expect(plugin.settings.gitBranch).toBe("v4");
		expect(plugin.settings.settingsSchemaVersion).toBe(6);
	});

	it("migrates empty timestamp keys to defaults", async () => {
		const plugin = createPlugin({
			createdTimestampKey: "",
			updatedTimestampKey: "",
			publishedTimestampKey: "",
		});
		await plugin.loadSettings();

		expect(plugin.settings.createdTimestampKey).toBe(
			"created, created_at, date",
		);
		expect(plugin.settings.updatedTimestampKey).toBe(
			"modified, lastmod, updated, last-modified",
		);
		expect(plugin.settings.publishedTimestampKey).toBe(
			"published, publishDate, date",
		);
	});

	it("removes legacy useThemes key", async () => {
		const plugin = createPlugin({
			useThemes: true,
			lastUsedSettingsTab: "themes",
		});
		await plugin.loadSettings();

		expect(
			(plugin.settings as unknown as Record<string, unknown>)[
				"useThemes"
			],
		).toBeUndefined();
		expect(plugin.settings.lastUsedSettingsTab).toBe("git");
	});
});

describe("timestampFormat removal in schema v6", () => {
	// Nothing has ever read it, and the v3 deletion list could not reach it:
	// that migration early-returns for any record already at schema 3+.
	it.each([2, 3, 4, 5, 6])(
		"deletes the key from a record at schema v%i",
		async (settingsSchemaVersion) => {
			const plugin = createPlugin({
				settingsSchemaVersion,
				timestampFormat: "MMM dd, yyyy h:mm a",
			});
			await plugin.loadSettings();

			expect(
				(plugin.settings as unknown as Record<string, unknown>)[
					"timestampFormat"
				],
			).toBeUndefined();
			expect(plugin.settings.settingsSchemaVersion).toBe(6);
		},
	);

	it("is absent from DEFAULT_SETTINGS so new installs never gain it", async () => {
		const plugin = createPlugin({});
		await plugin.loadSettings();

		expect(
			Object.keys(plugin.settings as unknown as Record<string, unknown>),
		).not.toContain("timestampFormat");
	});
});

describe("SecretStorageService", () => {
	it("stores and retrieves tokens", () => {
		const mockStorage = {
			getSecret: vi.fn().mockReturnValue(null),
			setSecret: vi.fn(),
			listSecrets: vi.fn().mockReturnValue([]),
		};

		const service = new SecretStorageService({
			secretStorage: mockStorage,
		} as unknown as App);

		expect(service.hasToken()).toBe(false);

		service.setToken("test-token");
		expect(mockStorage.setSecret).toHaveBeenCalledWith(
			"quartz-syncer-git-token",
			"test-token",
		);

		expect(service.hasToken()).toBe(true);
		expect(service.getToken()).toBe("test-token");

		service.clearToken();
		expect(service.hasToken()).toBe(false);
	});
});

describe("vaultPath migration", () => {
	it("preserves a persisted subfolder through migration to the current schema", async () => {
		const plugin = createPlugin({
			settingsSchemaVersion: 2,
			gitRemoteUrl: "https://github.com/user/repo.git",
			vaultPath: "notes/",
		});
		await plugin.loadSettings();

		expect(plugin.settings.vaultPath).toBe("notes/");
		expect(plugin.settings.settingsSchemaVersion).toBe(6);
	});

	it("preserves a nested persisted subfolder", async () => {
		const plugin = createPlugin({ vaultPath: "notes/nested/" });
		await plugin.loadSettings();

		expect(plugin.settings.vaultPath).toBe("notes/nested/");
	});

	it("defaults to the whole vault when never persisted", async () => {
		const plugin = createPlugin({});
		await plugin.loadSettings();

		expect(plugin.settings.vaultPath).toBe("/");
	});

	it("preserves the v1 real-world record", async () => {
		const plugin = createPlugin(loadFixture("v1-real-data"));
		await plugin.loadSettings();

		expect(plugin.settings.vaultPath).toBe("/");
	});
});

describe("Obsidian comment settings", () => {
	it.each([undefined, null, "invalid", true, false, "PRESERVE"])(
		"defaults invalid persisted mode %s to Remove",
		async (value) => {
			const plugin = createPlugin({ obsidianCommentMode: value });
			await plugin.loadSettings();
			expect(plugin.settings.obsidianCommentMode).toBe("remove");
		},
	);
	it("persists Preserve and reloads it without changing other settings", async () => {
		const plugin = createPlugin({
			obsidianCommentMode: "preserve",
			vaultPath: "Home/",
		});
		await plugin.loadSettings();
		expect(plugin.settings.obsidianCommentMode).toBe("preserve");
		expect(plugin.saveData).toHaveBeenCalledWith(
			expect.objectContaining({
				obsidianCommentMode: "preserve",
				vaultPath: "Home/",
			}),
		);
		const reloaded = createPlugin(
			plugin.settings as unknown as Record<string, unknown>,
		);
		await reloaded.loadSettings();
		expect(reloaded.settings.obsidianCommentMode).toBe("preserve");
	});
});

describe("device settings (#136)", () => {
	function createDevice(
		savedData: Record<string, unknown>,
		stored: Record<string, unknown> | null,
	) {
		const storage = new Map<string, unknown>();
		if (stored) storage.set("quartz-syncer-device-settings", stored);
		const app = {
			loadLocalStorage: vi.fn((key: string) => storage.get(key) ?? null),
			saveLocalStorage: vi.fn((key: string, value: unknown) => {
				storage.set(key, value);
			}),
		};
		const plugin = new QuartzSyncer(
			app as unknown as App,
			{ version: "9.9.9" } as PluginManifest,
		) as QuartzSyncer;
		// The Plugin mock ignores its constructor arguments.
		(plugin as unknown as { app: unknown }).app = app;
		let data = savedData;
		plugin.loadData = vi.fn(async () => data);
		plugin.saveData = vi.fn(async (value: unknown) => {
			data = JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
		});
		return {
			plugin,
			storage,
			setData: (next: Record<string, unknown>) => {
				data = next;
			},
			getData: () => data,
		};
	}

	const stored = () => ({
		publishTarget: "local",
		quartzRepoPath: "/home/me/quartz",
		enableSystemCommands: true,
		autoPublishInterval: 5,
		remoteFetchInterval: 30,
	});

	it("keeps this device's values over the ones in synced data.json", async () => {
		const { plugin } = createDevice(
			{
				publishTarget: "remote",
				quartzRepoPath: "/Users/other/quartz",
				enableSystemCommands: false,
				autoPublishInterval: 0,
				remoteFetchInterval: 60,
				gitRemoteUrl: "https://example.com/site.git",
			},
			stored(),
		);

		await plugin.loadSettings();

		expect(plugin.settings).toMatchObject({
			...stored(),
			gitRemoteUrl: "https://example.com/site.git",
		});
	});

	it("adopts data.json's values on a device's first start", async () => {
		const { plugin, storage } = createDevice(
			{ quartzRepoPath: "/home/me/quartz", publishTarget: "local" },
			null,
		);

		await plugin.loadSettings();

		expect(plugin.settings.quartzRepoPath).toBe("/home/me/quartz");
		expect(storage.get("quartz-syncer-device-settings")).toMatchObject({
			quartzRepoPath: "/home/me/quartz",
			publishTarget: "local",
		});
	});

	it("does not rewrite data.json on a start that changes nothing shared", async () => {
		const first = createDevice({}, stored());
		await first.plugin.loadSettings();
		const settled = first.getData();

		// Another device saved different values for its own device keys.
		const { plugin } = createDevice(
			{ ...settled, quartzRepoPath: "/Users/other/quartz" },
			stored(),
		);
		await plugin.loadSettings();

		expect(plugin.saveData).not.toHaveBeenCalled();
		expect(plugin.settings.quartzRepoPath).toBe("/home/me/quartz");
	});

	it("takes over shared settings from another device without writing back", async () => {
		const device = createDevice({}, stored());
		await device.plugin.loadSettings();
		const settings = device.plugin.settings;
		vi.mocked(device.plugin.saveData).mockClear();

		device.setData({
			...device.getData(),
			gitRemoteUrl: "https://example.com/new.git",
			quartzRepoPath: "",
			publishTarget: "remote",
		});
		await device.plugin.onExternalSettingsChange();

		expect(device.plugin.settings).toBe(settings);
		expect(settings.gitRemoteUrl).toBe("https://example.com/new.git");
		expect(settings.quartzRepoPath).toBe("/home/me/quartz");
		expect(settings.publishTarget).toBe("local");
		expect(device.plugin.saveData).not.toHaveBeenCalled();
	});

	it("stores device values when settings are saved", async () => {
		const { plugin, storage } = createDevice({}, stored());
		await plugin.loadSettings();

		plugin.settings.quartzRepoPath = "/home/me/other-site";
		await plugin.saveSettings();

		expect(storage.get("quartz-syncer-device-settings")).toMatchObject({
			quartzRepoPath: "/home/me/other-site",
		});
	});
});
