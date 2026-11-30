import type { QuartzFileSource } from "src/quartz/QuartzFileSource";
import { QuartzVersionDetector } from "./QuartzVersionDetector";
import type { GitAuth } from "src/models/settings";
import { requestUrl } from "obsidian";
import type { QuartzRunner } from "src/process/runners/QuartzRunner";
import { fetchRemoteHeadCommit } from "src/git/GitRemoteUtils";
import {
	type QuartzCompatibility,
	V4_MANAGEMENT_UNSUPPORTED,
} from "./QuartzCompatibility";

const UPSTREAM_PACKAGE_JSON_URL =
	"https://raw.githubusercontent.com/jackyzha0/quartz/v5/package.json";

export const UPSTREAM_REPO_URL = "https://github.com/jackyzha0/quartz.git";
export const UPSTREAM_BRANCH = "v5";
export const UPSTREAM_AUTH: GitAuth = { type: "none" };

export interface QuartzUpgradeStatus {
	currentVersion: string | null;
	upstreamVersion: string | null;
	hasUpgrade: boolean;
	latestUpstreamSha: string | null;
	hasNewerCommits: boolean;
	error?: string;
}

type QuartzUpgradeRuntime = {
	enableSystemCommands: boolean;
	quartzRepoPath: string;
	quartzRunner: QuartzRunner | null;
};

type QuartzUpgradeRepo = QuartzFileSource & {
	upgradeFromUpstream?: (
		upstreamUrl: string,
		upstreamBranch: string,
	) => Promise<{ oid: string; alreadyMerged: boolean }>;
	hasCommitInHistory?: (sha: string) => Promise<boolean>;
};

export class QuartzUpgradeService {
	private userRepo: QuartzUpgradeRepo;
	private runtime?: QuartzUpgradeRuntime;

	constructor(
		userRepo: QuartzUpgradeRepo,
		private compatibility: Pick<
			QuartzCompatibility,
			"supportsV5Management"
		>,
		runtime?: QuartzUpgradeRuntime,
	) {
		this.userRepo = userRepo;
		this.runtime = runtime;
	}

	async checkForUpgrade(): Promise<QuartzUpgradeStatus> {
		if (!(await this.compatibility.supportsV5Management())) {
			return {
				currentVersion: null,
				upstreamVersion: null,
				hasUpgrade: false,
				latestUpstreamSha: null,
				hasNewerCommits: false,
				error: V4_MANAGEMENT_UNSUPPORTED,
			};
		}

		let currentVersion: string | null = null;

		try {
			currentVersion =
				await QuartzVersionDetector.getQuartzPackageVersion(
					this.userRepo,
				);
		} catch (error) {
			console.debug("Could not read current Quartz version", error);
		}

		let upstreamVersion: string | null = null;

		try {
			upstreamVersion = await this.fetchUpstreamVersion();
		} catch (error) {
			const message =
				error instanceof Error ? error.message : String(error);
			console.debug("Could not reach upstream Quartz", error);

			return {
				currentVersion,
				upstreamVersion: null,
				hasUpgrade: false,
				latestUpstreamSha: null,
				hasNewerCommits: false,
				error: `Could not reach upstream Quartz: ${message}`,
			};
		}

		if (!upstreamVersion) {
			return {
				currentVersion,
				upstreamVersion: null,
				hasUpgrade: false,
				latestUpstreamSha: null,
				hasNewerCommits: false,
				error: "Could not determine upstream Quartz version",
			};
		}

		const hasUpgrade =
			currentVersion !== null && upstreamVersion !== currentVersion;

		let latestUpstreamSha: string | null = null;

		try {
			latestUpstreamSha = await fetchRemoteHeadCommit(
				UPSTREAM_REPO_URL,
				UPSTREAM_AUTH,
				UPSTREAM_BRANCH,
			);

			console.debug(
				`Upstream HEAD commit: ${latestUpstreamSha ?? "null"}`,
			);
		} catch (error) {
			console.debug("Could not fetch upstream HEAD commit SHA", error);
		}

		let hasNewerCommits = false;

		if (latestUpstreamSha) {
			console.debug(
				`Checking if ${latestUpstreamSha.slice(0, 7)} exists in user repo history`,
			);

			if (this.userRepo.hasCommitInHistory) {
				try {
					const foundInHistory =
						await this.userRepo.hasCommitInHistory(
							latestUpstreamSha,
						);
					hasNewerCommits = !foundInHistory;
				} catch {
					hasNewerCommits = hasUpgrade;
				}
			} else {
				hasNewerCommits = hasUpgrade;
			}

			console.debug(`hasNewerCommits: ${hasNewerCommits}`);
		} else {
			console.debug(
				"Could not determine upstream HEAD SHA, skipping commit check",
			);
		}

		return {
			currentVersion,
			upstreamVersion,
			hasUpgrade,
			latestUpstreamSha,
			hasNewerCommits,
		};
	}

	async performUpgrade(): Promise<{
		success: boolean;
		oid?: string;
		alreadyMerged?: boolean;
		error?: string;
	}> {
		if (!(await this.compatibility.supportsV5Management())) {
			return { success: false, error: V4_MANAGEMENT_UNSUPPORTED };
		}

		if (
			this.runtime?.enableSystemCommands &&
			this.runtime.quartzRepoPath &&
			this.runtime.quartzRunner
		) {
			const result = await this.runtime.quartzRunner.upgrade({
				cwd: this.runtime.quartzRepoPath,
			});
			if (!result.ok) {
				return { success: false, error: result.error };
			}
			return { success: true };
		}

		try {
			console.debug("Starting Quartz upgrade from upstream");

			const upgradeFromUpstream = this.userRepo.upgradeFromUpstream;
			const result = upgradeFromUpstream
				? await upgradeFromUpstream(UPSTREAM_REPO_URL, UPSTREAM_BRANCH)
				: { oid: "", alreadyMerged: true };

			if (result.alreadyMerged) {
				console.debug("Quartz is already up to date with upstream");

				return { success: true, alreadyMerged: true, oid: result.oid };
			}

			console.debug(
				`Quartz upgraded successfully to ${result.oid.slice(0, 7)}`,
			);

			return { success: true, oid: result.oid, alreadyMerged: false };
		} catch (error) {
			const message =
				error instanceof Error ? error.message : String(error);

			const isConflict =
				message.includes("Merge conflicts in:") ||
				message.includes("Cannot auto-upgrade:") ||
				message.includes("MergeNotSupportedError") ||
				message.includes("MergeConflictError") ||
				message.includes("Merges with conflicts");

			if (isConflict) {
				console.debug(`Upgrade aborted: ${message}`);

				return {
					success: false,
					error: `${message}. No changes were made. Run \`npx quartz upgrade\` manually to resolve conflicts.`,
				};
			}

			console.debug("Quartz upgrade failed", error);

			return {
				success: false,
				error: `Upgrade failed: ${message}`,
			};
		}
	}

	private async fetchUpstreamVersion(): Promise<string | null> {
		const response = await requestUrl({ url: UPSTREAM_PACKAGE_JSON_URL });

		if (response.status < 200 || response.status >= 300) return null;

		const data = response.json as { version?: string };

		return data.version ?? null;
	}
}
