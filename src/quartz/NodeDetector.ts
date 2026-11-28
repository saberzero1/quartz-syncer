import { Platform } from "obsidian";
import { assertNoControlChars } from "src/process/argSafety";
import { LocalFileSource } from "src/quartz/LocalFileSource";
import { satisfiesQuartzVersion } from "src/quartz/QuartzVersionRange";
import { getModule } from "src/utils/external-fs";

type ExecFileResult = {
	stdout: string;
	stderr: string;
};

type ChildProcessModule = {
	execFile(
		file: string,
		args: string[],
		options: { timeout?: number; shell?: boolean; windowsHide?: boolean },
		callback: (
			error: { code?: number; message?: string } | null,
			stdout: string,
			stderr: string,
		) => void,
	): void;
};

/**
 * Quartz 5.3's floor (`engines.node` and the check at the top of
 * `quartz/bootstrap-cli.mjs`), used when a site doesn't declare its own.
 * The minor matters: Node 22.12 passes a major-only check and then fails
 * inside `npx quartz`.
 */
export const DEFAULT_NODE_REQUIREMENT = ">=22.22";

export interface NodeRequirementCheck {
	ok: boolean;
	/** Installed version without the leading `v`, or null if Node wasn't found. */
	version: string | null;
	/** The range checked against: the site's `engines.node` or the default. */
	required: string;
	/** Set when `ok` is false. */
	message?: string;
}

/**
 * Whether `version` satisfies `range` (e.g. `>=22.22`, `^22.22 || >=24`).
 * A range the checker can't read falls back to {@link DEFAULT_NODE_REQUIREMENT}
 * rather than blocking.
 */
export function nodeSatisfies(version: string, range: string): boolean {
	return (
		satisfiesQuartzVersion(range, version) ??
		satisfiesQuartzVersion(DEFAULT_NODE_REQUIREMENT, version) ??
		false
	);
}

/** The site's `engines.node` from its `package.json`, if it declares one. */
export async function readSiteNodeRequirement(
	repoPath: string,
): Promise<string | null> {
	try {
		const raw = await new LocalFileSource(repoPath).readFile(
			"package.json",
		);
		if (!raw) return null;
		const pkg = JSON.parse(raw) as { engines?: { node?: unknown } };
		const node = pkg.engines?.node;
		return typeof node === "string" && node.trim() ? node.trim() : null;
	} catch {
		return null;
	}
}

export class NodeDetector {
	private cachedVersion: string | null = null;
	private cachedAvailable: boolean | null = null;

	async detect(): Promise<{ available: boolean; version: string | null }> {
		if (this.cachedAvailable !== null) {
			return {
				available: this.cachedAvailable,
				version: this.cachedVersion,
			};
		}

		if (!Platform.isDesktopApp) {
			this.cachedAvailable = false;
			this.cachedVersion = null;

			return { available: false, version: null };
		}

		try {
			const result = await this.exec("node", ["--version"]);
			const raw = result.stdout.trim();
			const version = raw.startsWith("v") ? raw.slice(1) : raw;
			this.cachedVersion = version;
			this.cachedAvailable = nodeSatisfies(
				version,
				DEFAULT_NODE_REQUIREMENT,
			);

			return {
				available: this.cachedAvailable,
				version: this.cachedVersion,
			};
		} catch {
			this.cachedAvailable = false;
			this.cachedVersion = null;

			return { available: false, version: null };
		}
	}

	async isAvailable(): Promise<boolean> {
		const result = await this.detect();

		return result.available;
	}

	async version(): Promise<string | null> {
		const result = await this.detect();

		return result.version;
	}

	/**
	 * Checks the installed Node against a site's requirement: its
	 * `package.json` `engines.node` when `repoPath` is given and declares
	 * one, else {@link DEFAULT_NODE_REQUIREMENT}. Always re-detects, so a
	 * Node upgrade is picked up without restarting Obsidian.
	 */
	async checkRequirement(
		repoPath?: string | null,
		options?: {
			/**
			 * Also require {@link DEFAULT_NODE_REQUIREMENT}. For upgrades: the
			 * site's own range describes the Quartz it is leaving, and the
			 * new version's finishing steps run under the same Node.
			 */
			atLeastDefault?: boolean;
		},
	): Promise<NodeRequirementCheck> {
		this.resetCache();
		const [{ version }, siteRange] = await Promise.all([
			this.detect(),
			repoPath ? readSiteNodeRequirement(repoPath) : null,
		]);
		let required = siteRange ?? DEFAULT_NODE_REQUIREMENT;
		if (
			options?.atLeastDefault &&
			version &&
			nodeSatisfies(version, required) &&
			!nodeSatisfies(version, DEFAULT_NODE_REQUIREMENT)
		) {
			required = DEFAULT_NODE_REQUIREMENT;
		}
		if (!version) {
			return {
				ok: false,
				version: null,
				required,
				message: `Node.js was not found. Quartz needs Node.js ${required}; install it from https://nodejs.org/ and make sure it is on your system path.`,
			};
		}
		if (!nodeSatisfies(version, required)) {
			return {
				ok: false,
				version,
				required,
				message: `Quartz needs Node.js ${required}, but Node.js ${version} is installed. Upgrade Node.js (https://nodejs.org/) and try again.`,
			};
		}
		return { ok: true, version, required };
	}

	resetCache(): void {
		this.cachedAvailable = null;
		this.cachedVersion = null;
	}

	private exec(command: string, args: string[]): Promise<ExecFileResult> {
		assertNoControlChars(args);
		const cp = getModule<ChildProcessModule>("child_process");

		return new Promise((resolve, reject) => {
			cp.execFile(
				command,
				args,
				{ timeout: 10000, shell: false, windowsHide: true },
				(error, stdout, stderr) => {
					if (error) {
						reject(new Error(error.message ?? "execFile failed"));
						return;
					}

					resolve({ stdout, stderr });
				},
			);
		});
	}
}
