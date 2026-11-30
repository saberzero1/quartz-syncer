import { App, MetadataCache, TFile, Vault, getLinkpath } from "obsidian";
import QuartzSyncerSettings, {
	normalizeObsidianCommentMode,
} from "src/models/settings";
import { ASSET_EXTENSIONS } from "src/utils/mediaTypes";
import { FRONTMATTER_REGEX } from "src/utils/regexes";
import { compileReferences } from "src/compiler/noteReferences";
import { parseNote } from "src/compiler/textEdits";
import { PublishFile } from "src/publishFile/PublishFile";
import { resolveSocialImage } from "src/compiler/frontmatterImage";
import { PluginCompiler } from "src/compiler/PluginCompiler";
import {
	type CommentRange,
	commentRanges,
	isInComment,
} from "src/compiler/commentRanges";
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
		];

		const compiledText = await this.runCompilerSteps(
			file,
			COMPILE_STEPS,
		)(vaultFileText);

		const [text, blobs] = await this.convertFileLinks(file)(compiledText);

		return {
			compiledFile: [
				SyncerPageCompiler.escapeTableWikilinks(
					text,
					// A preserved comment is published exactly as written.
					this.keepsComments() ? commentRanges(text) : [],
				),
				{ blobs },
			],
			successfulVaultDependentExecutions,
		};
	}

	/** Whether published notes keep their `%%comments%%` ("Preserve" mode). */
	private keepsComments(): boolean {
		return (
			normalizeObsidianCommentMode(this.settings.obsidianCommentMode) ===
			"preserve"
		);
	}

	/**
	 * The reference pass alone, as a compiler step: comments removed (kept
	 * as written in Preserve mode), media
	 * embeds pointed at their published files, vault root folder prefixes
	 * dropped, lone tildes escaped. See {@link compileReferences}.
	 */
	astTransform: TCompilerStep = (file) => async (text) =>
		(await this.convertFileLinks(file)(text))[0];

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

	private static readonly ASSET_EXTENSIONS = ASSET_EXTENSIONS;

	/**
	 * Escape unescaped pipes inside wikilinks on table rows (including rows
	 * in blockquotes and callouts) so that Quartz does not misinterpret them
	 * as cell separators.
	 */
	static escapeTableWikilinks(
		text: string,
		skip: readonly CommentRange[] = [],
	): string {
		return escapeTableWikilinks(text, skip);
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

			const startedAt = perfMetricsEnabled ? performance.now() : 0;
			let compiled: ReturnType<typeof compileReferences>;

			try {
				// One parse of the compiled note, integration output included, so
				// media a query renders is found like media the note embeds.
				compiled = compileReferences(parseNote(text), text, {
					vaultPath: this.settings.vaultPath,
					keepComments: this.keepsComments(),
					resolveAsset: (target) =>
						this.resolveAsset(target, filePath)?.path ?? null,
				});
			} catch (error) {
				const message =
					error instanceof Error ? error.message : String(error);

				throw new Error(
					`Markdown transform failed for "${file.getVaultPath()}": ${message}`,
				);
			}

			if (perfMetricsEnabled) {
				getPerfMetrics()?.addDuration("remarkMs", startedAt);
			}

			for (const path of compiled.assets) {
				if (!assets.some((asset) => asset.vaultPath === path)) {
					assets.push({ path, vaultPath: path });
				}
			}

			return [compiled.text, assets];
		};
}
