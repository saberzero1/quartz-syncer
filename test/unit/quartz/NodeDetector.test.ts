import { Platform, resetPlatform } from "obsidian";
import {
	DEFAULT_NODE_REQUIREMENT,
	NodeDetector,
	nodeSatisfies,
	readSiteNodeRequirement,
} from "src/quartz/NodeDetector";

const { getModule, execFile } = vi.hoisted(() => {
	const execFile = vi.fn();
	return {
		execFile,
		getModule: vi.fn(() => ({ execFile })),
	};
});

const { packageJson } = vi.hoisted(() => ({
	packageJson: { current: null as string | null },
}));

vi.mock("src/utils/external-fs", () => ({ getModule }));
vi.mock("src/quartz/LocalFileSource", () => ({
	LocalFileSource: class {
		readFile = vi.fn(async (path: string) =>
			path === "package.json" ? packageJson.current : null,
		);
	},
}));

describe("NodeDetector", () => {
	afterEach(() => {
		packageJson.current = null;
		resetPlatform();
		vi.unstubAllGlobals();
		vi.clearAllMocks();
	});

	const stubNodeVersion = (raw: string): void => {
		Platform.isDesktopApp = true;
		Platform.isWin = false;
		execFile.mockImplementation(
			(
				_file: string,
				_args: string[],
				_options: object,
				callback: (error: null, stdout: string, stderr: string) => void,
			) => {
				callback(null, raw, "");
			},
		);
	};

	it("detects Node without a shell on Linux", async () => {
		stubNodeVersion("v22.22.0\n");

		const result = await new NodeDetector().detect();

		expect(execFile).toHaveBeenCalledWith(
			"node",
			["--version"],
			{ timeout: 10000, shell: false, windowsHide: true },
			expect.any(Function),
		);
		expect(result).toEqual({ available: true, version: "22.22.0" });
	});

	it.each(["v18.20.4", "v20.11.1", "v21.7.3", "v22.12.0", "v22.21.9"])(
		"reports %s unavailable because Quartz 5.3 requires Node 22.22",
		async (raw) => {
			stubNodeVersion(`${raw}\n`);

			const result = await new NodeDetector().detect();

			expect(result).toEqual({
				available: false,
				version: raw.slice(1),
			});
		},
	);

	it.each(["v22.22.0", "v23.0.0", "v24.14.0"])(
		"reports %s available",
		async (raw) => {
			stubNodeVersion(`${raw}\n`);

			const result = await new NodeDetector().detect();

			expect(result).toEqual({
				available: true,
				version: raw.slice(1),
			});
		},
	);

	it.each([
		["22.22.0", ">=22.22", true],
		["22.21.1", ">=22.22", false],
		["22.12.0", ">=22", true],
		["24.1.0", "^22.22 || >=24", true],
		["23.5.0", "^22.22 || >=24", false],
		// unreadable range: fall back to the default floor
		["22.12.0", "lts/*", false],
		["22.22.1", "lts/*", true],
	])("nodeSatisfies(%s, %s) is %s", (version, range, expected) => {
		expect(nodeSatisfies(version, range)).toBe(expected);
	});

	it("reads engines.node from the site's package.json", async () => {
		packageJson.current = JSON.stringify({ engines: { node: ">=24" } });
		expect(await readSiteNodeRequirement("/site")).toBe(">=24");

		packageJson.current = JSON.stringify({ name: "quartz" });
		expect(await readSiteNodeRequirement("/site")).toBeNull();

		packageJson.current = "{ not json";
		expect(await readSiteNodeRequirement("/site")).toBeNull();
	});

	it("checks against the site's engines.node", async () => {
		stubNodeVersion("v22.22.0\n");
		packageJson.current = JSON.stringify({ engines: { node: ">=24" } });

		const check = await new NodeDetector().checkRequirement("/site");

		expect(check).toEqual({
			ok: false,
			version: "22.22.0",
			required: ">=24",
			message:
				"Quartz needs Node.js >=24, but Node.js 22.22.0 is installed. Upgrade Node.js (https://nodejs.org/) and try again.",
		});
	});

	it("falls back to the default floor when the site declares none", async () => {
		stubNodeVersion("v22.12.0\n");

		const check = await new NodeDetector().checkRequirement("/site");

		expect(check.ok).toBe(false);
		expect(check.required).toBe(DEFAULT_NODE_REQUIREMENT);
	});

	it("holds an upgrade to the default floor even if the site asks for less", async () => {
		stubNodeVersion("v22.12.0\n");
		packageJson.current = JSON.stringify({ engines: { node: ">=22" } });
		const detector = new NodeDetector();

		expect((await detector.checkRequirement("/site")).ok).toBe(true);
		const upgrade = await detector.checkRequirement("/site", {
			atLeastDefault: true,
		});
		expect(upgrade.ok).toBe(false);
		expect(upgrade.required).toBe(">=22.22");
	});

	it("reports a missing Node.js", async () => {
		Platform.isDesktopApp = true;
		execFile.mockImplementation(
			(
				_file: string,
				_args: string[],
				_options: object,
				callback: (error: { message: string }) => void,
			) => {
				callback({ message: "spawn node ENOENT" });
			},
		);

		const check = await new NodeDetector().checkRequirement();

		expect(check.ok).toBe(false);
		expect(check.version).toBeNull();
		expect(check.message).toContain("Node.js was not found.");
	});

	it("re-detects on every requirement check", async () => {
		stubNodeVersion("v22.12.0\n");
		const detector = new NodeDetector();
		expect((await detector.checkRequirement()).ok).toBe(false);

		stubNodeVersion("v22.22.0\n");
		expect((await detector.checkRequirement()).ok).toBe(true);
	});
});
