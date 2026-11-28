import { Notice, Platform } from "obsidian";
import type QuartzSyncer from "src/main";
import { qsDom } from "src/operability/DomContract";
import type { IOperabilityEventSink } from "src/operability/types";
import type { BinaryInfo } from "src/process/types";
import { LocalFileSource } from "src/quartz/LocalFileSource";
import { NodeDetector } from "src/quartz/NodeDetector";
import { QuartzUpgradeService } from "src/quartz/QuartzUpgradeService";
import {
	CONTENT_CACHE_PATH,
	CONTENT_FOLDER,
	describeUpgradeOutcome,
	inspectQuartzSite,
	runCheckedUpgrade,
} from "src/quartz/QuartzUpgradeCheck";
import { V4_MANAGEMENT_UNSUPPORTED } from "src/quartz/QuartzCompatibility";
import { QuartzVersionDetector } from "src/quartz/QuartzVersionDetector";
import { launchQuartzPreview } from "src/views/QuartzPreview/QuartzPreviewModal";
import {
	TerminalOutputModal,
	type TerminalOutputExecutor,
	type TerminalOutputModalOptions,
} from "src/views/TerminalOutput/TerminalOutputModal";
import {
	expandTilde,
	externalFileExistsSync,
	externalIsDirectorySync,
	getModule,
	joinPath,
} from "src/utils/external-fs";

type OverviewTabOptions = {
	onNavigateToSetup?: () => void;
	onNavigateToPlugins?: () => void;
	/** Re-renders the tab, e.g. after an upgrade changed the site. */
	onRefresh?: () => void;
};

type RepoValidation = {
	ok: boolean;
	message: string;
};

const VERSION_CACHE_TTL_MS = 60_000;
const BINARY_CACHE_TTL_MS = 120_000;

