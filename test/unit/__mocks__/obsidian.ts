if (!String.prototype.contains) {
	String.prototype.contains = String.prototype.includes;
}

declare const Buffer: {
	from: (buffer: ArrayBuffer) => {
		toString: (encoding: "base64") => string;
	};
};

export const getLinkpath = (link: string): string => {
	return link.replace(/#.*$/, "");
};

export function stringifyYaml(obj: Record<string, unknown>): string {
	const yaml = require("yaml");
	return yaml.stringify(obj);
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
	return Buffer.from(buffer).toString("base64");
}

export function base64ToArrayBuffer(base64: string): ArrayBuffer {
	const binary = atob(base64);
	const bytes = new Uint8Array(binary.length);
	for (let index = 0; index < binary.length; index += 1) {
		bytes[index] = binary.charCodeAt(index);
	}
	return bytes.buffer;
}

export function htmlToMarkdown(_html: string): string {
	return _html;
}

export function normalizePath(path: string): string {
	const normalized = path
		.replace(/([\\/])+/g, "/")
		.replace(/(^\/+|\/+$)/g, "")
		.replace(/\u00A0|\u202F/g, " ")
		.normalize("NFC");

	return normalized === "" ? "/" : normalized;
}

export function parseYaml(yamlString: string): Record<string, unknown> {
	const yaml = require("yaml");
	return yaml.parse(yamlString) as Record<string, unknown>;
}

export const notices: string[] = [];

export function resetNotices(): void {
	notices.length = 0;
}

export class Notice {
	constructor(message: string, _timeout?: number) {
		notices.push(message);
	}
	hide(): void {}
}

export type EventRef = {
	event: string;
	callback: (...args: unknown[]) => void;
};

type DebouncedFunction<T extends (...args: unknown[]) => void> = (
	...args: Parameters<T>
) => void;

export function debounce<T extends (...args: unknown[]) => void>(
	callback: T,
	wait: number,
	immediate?: boolean,
): DebouncedFunction<T> {
	let timeoutId: ReturnType<typeof setTimeout> | null = null;

	return (...args: Parameters<T>): void => {
		const shouldCallNow = Boolean(immediate) && timeoutId === null;

		if (timeoutId) {
			clearTimeout(timeoutId);
		}

		timeoutId = setTimeout(() => {
			timeoutId = null;
			if (!immediate) {
				callback(...args);
			}
		}, wait);

		if (shouldCallNow) {
			callback(...args);
		}
	};
}

class MockElement {
	parentElement: MockElement | null = null;
	style: Record<string, string> = {};
	attributes: Record<string, string> = {};
	addClass = vi.fn();
	createDiv = vi.fn(() => new MockElement());
	createEl = vi.fn(() => new MockElement());
	createSpan = vi.fn(() => new MockElement());
	empty = vi.fn();
	setText = vi.fn();
	addEventListener = vi.fn();
	setAttr = vi.fn((key: string, value: string) => {
		this.attributes[key] = value;
	});
	setAttrs = vi.fn((attrs: Record<string, string>) => {
		Object.assign(this.attributes, attrs);
	});
	getAttribute = vi.fn((key: string) => this.attributes[key] ?? null);
	removeAttribute = vi.fn((key: string) => {
		delete this.attributes[key];
	});
}

type SearchComponentRecord = {
	inputEl: MockElement;
	placeholder?: string;
	value?: string;
	handler?: (value: string) => unknown;
};

/**
 * Search controls rendered since the last reset, so tests can drive the
 * `onChange` handler a settings page registered.
 */
export const searchComponents: SearchComponentRecord[] = [];

export function resetSearchComponents(): void {
	searchComponents.length = 0;
}

type DropdownComponentRecord = {
	selectEl: MockElement;
	options?: Record<string, string>;
	value?: string;
	handler?: (value: string) => unknown;
};

export const dropdownComponents: DropdownComponentRecord[] = [];

export function resetDropdownComponents(): void {
	dropdownComponents.length = 0;
}

type TextComponentRecord = {
	inputEl: MockElement;
	placeholder?: string;
	value?: string;
	handler?: (value: string) => unknown;
};

export const textComponents: TextComponentRecord[] = [];

export function resetTextComponents(): void {
	textComponents.length = 0;
}

type ButtonComponentRecord = {
	buttonEl: MockElement;
	text?: string;
	disabled?: boolean;
	handler?: () => unknown;
};

export const buttonComponents: ButtonComponentRecord[] = [];

export function resetButtonComponents(): void {
	buttonComponents.length = 0;
}

export class Setting {
	controlEl = new MockElement();
	constructor(_containerEl?: MockElement) {}
	setName = vi.fn().mockReturnThis();
	setDesc = vi.fn().mockReturnThis();
	setHeading = vi.fn().mockReturnThis();
	addText = vi.fn((callback: (text: unknown) => void) => {
		const record: TextComponentRecord = { inputEl: new MockElement() };
		const api = {
			inputEl: record.inputEl,
			setPlaceholder: vi.fn((value: string) => {
				record.placeholder = value;
				return api;
			}),
			setValue: vi.fn((value: string) => {
				record.value = value;
				return api;
			}),
			onChange: vi.fn((handler: (value: string) => unknown) => {
				record.handler = handler;
				return api;
			}),
		};
		textComponents.push(record);
		callback(api);
		return this;
	});
	addSearch = vi.fn((callback: (search: unknown) => void) => {
		const record: SearchComponentRecord = { inputEl: new MockElement() };

		const api = {
			inputEl: record.inputEl,
			setPlaceholder: vi.fn((value: string) => {
				record.placeholder = value;
				return api;
			}),
			setValue: vi.fn((value: string) => {
				record.value = value;
				return api;
			}),
			onChange: vi.fn((handler: (value: string) => unknown) => {
				record.handler = handler;
				return api;
			}),
		};

		searchComponents.push(record);
		callback(api);

		return this;
	});
	addDropdown = vi.fn((callback: (dropdown: unknown) => void) => {
		const record: DropdownComponentRecord = {
			selectEl: new MockElement(),
		};
		const api = {
			selectEl: record.selectEl,
			addOption: vi.fn(() => api),
			addOptions: vi.fn((options: Record<string, string>) => {
				record.options = options;
				return api;
			}),
			setValue: vi.fn((value: string) => {
				record.value = value;
				return api;
			}),
			onChange: vi.fn((handler: (value: string) => unknown) => {
				record.handler = handler;
				return api;
			}),
		};
		dropdownComponents.push(record);
		callback(api);
		return this;
	});
	addToggle = vi.fn((callback: (toggle: unknown) => void) => {
		callback({
			setValue: vi.fn().mockReturnThis(),
			onChange: vi.fn().mockReturnThis(),
		});
		return this;
	});
	addButton = vi.fn((callback: (button: unknown) => void) => {
		const record: ButtonComponentRecord = { buttonEl: new MockElement() };
		const api = {
			buttonEl: record.buttonEl,
			setButtonText: vi.fn((value: string) => {
				record.text = value;
				return api;
			}),
			setCta: vi.fn(() => api),
			setWarning: vi.fn(() => api),
			setDisabled: vi.fn((value: boolean) => {
				record.disabled = value;
				return api;
			}),
			onClick: vi.fn((handler: () => unknown) => {
				record.handler = handler;
				return api;
			}),
		};
		buttonComponents.push(record);
		callback(api);
		return this;
	});
}

export class AbstractInputSuggest<T> {
	app: App;
	limit = 100;

	constructor(app: App, _inputEl: HTMLInputElement | HTMLDivElement) {
		this.app = app;
	}

	setValue = vi.fn();
	getValue = vi.fn().mockReturnValue("");
	onSelect = vi.fn().mockReturnThis();
	open = vi.fn();
	close = vi.fn();
	renderSuggestion(_value: T, _el: HTMLElement): void {}
	selectSuggestion(_value: T): void {}
}

export class Modal {
	app: App;
	modalEl = new MockElement();
	contentEl = new MockElement();
	titleEl = new MockElement();
	scope = { register: vi.fn() };
	constructor(app: App) {
		this.app = app;
	}
	open = vi.fn();
	close = vi.fn();
}

const PLATFORM_DEFAULTS = {
	isDesktopApp: true,
	isMobileApp: false,
	isMobile: false,
	isWin: false,
};

export const Platform = { ...PLATFORM_DEFAULTS };

/**
 * Switch the emulated platform for a test.
 *
 * Production reads both flags, so leaving isMobileApp undefined silently
 * routes every mobile branch down the desktop path. Tests that exercise
 * mobile behaviour must set both.
 */
export function setPlatform(next: Partial<typeof PLATFORM_DEFAULTS>): void {
	Object.assign(Platform, next);
}

export function resetPlatform(): void {
	Object.assign(Platform, PLATFORM_DEFAULTS);
}

export const setIcon = vi.fn();

export class Plugin {
	app = new App();
	manifest = { version: "0.0.0", id: "test" };
	loadData = vi.fn().mockResolvedValue({});
	saveData = vi.fn().mockResolvedValue(undefined);
	addSettingTab = vi.fn();
	addCommand = vi.fn();
	addRibbonIcon = vi.fn();
	registerEvent = vi.fn();
	registerObsidianProtocolHandler = vi.fn();
	addStatusBarItem = vi.fn(() => ({
		setText: vi.fn(),
	}));
}

export class PluginSettingTab {
	app: App;
	plugin: Plugin;
	constructor(app: App, plugin: Plugin) {
		this.app = app;
		this.plugin = plugin;
	}
	getSettingDefinitions() {
		return [];
	}
	// Mirrors the real base: reads from, and persists to, plugin.settings.
	getControlValue(key: string): unknown {
		const settings = (this.plugin as unknown as { settings?: unknown })
			.settings;
		return (settings as Record<string, unknown> | undefined)?.[key];
	}
	async setControlValue(key: string, value: unknown): Promise<void> {
		const settings = (this.plugin as unknown as { settings?: unknown })
			.settings;
		if (settings) (settings as Record<string, unknown>)[key] = value;
	}
}

export class SettingPage {
	containerEl = new MockElement();
	title = "";
	display = vi.fn();
}

export class TFile {
	path = "";
	name = "";
	extension = "md";
	stat = { mtime: 0, ctime: 0, size: 0 };
	basename = "";
	vault = {};
	parent = null;
}

export class Vault {
	cachedRead = vi.fn().mockResolvedValue("");
	read = vi.fn().mockResolvedValue("");
	readBinary = vi.fn().mockResolvedValue(new ArrayBuffer(0));
	getFileByPath = vi.fn().mockReturnValue(null);
	getMarkdownFiles = vi.fn().mockReturnValue([]);
	getAllFolders = vi.fn().mockReturnValue([]);
	getName = vi.fn().mockReturnValue("test-vault");
	private listeners = new Map<string, Set<EventRef["callback"]>>();

	on = vi.fn((event: string, callback: EventRef["callback"]): EventRef => {
		const set = this.listeners.get(event) ?? new Set();
		set.add(callback);
		this.listeners.set(event, set);
		return { event, callback };
	});

	offref = vi.fn((ref: EventRef): void => {
		const set = this.listeners.get(ref.event);
		if (set) {
			set.delete(ref.callback);
		}
	});

	trigger(event: string, ...args: unknown[]): void {
		const set = this.listeners.get(event);
		if (!set) return;
		for (const callback of set) {
			callback(...args);
		}
	}
}

export class MetadataCache {
	getCache = vi.fn().mockReturnValue({});
	getFirstLinkpathDest = vi.fn().mockReturnValue(null);
	fileToLinktext = vi.fn().mockReturnValue("");
}

export class Workspace {
	onLayoutReady = vi.fn((callback: () => void) => {
		callback();
	});
	getActiveFile = vi.fn().mockReturnValue(null);
	private listeners = new Map<string, Set<EventRef["callback"]>>();

	on = vi.fn((event: string, callback: EventRef["callback"]): EventRef => {
		const set = this.listeners.get(event) ?? new Set();
		set.add(callback);
		this.listeners.set(event, set);
		return { event, callback };
	});

	off = vi.fn();

	offref = vi.fn((ref: EventRef): void => {
		const set = this.listeners.get(ref.event);
		if (set) {
			set.delete(ref.callback);
		}
	});

	trigger(event: string, ...args: unknown[]): void {
		const set = this.listeners.get(event);
		if (!set) return;
		for (const callback of set) {
			callback(...args);
		}
	}
}

export class App {
	vault = new Vault();
	metadataCache = new MetadataCache();
	workspace = new Workspace();
	secretStorage = {
		getSecret: vi.fn().mockReturnValue(null),
		setSecret: vi.fn(),
		listSecrets: vi.fn().mockReturnValue([]),
	};
}

export const requestUrl = vi.fn();

export class SecretStorage {
	getSecret = vi.fn().mockReturnValue(null);
	setSecret = vi.fn();
	listSecrets = vi.fn().mockReturnValue([]);
}
