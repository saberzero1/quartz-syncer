import { App, MetadataCache, TFile, Vault, getLinkpath } from "obsidian";
import QuartzSyncerSettings from "src/models/settings";
import { escapeRegExp, stripVaultPath, vaultScope } from "src/utils/utils";
import { ASSET_EXTENSIONS } from "src/utils/mediaTypes";
import {
	FRONTMATTER_REGEX,
	DATAVIEW_LINK_TARGET_BLANK_REGEX,
} from "src/utils/regexes";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkStringify from "remark-stringify";
import remarkFrontmatter from "remark-frontmatter";
import remarkGfm from "remark-gfm";
import remarkObsidian, {
	collectEmbedPaths,
} from "@quartz-community/remark-obsidian";
import type { Root, Link, Image } from "mdast";

/**
 * remark-obsidian 2.x keeps `%%` comments in the tree by default (`keepComments`), and the
 * formatter writes them back. Published notes must never contain them, and embeds that only a
 * comment mentions must not be uploaded, so comments are deleted while parsing, as in 1.x.
 */
const REMARK_OBSIDIAN_OPTIONS = { keepComments: false } as const;
import { visit } from "unist-util-visit";
import { PublishFile } from "src/publishFile/PublishFile";
import { resolveSocialImage } from "src/compiler/frontmatterImage";
import { PluginCompiler } from "src/compiler/PluginCompiler";
import { commentRanges, isInComment } from "src/compiler/commentRanges";
import { escapeTableWikilinks } from "src/compiler/tableRows";
import { DataStore } from "src/cache/DataStore";
import {
	getPerfMetrics,
	perfMetricsEnabled,
} from "src/operability/PerfMetrics";

/**
 * A cached asset reference. Bytes are read only when publishing.
 */
export interface DeferredAsset {
	/** Existing publish/link destination, which need not be a vault path. */
	path: string;
	/** Verified source TFile.path, retained even when link rewriting falls back. */
	vaultPath: string;
}

/**
 * Interface for the assets that will be published.
 * It contains an array of assets.
 */
export interface Assets {
	blobs: Array<DeferredAsset>;
}

/**
 * Type for the compiled file.
 * It is a tuple containing the compiled text and the assets for the file.
 * The compiled text is the text that has been processed by the compiler steps.
 * The assets are the files that are linked in the text, such as images or other files.
 */
export type TCompiledFile = [string, Assets];

export interface CompilerInvocationResult {
	compiledFile: TCompiledFile;
	successfulVaultDependentExecutions: ReadonlySet<string>;
}

/**
 * Type for a compiler step.
 * It is a function that takes a PublishFile and returns a function that takes the partially compiled content.
 * The returned function can either return a string or a Promise that resolves to a string.
 *
 * @param publishFile - The file that is being published.
 * @returns A function that takes the partially compiled content and returns the compiled content.
 */
export type TCompilerStep = (
	publishFile: PublishFile,
) =>
	| ((partiallyCompiledContent: string) => Promise<string>)
	| ((partiallyCompiledContent: string) => string);

/**
 * SyncerPageCompiler class.
 * This class is responsible for compiling the content of a file for publishing.
 * It applies various compiler steps to the content, such as converting front matter, creating transcluded text, converting links to full paths, and more.
 * It also extracts file links and converts them to the appropriate format for publishing.
 * It is used by the Publisher to prepare files for publishing.
 */
export class SyncerPageCompiler {
	private app: App;
	private readonly settings: QuartzSyncerSettings;
	private metadataCache: MetadataCache;
	private datastore: DataStore;

	constructor(
		app: App,
		_vault: Vault,
		settings: QuartzSyncerSettings,
		metadataCache: MetadataCache,
		datastore: DataStore,
	) {
		this.app = app;
		this.settings = settings;
		this.metadataCache = metadataCache;
		this.datastore = datastore;
		void this.datastore;
	}

	/**
	 * Runs the compiler steps on the given text.
	 * It applies each compiler step in order, passing the result of the previous step to the next one.
	 *
	 * @param file - The file that is being published.
	 * @param compilerSteps - The array of compiler steps to apply.
	 * @returns A function that takes the text to compile and returns the compiled text.
	 */
	runCompilerSteps =
		(file: PublishFile, compilerSteps: TCompilerStep[]) =>
		async (text: string): Promise<string> => {
			return await compilerSteps.reduce(
				async (previousStep, compilerStep) => {
					const previousStepText = await previousStep;

					return compilerStep(file)(previousStepText);
				},
				Promise.resolve(text),
			);
		};