export function renderOverviewTab(
	container: HTMLElement,
	plugin: QuartzSyncer,
	eventSink?: IOperabilityEventSink,
	options?: OverviewTabOptions,
): void {
	const repoPath = plugin.settings.quartzRepoPath.trim();
	const repoValidation = validateRepoPath(repoPath);
	const resolvedRepoPath = repoPath ? expandTilde(repoPath) : "";
	const actionsDisabled = !repoValidation.ok;
	const processRunnerDisabled = plugin.processRunner?.isDisabled ?? false;
	let isOperating = false;

	const statusSection = container.createDiv({ cls: "qs-hub-status" });
	statusSection.setAttrs(qsDom("hub-status"));

	const repoRow = createStatusRow(statusSection, "Repository");
	const versionRow = createStatusRow(statusSection, "Quartz version");
	const binaryRow = createStatusRow(statusSection, "Binaries");
	const nodeRow = createStatusRow(statusSection, "Node.js");
	const serveRow = createStatusRow(statusSection, "Preview server");
	serveRow.row.setAttrs(qsDom("hub-serve-status"));

	queueMicrotask(() => {
		if (!container.isConnected) return;
		repoRow.valueEl.empty();
		repoRow.valueEl.addClass("qs-hub-status-value-split");
		const repoText = repoRow.valueEl.createDiv({
			cls: "qs-hub-status-value-text",
		});
		repoText.createSpan({
			cls: "qs-hub-repo-path",
			text: repoPath ? repoPath : "Not set",
		});
		if (!repoValidation.ok) {
			repoText.createSpan({
				cls: "qs-hub-repo-warning",
				text: repoValidation.message,
			});
		}
		if (options?.onNavigateToSetup) {
			const changeButton = repoRow.valueEl.createEl("button", {
				cls: "qs-hub-status-action",
				text: "Change",
			});
			changeButton.addEventListener("click", () => {
				options.onNavigateToSetup?.();
			});
		}
	});

	void (async () => {
		if (!container.isConnected) return;
		versionRow.valueEl.setText("Detecting...");
		if (!repoValidation.ok) {
			versionRow.valueEl.setText("Not detected");
			return;
		}

		const versionCache = plugin.hubDetectionCache.quartzVersion;

		if (
			versionCache &&
			Date.now() - versionCache.time < VERSION_CACHE_TTL_MS
		) {
			if (!container.isConnected) return;
			versionRow.valueEl.setText(versionCache.data ?? "Not detected");
			return;
		}

		try {
			const repo = new LocalFileSource(resolvedRepoPath);
			const version =
				await QuartzVersionDetector.getQuartzPackageVersion(repo);
			if (!container.isConnected) return;
			plugin.hubDetectionCache.quartzVersion = {
				data: version,
				time: Date.now(),
			};
			plugin.hubDetectionCache.persist();
			versionRow.valueEl.setText(version ?? "Not detected");
		} catch (error) {
			if (!container.isConnected) return;
			const message =
				error instanceof Error ? error.message : String(error);
			versionRow.valueEl.setText(`Detection failed: ${message}`);
		}
	})();

	void (async () => {
		if (!container.isConnected) return;
		if (!repoValidation.ok) return;

		const upgradeCache = plugin.hubDetectionCache.upgradeStatus;
		if (
			upgradeCache &&
			Date.now() - upgradeCache.time < VERSION_CACHE_TTL_MS
		) {
			if (!container.isConnected) return;
			if (
				upgradeCache.data?.hasUpgrade &&
				upgradeCache.data.upstreamVersion
			) {
				versionRow.valueEl.createSpan({
					text: ` (${upgradeCache.data.upstreamVersion} available)`,
					cls: "qs-hub-upgrade-available",
				});
			}
			return;
		}

		try {
			const repo = new LocalFileSource(resolvedRepoPath);
			const service = new QuartzUpgradeService(
				repo,
				plugin.quartzCompatibility,
				{
					enableSystemCommands: plugin.settings.enableSystemCommands,
					quartzRepoPath: resolvedRepoPath,
					quartzRunner: plugin.quartzRunner ?? null,
				},
			);
			const status = await service.checkForUpgrade();
			if (!container.isConnected) return;

			plugin.hubDetectionCache.upgradeStatus = {
				data: status,
				time: Date.now(),
			};
			plugin.hubDetectionCache.persist();

			if (status.hasUpgrade && status.upstreamVersion) {
				versionRow.valueEl.createSpan({
					text: ` (${status.upstreamVersion} available)`,
					cls: "qs-hub-upgrade-available",
				});
			}
		} catch {
			// Upgrade check is best-effort — don't block the UI
		}
	})();

	void (async () => {
		if (!container.isConnected) return;
		binaryRow.valueEl.setText("Detecting...");
		if (!plugin.binaryDetector) {
			binaryRow.valueEl.setText("Binary detection is unavailable.");
			return;
		}

		const binaryCache = plugin.hubDetectionCache.binaryInfo;

		if (
			binaryCache &&
			Date.now() - binaryCache.time < BINARY_CACHE_TTL_MS
		) {
			if (!container.isConnected) return;
			renderBinaryChips(binaryRow.valueEl, binaryCache.data);
			return;
		}

		try {
			const info = await plugin.binaryDetector.detectAll();
			if (!container.isConnected) return;
			plugin.hubDetectionCache.binaryInfo = {
				data: info,
				time: Date.now(),
			};
			plugin.hubDetectionCache.persist();
			renderBinaryChips(binaryRow.valueEl, info);
		} catch (error) {
			if (!container.isConnected) return;
			const message =
				error instanceof Error ? error.message : String(error);
			binaryRow.valueEl.setText(`Detection failed: ${message}`);
		}
	})();

	void (async () => {
		if (!container.isConnected) return;
		if (!Platform.isDesktopApp) {
			nodeRow.row.remove();
			return;
		}
		const check = await new NodeDetector().checkRequirement(
			repoValidation.ok ? resolvedRepoPath : null,
		);
		if (!container.isConnected) return;
		nodeRow.valueEl.setText(
			check.ok
				? `${check.version} (site needs ${check.required})`
				: (check.message ?? "Not detected"),
		);
		nodeRow.valueEl.toggleClass("qs-hub-repo-warning", !check.ok);
	})();

	queueMicrotask(() => {
		if (!container.isConnected) return;
		serveRow.valueEl.setText("Detecting...");
		if (plugin.quartzRunner?.isServing) {
			serveRow.valueEl.setText("Server running on port 8080 ");
			const stopButton = serveRow.valueEl.createEl("button", {
				text: "Stop",
			});
			stopButton.setAttrs(qsDom("hub-action", { value: "stop" }));
			stopButton.addEventListener("click", () => {
				plugin.quartzRunner?.stopServe();
				serveRow.row.remove();
			});
		} else {
			serveRow.row.remove();
		}
	});

	const actionsSection = container.createDiv({ cls: "qs-hub-actions" });

	if (!plugin.settings.enableSystemCommands) {
		actionsSection.createDiv({
			cls: "qs-hub-callout",
			text: "Enable system commands in settings to run local Quartz actions.",
		});
		return;
	}

	if (processRunnerDisabled) {
		actionsSection.createDiv({
			cls: "qs-hub-callout",
			text: "System commands are temporarily disabled after repeated errors.",
		});
	}

	const actionButtons: HTMLButtonElement[] = [];
	const updateActionState = () => {
		const shouldDisable =
			isOperating || actionsDisabled || processRunnerDisabled;
		for (const button of actionButtons) {
			button.disabled = shouldDisable;
		}
	};

	const setOperating = (value: boolean) => {
		isOperating = value;
		updateActionState();
	};

	const registerAction = (
		label: string,
		value: string,
		onClick: () => void,
		options?: { primary?: boolean },
	): HTMLButtonElement => {
		const button = actionsSection.createEl("button", {
			cls: options?.primary ? "mod-cta" : "",
			text: label,
		});
		button.setAttrs(qsDom("hub-action", { value }));
		button.addEventListener("click", () => {
			if (button.disabled) return;
			onClick();
		});
		actionButtons.push(button);
		return button;
	};

	const requireRepoPath = (): string | null => {
		if (!repoPath) {
			new Notice("Set a local Quartz repo path first.");
			return null;
		}
		if (!repoValidation.ok) {
			new Notice(repoValidation.message);
			return null;
		}
		return resolvedRepoPath;
	};

	/** Throws the reason Node.js can't run this site's Quartz, if any. */
	const assertNodeSupported = async (
		options?: Parameters<NodeDetector["checkRequirement"]>[1],
	): Promise<void> => {
		const check = await new NodeDetector().checkRequirement(
			resolvedRepoPath,
			options,
		);
		if (!check.ok) {
			throw new Error(check.message ?? "Node.js is not available.");
		}
	};

	const runTerminalAction = (
		title: string,
		executor: TerminalOutputExecutor,
		modalOptions?: TerminalOutputModalOptions,
	) => {
		if (!requireRepoPath()) return;
		setOperating(true);
		new TerminalOutputModal(
			plugin.app,
			title,
			async (options) => {
				try {
					await executor(options);
				} finally {
					setOperating(false);
				}
			},
			eventSink,
			modalOptions,
		).open();
	};

	const refreshOverview = () => {
		if (container.isConnected) options?.onRefresh?.();
	};

	const runRestore = () => {
		if (!plugin.quartzRunner) {
			new Notice("Quartz runner is unavailable.");
			return;
		}
		runTerminalAction(
			"Restore content",
			async ({ onStdout, onStderr }) => {
				try {
					const result = await plugin.quartzRunner?.restore({
						cwd: resolvedRepoPath,
						onStdout,
						onStderr,
					});
					if (!result?.ok) {
						throw new Error(
							result?.error ?? "Quartz restore failed",
						);
					}
					const state = await inspectQuartzSite(
						resolvedRepoPath,
						null,
					);
					if (state.contentStashed || !state.contentPresent) {
						throw new Error(
							`Restore did not finish: check ${CONTENT_FOLDER}/ and ${CONTENT_CACHE_PATH} in the site folder.`,
						);
					}
					onStdout(`Content restored to ${CONTENT_FOLDER}/.`);
				} finally {
					refreshOverview();
				}
			},
			// Restore deletes content/ before copying the stash back.
			{ cancellable: false },
		);
	};

	if (
		repoValidation.ok &&
		externalIsDirectorySync(joinPath(resolvedRepoPath, CONTENT_CACHE_PATH))
	) {
		const contentPresent = externalIsDirectorySync(
			joinPath(resolvedRepoPath, CONTENT_FOLDER),
		);
		actionsSection.createDiv({
			cls: "qs-hub-callout",
			text: contentPresent
				? `A previous upgrade left a copy of your content in ${CONTENT_CACHE_PATH}. Compare it with ${CONTENT_FOLDER}/ and keep the complete one; upgrades are blocked until ${CONTENT_CACHE_PATH} is gone.`
				: `Your content is still in ${CONTENT_CACHE_PATH} after an interrupted upgrade.`,
		});
		if (!contentPresent) {
			registerAction("Restore content", "restore", runRestore, {
				primary: true,
			});
		}
	}

	registerAction(
		"Preview",
		"preview",
		() => {
			const resolved = requireRepoPath();
			if (!resolved) return;
			if (!plugin.quartzRunner) {
				new Notice("Quartz runner is unavailable.");
				return;
			}
			const quartzRunner = plugin.quartzRunner;
			void assertNodeSupported().then(
				() => launchQuartzPreview(plugin.app, quartzRunner, resolved),
				(error: Error) => new Notice(error.message),
			);
		},
		{ primary: true },
	);

	registerAction("Build", "build", () => {
		if (!plugin.quartzRunner) {
			new Notice("Quartz runner is unavailable.");
			return;
		}
		runTerminalAction(
			"Build Quartz",
			async ({ onStdout, onStderr, signal }) => {
				await assertNodeSupported();
				const result = await plugin.quartzRunner?.build({
					cwd: resolvedRepoPath,
					signal,
					onStdout,
					onStderr,
				});
				if (!result?.ok) {
					throw new Error(result?.error ?? "Quartz build failed");
				}
			},
		);
	});

	registerAction("Upgrade", "upgrade", () => {
		if (!plugin.quartzRunner) {
			new Notice("Quartz runner is unavailable.");
			return;
		}
		void (async () => {
			if (!(await plugin.quartzCompatibility.supportsV5Management())) {
				new Notice(V4_MANAGEMENT_UNSUPPORTED);
				return;
			}

			if (plugin.binaryDetector) {
				const gitPath = await plugin.binaryDetector.detect("git");
				if (!gitPath) {
					new Notice(
						"Git is required for Quartz upgrades. Install git and ensure it is on your system path.",
					);
					return;
				}
			}
			// Read before the run clears the cache: lets the check tell "up to
			// date" from "should have moved but didn't".
			const expectedVersion =
				plugin.hubDetectionCache.upgradeStatus?.data?.upstreamVersion ??
				null;
			runTerminalAction(
				"Upgrade Quartz",
				async ({ onStdout, onStderr, addAction }) => {
					try {
						const quartzRunner = plugin.quartzRunner;
						if (!quartzRunner) {
							throw new Error("Quartz runner is unavailable.");
						}
						await assertNodeSupported({ atLeastDefault: true });
						// No signal: an upgrade must not be interrupted.
						const run = await runCheckedUpgrade(
							{ quartzRunner, gitRunner: plugin.gitRunner },
							{
								cwd: resolvedRepoPath,
								expectedVersion,
								onStdout,
								onStderr,
							},
						);
						if (run.kind === "blocked") {
							throw new Error(run.blockers.join("\n"));
						}
						const summary = describeUpgradeOutcome(run.outcome);
						if (run.outcome.status === "failed") {
							if (run.outcome.canRestore) {
								addAction("Restore content", runRestore);
							}
							throw new Error(summary);
						}
						onStdout(summary);
					} finally {
						plugin.hubDetectionCache.clear();
						refreshOverview();
					}
				},
				// Interrupting an upgrade can strand content/ in the cache.
				{ cancellable: false },
			);
		})();
	});

	registerAction("Install deps", "install-deps", () => {
		if (!plugin.npmRunner) {
			new Notice("Npm runner is unavailable.");
			return;
		}
		runTerminalAction(
			"Install dependencies",
			async ({ onStdout, onStderr, signal }) => {
				try {
					const result = await plugin.npmRunner?.install({
						cwd: resolvedRepoPath,
						signal,
						onStdout,
						onStderr,
					});
					if (!result?.ok) {
						throw new Error(result?.error ?? "npm install failed");
					}
				} finally {
					plugin.hubDetectionCache.clear();
				}
			},
		);
	});

	registerAction("Plugins", "plugins", () => {
		options?.onNavigateToPlugins?.();
	});

	registerAction("Open folder", "open-folder", () => {
		const resolved = requireRepoPath();
		if (!resolved) return;
		try {
			const electron = getModule<{
				shell: { openPath: (p: string) => Promise<string> };
			}>("electron");
			void electron.shell.openPath(resolved).then((result) => {
				if (result) {
					new Notice(result);
				}
			});
		} catch (error) {
			const message =
				error instanceof Error ? error.message : String(error);
			new Notice(`Failed to open folder: ${message}`);
		}
	});

	updateActionState();
}

