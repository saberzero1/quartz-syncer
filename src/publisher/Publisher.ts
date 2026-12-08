import { Platform, type App } from "obsidian";
import type QuartzSyncer from "src/main";
import type QuartzSyncerSettings from "src/models/settings";
import type { FileChange } from "src/git/types";
import type { PublishBackend } from "src/publisher/PublishBackend";
import { RemotePublishBackend } from "src/publisher/RemotePublishBackend";
import { PathMapper } from "src/git/PathMapper";
import { PublishFile } from "src/publishFile/PublishFile";
import { collectCandidatePaths } from "src/publishFile/PublishCandidates";
import {
	SyncerPageCompiler,
	type TCompiledFile,
} from "src/compiler/SyncerPageCompiler";
import { DynamicCompilationSession } from "src/services/DynamicCompilationSession";
import type { CompiledEntryValidityCriteria } from "src/cache/CompiledEntryValidity";
import {
	DataStore,
	type AssetShaCache,
	type CachedStatusMetadata,
} from "src/cache/DataStore";
import type {
	PublishFailure,
	PublishProgressCallback,
	PublishResult,
	PublishStatus,
} from "src/publisher/types";
import {
	buildRemoteIndex,
	classifyArbitrary,
	classifyRemoteOnly,
} from "src/publisher/PublishStatusManager";
import {
	flattenLinkedMedia,
	resolveLinkedMedia,
	resolveLinkedMediaByFile,
	toSiteMediaLinks,
} from "src/publisher/MediaLinkResolver";
import type { CompilationQueue } from "src/services/CompilationQueue";
import {
	batchParallel,
	generateBlobHash,
	joinVaultPath,
	mediaResolveConcurrency,
	stripVaultPath,
} from "src/utils/utils";
import { V4_ARBITRARY_PUBLISH_BLOCKED } from "src/quartz/QuartzCompatibility";
import { isPdfFile } from "src/utils/mediaTypes";
import {
	AssetSyncer,
	type AssetSyncResult,
} from "src/compiler/integrations/AssetSyncer";
import { createRepositoryAdapter } from "src/cli/handlers/cliUtils";
import type { IOperabilityEventSink } from "src/operability/types";

export class Publisher {
	private pathMapper: PathMapper;

	constructor(
		private app: App,
		private plugin: QuartzSyncer,
		private backend: PublishBackend,
		private compiler: SyncerPageCompiler,
		private dataStore: DataStore,
		private compilationQueue?: CompilationQueue,
		private eventSink?: IOperabilityEventSink,
	) {
		this.pathMapper = new PathMapper(plugin.settings.contentFolder);
	}

	private readonly dynamicSession = new DynamicCompilationSession();

	get isLocal(): boolean {
		return this.backend.isLocal;
	}

	startPeriodicFetch(intervalSeconds: number): void {
		this.backend.startPeriodicFetch(intervalSeconds);
	}

	stopPeriodicFetch(): void {
		this.backend.stopPeriodicFetch();
	}

	async refreshTreeCache(): Promise<void> {
		await this.backend.refreshTreeCache();
	}

	async getCachedTree(): Promise<import("src/git/types").TreeEntry[] | null> {
		try {
			return await this.backend.getCachedTree(
				this.plugin.settings.gitBranch,
			);
		} catch {
			return null;
		}
	}

	getPathMapper(): PathMapper {
		return this.pathMapper;
	}

	private collectCandidates(settings: QuartzSyncerSettings): PublishFile[] {
		const publishFiles: PublishFile[] = [];
		const useAllDefault = settings.allNotesPublishableByDefault;

		const candidatePaths = collectCandidatePaths(
			this.app,
			this.plugin,
			settings,
		);

		for (const path of candidatePaths) {
			const file = this.app.vault.getFileByPath(path);

			if (!file) continue;

			const publishFile = new PublishFile({
				file,
				compiler: this.compiler,
				metadataCache: this.app.metadataCache,
				vault: this.app.vault,
				settings,
				datastore: this.dataStore,
			});

			if (useAllDefault || publishFile.shouldPublish()) {
				publishFiles.push(publishFile);
			}
		}

		return publishFiles;
	}

