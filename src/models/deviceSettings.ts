import type { App } from "obsidian";
import type QuartzSyncerSettings from "src/models/settings";

/**
 * Settings that describe this device rather than the site: where the local
 * Quartz checkout is, whether this machine publishes to it or to the remote,
 * whether it may run system commands, and how often it polls and
 * auto-publishes.
 *
 * `data.json` is shared between devices when Obsidian Sync syncs plugin
 * settings, so a phone starting with an older copy, or two desktops with
 * different checkouts, overwrote each other's values: the repository path was
 * "forgotten" and the destination switched under the user (#136). These keys
 * are therefore kept per device in the vault's `localStorage`, which Obsidian
 * never syncs, and override whatever `data.json` holds.
 */
export const DEVICE_SETTING_KEYS = [
	"publishTarget",
	"quartzRepoPath",
	"enableSystemCommands",
	"autoPublishInterval",
	"remoteFetchInterval",
] as const satisfies readonly (keyof QuartzSyncerSettings)[];

export type DeviceSettingKey = (typeof DEVICE_SETTING_KEYS)[number];
export type DeviceSettings = Pick<QuartzSyncerSettings, DeviceSettingKey>;

const STORAGE_KEY = "quartz-syncer-device-settings";

type LocalStorageApp = Pick<App, "loadLocalStorage" | "saveLocalStorage">;

function hasLocalStorage(app: unknown): app is LocalStorageApp {
	const candidate = app as Partial<LocalStorageApp> | null | undefined;

	return (
		typeof candidate?.loadLocalStorage === "function" &&
		typeof candidate?.saveLocalStorage === "function"
	);
}

/**
 * Reads this device's settings.
 *
 * @param app - The Obsidian app.
 * @returns The stored values, or `null` when this device has none yet.
 */
export function loadDeviceSettings(
	app: unknown,
): Partial<DeviceSettings> | null {
	if (!hasLocalStorage(app)) return null;

	let stored: unknown;

	try {
		stored = app.loadLocalStorage(STORAGE_KEY);
	} catch {
		return null;
	}

	if (!stored || typeof stored !== "object") return null;

	const record = stored as Record<string, unknown>;
	const values: Partial<DeviceSettings> = {};

	if (record.publishTarget === "local" || record.publishTarget === "remote") {
		values.publishTarget = record.publishTarget;
	}

	if (typeof record.quartzRepoPath === "string") {
		values.quartzRepoPath = record.quartzRepoPath;
	}

	if (typeof record.enableSystemCommands === "boolean") {
		values.enableSystemCommands = record.enableSystemCommands;
	}

	for (const key of ["autoPublishInterval", "remoteFetchInterval"] as const) {
		const value = record[key];

		if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
			values[key] = value;
		}
	}

	return values;
}

/**
 * Stores this device's settings.
 *
 * @param app - The Obsidian app.
 * @param settings - The current settings; only the device keys are stored.
 */
export function saveDeviceSettings(
	app: unknown,
	settings: QuartzSyncerSettings,
): void {
	if (!hasLocalStorage(app)) return;

	const values = Object.fromEntries(
		DEVICE_SETTING_KEYS.map((key) => [key, settings[key]]),
	);

	try {
		app.saveLocalStorage(STORAGE_KEY, values);
	} catch (error) {
		console.warn("Quartz Syncer: could not store device settings:", error);
	}
}

/**
 * Whether two settings records differ in anything other than device keys.
 * Used to decide whether loading needs to write `data.json` back at all.
 *
 * @param a - One record.
 * @param b - The other.
 * @returns True when a shared setting differs.
 */
export function sharedSettingsDiffer(
	a: Record<string, unknown>,
	b: Record<string, unknown>,
): boolean {
	const device = new Set<string>(DEVICE_SETTING_KEYS);
	const keys = new Set([...Object.keys(a), ...Object.keys(b)]);

	for (const key of keys) {
		if (device.has(key)) continue;
		if (JSON.stringify(a[key]) !== JSON.stringify(b[key])) return true;
	}

	return false;
}