	/**
	 * Generates the markdown content for the given file.
	 * It reads the file content, applies various compiler steps to it, and returns the compiled text along with the assets.
	 *
	 * @param file - The file to generate the markdown content for.
	 * @returns A promise that resolves to a tuple containing the compiled text and the assets.
	 * @throws If the file is an Excalidraw file, a warning is logged as Excalidraw files are not supported yet.
	 */
	private async resolveEmbeddedAssets(
		file: PublishFile,
	): Promise<DeferredAsset[]> {
		const blobPaths = await this.extractBlobLinks(file);
		return blobPaths.map((path) => ({ path, vaultPath: path }));
	}

	async generateMarkdown(file: PublishFile): Promise<TCompiledFile> {
		return (await this.generateMarkdownWithEvidence(file)).compiledFile;
	}

	async generateMarkdownWithEvidence(
		file: PublishFile,
	): Promise<CompilerInvocationResult> {
		const vaultFileText = await file.cachedRead();
		const fileType = file.getType();

		if (
			fileType === "base" ||
			fileType === "canvas" ||
			fileType === "excalidraw"
		) {
			const blobs = await this.resolveEmbeddedAssets(file);

			return {
				compiledFile: [vaultFileText, { blobs }],
				successfulVaultDependentExecutions: new Set(),
			};
		}
		let successfulVaultDependentExecutions: ReadonlySet<string> = new Set();
		const convertIntegrations: TCompilerStep =
			(publishFile) => async (text) => {
				const pluginCompiler = new PluginCompiler(
					this.app,
					this.settings,
				);
				const result =
					await pluginCompiler.compileWithEvidence(publishFile)(text);
				successfulVaultDependentExecutions =
					result.successfulVaultDependentExecutions;
				return result.text;
			};

		// ORDER MATTERS!
		const COMPILE_STEPS: TCompilerStep[] = [
			this.convertFrontMatter,
			convertIntegrations,
			this.linkTargeting,
			this.astTransform,
		];

		const compiledText = await this.runCompilerSteps(
			file,
			COMPILE_STEPS,
		)(vaultFileText);

		const [text, blobs] = await this.convertFileLinks(file)(compiledText);

		return {
			compiledFile: [
				SyncerPageCompiler.escapeTableWikilinks(text),
				{ blobs },
			],
			successfulVaultDependentExecutions,
		};
	}

	private stripVaultPathFromLinks(text: string): string {
		const scope = vaultScope(this.settings.vaultPath);

		if (scope === "") {
			return text;
		}

		const prefix = escapeRegExp(`${scope}/`);

		const wikilinkRegex = new RegExp(
			"\\[\\[" + prefix + "(.*?)\\]\\]",
			"g",
		);

		const markdownLinkRegex = new RegExp(
			"\\[(.*?)\\]\\(" + prefix + "(.*?)\\)",
			"g",
		);

		try {
			text = text.replace(wikilinkRegex, "[[$1]]");
			text = text.replace(markdownLinkRegex, "[$1]($2)");
		} catch (e) {
			console.debug(
				`Error while stripping vault path from text: ${String(e)}`,
			);
		}

		return text;
	}

	/**
	 * AST-based transform step.
	 * Parses text with remark-obsidian, strips comments (built-in tree transform),
	 * and strips vault path prefix from link/image URLs.
	 */
	private parseForEmbedScan(text: string): Root {
		// Same plugins as astTransform, so both read a note identically.
		return unified()
			.use(remarkParse)
			.use(remarkFrontmatter, ["yaml"])
			.use(remarkGfm)
			.use(remarkObsidian, REMARK_OBSIDIAN_OPTIONS)
			.parse(text);
	}