	/**
	 * Collect integration stylesheets to publish alongside the notes.
	 *
	 * Gated on v5 because these paths live outside the content folder. The
	 * `quartz/styles` layout happens to be identical in v4 today, but writing
	 * there is only sanctioned for repositories we manage.
	 */
	private async collectIntegrationAssets(
		settings: QuartzSyncerSettings,
	): Promise<AssetSyncResult | null> {
		if (!(await this.plugin.quartzCompatibility.supportsV5Management())) {
			return null;
		}

		const repo = createRepositoryAdapter(this.plugin);

		if (!repo) return null;

		const result = await new AssetSyncer(settings).collectAssets(repo);

		return result.success ? result : null;
	}

	beginDynamicSession(): void {
		this.dynamicSession.clear();
	}

	endDynamicSession(): void {
		this.dynamicSession.clear();
	}

	invalidateDynamicSession(path: string): void {
		this.dynamicSession.invalidate(path);
	}

	get dynamicSessionSize(): number {
		return this.dynamicSession.size;
	}

	private sessionCriteria(
		file: PublishFile,
	): CompiledEntryValidityCriteria | null {
		try {
			return this.dataStore.getValidityCriteria(file.file.stat.mtime);
		} catch {
			return null;
		}
	}

	private async compileForSession(file: PublishFile): Promise<TCompiledFile> {
		const criteria = this.sessionCriteria(file);

		if (!criteria) {
			return (await file.compile()).getCompiledFile();
		}

		const reused = this.dynamicSession.get(file.file.path, criteria);

		if (reused) return reused;

		const compiled = (await file.compile()).getCompiledFile();
		this.dynamicSession.set(file.file.path, compiled, criteria);

		return compiled;
	}

	/**
	 * Classify dynamic notes one at a time, yielding between each.
	 *
	 * A dynamic note's category cannot be read from a durable hash, so it is
	 * only knowable by compiling. Resolution is therefore driven by an explicit
	 * caller — an open Publication Center — and stops as soon as that caller
	 * aborts, rather than running unattended in the background.
	 */
	async resolveDynamicClassification(
		files: PublishFile[],
		onResolved: (vaultPath: string, published: boolean) => void,
		signal?: AbortSignal,
	): Promise<void> {
		if (files.length === 0) return;

		const remoteTree = await this.backend.getCachedTree(
			this.plugin.settings.gitBranch,
		);
		const remoteIndex = buildRemoteIndex(remoteTree, this.pathMapper);

		for (const file of files) {
			if (signal?.aborted) return;

			const vaultPath = file.getVaultPath();

			try {
				const compiled = await this.compileForSession(file);
				const hash = await generateBlobHash(compiled[0]);
				const remote = remoteIndex.content.get(
					this.pathMapper.toRepoPath(vaultPath),
				);

				if (signal?.aborted) return;

				onResolved(vaultPath, !!remote && remote.sha === hash);
			} catch (error) {
				console.debug(
					`Quartz Syncer: could not resolve "${vaultPath}":`,
					error,
				);
			}

			await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
		}
	}

	private async compileAndHashSingle(file: PublishFile): Promise<string> {
		const compiled = await this.compileForSession(file);
		const hash = await generateBlobHash(compiled[0]);
		return hash;
	}

	private async resolveMediaLinksIncremental(
		files: PublishFile[],
		metadata: Map<string, CachedStatusMetadata>,
	): Promise<Map<string, string[]>> {
		const mediaLinks = new Map<string, string[]>();

		await batchParallel(
			files,
			async (file) => {
				const cachedLinks = metadata.get(file.file.path)?.mediaLinks;
				const links = cachedLinks ?? (await file.getBlobLinks());

				if (links.length > 0) {
					mediaLinks.set(file.file.path, links);
				}

				return undefined;
			},
			mediaResolveConcurrency(),
		);

		return mediaLinks;
	}

	/**
	 * Resolve linked media for orphan cleanup, which deletes files.
	 *
	 * A cache miss here means the note is dynamic, and its source embeds omit
	 * anything a query renders. Falling back to source-only extraction would
	 * report query-rendered media as unlinked and delete it, so compiled output
	 * is used instead — it is the only complete answer.
	 */
	private async resolveMediaLinksForCleanup(
		files: PublishFile[],
		metadata: Map<string, CachedStatusMetadata>,
		signal?: AbortSignal,
	): Promise<Map<string, string[]>> {
		const mediaLinks = new Map<string, string[]>();

		await batchParallel(
			files,
			async (file) => {
				if (signal?.aborted) return undefined;

				const cachedLinks = metadata.get(file.file.path)?.mediaLinks;
				const links =
					cachedLinks ??
					(await this.compileForSession(file))[1].blobs.map(
						(asset) => asset.vaultPath,
					);

				if (links.length > 0) {
					mediaLinks.set(file.file.path, links);
				}

				return undefined;
			},
			mediaResolveConcurrency(),
		);

		return mediaLinks;
	}

