---
title: Roadmap and Changelog
description: Changelog and feature roadmap for Quartz Syncer.
created: 2025-05-16T12:59:31Z+0200
modified: 2026-11-28T12:00:00Z+0100
publish: true
---

## Upcoming

## Releases

### Version 2.3.0

#### Upgrading

- **Notes are published exactly as you wrote them.** Earlier versions reformatted every note while publishing, so the first publish after upgrading changes most published notes once.
- **Some settings are now kept per device**: [[Publish to]], [[Local Quartz repo path]], [[Enable system commands]], [[Auto-publish interval]] and [[Remote fetch interval]]. Obsidian Sync no longer copies them between your devices. Each device starts from its current value, so check "Publish to" and the repository path on each device after upgrading.
- **Files you only mentioned in a `%%comment%%` were uploaded** to your repository by earlier versions, although the comment itself was removed from the note. They are no longer uploaded. Files already uploaded stay in the repository and its history, so check it if that matters to you.
- **Notes protected with a `password`** were published without it, and so unencrypted, when [[Include all properties]] was off. They are now published with it; check any such note, as the earlier content remains in the repository's history.

#### New

- **Publish all changes** command: publishes every new and changed note with its media, without opening the Publication Center. It asks first unless you turn off [[Confirm before publishing all changes]]. See [[Usage Guide#Publishing all changes at once]].
- [[Preselect new and changed notes]]: the Publication Center opens with them selected.
- **When no note is publishable but your site has notes**, the Publication Center explains why (a [[Vault root folder]] that no longer exists, notes marked for publishing outside it, or a [[Publish key]] no note uses) and turns Delete off, instead of offering to delete your whole site.
- **Publication flag commands are back**: "Add publication flag", "Remove publication flag" and "Toggle publication flag" mark the open note from the command palette, also on mobile. See [[Usage Guide#Ways to add the property]].
- [[Clear cache]]: discards this vault's compiled notes, which are recompiled on the next publish or status check.
- The Quartz Hub plugin browser hides plugins built into Quartz, marks deprecated ones, checks each plugin against your site's Quartz version, and recognises installed plugins whether they came from npm or GitHub. See [[Quartz Hub#Plugins tab]].
- The [[Guides/CLI#quartz-syncerplugin|`plugin`]] CLI command's `install` action takes `from-config` (install every plugin in the config), `latest` and `clean`.

#### Changed

- **Auto-publish never deletes notes**, as documented. Deleting is done from the Publication Center, where you see the list first.
- **Auto-publish failures are shown** once as a notice, instead of only being logged.

#### Fixed

- Fantasy Statblocks statblocks are published rendered again, not as their code block.
- Dataview, DataviewJS, Datacore, card link and statblock output stays inside the callout, quote or list item the query is in; aliased links in query results no longer split table cells.
- Dataview inline fields no longer swallow text across lines or get read from frontmatter and code, so [[Include all properties]] no longer breaks a note's frontmatter.
- `$$`, `$&` and similar text in query output is published as written.
- A query shown inside a code block or a comment is no longer run.
- With a [[Vault root folder]] set, images your notes use are no longer treated as orphaned (and deleted by [[Automatically clean orphaned media]]), and deleting a note removes the right file.
- An image named by `image`, `cover` or `socialImage` is published with the note and used for its link preview.
- Linked media (`[[report.pdf]]`), not only embedded media, is published.
- Markdown images with spaces in their path, notes with Windows line endings, notes without frontmatter, and generated permalinks are published correctly.
- [[Allow large full clones]] now applies to publishing, not only to the connection test.
- One device no longer overwrites another's settings through Obsidian Sync, and settings synced from another device apply without restarting Obsidian.
- Quartz Hub: **Upgrade** (formerly Update) runs `npx quartz upgrade`; it ran `npx quartz update`, which on Quartz 5 only updated plugins. Cloning a site installs its plugins, the Node.js version is checked against the site's requirement, and Quartz upgrades can no longer be interrupted half-way or killed by a time limit.

### Version 2.2.0

- Reading a repository no longer downloads its contents. Quartz Syncer asks the Git server for the file list and hashes only, which is all a publish status needs. On servers that cannot serve that, the full download is refused unless you opt in — see [[Allow large full clones]].
- A Git request that times out is no longer replayed, so a slow network cannot cause the same operation to be applied twice.
- `moment` is pinned to the patched 2.31.0.

### Version 2.1.0

#### Publication Center

- **Delete is enabled only for a deletable selection.** Selecting only *Changed* or *Unpublished* notes leaves the button disabled, because there is nothing at the destination to remove. See [[Usage Guide#The Delete button]].
- **Per-row category badges replaced by coloured status rails** — a bar on each row rather than a label repeated on every line.
- The progress bar is hidden while idle instead of sitting at zero.
- The header no longer pins its button, so it stays usable at narrow widths.

#### Appearance

- Every surface now derives from a shared design-token layer, so Quartz Syncer reacts correctly to light/dark mode and third-party themes. Status colours are consistent between the Publication Center, settings and the Quartz Hub.
- Quartz Hub status is shown as aligned rows and status chips, and the settings status block is laid out on a grid.
- Onboarding choice-card titles no longer wrap onto four lines.
- Empty category headers now actually hide. They had been rendering despite being marked hidden, because component rules outranked the hiding rule.

#### CLI

- **Argument and flag parsing is now explicit.** Each command declares which parameters take values and which are booleans, so a value that looks like a flag is still read as a value. An explicit `force=false` leaves destructive commands disarmed rather than arming them. See [[Guides/CLI#Arguments and flags]].
- Nine previously undocumented commands are now documented.

#### Other

- Post-creation setup failures in the onboarding wizard are reported instead of being swallowed, so a repository that was created but not fully configured no longer looks like a success.
- The Quartz repo path is resolved per call rather than when the process runner is constructed, so changing it takes effect without a reload.
- The settings popout window is disabled.

### Version 2.0.18

- Dynamic-note classification is persisted, so rows show a "checking" state while classification resolves rather than appearing in the wrong category.
- Dynamic notes are no longer all recompiled when an unrelated note changes.
- Query-generated embeds are detected from the parsed document rather than by pattern matching, so examples inside code blocks are no longer treated as real embeds.
- Dynamic compilation is cancelled when the Publication Center closes or the plugin unloads.
- Orphaned-media cleanup is reachable from the background engine and runs with bounded concurrency.
- Edits arriving while a file is already compiling are requeued instead of dropped.
- Remote cache reads no longer return locally-published payloads.

### Version 2.0.17

- Removed two settings that no longer did anything: **Synchronize cache between devices** and **Persist cache after unload**. The cache lives in IndexedDB per vault and survives unloading regardless. See [[Enable caching]].

### Version 2.0.16

- Restored the **Vault root folder** setting to the Git settings page, with folder suggestions. See [[Vault root folder]].

### Version 2.0.14

- **Unpublish from the CLI and the operability facade.** A published note can be removed from the destination while staying in your vault, via `delete action=unpublish` or `pub.unpublish`. See [[Guides/CLI#Unpublishing notes]].
- The connection test now tests the destination publishing actually uses, rather than always testing the remote.
- Binary asset bytes are no longer retained in the compilation cache; they are read at publish time instead.
- Cache reads and writes are batched into bounded transactions.
- Media links are resolved in a single cache-aware pass rather than once per note.
- The compilation queue drains in linear time instead of re-sorting on every insertion.
- Startup no longer compiles the whole vault.
- Publish candidates are scoped to Markdown files within the configured [[Vault root folder|vault root folder]].

### Version 2.0.13

- A single malformed file is reported and skipped instead of failing the whole operation.

### Version 2.0.12

- **The publish destination is now explicit.** [[Publish to]] selects a remote repository or a local folder, and Quartz Syncer never infers one from whatever happens to be configured. A destination that is selected but unconfigured is reported rather than silently swapped for the other one; the only automatic override is local-on-mobile.
- The Publication Center and settings show where publishing goes, or precisely what is blocking it.
- Local publishing path handling was corrected for relative paths, `~`, trailing separators, Windows paths and symlinks. Local repository scans skip dependency and build directories.
- Binary hashes are computed from raw bytes, so media no longer looks changed on every publish.
- **Caches from other vaults can be reclaimed.** A reviewed, confirm-before-delete dialog lists stranded cache databases. See [[Clean up caches from other vaults]].
- Malformed operability actions return structured errors instead of throwing.

### Version 2.0.11

- **Publishing to Quartz v4 is supported.** Notes, media, status, deletion and compilation all work against a v4 repository. Quartz *site management* — config, plugins, upgrades, layout, templates — requires v5 and is refused with a clear message. Publishing outside the content folder is blocked on v4. See [[Setup Guide#Quartz v4 and v5]].
- Integration stylesheets are published again on Quartz v5 when [[Manage integration styles]] is enabled, and removed when it is disabled.
- **Caches are scoped per vault.** Two vaults could previously share a repository clone or a compiled-output cache, letting one overwrite the other's staged commits or serve the wrong compiled output. Changing repository or branch no longer reuses an unrelated cached tree.
- Several vault changes within one debounce window no longer drop all but the last.
- Startup no longer recompiles the entire vault, and media the destination already has is skipped.
- Dynamic notes are compiled once per operation rather than repeatedly, and query-generated embeds are published as media.
- Removed the v1 migration notice's cache cleanup, which matched live repository clones rather than the caches it claimed to remove.

> [!NOTE] One-time rebuild after upgrading to 2.0.11
>
> Because caches are now scoped per vault, the first publish after upgrading performs a one-time re-clone of the Quartz repository and a one-time recompile of published notes. Both happen lazily on first use rather than at startup, but large vaults and repositories will notice the delay once. Databases from earlier versions are left in place so downgrading still works — reclaim them later with [[Clean up caches from other vaults]].

### Version 2.0.10

- UI updates wait for real layout events instead of fixed delays.

### Version 2.0.9

- Files deleted while being processed no longer cause parsing failures.
- Inline Dataview expressions are handled correctly.

### Version 2.0.8

- More reliable background refresh, and a lower memory footprint while idle.

### Version 2.0.7

- Error messages are specific and actionable instead of generic.

### Version 2.0.6

- Added binary-file detection, so media is no longer misread as text and needlessly republished.

### Version 2.0.5

- Fixed Dataview query output, escaped characters in Markdown tables, and preservation of Obsidian tasks.

### Version 2.0.3

- An unterminated Obsidian comment no longer causes a catastrophic processing failure.

### Version 2.0.2

- More reliable direct `npm` and `npx` invocation.

### Version 2.0.1

- Corrected `npm`/`npx` detection and the unpublishing filter.
- Documentation updated for the v2 rewrite.

### Version 2.0.0

Quartz Syncer has been rebuilt from the ground up for performance, reliability, and modern Obsidian compatibility.

#### Architecture

- **Git-first system**: the primary publishing path now uses a forked `isomorphic-git` with GC/pack repacking and Obsidian's `requestUrl()` as HTTP transport. No external git binary required.
- **Vanilla Obsidian UI**: removed Svelte dependency entirely. All UI uses Obsidian's native APIs.
- **Declarative settings**: migrated to Obsidian 1.13's declarative settings API. Settings are searchable and validated automatically.
- **Test infrastructure**: migrated from Jest to Vitest for unit tests. Added WebdriverIO for E2E tests and Playwright for Quartz integration tests.

#### New features

- **Background pre-compilation**: notes are compiled in the background as you edit. Opening the Publication Center is near-instant instead of waiting for all files to compile.
- **Smart cache invalidation**: Dataview and Datacore query results are tracked via revision numbers. Dynamic content is only recompiled when the underlying data actually changes.
- **Remote tree caching**: the remote repository state is fetched periodically in the background (configurable interval, default 60 seconds), so opening the Publication Center doesn't require a network round-trip.
- **Zero-config onboarding wizard**: create a new Quartz site directly from within Obsidian. The wizard creates a GitHub repository from the Quartz template, enables GitHub Pages, and configures the plugin automatically.
	- Repo name validation and availability checking before creation.
	- Option to create private repositories.
	- User-friendly error messages for common GitHub API errors.
- **Auto-publish timer**: automatically publish pending changes on a configurable interval (desktop only).
- **Encrypted token storage**: access tokens are encrypted via `electron.safeStorage` on desktop, with Obsidian's SecretStorage as fallback on mobile.
- **Diff viewer**: preview exact changes before publishing with split (side-by-side) or unified view, with synchronized scrolling.
- **CLI support**: 12 commands for automating publishing workflows from the terminal via the Obsidian CLI. (Since expanded to 22 — see the [[Guides/CLI|CLI guide]].)
- **Quartz v5 plugin management**: list, add, remove, and update Quartz plugins. Browse the community registry. Read and write Quartz site configuration with schema validation.

#### Performance

- Publication Center opens in under 10ms with a warm cache (previously 3-4 seconds).
- Background compilation uses `setTimeout(0)` yielding and concurrency 1 to avoid blocking the Obsidian UI.
- Pre-warm enqueues files in batches of 10 with 50ms gaps to prevent startup freezes.
- Active file is skipped during background compilation to avoid race conditions.

#### Breaking changes

- Minimum Obsidian version is now 1.13.0.
- Svelte is no longer used. Custom UI components have been replaced with native Obsidian APIs.
- The `localspace` dependency has been replaced with a custom IndexedDB wrapper (saves 68KB).
- LightningFS is now used for isomorphic-git's filesystem instead of the Vault adapter.

#### Migration

- Settings automatically migrate from v1. No manual action required.
- Old LightningFS cache can be cleaned up via the migration notice on first v2 load. (Removed in 2.0.11 — the notice matched live repository clones rather than stale caches. Use [[Clean up caches from other vaults]] instead.)
- Quartz upstream upgrade temporarily requires manual `npx quartz update`.

### Version 1.18.0

- Significantly improved Quartz upgrade reliability with smart conflict resolution.
	- Upgrades now automatically succeed when the user has only modified dedicated user files (`quartz.config.yaml`, `quartz.lock.json`, `quartz.ts`, `quartz/styles/custom.scss`, `content/`, `.github/`, `quartz/static/`, and `quartz/styles/syncer/`).
	- Framework files (everything else) automatically accept upstream changes during upgrade.
	- User-owned files are preserved across upgrades via snapshot and restore, even if upstream cleanly modified them.
	- If the user has modified framework files, the upgrade fails with a specific list of which files were modified, instead of a generic merge conflict error.
	- `quartz.config.default.yaml` is automatically accepted from upstream without blocking the upgrade.
- Removed unnecessary post-merge commits when user files were not changed by upstream.
- Updated upgrade notification to reference the in-app Upgrade button instead of `npx quartz upgrade`.
	- `npx quartz upgrade` is now only recommended as a fallback when the in-app upgrade fails.

### Version 1.17.3

- Refactored buffer git interaction.
- Dropped `bun.lock` to not confuse the automated checks about runtime.
- Updated Esbuild message.

### Version 1.17.2

- Fixed progress bar not working during publishing.
- Moved logging to development builds only.
- Dropped redundant dependencies.
- Refactored CLI handlers.
- Refactored git handlers.

### Version 1.17.1

- Fixed Svelte 5 reactivity issue.
- Upgraded vulnerable dependencies versions.
- Removed Dataview and Datacore dependencies
	- Quartz Syncer will use these directly  instead (when enabled.)
- Cleaned up stale files.
- Updated setup guide and troubleshooting.

### Version 1.17.0

- Migrated to Svelte 5 from Svelte 4.

### Version 1.16.0

- Added support for the new Obsidian Settings API.
- Bumped minimum required version to 1.13.0.

### Version 1.15.3

- Implemented `obsidian-extended-metadatacache` for faster publishable files lookup performance.

### Version 1.15.2

- Removed snapshot tests from production plugin bundle.

### Version 1.15.1

- Excalidraw rendering is now handled by the [Quartz Excalidraw plugin](https://github.com/quartz-community/obsidian-plugin-excalidraw). Quartz Syncer syncs `.excalidraw.md` files as-is without transformation.
- Removed unused `EXCALIDRAW_REGEX`.
- Updated Excalidraw documentation and troubleshooting.
- Updated Quartz Syncer icon.

### Version 1.15.0

- Switched to `localspace` over `localforage` as database driver.
- Additional refactors to match Obsidian's latest standards.

### Version 1.14.3

- Additional refactors to match Obsidian's latest standards.
- Fixed missing target `esnext` for Svelte.
- Delegated sanitation to Obsidian's API `sanitizeHTMLToDom` function.

### Version 1.14.2

- Added Stylelint to improve `styles.css`.
- Additional refactors to match Obsidian's latest standards.

### Version 1.14.1

- Additional refactors to match Obsidian's latest standards.

### Version 1.14.0

- Refactored code to match Obsidian's latest standards.
- Dropped redundant dependencies.

### Version 1.13.9

- Fixed incorrect escaping in math blocks.

### Version 1.13.8

- Updated GitLab token hint.
- Updated GitLab setup guide.

### Version 1.13.7

- Accept new `custom.scss` patterns.
- Updated setup guides.
- Updated dependencies.

### Version 1.13.6

- Actually minify bundle correctly.

### Version 1.13.5

- Bundle is now minified by default.

### Version 1.13.4

- Fixed outdated documentation link in interface.
- Updated documentation for Quartz v5.
- Fixed schema duplication in v5.
- Removed Themes tab in favor of v5 plugin settings.

### Version 1.13.3

- Fixed crash on Obsidian mobile related to `Buffer` shim changes.

### Version 1.13.2

- Replace `Buffer` polyfill with Obsidian Git's implementation.
	- The polyfill is still needed for Capacitor (Obsidian Mobile). Implementation matches Obsidian Git.

### Version 1.13.1

- Fixed incorrect escaping of citations and specific callout patterns

### Version 1.13.0

- Added [Obsidian CLI](https://obsidian.md/cli) support for automating publishing workflows from the terminal (requires Obsidian v1.12+).
	- 12 CLI commands: `status`, `sync`, `publish`, `delete`, `mark`, `test`, `cache`, `config`, `upgrade`, `version`, `plugin`, and `quartz-config`.
	- `obsidian quartz-syncer` (no subcommand) shows a help screen with all available commands, flags, and examples.
	- All commands support `verbose` for detailed output (file paths, connection details, cache contents, commit SHAs).
	- All commands support `help` for command-specific usage information.
	- All commands support `format=json` for machine-readable output. Commands that make changes support `dry-run` for previewing.
	- Publishing commands (`sync`, `publish`) execute without confirmation. Destructive commands (`delete`, `upgrade`) require `force`.
	- `mark` command supports three path resolution modes: exact path, glob patterns (`notes/**/*.md`), and fuzzy search (`~my post`).
	- `config` command enables reading and writing plugin settings from the terminal, with secret redaction for authentication tokens.
	- `config` command defaults to listing all settings when no action is provided (`obsidian quartz-syncer:config` = `obsidian quartz-syncer:config action=list`).
	- `version` command shows plugin, Obsidian, and Quartz version information.
	- `plugin` command manages Quartz v5 plugins: list, add, remove, check for updates, apply updates, and browse the community registry.
	- `quartz-config` command reads and writes Quartz v5 site configuration with schema validation.
	- `cache` command provides cache management (status, clear single file, clear all).
	- `test` command validates Git connection and write access.
	- `upgrade` command pulls upstream Quartz changes with automatic `quartz.lock.json` conflict resolution.
	- Fixed: `upgrade` command now correctly targets Quartz v5 upstream (was hardcoded to v4).
	- Graceful fallback on older Obsidian versions — CLI registration is silently skipped if `registerCliHandler` is unavailable.
- See the [[Guides/CLI|CLI guide]] for the full command reference and example workflows.
- Updated documentation.

### Version 1.12.0

- Added Quartz upgrade check and in-app upgrade support.
	- Configurable update check strategy: "Version" (compare `package.json` versions) or "Commit" (compare upstream commit SHAs for unreleased changes).
	- Detects whether the latest upstream Quartz commit exists in the user's repository history.
	- "Upgrade now" button merges upstream changes directly from within Obsidian, with no external tools required.
	- Automatic conflict resolution for `quartz.lock.json` — the most common merge conflict during upgrades.
	- If other conflicts are detected, the merge is safely aborted and conflicting files are listed. No changes are made to the repository.
	- Works on mobile — uses `isomorphic-git` for all git operations, no dependency on external git.
- Removed dead settings: `applyEmbeds` and `pathRewriteRules`.
- Removed SVG conversion, SCSS styles, and ExcalidrawAutomate dependency.

### Version 1.11.1

- Fixed Obsidian styled comments breaking parsing.

### Version 1.11.0

- Migrated compiler pipeline from regex-based transforms to AST-based transforms using [`remark-obsidian`](https://github.com/quartz-community/remark-obsidian).
	- Obsidian comments (`%% ... %%`) are now stripped via AST instead of regex, correctly handling comments inside code blocks.
	- Vault path stripping for links and images is now handled via AST node visitors.
	- Wikilink pipe characters (`|`) inside table rows are automatically escaped for Quartz GFM compatibility.
	- Callout syntax (`> [!INFO]`) is preserved correctly through the AST round-trip.
- Delegated rendering transforms to Quartz v5's build pipeline.
	- Wikilink resolution, transclusion expansion, SVG inlining, highlight syntax, and tag rendering are now handled by Quartz.
	- Compiler pipeline reduced from 8 steps to 4: frontmatter enrichment, integration pre-compilation, link targeting, and AST transform.
	- Compiler reduced from ~900 lines to ~500 lines.
- Fixed image embeds blending with surrounding text when preceded by other content.
- Removed transclusion and SVG embedding logic (now handled by Quartz v5).
- Removed publish file cache system (`cacheFilesMarkedForPublishing`, `clearPublishCache`).
- Simplified `SyncerPageCompiler` constructor (removed `getFilesMarkedForPublishing` parameter).
- Removed "Apply embeds" toggle from Quartz settings panel.
- Simplified Excalidraw integration to pass-through (push files only, Quartz v5 handles rendering).
- Split Git connection status into separate read and write access checks. The settings panel now shows `(read: ok/failed)` and `(write: ok/failed)` independently, correctly identifying when a repository URL is valid but credentials lack push access.
- Fixed canvas `extractBlobLinks` to only collect asset files (images, fonts, etc.) instead of all file nodes including markdown notes.

### Version 1.10.1

- Fixed `tag`, `alias`, and `cssclass` compatibility handling for Quartz v5.

### Version 1.10.0

- Added support for publishing Obsidian Bases, as Quartz v5 supports it.
- Added support for publishing Obsidian Canvas, as Quartz v5 supports it.
- Significant performance improvements.
- Improved progress indicators.

### Version 1.9.2

- Added support for [Excalidraw](https://github.com/zsviczian/obsidian-excalidraw-plugin) drawings.
	- Excalidraw files (`.excalidraw.md`) are automatically converted to embedded SVG images.
	- Embedded drawings (`![[Example.excalidraw]]`) are supported.
	- Both light and dark theme variants are generated for proper theme support.
	- Uses the [ExcalidrawAutomate API](https://excalidraw-obsidian.online) for reliable SVG export.
- Improved [Fantasy Statblocks](https://github.com/javalent/fantasy-statblocks) integration.
	- Updated styles to match the plugin's Svelte component styling.
	- Added complete CSS variable support for theming.
- Improved [Datacore](https://github.com/blacksmithgu/datacore) integration.
	- Updated styles with complete CSS from the plugin source (cards, tables, callouts, paging, embeds, errors, and layout).
- Refactored plugin integration architecture for improved maintainability.
	- All integrations now use a unified `PluginIntegration` interface.
	- Integration styles are automatically managed via SCSS files in `quartz/styles/syncer/`.
- Added new setting: **Manage integration styles** (enabled by default).
	- When enabled, Quartz Syncer automatically writes integration styles to your Quartz repository.
	- Styles are written to `quartz/styles/syncer/` with automatic `custom.scss` import management.
	- Syncer import is added after `@use "./base.scss"` to ensure proper style ordering.
	- Disabling this setting will clean up syncer styles on next publish.
- Updated documentation.

### Version 1.9.1

- Added secure token storage using Obsidian's [SecretStorage API](https://docs.obsidian.md/Reference/TypeScript+API/SecretStorage).
	- Authentication tokens are now stored securely using the platform's native secret storage (Keychain on macOS, Credential Manager on Windows, libsecret on Linux).
	- Tokens are no longer stored in `data.json`, preventing accidental exposure when syncing vaults.
	- Existing tokens are automatically migrated to secure storage on plugin load.
	- New password-style input with visibility toggle in Git settings.
	- Requires Obsidian 1.11.4 or later.
- Added configurable frontmatter output format setting.
	- YAML format is now the default (more readable and standard for static site generators).
	- JSON format available as an option for backwards compatibility.
	- Configurable in Settings > Note properties (frontmatter).
- Improved diff view styling.

### Version 1.9.0

- Replaced Octokit-based implementation with Isomorphic Git-based implementation.
	- This change resolves a few longstanding issues, as well as address a few frequent requests:
		- No longer dependent on Octokit, and therefore GitHub as Git host.
		- Significant performance improvements.
		- No longer suffers from GitHub API rate limits, mostly due to direct Git calls.
			- Please let us know if you still run into issue regarding rate limits.
- Added support for GitLab, Bitbucket, Gitea, Codeberg, and Self-hosted instances.
- Added new diff viewer in the Publication Center.
	- Split view (side-by-side comparison) and Unified view options.
	- Configurable default view style in Settings > UI.
	- Responsive design: defaults to split view on desktop, unified view on mobile.
	- Synced scrolling between panes in split view.
- Improved cache invalidation for dynamic content.
	- Files containing Dataview or Datacore queries are now automatically detected.
	- Dynamic files always recompile to ensure query results are up-to-date.
	- Hash comparison determines if output actually changed, preventing unnecessary updates.
- Added UI settings tab for configuring user interface preferences.
- Updated documentation.

### Version 1.8.10

- Fixed publication center showing files outside configured root as publishable.
- Extended test set.
- Fixed cached datastores for outdated versions of Quartz Syncer not getting removed after updating the plugin or when clearing the cache.
- Updated link cleaning logic to apply Quartz' internal/external classes properly to links generated by plugins.
- Fixed typo in documentation.
- Updated documentation.

### Version 1.8.9

- Added support for the [Auto Card Link](https://github.com/nekoshita/obsidian-auto-card-link) plugin.
- Updated documentation.

### Version 1.8.8

- Fixed asset paths not getting rewritten correctly when the `vaultPath` setting was set to a non-root path.
- Updated documentation.

### Version 1.8.7

- Added support for Dataview [inline fields](https://blacksmithgu.github.io/obsidian-dataview/annotation/add-metadata/#inline-fields)
	- This works for inline fields defined inside Obsidian comment syntax as well (`%%`)
- Updated documentation.

### Version 1.8.6

- Added options to configure the keys used for the created, updated, and published timestamps.
	- Supports a comma-separated list of options to check. Quartz Syncer will use the first matching value per note.
	- Defaults to the options recognized by Quartz.
- Updated documentation.

### Version 1.8.5

- Added setting option to override the need for a publish flag in the note properties.
	- This option is disabled by default.
- Added documentation for previously undocumented functions.
- Updated documentation.

### Version 1.8.4

- Addressed feedback for initial Obsidian release.
- Upgraded frontmatter engine to use Obsidian built-ins.
- Updated documentation.

### Version 1.8.3

- Rewrote plugin compiler logic.
- Improved multi-device cache synchronization logic.
- Cleaned up connection validation.
- Updated documentation.

### Version 1.8.2

- Added support for the [Fantasy Statblocks](https://github.com/javalent/fantasy-statblocks) plugin.
- Removed polling in favor of `MutationObserver`.
- Updated documentation.

### Version 1.8.1

- Fixed caching to be vault-specific.
- Updated documentation.

### Version 1.8.0

- Significant performance improvements.
- Added caching of compiled files to reduce processing time and GitHub API calls.
	- The processed files are stored in Obsidian's [localStorage](https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage).
- Added settings related to performance.
	- Enable cache: whether to save compiled files to cache. Defaults to true.
	- Sync cache: whether to save compiled files to the plugin's `data.json` as well. This is recommend for users that synchronize their vaults between multiple devices to ensure consistency. Defaults to true.
	- Persist cache: whether to keep the cache in the localStorage when the plugin unloads. This is only recommended for users that start Obsidian with plugins disabled, such as when using the [Lazy Plugins](https://github.com/alangrainger/obsidian-lazy-plugins) plugin. Defaults to false.
	- Clear cache: Clears the cache when pressed.
- Improved preview performance.
- Visual indicators for loading and publishing.
	- Added loading bars to indicate progress.
	- Added partial indicators for folders that have both checked and unchecked files.
	- Automatically flag files for deletion that are in the remote repository, but not in the local vault.
		- These are generally deleted, renamed, or moved.
- Rewrote link resolution logic.
- New commands:
	- Clear cache for current file.
	- Clear cache for all files.
		- Calling this command will prompt for confirmation.
- Folder suggester no longer fetches all files instead of just folders.
- Added release GitHub Action.
- Updated documentation.

### Version 1.7.1

- Datacore integration improvements.
- Fixed Datacore callouts.
- Fixed aliases and permalinks not passing through when set inside note properties.
- Updated documentation.

### Version 1.7.0

- Experimental [[Settings/Integrations/Datacore|Datacore]] support.
- Updated documentation.

### Version 1.6.9

- Fixed MathJax embedding inside callouts and multi-layer embeddings.
- Updated documentation.

### Version 1.6.8

- Fixed DataviewJS queries not always returning correct data.
- Fixed MathJax collapsing to inline queries when embedded.
- Updated documentation.

### Version 1.6.7

- Fixed issues related to alias generation on non-embedded links to blocks or headings.
- Removed redundant `decodeURI` call on blobs.
- Removed redundant function calls in Dataview processor.
- Removed unused utility functions.
- Replaced many CSS rules with Obsidian CSS properties to better integrate with Obsidian themes.
- Fixed grammatical error in embed settings description.
- Expanded settings tabs to show names on desktop.
	- Tablet and mobile still only show name on the active tab.
- Updated dependencies.

### Version 1.6.6

- Re-implemented the settings modal to use built-in Obsidian functionality.
- Settings that are overridden by other settings are now automatically hidden.
- Settings modal will now remember the last settings tab opened, instead of always opening the GitHub tab.
- Added missing heading to the Frontmatter settings tab.
- Removed redundant rendering calls.
- Restructured import statements.

### Version 1.6.5

- Fixed icons in publication center not showing correctly.
- Fixed broken link in project README file.
- Removed unnecessary warning.
- Updated manifest.

### Version 1.6.4

- Fixed embedded math blocks incorrectly parsing to inlined math blocks.
- Moved all inlined styling to CSS classes.
- Changed buttons in publication center to sticky.
	- This makes the buttons always visible at the bottom of the modal, even when displaying larger tree.
- Removed unused code.
- Updated manifest.
- Updated documentation.

### Version 1.6.3

- Fixed mobile folder selector styling.

### Version 1.6.2

- Use Obsidian built-in for rendering Dataviewjs to markdown.

### Version 1.6.1

- Implemented Obsidian built-in folder suggester.
- Removed now-unused popperjs dependency.
- Moved cog loading animation styling to CSS.

### Version 1.6.0

- Fixed embedding issues when embedding blocks.
- Embeddings are now handled by Quartz Syncer instead of Quartz.
	- This behavior can be configured in the settings `Quartz > Apply embeds`.
- Added settings menu for Quartz Themes.
	- This currently does nothing, but will be used for managing and applying Obsidian themes to Quartz.
- Fixed some minor typos.
- Updated documentation.

### Version 1.5.3

- Added note counts to the publication center.
- Added tabbed settings menu.
- Updated documentation.

### Version 1.5.2

- Restored use of `innerHTML` in the Dataview compiler.
	- This only affects `dataviewjs` queries. These are an optional, opt-in component of the Dataview plugin. See [Dataview JavaScript API documentation](https://blacksmithgu.github.io/obsidian-dataview/api/intro/) for details.

### Version 1.5.1

- Addressed Obsidian's automated feedback.

### Version 1.5.0

- Added to Obsidian Community Plugin list.
- Added separate settings for configuring note properties/frontmatter.
- Added option to only pass valid Quartz properties.
	- This can be overridden by setting the new `Include all properties` option.
- Updated publication center headings to better reflect functionality.
- Cleaned up all unused and redundant functions.
- Finished up all of the essential documentation.

### Version 1.4.1

- Fixed links to embedded notes resolving to the wrong URL when deploying from a subfolder.

### Version 1.4.0

- Added support for setting a vault folder as Quartz content folder.
	- This setting is recommended for users with mixed content vaults or users who want to dedicate a specific folder to their Quartz site content.
	- Specific folder can be configured in the plugin settings.
- Added configuration option for specifying publish frontmatter key.
	- The default key is `publish`, matching Obsidian Publish's default key.
	- The frontmatter key is used to expose notes to Quartz Syncer. Any note without the specified key or eith they key set to `false`/unchecked checkbox will not show up in Quartz Syncer.
	- The key should be a boolean/Checkbox (source mode/live-preview mode respectively.)
- Added Obsidian commands for modifying a note's publication status:
	- `Quartz Syncer: Add publish flag`: adds the specified publish flag to the current note frontmatter if not already present and sets it to `true`. This exposes the note to Quartz Syncer.
	- `Quartz Syncer: Remove publish flag`: adds the specified publish flag to the current note frontmatter if not already present and sets it to `false`. This hides the note from Quartz Syncer.
	- `Quartz Syncer: Toggle publication status`: toggles the note's visibility to Quartz Syncer.
- Added support for all embed filetypes that Quartz also supports. This includes the following:
	- Note: `md`
	- Image: `png`, `jpg`, `jpeg`, `gif`, `webp`, `svg`
	- Audio (new): `mp3`, `wav`, `ogg`
	- Video (new): `mp4`, `mkv`, `mov`, `avi`
	- Document (new): `pdf`
- Added a new icon.
- Added this documention website.
- Fixed deleting multiple files in single commit.

### Version 1.3.1

- Fixed Dataview query results not displaying correctly inside nested callouts.

### Version 1.3.0

- Exposed the following options for user configuration in plugin settings view:
	- Pass frontmatter.
	- Image file compression.
	- Use permalink for Quartz URL.
	- Pass note's created date to Quartz.
	- Pass note's last modification date to Quartz.
- Fixed incorrect links to embedded notes.
- Fixed path resolution resolving to wrong path in some cases.

### Version 1.2.0

- Initial beta release as Quartz Syncer.

### Version 1.1.0

- Support for configuring Quartz path.

### Version 1.0.0

- Forked from [Ole Eskild Steensen](https://github.com/oleeskild)'s [Digital Garden plugin](https://github.com/oleeskild/obsidian-digital-garden).
