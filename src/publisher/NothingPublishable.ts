import type { App } from "obsidian";
import type QuartzSyncerSettings from "src/models/settings";
import { hasPublishFlag } from "src/publishFile/Validator";
import { isWithinVaultPath, vaultScope } from "src/utils/utils";

/** The counts the diagnosis needs from a publish status. */
export interface PublishCounts {
	unpublished: number;
	changed: number;
	published: number;
	deleted: number;
}

/** Why no note is publishable, worded for the user. */
export interface NothingPublishableDiagnosis {
	/** How many notes on the site would be listed as deleted. */
	deletedCount: number;
	/** One sentence per likely cause, most likely first. */
	reasons: string[];
}

/**
 * Explains a status in which no note is publishable while the site still has
 * notes.
 *
 * Every note on the site is then listed as deleted, so one click on Delete
 * removes the whole site. That is almost never what the user wants: it is what
 * a vault root folder that no longer exists (renamed, or half typed), a changed
 * publish key, or a vault that has not finished syncing look like (#136).
 *
 * @param app - The Obsidian app, to look at the vault.
 * @param settings - The current settings.
 * @param counts - The status's list sizes.
 * @returns The diagnosis, or `null` when something is publishable or nothing
 * would be deleted.
 */
export function diagnoseNothingPublishable(
	app: App,
	settings: QuartzSyncerSettings,
	counts: PublishCounts,
): NothingPublishableDiagnosis | null {
	if (counts.unpublished + counts.changed + counts.published > 0) {
		return null;
	}

	if (counts.deleted === 0) return null;

	const reasons: string[] = [];
	const scope = vaultScope(settings.vaultPath ?? "/");
	const key = settings.publishFrontmatterKey;
	const notes = app.vault.getMarkdownFiles();
	const inScope = notes.filter((file) =>
		isWithinVaultPath(file.path, settings.vaultPath ?? "/"),
	);

	if (scope !== "" && !app.vault.getFolderByPath(scope)) {
		reasons.push(
			`The vault root folder "${scope}" does not exist in this vault. Was it renamed or moved?`,
		);
	} else if (scope !== "" && inScope.length === 0) {
		reasons.push(`The vault root folder "${scope}" contains no notes.`);
	}

	if (!settings.allNotesPublishableByDefault) {
		const frontmatterOf = (file: (typeof notes)[number]) =>
			app.metadataCache.getFileCache(file)?.frontmatter;
		const flaggedOutside = notes.filter(
			(file) =>
				!isWithinVaultPath(file.path, settings.vaultPath ?? "/") &&
				hasPublishFlag(key, frontmatterOf(file)),
		).length;

		if (scope !== "" && flaggedOutside > 0) {
			reasons.push(
				`${flaggedOutside} ${flaggedOutside === 1 ? "note has" : "notes have"} "${key}: true" outside the vault root folder "${scope}".`,
			);
		}

		if (inScope.length > 0) {
			const lowerKey = key.toLowerCase();
			const nearMisses = inScope.filter((file) => {
				const frontmatter = frontmatterOf(file);

				if (!frontmatter || hasPublishFlag(key, frontmatter)) {
					return false;
				}

				return Object.keys(frontmatter).some(
					(name) => name.toLowerCase() === lowerKey,
				);
			}).length;

			reasons.push(
				nearMisses > 0
					? `No note has "${key}: true". ${nearMisses} ${nearMisses === 1 ? "note sets" : "notes set"} "${key}" with other spelling or capitalisation, or to a value that is not true.`
					: `No note has "${key}: true", the publish key set in the settings.`,
			);
		}
	}

	if (reasons.length === 0) {
		reasons.push(
			"Obsidian may not have finished indexing or syncing this vault. Wait for it, then refresh.",
		);
	}

	return { deletedCount: counts.deleted, reasons };
}