	async getPublishStatus(): Promise<PublishStatus> {
		const settings = this.plugin.settings;
		const candidates = this.collectCandidates(settings);

		this.compilationQueue?.pause();

		try {
			const remoteTree = await this.backend.getCachedTree(
				settings.gitBranch,
			);
			const remoteIndex = buildRemoteIndex(remoteTree, this.pathMapper);

			const unpublished: PublishFile[] = [];
			const changed: PublishFile[] = [];
			const published: PublishFile[] = [];

			const remoteBacked: { file: PublishFile; sha: string }[] = [];

			for (const file of candidates) {
				const vaultPath = file.getVaultPath();
				const repoPath = this.pathMapper.toRepoPath(vaultPath);
				const remote = remoteIndex.content.get(repoPath);

				if (!remote) {
					unpublished.push(file);
					continue;
				}

				remoteBacked.push({ file, sha: remote.sha });
			}

			// One metadata pass serves both hash classification and media links.
			const metadata = settings.useCache
				? await this.dataStore.loadStatusMetadata(
						candidates.map(({ file }) => ({
							path: file.path,
							mtime: file.stat.mtime,
						})),
					)
				: new Map<string, CachedStatusMetadata>();
			const hashes = settings.useCache
				? remoteBacked.map(
						({ file }) => metadata.get(file.file.path)?.localHash,
					)
				: await batchParallel(
						remoteBacked,
						({ file }) => this.compileAndHashSingle(file),
						Platform.isMobileApp ? 1 : 2,
					);

			const dynamic = new Set<string>();

			if (settings.useCache) {
				for (const { file } of remoteBacked) {
					const sources = metadata.get(
						file.file.path,
					)?.dynamicSources;

					if (sources === null || (sources?.length ?? 0) > 0) {
						dynamic.add(file.getVaultPath());
					}
				}
			}

			remoteBacked.forEach(({ file, sha }, index) => {
				const localHash = hashes[index];

				if (localHash && localHash === sha) {
					published.push(file);
				} else {
					changed.push(file);
				}
			});

			// Orphan detection and callers share the same cache-aware links.
			const mediaLinks = toSiteMediaLinks(
				settings.useCache
					? await this.resolveMediaLinksIncremental(
							candidates,
							metadata,
						)
					: await resolveLinkedMediaByFile(candidates),
				settings.vaultPath,
			);
			const linkedMedia = flattenLinkedMedia(mediaLinks);

			const { deleted, media } = classifyRemoteOnly(
				remoteIndex,
				candidates,
				this.pathMapper,
				linkedMedia,
			);

			const arbitrary = classifyArbitrary(
				remoteIndex,
				settings.allowArbitraryFilePublishing
					? settings.arbitraryPublishPaths
					: undefined,
			);

			return {
				unpublished,
				changed,
				published,
				deleted,
				media,
				arbitrary,
				mediaLinks,
				dynamic,
			};
		} finally {
			this.compilationQueue?.resume();
		}
	}

	async getRemoteFileContent(vaultPath: string): Promise<string | null> {
		try {
			// `vaultPath` is already relative to the vault root folder, as the
			// publish status lists it. Stripping the folder again resolved
			// `content/x.md` under root `content/` to the wrong file.
			const repoPath = this.pathMapper.toRepoPath(vaultPath);
			const tree = await this.backend.getCachedTree(
				this.plugin.settings.gitBranch,
			);
			const entry = tree.find(
				(item) => item.path === repoPath && item.type === "blob",
			);

			if (!entry) return null;

			const blob = this.backend.isLocal
				? await this.backend.readBlob(repoPath)
				: await this.backend.readBlob(entry.sha);

			return new TextDecoder().decode(blob);
		} catch {
			return null;
		}
	}

	async getLocalCompiledContent(file: PublishFile): Promise<string | null> {
		try {
			const compiled = await this.dataStore.loadLocalFile(
				file.file.path,
				file.file.stat.mtime,
			);

			if (compiled) return compiled[0];

			return (await this.compileForSession(file))[0];
		} catch {
			return null;
		}
	}

