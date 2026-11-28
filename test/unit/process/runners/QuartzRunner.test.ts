import { Platform, resetPlatform } from "obsidian";
import { QuartzRunner } from "src/process/runners/QuartzRunner";
import { ProcessRunner } from "src/process/ProcessRunner";
import type { ProcessResult } from "src/process/types";

const { getModule, setChildProcess } = vi.hoisted(() => {
	let childProcess: { execFile: ReturnType<typeof vi.fn> } | null = null;
	return {
		getModule: vi.fn(() => {
			if (!childProcess) {
				throw new Error("Missing child_process");
			}
			return childProcess;
		}),
		setChildProcess: (nextChildProcess: {
			execFile: ReturnType<typeof vi.fn>;
		}) => {
			childProcess = nextChildProcess;
		},
	};
});

vi.mock("src/utils/external-fs", () => ({
	getModule,
}));

const successResult: ProcessResult = {
	stdout: "",
	stderr: "",
	exitCode: 0,
	killed: false,
};

describe("QuartzRunner", () => {
	beforeEach(() => {
		Platform.isDesktopApp = true;
	});

	afterEach(() => {
		resetPlatform();
		vi.unstubAllGlobals();
	});

	it("upgrade calls npx quartz upgrade, not update, without a timeout", async () => {
		const run = vi.fn().mockResolvedValue(successResult);
		const runner = new QuartzRunner(
			{ run } as unknown as ProcessRunner,
			"/repo",
		);
		await runner.upgrade();

		expect(run).toHaveBeenCalledWith({
			binary: "npx",
			args: ["quartz", "upgrade"],
			cwd: "/repo",
			exclusive: "Quartz upgrade",
			timeout: -1,
		});
	});

	it.each(["upgrade", "build", "restore"] as const)(
		"%s reaches execFile with no timeout (0), not the 30 s default",
		async (method) => {
			Platform.isWin = false;
			const execFile = vi.fn(
				(
					_file: string,
					_args: string[],
					_options: unknown,
					callback: (
						error: null,
						stdout: string,
						stderr: string,
					) => void,
				) => {
					callback(null, "", "");
					return { kill: vi.fn() };
				},
			);
			setChildProcess({ execFile });
			ProcessRunner.resetChildProcessCache();
			const runner = new QuartzRunner(new ProcessRunner(), "/repo");

			await runner[method]();

			expect(execFile).toHaveBeenCalledWith(
				"npx",
				["quartz", method],
				expect.objectContaining({ timeout: 0 }),
				expect.any(Function),
			);
		},
	);

	it("pluginAdd calls correct args", async () => {
		const run = vi.fn().mockResolvedValue(successResult);
		const runner = new QuartzRunner(
			{ run } as unknown as ProcessRunner,
			"/repo",
		);
		await runner.pluginAdd("github:org/plugin");

		expect(run).toHaveBeenCalledWith({
			binary: "npx",
			args: ["quartz", "plugin", "add", "github:org/plugin"],
			cwd: "/repo",
		});
	});

	it("serve calls npx quartz build --serve --port", () => {
		Platform.isWin = false;
		const execFile = vi.fn(() => ({
			kill: vi.fn(),
			stdout: { on: vi.fn() },
			stderr: { on: vi.fn() },
		}));
		setChildProcess({ execFile });
		const runner = new QuartzRunner(
			{ run: vi.fn() } as unknown as ProcessRunner,
			"/repo",
		);
		runner.serve(8080);

		expect(execFile).toHaveBeenCalledWith(
			"npx",
			["quartz", "build", "--serve", "--port", "8080"],
			{
				cwd: "/repo",
				timeout: undefined,
				shell: false,
				windowsHide: true,
			},
			expect.any(Function),
		);
	});

	it("serve retains a shell for npx on Windows", () => {
		Platform.isWin = true;
		const execFile = vi.fn(() => ({
			kill: vi.fn(),
			stdout: { on: vi.fn() },
			stderr: { on: vi.fn() },
		}));
		setChildProcess({ execFile });
		const runner = new QuartzRunner(new ProcessRunner(), "/repo");

		runner.serve(8080);

		expect(execFile).toHaveBeenCalledWith(
			"npx",
			["quartz", "build", "--serve", "--port", "8080"],
			{
				cwd: "/repo",
				timeout: undefined,
				shell: true,
				windowsHide: true,
			},
			expect.any(Function),
		);
	});

	it("resolves a repo path configured after construction", async () => {
		Platform.isWin = false;
		let repoPath: string | undefined;
		const run = vi.fn().mockResolvedValue(successResult);
		const runner = new QuartzRunner(
			{ run } as unknown as ProcessRunner,
			() => repoPath,
		);

		const before = await runner.build();
		expect(before.ok).toBe(false);
		expect(before.error).toBe("Quartz repo path not set");

		repoPath = "/configured/later";
		const after = await runner.build();

		expect(after.ok).toBe(true);
		expect(run).toHaveBeenCalledWith(
			expect.objectContaining({ cwd: "/configured/later" }),
		);
	});

	it.each(["upgrade", "restore"] as const)(
		"%s stops the preview server first",
		async (method) => {
			Platform.isWin = false;
			const serveHandle = {
				kill: vi.fn(),
				stdout: { on: vi.fn() },
				stderr: { on: vi.fn() },
			};
			setChildProcess({ execFile: vi.fn(() => serveHandle) });
			const run = vi.fn().mockResolvedValue(successResult);
			const runner = new QuartzRunner(
				{ run } as unknown as ProcessRunner,
				"/repo",
			);
			runner.serve(8080);
			expect(runner.isServing).toBe(true);

			await runner[method]();

			expect(serveHandle.kill).toHaveBeenCalledWith("SIGTERM");
			expect(runner.isServing).toBe(false);
		},
	);

	it("refuses upgrade, restore and preview while an upgrade runs", async () => {
		const run = vi.fn();
		const runner = new QuartzRunner(
			{ run, busyWith: "Quartz upgrade" } as unknown as ProcessRunner,
			"/repo",
		);
		const busy =
			"Quartz upgrade is running. Try again when it has finished.";

		expect(await runner.upgrade()).toEqual({ ok: false, error: busy });
		expect(await runner.restore()).toEqual({ ok: false, error: busy });
		expect(runner.serve(8080)).toEqual({
			ok: false,
			error: busy,
			process: null,
		});
		expect(run).not.toHaveBeenCalled();
	});

	it("sync passes through flags and message", async () => {
		const run = vi.fn().mockResolvedValue(successResult);
		const runner = new QuartzRunner(
			{ run } as unknown as ProcessRunner,
			"/repo",
		);
		await runner.sync({
			commit: false,
			push: false,
			pull: false,
			message: "Sync notes",
		});

		expect(run).toHaveBeenCalledWith({
			binary: "npx",
			args: [
				"quartz",
				"sync",
				"--no-commit",
				"--no-push",
				"--no-pull",
				"--message",
				"Sync notes",
			],
			cwd: "/repo",
		});
	});

	it("restore runs npx quartz restore", async () => {
		const run = vi.fn().mockResolvedValue(successResult);
		const runner = new QuartzRunner(
			{ run } as unknown as ProcessRunner,
			"/repo",
		);
		await runner.restore();

		expect(run).toHaveBeenCalledWith({
			binary: "npx",
			args: ["quartz", "restore"],
			cwd: "/repo",
			exclusive: "Quartz restore",
			timeout: -1,
		});
	});

	it("pluginInstall without --latest keeps the 2 minute timeout", async () => {
		const run = vi.fn().mockResolvedValue(successResult);
		const runner = new QuartzRunner(
			{ run } as unknown as ProcessRunner,
			"/repo",
		);
		await runner.pluginInstall();

		expect(run).toHaveBeenCalledWith({
			binary: "npx",
			args: ["quartz", "plugin", "install"],
			cwd: "/repo",
			timeout: 120000,
		});
	});

	it("pluginInstall --latest runs without a timeout", async () => {
		const run = vi.fn().mockResolvedValue(successResult);
		const runner = new QuartzRunner(
			{ run } as unknown as ProcessRunner,
			"/repo",
		);
		await runner.pluginInstall({
			fromConfig: true,
			latest: true,
			clean: true,
			dryRun: true,
		});

		expect(run).toHaveBeenCalledWith({
			binary: "npx",
			args: [
				"quartz",
				"plugin",
				"install",
				"--from-config",
				"--latest",
				"--clean",
				"--dry-run",
			],
			cwd: "/repo",
			timeout: -1,
		});
	});

	it("pluginRemove calls correct args", async () => {
		const run = vi.fn().mockResolvedValue(successResult);
		const runner = new QuartzRunner(
			{ run } as unknown as ProcessRunner,
			"/repo",
		);
		await runner.pluginRemove("graph");

		expect(run).toHaveBeenCalledWith({
			binary: "npx",
			args: ["quartz", "plugin", "remove", "graph"],
			cwd: "/repo",
		});
	});

	it("pluginEnable calls correct args with multiple names", async () => {
		const run = vi.fn().mockResolvedValue(successResult);
		const runner = new QuartzRunner(
			{ run } as unknown as ProcessRunner,
			"/repo",
		);
		await runner.pluginEnable(["graph", "explorer"]);

		expect(run).toHaveBeenCalledWith({
			binary: "npx",
			args: ["quartz", "plugin", "enable", "graph", "explorer"],
			cwd: "/repo",
		});
	});

	it("pluginDisable calls correct args with multiple names", async () => {
		const run = vi.fn().mockResolvedValue(successResult);
		const runner = new QuartzRunner(
			{ run } as unknown as ProcessRunner,
			"/repo",
		);
		await runner.pluginDisable(["graph", "explorer"]);

		expect(run).toHaveBeenCalledWith({
			binary: "npx",
			args: ["quartz", "plugin", "disable", "graph", "explorer"],
			cwd: "/repo",
		});
	});

	it("pluginConfig calls correct args with --set", async () => {
		const run = vi.fn().mockResolvedValue(successResult);
		const runner = new QuartzRunner(
			{ run } as unknown as ProcessRunner,
			"/repo",
		);
		await runner.pluginConfig("graph", { set: "a=b" });

		expect(run).toHaveBeenCalledWith({
			binary: "npx",
			args: ["quartz", "plugin", "config", "graph", "--set", "a=b"],
			cwd: "/repo",
		});
	});

	it("pluginPrune calls correct args with --dry-run", async () => {
		const run = vi.fn().mockResolvedValue(successResult);
		const runner = new QuartzRunner(
			{ run } as unknown as ProcessRunner,
			"/repo",
		);
		await runner.pluginPrune({ dryRun: true });

		expect(run).toHaveBeenCalledWith({
			binary: "npx",
			args: ["quartz", "plugin", "prune", "--dry-run"],
			cwd: "/repo",
		});
	});

	it("build calls correct args", async () => {
		const run = vi.fn().mockResolvedValue(successResult);
		const runner = new QuartzRunner(
			{ run } as unknown as ProcessRunner,
			"/repo",
		);
		await runner.build();

		expect(run).toHaveBeenCalledWith({
			binary: "npx",
			args: ["quartz", "build"],
			cwd: "/repo",
			timeout: -1,
		});
	});

	it("returns error when desktop-only method called on mobile", async () => {
		Platform.isDesktopApp = false;
		const runner = new QuartzRunner(
			{ run: vi.fn() } as unknown as ProcessRunner,
			"/repo",
		);

		const result = await runner.build();

		expect(result).toEqual({ ok: false, error: "Desktop only" });
	});

	it("returns error when cwd is not set", async () => {
		const runner = new QuartzRunner(new ProcessRunner());

		const result = await runner.pluginRemove("graph");

		expect(result).toEqual({
			ok: false,
			error: "Quartz repo path not set",
		});
	});
});