function renderBinaryChips(
	valueEl: HTMLDivElement,
	entries: readonly BinaryInfo[],
): void {
	valueEl.empty();
	valueEl.addClass("qs-hub-chip-row");

	for (const entry of entries) {
		const chip = valueEl.createSpan({
			cls: entry.available
				? "qs-chip qs-chip-ok"
				: "qs-chip qs-chip-missing",
		});
		chip.createSpan({
			cls: entry.available ? "qs-dot qs-dot-ok" : "qs-dot qs-dot-error",
		});
		chip.createSpan({ text: entry.name });

		if (entry.version) {
			chip.createSpan({
				cls: "qs-chip-meta",
				text: entry.version,
			});
		}
	}
}

function createStatusRow(
	container: HTMLElement,
	label: string,
): { row: HTMLDivElement; valueEl: HTMLDivElement } {
	const row = container.createDiv({ cls: "qs-hub-status-row" });
	row.createSpan({ cls: "qs-hub-status-label", text: label });
	const valueEl = row.createDiv({
		cls: "qs-hub-status-value",
		text: "Detecting...",
	});
	return { row, valueEl };
}

function validateRepoPath(repoPath: string): RepoValidation {
	if (!repoPath.trim()) {
		return { ok: false, message: "Set a local Quartz repository path." };
	}

	if (!Platform.isDesktopApp) {
		return {
			ok: false,
			message: "Local repo path is only available on desktop.",
		};
	}

	const resolved = expandTilde(repoPath);

	if (!externalFileExistsSync(resolved)) {
		return { ok: false, message: "Path does not exist." };
	}
	if (!externalIsDirectorySync(resolved)) {
		return { ok: false, message: "Path is not a directory." };
	}

	const candidates = [
		"quartz.config.ts",
		"quartz.config.js",
		"quartz.config.mjs",
		"quartz.config.json",
		"quartz.config.yaml",
		"quartz.config.yml",
		"quartz.config.default.yaml",
		"quartz.config.default.yml",
	];

	const hasConfig = candidates.some((candidate) =>
		externalFileExistsSync(joinPath(resolved, candidate)),
	);

	if (!hasConfig) {
		return {
			ok: false,
			message: "Quartz config not found in this directory.",
		};
	}

	return { ok: true, message: "Quartz repo detected." };
}