	async publishBatch(
		files: PublishFile[],
		message?: string,
		onProgress?: PublishProgressCallback,
	): Promise<PublishResult> {
		this.eventSink?.emit("publish.started", { fileCount: files.length });
		const settings = this.plugin.settings;
		const changes: FileChange[] = [];
		const remoteHashes: Array<{
			file: PublishFile;
			sourceMtime: number;
			hash: string;
		}> = [];
		const now = Date.now();
		const commitMessage = message ?? "Publish notes";
		const total = files.length;

		const publishedFiles: PublishFile[] = [];
		const failures: PublishFailure[] = [];
		const stagedAssetPaths = new Set<string>();
		const assetShas = new Map<string, AssetShaCache>();
		const loadedAssetPaths = new Set<string>();
		const updatedAssetShas = new Map<string, AssetShaCache>();

		try {
			// Decides which assets are already on the remote. Reading this
			// cache-only yields an empty index on a cold cache, so nothing is
			// skipped and every asset is re-uploaded. Fetching is cheap now the
			// tree arrives without blobs; the catch still keeps a tree failure
			// from blocking a publish.
			const remoteIndex = await this.backend
				.getCachedTree(settings.gitBranch)
				.then((tree) => buildRemoteIndex(tree ?? [], this.pathMapper))
				.catch(() => buildRemoteIndex([], this.pathMapper));

			for (let index = 0; index < files.length; index += 1) {
				const file = files[index];
				if (!file) continue;

				// Staged per file so a failure midway cannot leave a partially
				// written note (text without its media) in the commit.
				const fileChanges: FileChange[] = [];
				const fileAssetPaths = new Set<string>();

				try {
					let storedFile = settings.useCache
						? await this.dataStore.loadLocalFile(
								file.file.path,
								file.file.stat.mtime,
							)
						: null;

					if (!storedFile) {
						storedFile = await this.compileForSession(file);
					}

					const [text, assets] = storedFile;
					const uncachedPaths = [
						...new Set(
							assets.blobs.map((asset) => asset.vaultPath),
						),
					].filter((path) => !loadedAssetPaths.has(path));
					if (settings.useCache && uncachedPaths.length > 0) {
						try {
							const cached =
								await this.dataStore.loadAssetShas(
									uncachedPaths,
								);
							for (const [path, entry] of cached)
								assetShas.set(path, entry);
						} catch (error) {
							// Cache availability must never prevent a fresh read and stage.
							console.debug(
								"Asset SHA cache read failed:",
								error,
							);
						}
						for (const path of uncachedPaths)
							loadedAssetPaths.add(path);
					}
					const repoPath = this.pathMapper.toRepoPath(
						file.getVaultPath(),
					);

					fileChanges.push({
						path: repoPath,
						content: text,
						encoding: "utf-8",
					});

					for (const asset of assets.blobs) {
						if (
							settings.excludePdfFiles &&
							isPdfFile(asset.vaultPath)
						)
							continue;
						const assetPath = this.pathMapper.toRepoPath(
							this.toVaultRelativePath(asset.path),
						);

						if (
							stagedAssetPaths.has(assetPath) ||
							fileAssetPaths.has(assetPath)
						) {
							continue;
						}

						const source = this.app.vault.getFileByPath(
							asset.vaultPath,
						);
						if (!source) {
							throw new Error(
								`Asset source is missing: ${asset.vaultPath} (destination: ${asset.path})`,
							);
						}
						const mtime = source.stat.mtime;
						const cached = assetShas.get(asset.vaultPath);
						let gitSha =
							cached?.mtime === mtime ? cached.gitSha : undefined;
						if (!gitSha) {
							// Scoped so the bytes are collectable once hashed;
							// the write path re-reads them on demand.
							const bytes =
								await this.app.vault.readBinary(source);
							try {
								// Git hashes raw bytes, not any transport encoding.
								gitSha = await generateBlobHash(
									new Uint8Array(bytes),
								);
							} catch {
								// If hashing fails, stage the asset without a comparison.
							}
							if (source.stat.mtime !== mtime) {
								throw new Error(
									`Asset changed while reading: ${asset.vaultPath}. Retry publishing.`,
								);
							}
							if (gitSha) {
								const entry = { mtime, gitSha };
								assetShas.set(asset.vaultPath, entry);
								updatedAssetShas.set(asset.vaultPath, entry);
							}
						}

						const remote = remoteIndex.full.get(assetPath);
						if (gitSha && gitSha === remote?.sha) continue;

						// Read at write time, not now. Holding every staged
						// asset is what made publishing a media-heavy vault
						// exhaust memory; one extra read per changed asset is
						// the cheaper trade.
						fileChanges.push({
							path: assetPath,
							content: async () => {
								const data =
									await this.app.vault.readBinary(source);

								if (source.stat.mtime !== mtime) {
									throw new Error(
										`Asset changed while reading: ${asset.vaultPath}. Retry publishing.`,
									);
								}

								return new Uint8Array(data);
							},
						});
						fileAssetPaths.add(assetPath);
					}

					const localHash = settings.useCache
						? await this.dataStore.loadLocalHash(
								file.file.path,
								file.file.stat.mtime,
							)
						: null;

					if (localHash) {
						remoteHashes.push({
							file,
							sourceMtime: file.file.stat.mtime,
							hash: localHash,
						});
					}

					changes.push(...fileChanges);
					for (const path of fileAssetPaths) {
						stagedAssetPaths.add(path);
					}
					publishedFiles.push(file);
				} catch (error) {
					const message =
						error instanceof Error ? error.message : String(error);

					failures.push({
						vaultPath: file.getVaultPath(),
						error: message,
					});

					this.eventSink?.emit("publish.file.failed", {
						path: file.getVaultPath(),
						error: message,
					});
				}

				onProgress?.(index + 1, total);
			}

			if (settings.useCache && updatedAssetShas.size > 0) {
				try {
					await this.dataStore.storeAssetShas(updatedAssetShas);
				} catch (error) {
					console.debug("Asset SHA cache write failed:", error);
				}
			}

			if (files.length > 0 && publishedFiles.length === 0) {
				this.eventSink?.emit("publish.failed", {
					error: `All ${failures.length} file(s) failed to compile`,
				});

				return {
					success: false,
					filesPublished: 0,
					filesDeleted: 0,
					error: `All ${failures.length} file(s) failed to compile. First error: ${failures[0]?.error ?? "Unknown error"}`,
					failures,
				};
			}

			const assets = await this.collectIntegrationAssets(settings);

			if (assets) {
				for (const [path, content] of assets.filesToStage) {
					changes.push({ path, content, encoding: "utf-8" });
				}
			}

			const result = await this.backend.writeFiles(
				settings.gitBranch,
				commitMessage,
				changes,
			);

			if (assets && assets.filesToDelete.length > 0) {
				await this.backend.deleteFiles(
					settings.gitBranch,
					"Remove Quartz Syncer integration styles",
					assets.filesToDelete,
				);
			}

			// An empty sha means the rewritten tree equalled the remote's,
			// so every selected file was already up to date.
			const unchanged = result.sha === "";

			this.eventSink?.emit("publish.completed", {
				fileCount: unchanged ? 0 : publishedFiles.length,
				failedCount: failures.length,
				commitSha: result.sha,
			});

			if (remoteHashes.length > 0) {
				await this.dataStore.storeRemoteHashes(
					remoteHashes.map(({ file, sourceMtime, hash }) => ({
						path: file.file.path,
						timestamp: now,
						hash,
						sourceMtime,
						currentMtime: file.file.stat.mtime,
					})),
				);
			}

			this.backend.invalidateTreeCache();
			this.plugin.statusCache.patchPublished(
				new Set(publishedFiles.map((f) => f.getVaultPath())),
			);
			this.backend.refreshTreeCache().catch((error) => {
				console.debug("Tree cache refresh failed:", error);
				this.eventSink?.emit("tree.refresh.failed", {
					error:
						error instanceof Error ? error.message : String(error),
				});
			});

			const publishResult: PublishResult = {
				success: true,
				...(unchanged
					? { unchanged: true }
					: { commitSha: result.sha }),
				filesPublished: unchanged ? 0 : publishedFiles.length,
				filesDeleted: 0,
				...(failures.length > 0 ? { failures } : {}),
			};

			if (settings.autoCleanOrphanedMedia) {
				const cleanResult = await this.cleanOrphanedMedia();
				if (cleanResult && !cleanResult.success) {
					console.debug(
						"Auto-clean orphaned media failed:",
						cleanResult.error ?? "Unknown error",
					);
				}
			}

			return publishResult;
		} catch (error) {
			this.eventSink?.emit("publish.failed", {
				error: error instanceof Error ? error.message : String(error),
			});
			return {
				success: false,
				filesPublished: 0,
				filesDeleted: 0,
				error: error instanceof Error ? error.message : String(error),
				...(failures.length > 0 ? { failures } : {}),
			};
		}
	}

