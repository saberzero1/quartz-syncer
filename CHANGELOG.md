# Changelog

## Unreleased

### Upgrade notes

"Publish to", "Local Quartz repo path", "Enable system commands", "Auto-publish interval" and "Remote fetch interval" are now stored per device. Each device starts from the value in its synced settings the first time it runs this version, so check "Publish to" and the repository path on each device after upgrading.

Cache databases are now scoped per vault. Obsidian shares IndexedDB across an installation, so two vaults could previously share a repository clone or a compiled-output cache — the first could let two vaults publishing to the same remote overwrite each other's staged commits, and the second could serve one vault's compiled output to another.

As a result, the first publish after upgrading performs a one-time re-clone of the Quartz repository and a one-time recompile of published notes. Both happen lazily on first use rather than at startup, but large vaults and large repositories will notice the delay once. Databases from earlier versions are left in place so that downgrading still works.

### Security
- Images and files that a note mentions only inside a `%%comment%%` are no longer uploaded with it. The comment itself was removed from the published note, but Obsidian lists the embeds and links inside comments, and Syncer uploaded their files to the repository, where anyone with access to it (or a public site, at its path) could see them. Check your repository for files you only referenced in comments
- Notes protected with a `password` are now published with it, so Quartz's encrypted-pages plugin encrypts them. With "Include all properties" off (the default), `password` and `unlisted` were dropped, and a protected note was published unencrypted and listed. `password`, `unlisted` and `stealth` are now always published when set. Check any published note that has a `password`: earlier versions published its content in plain text, and it stays in the repository's history

