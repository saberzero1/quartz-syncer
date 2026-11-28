import type { PublishFile } from "src/publishFile/PublishFile";
import {
	batchParallel,
	mediaResolveConcurrency,
	stripVaultPath,
} from "src/utils/utils";

export async function resolveLinkedMediaByFile(
	publishFiles: PublishFile[],
): Promise<Map<string, string[]>> {
	const byFile = new Map<string, string[]>();
	const links = await batchParallel(
		publishFiles,
		async (file) => [file.file.path, await file.getBlobLinks()] as const,
		mediaResolveConcurrency(),
	);

	for (const [path, blobLinks] of links) {
		if (blobLinks.length > 0) {
			byFile.set(path, blobLinks);
		}
	}

	return byFile;
}

export function flattenLinkedMedia(byFile: Map<string, string[]>): Set<string> {
	const linkedPaths = new Set<string>();

	for (const links of byFile.values()) {
		for (const link of links) {
			linkedPaths.add(link);
		}
	}

	return linkedPaths;
}

export async function resolveLinkedMedia(
	publishFiles: PublishFile[],
): Promise<Set<string>> {
	return flattenLinkedMedia(await resolveLinkedMediaByFile(publishFiles));
}

/**
 * Re-keys media links (note vault path → linked media vault paths) to the
 * paths the publish status uses: relative to the vault root folder, as
 * `PublishFile.getVaultPath()` and `PathMapper.toVaultPath()` give them.
 *
 * Compiled media links are full vault paths (`Blog/img/a.png`), while the
 * remote media they are matched against and the notes they are listed under
 * are root-relative (`img/a.png`). Without this, every image under a vault
 * root folder counted as orphaned.
 *
 * @param byFile - Links keyed by the note's full vault path.
 * @param vaultPath - The configured vault root folder.
 * @returns The same links with keys and values relative to the root folder.
 */
export function toSiteMediaLinks(
	byFile: Map<string, string[]>,
	vaultPath: string,
): Map<string, string[]> {
	const site = new Map<string, string[]>();

	for (const [notePath, links] of byFile) {
		site.set(
			stripVaultPath(notePath, vaultPath),
			links.map((link) => stripVaultPath(link, vaultPath)),
		);
	}

	return site;
}