	async deleteBatch(
		paths: string[],
		message?: string,
		onProgress?: PublishProgressCallback,
	): Promise<PublishResult> {
		this.eventSink?.emit("delete.started", { fileCount: paths.length });
		const settings = this.plugin.settings;
		// Paths are relative to the vault root folder (the publish status's
		// form), so they map straight to the repo. Stripping the folder a
		// second time deleted `content/x.md` instead of `content/content/x.md`
		// under root `content/`.
		const repoPaths = paths.map((path) => this.pathMapper.toRepoPath(path));
		const commitMessage = message ?? "Delete notes";
		const total = paths.length;

		try {
			const result = await this.backend.deleteFiles(
				settings.gitBranch,
				commitMessage,
				repoPaths,
			);

			for (let index = 0; index < paths.length; index += 1) {
				const path = paths[index];
				if (!path) continue;
				await this.dataStore.dropFile(
					joinVaultPath(path, settings.vaultPath),
				);
				onProgress?.(index + 1, total);
			}

			if (this.backend instanceof RemotePublishBackend) {
				this.backend.removeTreeEntries(repoPaths);
			} else {
				this.backend.invalidateTreeCache();
			}
			this.plugin.statusCache.patchDeleted(new Set(paths));
			this.backend.refreshTreeCache().catch((error) => {
				console.debug("Tree cache refresh failed:", error);
				this.eventSink?.emit("tree.refresh.failed", {
					error:
						error instanceof Error ? error.message : String(error),
				});
			});

			this.eventSink?.emit("delete.completed", {
				fileCount: result.removedCount,
				commitSha: result.sha,
			});

			const deleteResult: PublishResult = {
				success: true,
				commitSha: result.sha,
				filesPublished: 0,
				filesDeleted: result.removedCount,
			};

			if (settings.autoCleanOrphanedMedia) {
				const cleanResult = await this.cleanOrphanedMedia();
				if (cleanResult && !cleanResult.success) {
					console.debug(
						"Auto-clean orphaned media failed:",
						cleanResult.error ?? "Unknown error",
					);
				}
			}

			return deleteResult;
		} catch (error) {
			this.eventSink?.emit("delete.failed", {
				error: error instanceof Error ? error.message : String(error),
			});
			return {
				success: false,
				filesPublished: 0,
				filesDeleted: 0,
				error: error instanceof Error ? error.message : String(error),
			};
		}
	}