	astTransform: TCompilerStep = (file) => async (text) => {
		const vaultPath = this.settings.vaultPath;
		const hasVaultPath = vaultScope(vaultPath) !== "";

		// remark-obsidian's `legacy` preset parses GFM (tables, `~~strikethrough~~`, task lists,
		// footnotes) itself, but remark-stringify writes those nodes back only with the GFM
		// handlers remark-gfm registers; without it a note with a table fails with "Cannot
		// handle unknown node `table`". It goes before remark-obsidian, as that package
		// documents, so remark-obsidian's own handlers win where both define one.
		const processor = unified()
			.use(remarkParse)
			.use(remarkFrontmatter, ["yaml"])
			.use(remarkGfm)
			.use(remarkObsidian, REMARK_OBSIDIAN_OPTIONS)
			.use(remarkStringify, {
				bullet: "-",
				emphasis: "_",
				rule: "-",
			});

		try {
			const startedAt = perfMetricsEnabled ? performance.now() : 0;
			const tree = processor.parse(text);
			const transformed = await processor.run(tree);

			if (hasVaultPath) {
				visit(transformed, "link", (node: Link) => {
					node.url = stripVaultPath(node.url, vaultPath);
				});

				visit(transformed, "image", (node: Image) => {
					node.url = stripVaultPath(node.url, vaultPath);
				});
			}

			let result = processor.stringify(transformed as Root);

			result = result.replace(
				/^((?:> ?)+)\\\[(![\w-]+(?:\|[^\]\r\n]*)?)]/gm,
				"$1[$2]",
			);

			result = result.replace(/\\\[(\^[\w-]+)\]/g, "[$1]");
			if (perfMetricsEnabled) {
				getPerfMetrics()?.addDuration("remarkMs", startedAt);
			}

			return result;
		} catch (error) {
			const message =
				error instanceof Error ? error.message : String(error);

			throw new Error(
				`Markdown transform failed for "${file.getVaultPath()}": ${message}`,
			);
		}
	};

	/**
	 * Converts the front matter of the file to a string.
	 * It replaces the front matter in the text with the compiled front matter from the file,
	 * or prepends it to a note that has none: Quartz drops a page without `publish: true`
	 * (ExplicitPublish), and the compiled front matter also carries titles and dates.
	 *
	 * @param file - The file to compile the front matter for.
	 * @returns A function that takes the text to compile and returns the compiled text.
	 */
	convertFrontMatter: TCompilerStep = (file) => (text) => {
		const compiledFrontmatter = file.getCompiledFrontmatter(text);

		if (!new RegExp(FRONTMATTER_REGEX.source).test(text)) {
			return compiledFrontmatter + text;
		}

		return text.replace(FRONTMATTER_REGEX, () => compiledFrontmatter);
	};

	/**
	 * Converts plugin integrations in the text to their results.
	 *
	 * @returns A function that takes the text to compile and returns the compiled text.
	 */
	convertIntegrations: TCompilerStep = (file) => async (text) => {
		const pluginCompiler = new PluginCompiler(this.app, this.settings);

		text = await pluginCompiler.compile(file)(text);

		return text;
	};

	/**
	 * Removes the target="_blank" attribute from Dataview links in the text.
	 * It uses a regular expression to find and remove the target attribute.
	 *
	 * @returns A function that takes the text to compile and returns the compiled text.
	 */
	linkTargeting: TCompilerStep = () => (text) => {
		return text.replace(DATAVIEW_LINK_TARGET_BLANK_REGEX, "");
	};

	private static readonly ASSET_EXTENSIONS = ASSET_EXTENSIONS;

	/**
	 * Escape unescaped pipes inside wikilinks on table rows (including rows
	 * in blockquotes and callouts) so that Quartz does not misinterpret them
	 * as cell separators.
	 */
	static escapeTableWikilinks(text: string): string {
		return escapeTableWikilinks(text);
	}

	/**
	 * Resolves a link or embed target to a vault file Syncer publishes as media.
	 *
	 * @param link - The link's target, as Obsidian's metadata cache records it.
	 * @param sourcePath - The path of the note holding the link.
	 * @returns The linked asset, or null for notes, missing files and other file types.
	 */
	private resolveAsset(link: string, sourcePath: string): TFile | null {
		try {
			const linkedFile = this.metadataCache.getFirstLinkpathDest(
				getLinkpath(link),
				sourcePath,
			);

			return linkedFile &&
				SyncerPageCompiler.ASSET_EXTENSIONS.has(linkedFile.extension)
				? linkedFile
				: null;
		} catch {
			return null;
		}
	}

	/**
	 * Extracts blob links from the file using CachedMetadata.embeds, and the
	 * plain links (`[[report.pdf]]`, `[report](report.pdf)`) that point at media.
	 * For canvas files, parses JSON nodes directly. For all other files,
	 * iterates over the metadata cache's embed entries and resolves each
	 * to a vault file, filtering by asset extension.
	 *
	 * @param file - The file to extract the blob links from.
	 * @returns A promise that resolves to an array of asset paths.
	 */
	extractBlobLinks = async (file: PublishFile): Promise<string[]> => {
		const assets: string[] = [];

		// Canvas files are JSON, not markdown — keep JSON parsing
		if (file.getType() === "canvas") {
			const text = await file.cachedRead();

			try {
				const canvasData = JSON.parse(text) as {
					nodes?: Array<{ type?: string; file?: string }>;
				};

				if (Array.isArray(canvasData?.nodes)) {
					for (const node of canvasData.nodes) {
						if (
							node.type === "file" &&
							typeof node.file === "string"
						) {
							const linkedFile =
								this.metadataCache.getFirstLinkpathDest(
									node.file,
									file.getPath(),
								);

							if (
								linkedFile &&
								SyncerPageCompiler.ASSET_EXTENSIONS.has(
									linkedFile.extension,
								)
							) {
								assets.push(linkedFile.path);
							}
						}
					}
				}
			} catch {
				console.debug(`Failed to parse canvas file: ${file.getPath()}`);
			}

			return assets;
		}

		const cache = this.metadataCache.getCache(file.getPath());

		// Excalidraw files reference images via [[wikilinks]] (in the
		// "## Embedded Files" section), which Obsidian registers as links,
		// not embeds. Check cache.links for asset references.
		if (file.getType() === "excalidraw" && cache?.links) {
			for (const link of cache.links) {
				try {
					const linkedFile = this.metadataCache.getFirstLinkpathDest(
						getLinkpath(link.link),
						file.getPath(),
					);

					if (!linkedFile) continue;

					if (
						!SyncerPageCompiler.ASSET_EXTENSIONS.has(
							linkedFile.extension,
						)
					) {
						continue;
					}

					assets.push(linkedFile.path);
				} catch {
					continue;
				}
			}

			return assets;
		}

		// Obsidian lists references inside `%%comments%%` too; the published
		// note drops comments, so their files must not be uploaded.
		const comments = commentRanges(await file.cachedRead());

		for (const reference of [
			...(cache?.embeds ?? []),
			...(cache?.links ?? []),
		]) {
			if (isInComment(reference, comments)) continue;

			// getLinkpath drops an anchor (![[img.webp#right]], [[doc.pdf#page=2]]).
			const linkedFile = this.resolveAsset(
				reference.link,
				file.getPath(),
			);

			if (linkedFile && !assets.includes(linkedFile.path)) {
				assets.push(linkedFile.path);
			}
		}

		const socialImage = resolveSocialImage(
			this.metadataCache,
			cache?.frontmatter,
			file.getPath(),
		);

		if (socialImage && !assets.includes(socialImage.path)) {
			assets.push(socialImage.path);
		}

		return assets;
	};

	convertFileLinks =
		(file: PublishFile) =>
		async (text: string): Promise<[string, Array<DeferredAsset>]> => {
			const filePath = file.getPath();
			const assets: Array<DeferredAsset> = [];

			const cache = this.metadataCache.getCache(filePath);

			// The image a `socialImage`, `image` or `cover` property names; the
			// compiled frontmatter already points at its published path.
			const socialImage = resolveSocialImage(
				this.metadataCache,
				cache?.frontmatter,
				filePath,
			);

			if (socialImage) {
				assets.push({
					path: socialImage.path,
					vaultPath: socialImage.path,
				});
			}

			if (!cache?.embeds && !cache?.links) {
				return [this.stripVaultPathFromLinks(text), assets];
			}

			let blobText = text;

			// Obsidian lists references inside `%%comments%%` too; the
			// published note drops comments, so their files are not uploaded.
			const comments = commentRanges(await file.cachedRead());

			for (const embed of cache.embeds ?? []) {
				if (isInComment(embed, comments)) continue;

				try {
					const linkedFile = this.metadataCache.getFirstLinkpathDest(
						getLinkpath(embed.link),
						filePath,
					);

					if (!linkedFile) continue;

					if (
						!SyncerPageCompiler.ASSET_EXTENSIONS.has(
							linkedFile.extension,
						)
					) {
						continue;
					}

					const blobLinkText = this.metadataCache.fileToLinktext(
						linkedFile,
						filePath,
					);

					const blobFullPath =
						this.metadataCache.getFirstLinkpathDest(
							linkedFile.path,
							filePath,
						)?.path ?? blobLinkText;

					if (
						!assets.some(
							(asset) => asset.vaultPath === linkedFile.path,
						)
					) {
						assets.push({
							path: blobFullPath,
							vaultPath: linkedFile.path,
						});
					}

					const isWikilink = embed.original.startsWith("![[");
					let replacement: string;

					if (isWikilink) {
						const inner = embed.original.slice(3, -2);
						const pipeIndex = inner.indexOf("|");

						const linkAndAnchor =
							pipeIndex >= 0
								? inner.substring(0, pipeIndex)
								: inner;

						const displayPart =
							pipeIndex >= 0 ? inner.substring(pipeIndex) : "";

						const anchorIndex = linkAndAnchor.indexOf("#");

						const anchor =
							anchorIndex >= 0
								? linkAndAnchor.substring(anchorIndex)
								: "";

						replacement = `![[${blobFullPath}${anchor}${displayPart}]]`;
					} else {
						const altStart = embed.original.indexOf("[") + 1;
						const altEnd = embed.original.indexOf("]");
						const alt = embed.original.substring(altStart, altEnd);

						const pathStart = embed.original.lastIndexOf("(") + 1;
						const pathEnd = embed.original.lastIndexOf(")");

						const pathWithAnchor = embed.original.substring(
							pathStart,
							pathEnd,
						);

						const anchorIndex = pathWithAnchor.indexOf("#");

						const anchor =
							anchorIndex >= 0
								? pathWithAnchor.substring(anchorIndex)
								: "";

						replacement = `![${alt}](${blobFullPath}${anchor})`;
					}

					// Use text-based replacement instead of position-based.
					// CachedMetadata offsets refer to the original vault text,
					// but prior compiler steps (astTransform) re-serialize the text
					// with different byte positions.
					// Also try the escaped-pipe variant, since astTransform escapes
					// `|` → `\|` inside wikilinks on table rows.
					const escapedOriginal = embed.original.replace(
						/(\[\[[^\]]*?)\|([^\]]*?\]\])/g,
						"$1\\|$2",
					);

					// The replacer is a function so `$` in a file name is kept as is.
					// Single .replace() is correct here — Obsidian's cache.embeds
					// is position-unique (EmbedCache has position: Pos), so the
					// loop iterates each occurrence individually. Each .replace()
					// consumes the next remaining match in the string.
					if (blobText.includes(embed.original)) {
						blobText = blobText.replace(
							embed.original,
							() => replacement,
						);
					} else if (blobText.includes(escapedOriginal)) {
						blobText = blobText.replace(
							escapedOriginal,
							() => replacement,
						);
					}
				} catch {
					continue;
				}
			}

			// A plain link to media (`[[report.pdf]]`) is not rewritten, as links
			// to notes are not, but its target is published so the link resolves.
			for (const link of cache.links ?? []) {
				if (isInComment(link, comments)) continue;

				const linkedFile = this.resolveAsset(link.link, filePath);

				if (
					linkedFile &&
					!assets.some((asset) => asset.vaultPath === linkedFile.path)
				) {
					assets.push({
						path: linkedFile.path,
						vaultPath: linkedFile.path,
					});
				}
			}

			this.collectGeneratedAssets(file, blobText, assets);

			blobText = this.stripVaultPathFromLinks(blobText);

			return [blobText, assets];
		};

	/**
	 * Collect assets that only exist in compiled output.
	 *
	 * Obsidian's `cache.embeds` describes the note's source, so media rendered
	 * by a Dataview or Datacore query is invisible to it and would never be
	 * staged for publish. Only dynamic notes are scanned: a static note's
	 * compiled embeds are already fully described by its source metadata.
	 */
	private collectGeneratedAssets(
		file: PublishFile,
		compiledText: string,
		assets: Array<DeferredAsset>,
	): void {
		if (!file.hasDynamicContent) return;

		const filePath = file.getPath();
		const known = new Set(assets.map((asset) => asset.vaultPath));

		for (const target of collectEmbedPaths(
			this.parseForEmbedScan(compiledText),
		)) {
			const link = target.split("#")[0]?.trim();

			if (!link) continue;

			try {
				const linkedFile = this.metadataCache.getFirstLinkpathDest(
					getLinkpath(link),
					filePath,
				);

				if (!linkedFile) continue;

				if (
					!SyncerPageCompiler.ASSET_EXTENSIONS.has(
						linkedFile.extension,
					)
				) {
					continue;
				}

				if (known.has(linkedFile.path)) continue;

				known.add(linkedFile.path);
				assets.push({
					path: linkedFile.path,
					vaultPath: linkedFile.path,
				});
			} catch {
				continue;
			}
		}
	}
}
