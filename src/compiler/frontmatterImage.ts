import { getLinkpath, MetadataCache, TFile } from "obsidian";
import { ASSET_EXTENSIONS } from "src/utils/mediaTypes";

/**
 * The properties that set a page's social image, in the order Quartz reads them: Quartz's own
 * `socialImage`, then Obsidian Publish's `image` and `cover`.
 */
export const SOCIAL_IMAGE_KEYS = ["socialImage", "image", "cover"] as const;

/**
 * The link target a note's social image property names, or undefined when it names none or a URL.
 *
 * Obsidian writes a link property as `"[[cover.png]]"`; unquoted YAML (`image: [[cover.png]]`)
 * parses as a nested list, which is read the same way. A leading `/` (a path from the vault
 * root) is dropped, since Obsidian resolves link paths from the root.
 *
 * @param frontmatter - The note's frontmatter.
 */
export function socialImageLinkTarget(
	frontmatter: Record<string, unknown> | undefined,
): string | undefined {
	if (!frontmatter) return undefined;

	const key = SOCIAL_IMAGE_KEYS.find(
		(k) => frontmatter[k] !== undefined && frontmatter[k] !== null,
	);

	if (!key) return undefined;

	let value: unknown = frontmatter[key];

	while (Array.isArray(value) && value.length === 1) {
		value = value[0];
	}

	if (Array.isArray(value) && value.length === 0) return undefined;

	if (typeof value !== "string") return undefined;

	let target = value.trim();

	if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith("//")) {
		return undefined;
	}

	const wikilink = /^!?\[\[([^\]]+)\]\]$/.exec(target);

	if (wikilink) {
		// `[[cover.png|alt]]`, `[[cover.png#x]]`: the link part only.
		target = (wikilink[1] ?? "").split("|")[0] ?? "";
	} else if (Array.isArray(frontmatter[key])) {
		// `image: [[cover.png]]` without quotes is `[["cover.png"]]`.
		target = target.split("|")[0] ?? "";
	}

	target = getLinkpath(target.trim()).replace(/^\/+/, "");

	try {
		target = decodeURI(target);
	} catch {
		// keep it as written
	}

	return target === "" ? undefined : target;
}

/**
 * The vault file a note's social image property names, when it is media Syncer publishes:
 * resolved like a link from the note (a file name, a path from the vault root, or a path
 * relative to the note).
 *
 * @param metadataCache - Obsidian's metadata cache.
 * @param frontmatter - The note's frontmatter.
 * @param sourcePath - The note's vault path.
 */
export function resolveSocialImage(
	metadataCache: MetadataCache,
	frontmatter: Record<string, unknown> | undefined,
	sourcePath: string,
): TFile | null {
	const target = socialImageLinkTarget(frontmatter);

	if (!target) return null;

	try {
		const linkedFile = metadataCache.getFirstLinkpathDest(
			target,
			sourcePath,
		);

		return linkedFile && ASSET_EXTENSIONS.has(linkedFile.extension)
			? linkedFile
			: null;
	} catch {
		return null;
	}
}