	/**
	 * The site-relative path of a linked asset, given as a full vault path.
	 * Strips the vault root folder on a path boundary, so `Blog/` never
	 * matches `Blog-old/` and an unnormalised setting (`Blog`, `/Blog/`)
	 * still strips.
	 */
	private toVaultRelativePath(path: string): string {
		return stripVaultPath(path, this.plugin.settings.vaultPath);
	}

	async deleteByRepoPaths(
		repoPaths: string[],
		message?: string,
		onProgress?: PublishProgressCallback,
	): Promise<PublishResult> {
		this.eventSink?.emit("delete.started", {
			fileCount: repoPaths.length,
		});
		const settings = this.plugin.settings;
		const commitMessage = message ?? "Delete notes";
		const total = repoPaths.length;

		try {
			const result = await this.backend.deleteFiles(
				settings.gitBranch,
				commitMessage,
				repoPaths,
			);

			for (const repoPath of repoPaths) {
				const vaultPath = this.pathMapper.toVaultPath(repoPath);
				await this.dataStore.dropFile(vaultPath);
			}

			for (let index = 0; index < repoPaths.length; index += 1) {
				onProgress?.(index + 1, total);
			}

			this.backend.invalidateTreeCache();
			this.plugin.statusCache.invalidate();
			this.backend.refreshTreeCache().catch((error) => {
				console.debug("Tree cache refresh failed:", error);
				this.eventSink?.emit("tree.refresh.failed", {
					error:
						error instanceof Error ? error.message : String(error),
				});
			});

			this.eventSink?.emit("delete.completed", {
				fileCount: result.removedCount,
				commitSha: result.sha,
			});

			return {
				success: true,
				commitSha: result.sha,
				filesPublished: 0,
				filesDeleted: result.removedCount,
			};
		} catch (error) {
			this.eventSink?.emit("delete.failed", {
				error: error instanceof Error ? error.message : String(error),
			});
			return {
				success: false,
				filesPublished: 0,
				filesDeleted: 0,
				error: error instanceof Error ? error.message : String(error),
			};
		}
	}