### Added
- "Publish all changes" command: publishes every new and changed note, with its linked media, without opening the Publication Center. It asks first, showing the number of new notes, changed notes and linked media files; turn off "Confirm before publishing all changes" to publish directly. It never deletes, and refuses with the reason when no destination is configured (#139)
- "Preselect new and changed notes" setting (off by default): the Publication Center opens with every new and changed note selected. Notes you unselect stay unselected across status refreshes (#139)
- "Add publication flag", "Remove publication flag" and "Toggle publication flag" commands: set, clear or toggle the publish property on the active note from the command palette (also on mobile). They share their code with the `mark` CLI command. The 2.2.0 documentation said these v1 commands were gone
- "Clear cache" setting (Performance): discards this vault's cached compilation results; notes are recompiled on the next publish or status check
- `plugin` CLI command: `install` takes `from-config` (install every plugin declared in the config), `latest` (resolve to the latest version instead of the pinned one) and `clean` (remove installed plugins first)
- Quartz Hub plugin browser: hides plugins built into Quartz 5.1 and marks deprecated ones (registry `builtin`/`deprecated` fields), checks plugins against the site's Quartz version, recognises installed plugins by npm or GitHub source, keeps the config that `quartz plugin add` wrote, and uses the registry's defaults
- Operability facade action `pub.publishAllChanges` (requires `confirm: true`), running the same code as the command against a fresh status

### Changed
- Auto-publish no longer deletes notes from the site, as the documentation already said. A note only counts as deleted because it is on the site but not publishable on this device right now, which a half-typed vault root folder, a changed publish key or notes Obsidian Sync has not delivered yet also cause, and auto-publish then removed those pages unseen. Delete from the Publication Center or with `sync force`

### Fixed
- When no note is publishable but the site has notes, the Publication Center no longer just lists every note as deleted. It explains the likely cause (a vault root folder that does not exist or holds no notes, notes marked for publishing outside it, or a publish key no note sets as written) and turns Delete off, since one click would have removed the whole site. `status` reports the same as a warning, and `sync force` refuses to delete (#136)
- With Obsidian Sync syncing plugin settings, one device no longer overwrites another's local repository path, publish destination, system-command permission or intervals. Those settings are kept per device, outside the synced `data.json` (#136)
- Settings changed on another device and delivered by Obsidian Sync take effect without restarting Obsidian, and starting Obsidian no longer rewrites `data.json` when nothing changed, so a device starting with an older copy no longer pushes it over the newer one (#136)
- Query output stays inside the callout, blockquote or list item its query is written in, for every integration: DataviewJS, Datacore, Fantasy Statblocks and Auto Card Link as well as Dataview, and in list items and callouts inside list items as well as callouts. Before, a list query's results after the first fell out of the list item, a query in a callout inside a list item was published as its code, and card links and statblocks in a callout got the callout's `>` markers in their YAML
- "Allow large full clones" now applies to publishing and the Publication Center, not only to the connection test and the CLI. With it on, publishing kept refusing a large repository on a Git server that cannot do partial clones
- Auto-publish failures are shown. A rejected push, an expired token, notes it had to skip or a failed orphan cleanup were only logged, so auto-publish could fail on every run unnoticed. Each distinct problem is shown once, and again if it comes back after a successful publish
- With a vault root folder set, media that notes link to is no longer listed as orphaned. "Automatically clean orphaned media" deleted it from small sites, and the Publication Center listed it as unlinked and did not select it with its notes
- With a vault root folder set, deleting a note whose path starts with the folder's name (a stray `content/content/x.md` under root `content/`) deletes that file rather than `content/x.md`, and its diff compares against the right file
- An unnormalised vault root folder setting (`Blog` or `/Blog/` from older versions) no longer publishes media outside its folder, nor strips a `Blog` prefix off `Blog-old/`
- Fantasy Statblocks statblocks are published rendered again, not as their code block (#149). Since 2.0.0, Syncer looked for the plugin under the wrong ID and never saw it as enabled
- An image in the vault named by `image` or `cover` (Obsidian Publish) or `socialImage`, as a wikilink, path or file name, is published with the note, and `socialImage` points at its published path. Before, the image was not uploaded and Quartz looked for it in `quartz/static/`. Needs `@quartz-community/og-image` with content-folder images (quartz-community/og-image#17) for the link preview to use it
- Notes are published as written. Syncer no longer parses a note and writes it back out, which reformatted it and broke some of it: `2*3*4` and `snake_case` words became broken emphasis, hard line breaks (two trailing spaces, or `\`) were dropped, tables were re-aligned, and code blocks were changed (`\[^…]` lost its backslash, `|` in a table row gained one). Only what has to change is edited, in place: frontmatter, query output, comments, embed paths and vault root folder prefixes. A single `~` is still published as `\~`, so Quartz v4 does not read `H~2~O` as strikethrough. The first publish after upgrading changes most published notes once
- An embed inside a code block is no longer rewritten instead of the real embed after it
- A Markdown image whose path has spaces (`![](My%20Image.png)`) is published as an image, not as text
- A Dataview, Datacore, statblock or card-link query shown inside a code block, or inside a `%%comment%%`, is no longer run and replaced; an identical query after it is replaced instead
- Frontmatter in notes with Windows (CRLF) line endings is replaced rather than published twice, and a `---` block after leading blank lines is no longer taken for frontmatter, as in Obsidian
- Links and images that query output renders are published and rewritten like the note's own
- Wikilinks with an alias returned by a Dataview or Datacore query in a table cell, including tables in callouts, no longer split the cell (#151, #154)
- A Dataview table query inside a callout is published as a table rather than as text
- Dataview fields no longer swallow text across lines, are no longer read from frontmatter or code, and no longer leak into Obsidian's cached frontmatter (#152)
- Dataview field keys and values are trimmed when published as properties, as Dataview reads them: `(x:: value )` gives `x: value`, not `"value "`, and a field with only spaces as its value is left out
- `$$`, `$&` and similar sequences in Dataview, Datacore and Fantasy Statblocks output are published as written
- DataviewJS output containing a bare `%` is no longer published as the raw query
- Notes without frontmatter are published with the compiled frontmatter (`publish: true` and, when enabled, dates), so Quartz no longer leaves them out of the site
- Generated permalinks ("Use permalink") no longer include the `.md` extension, which moved pages to `…/note.md` on Quartz 5.1+
- Media that a note links to (`[[report.pdf]]`, `[report](report.pdf)`), not only media it embeds, is published with the note, so the link is no longer broken
- note-properties' per-note `quartz-properties` and `quartz-properties-collapse` overrides are always published
- Cloning a Quartz site from Quartz Hub runs `npx quartz plugin install` after `npm install`, so the new site can build; before, its plugins (installed into the git-ignored `.quartz/`) were missing
- Quartz Hub checks the installed Node.js against the site's `engines.node` (or Quartz 5.3's `>=22.22`), comparing the minor version too, and shows it on the Overview tab. Preview, build, upgrade, the CLI `quartz-build` and `upgrade` commands and cloning a site refuse to start on an older Node.js with a clear message instead of failing inside `npx quartz`
- Another system command (such as Quartz Hub's binary detection, a second upgrade or the preview server) no longer kills a running Quartz upgrade or restore; it is refused until the upgrade finishes. The preview server is stopped before an upgrade or restore starts, and disabling the plugin leaves a running upgrade to finish
- A Quartz upgrade is judged by the site, not by `npx quartz upgrade`'s exit code (it exits 0 when the pull fails or conflicts): Quartz Syncer compares the `package.json` version before and after, and reports merge conflicts (with the files and how to `git merge --abort`), a failed pull, and content left in `.quartz-cache/content-cache`, which Quartz Hub offers to restore with a new "Restore content" action. An upgrade no longer starts while a previous one's content stash or a merge is pending, since `quartz upgrade` would overwrite that stash
- A Quartz upgrade started from Quartz Hub can no longer be cancelled half-way: the output window has no Cancel button, and closing it leaves the upgrade running and reports the outcome in a notice
- Quartz upgrade, build, restore and `plugin install --latest` run without a time limit; upgrade and build were killed after 30 seconds, and an upgrade killed while it pulls leaves the site's `content` folder in `.quartz-cache/content-cache`
- Quartz Hub's "Update" button (now "Upgrade") and the `upgrade` CLI command run `npx quartz upgrade`; they ran `npx quartz update`, which on Quartz 5.0 only updates plugins
- Compiling long notes with many tables or lists uses far less memory (remark-obsidian 2.2.6)
- Publishing to Quartz v4 repositories is now explicitly supported; v5-only site management is refused with a clear message instead of failing confusingly
- Vault changes to several notes within one debounce window no longer drop all but the last note from background compilation
- Compilation queue no longer rescans and re-sorts on every insertion, and no longer processes the same file twice concurrently
- Disabling the cache no longer leaves cached reads and writes active during publishing, and media-link tracking now works with the cache disabled
- Publish status no longer walks every note's media links twice
- A repository read that is superseded by a publish no longer repopulates the remote tree cache with pre-publish state
- Removed the v1 migration notice's cache cleanup, which matched live repository clones rather than the caches it claimed to remove

## 2.0.0

### Architecture
- Rebuilt from the ground up for performance and reliability
- Git transport: forked isomorphic-git (`saberzero1/isomorphic-git`) with GC/pack repacking and `requestUrl()` HTTP transport
- UI: vanilla Obsidian APIs (removed Svelte dependency)
- Settings: Obsidian 1.13 declarative settings API (searchable, validated)
- Tests: migrated from Jest to Vitest (unit), WebdriverIO (E2E), Playwright (Quartz integration)
- Minimum Obsidian version: 1.13.0
- Replaced `localspace` with custom 80-line IndexedDBStore (saves 68KB)
- Replaced VaultFsAdapter with LightningFS for isomorphic-git filesystem

### Added
- Background pre-compilation: notes compile on vault change, Publication Center opens instantly
- Smart cache invalidation: Dataview/Datacore revision tracking for dynamic content
- Remote tree caching: periodic background fetch of remote repo state (configurable, default 60s)
- Zero-config onboarding wizard (GitHub): create repo from Quartz template, enable Pages, configure plugin
  - Repo name validation and availability pre-check
  - Private/public toggle with GitHub Pro hint
  - User-friendly error messages for GitHub API errors
- Auto-publish timer (desktop only)
- Encrypted token storage via electron.safeStorage (desktop) with SecretStorage fallback (mobile)
- Diff viewer with split/unified modes and scroll synchronization
- 12 CLI commands for terminal automation
- Quartz v5 npm plugin management (list, add, remove, update, registry browse)
- Quartz v5 site configuration read/write with schema validation
- ProcessRunner for desktop system binary execution (git, npm, npx, node)
- Publisher pauses background compilation during publish to prevent cache contention
- Settings changes invalidate cached Publisher instance (fresh PathMapper, RemoteTreeCache)

### Changed
- CompilationQueue: added pause/resume, deduplication, onStatusChange callback
- BackgroundEngine: full rewrite with CompilationQueue integration, Dataview/Datacore event listeners, focused-file skip, startup pre-warm, startup noise guard
- DataStore: added dataviewRevision/datacoreRevision tracking, trustDynamicCache parameter
- Publisher: uses RemoteTreeCache, pauses/resumes CompilationQueue, trusts dynamic cache from background engine
- Onboarding wizard: typed error mapping (ConflictError, AuthError, NotFoundError, NetworkError, RateLimitError), client-side name validation, v5 default branch fallback

### Removed
- Svelte dependency
- localspace dependency (replaced by custom IndexedDBStore)
- Jest test runner (replaced by Vitest)

### Performance
- Publication Center: compile phase reduced from ~3600ms to ~2ms with warm cache
- Remote tree fetch: cached with configurable interval, ~0ms on cache hit vs ~400ms network
- Background compilation: concurrency 1 with setTimeout(0) yielding, batched pre-warm (10 files/50ms)
- Active file skipped during background compilation to avoid UI interference

### Migration
- Settings automatically migrate from v1
- Old LightningFS cache can be cleaned up via the migration notice on first v2 load
- Quartz upstream upgrade temporarily requires manual `npx quartz update`
- First stable release should be 2.0.1 (not 2.0.0) to avoid BRAT semver upgrade trap