	async publishArbitraryFiles(
		files: Array<{
			repoPath: string;
			content: string | Uint8Array;
			encoding: "utf-8" | "base64";
		}>,
		message?: string,
	): Promise<PublishResult> {
		const settings = this.plugin.settings;

		// Arbitrary publishing is the only core path that bypasses PathMapper
		// and can therefore write outside the content folder.
		if (await this.plugin.quartzCompatibility.isConfirmedV4()) {
			return {
				success: false,
				filesPublished: 0,
				filesDeleted: 0,
				error: V4_ARBITRARY_PUBLISH_BLOCKED,
			};
		}

		const commitMessage = message ?? "Publish files";

		const changes: FileChange[] = files.map((file) => ({
			path: file.repoPath,
			content: file.content,
			encoding: file.encoding,
		}));

		try {
			const result = await this.backend.writeFiles(
				settings.gitBranch,
				commitMessage,
				changes,
			);

			this.backend.invalidateTreeCache();
			this.plugin.statusCache.invalidate();
			this.backend.refreshTreeCache().catch((error) => {
				console.debug("Tree cache refresh failed:", error);
				this.eventSink?.emit("tree.refresh.failed", {
					error:
						error instanceof Error ? error.message : String(error),
				});
			});

			return {
				success: true,
				commitSha: result.sha,
				filesPublished: files.length,
				filesDeleted: 0,
			};
		} catch (error) {
			return {
				success: false,
				filesPublished: 0,
				filesDeleted: 0,
				error: error instanceof Error ? error.message : String(error),
			};
		}
	}

	async cleanOrphanedMedia(
		signal?: AbortSignal,
	): Promise<PublishResult | null> {
		const settings = this.plugin.settings;
		const candidates = this.collectCandidates(settings);

		this.compilationQueue?.pause();

		try {
			if (!settings.useCache) {
				return {
					success: false,
					filesPublished: 0,
					filesDeleted: 0,
					error: "Skipping orphan cleanup: compiled media links are unavailable while the cache is disabled.",
				};
			}

			const metadata = settings.useCache
				? await this.dataStore.loadStatusMetadata(
						candidates.map(({ file }) => ({
							path: file.path,
							mtime: file.stat.mtime,
						})),
					)
				: new Map<string, CachedStatusMetadata>();
			// Remote media is matched by its path relative to the vault root
			// folder; compiled links are full vault paths.
			const linkedMedia = settings.useCache
				? flattenLinkedMedia(
						toSiteMediaLinks(
							await this.resolveMediaLinksForCleanup(
								candidates,
								metadata,
								signal,
							),
							settings.vaultPath,
						),
					)
				: new Set(
						[...(await resolveLinkedMedia(candidates))].map(
							(link) => stripVaultPath(link, settings.vaultPath),
						),
					);

			if (signal?.aborted) return null;

			const remoteTree = await this.backend.getCachedTree(
				settings.gitBranch,
			);
			const remoteIndex = buildRemoteIndex(remoteTree, this.pathMapper);
			const { media } = classifyRemoteOnly(
				remoteIndex,
				candidates,
				this.pathMapper,
				linkedMedia,
			);

			const totalMedia = media.length;
			const orphaned = media.filter((entry) => !entry.linked);

			if (totalMedia > 5 && orphaned.length > totalMedia * 0.8) {
				console.warn(
					`Skipping orphan cleanup: ${orphaned.length}/${totalMedia} media files appear orphaned (>80% threshold).`,
				);
				return null;
			}

			if (orphaned.length === 0) {
				return null;
			}

			const orphanedRepoPaths = orphaned.map((entry) => entry.repoPath);

			if (signal?.aborted) return null;

			return await this.deleteByRepoPaths(
				orphanedRepoPaths,
				"Cleaned orphaned media",
			);
		} finally {
			this.compilationQueue?.resume();
		}
	}
}
