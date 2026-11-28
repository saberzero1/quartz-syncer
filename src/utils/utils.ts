import {
	sanitizeHTMLToDom,
	htmlToMarkdown,
	normalizePath,
	Platform,
} from "obsidian";

export interface PathRewriteRule {
	from: string;
	to: string;
}

/**
 * Generates a URL path from a file path.
 * If slugifyPath is true, it will slugify the path segments.
 * If slugifyPath is false, it will return the path as is without the file extension.
 *
 * @param filePath - The file path to generate the URL path from.
 * @param slugifyPath - Whether to slugify the path segments (default is true).
 * @returns The generated URL path.
 */
function generateUrlPath(filePath: string, slugifyPath = true): string {
	if (!filePath) {
		return filePath;
	}

	const extensionLessPath = filePath.includes(".")
		? filePath.substring(0, filePath.lastIndexOf("."))
		: filePath;

	if (!slugifyPath) {
		return extensionLessPath + "/";
	}

	return (
		extensionLessPath
			.split("/")
			.map((x) => slugifySegment(x))
			.join("/") + "/"
	);
}

function slugifySegment(value: string): string {
	const normalized = value
		.normalize("NFKD")
		.replace(/[\u0300-\u036f]/g, "")
		.replace(/[^A-Za-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "");
	return normalized || value;
}

/**
 * Generates a SHA1 hash for a blob content.
 * The content is prefixed with the header "blob \{byteLength\}\0".
 *
 * Binary content must be passed as raw bytes. Decoding it to a string first
 * replaces invalid UTF-8 sequences, which yields a hash that never matches the
 * bytes actually stored on disk.
 *
 * @param content - The content of the blob to hash, as text or raw bytes.
 * @returns The SHA1 hash of the blob content.
 */
async function generateBlobHash(content: string | Uint8Array): Promise<string> {
	const encoder = new TextEncoder();
	const contentBytes =
		typeof content === "string" ? encoder.encode(content) : content;
	const length = contentBytes.byteLength;
	const header = encoder.encode(`blob ${length}\0`);
	const combined = new Uint8Array(header.length + contentBytes.length);
	combined.set(header, 0);
	combined.set(contentBytes, header.length);
	const hashBuffer = await crypto.subtle.digest("SHA-1", combined);

	return Array.from(new Uint8Array(hashBuffer))
		.map((b) => b.toString(16).padStart(2, "0"))
		.join("");
}

/**
 * Wraps a value around a given size.
 * This is useful for circular arrays or when you want to ensure the value stays within a certain range.
 *
 * @param value - The value to wrap around.
 * @param size - The size of the range to wrap around.
 * @returns The wrapped value.
 */
const wrapAround = (value: number, size: number): number => {
	return ((value % size) + size) % size;
};

/**
 * Returns a rewrite rule for the given vault path.
 * The rule rewrites the vault path to the root path ("/").
 *
 * @param vaultPath - The path of the vault to rewrite.
 * @returns A PathRewriteRule object with the from and to properties.
 */
function getRewriteRules(vaultPath: string): PathRewriteRule {
	return { from: vaultPath, to: "/" };
}

/**
 * Returns the syncer path for a note based on the provided vault path and rewrite rules.
 * If the vault path starts with the 'from' part of the rules, it replaces it with the 'to' part.
 * If the resulting path starts with a "/", it removes it.
 *
 * @param vaultPath - The path of the vault to rewrite.
 * @param rules - The PathRewriteRule object containing 'from' and 'to' properties.
 * @returns The rewritten path for the note.
 */
function getSyncerPathForNote(
	vaultPath: string,
	rules: PathRewriteRule,
): string {
	const { from, to } = rules;

	if (vaultPath && vaultPath.startsWith(from)) {
		const newPath = vaultPath.replace(from, () => to);

		// remote leading slash if to = ""
		if (newPath.startsWith("/")) {
			return newPath.replace("/", "");
		}

		return newPath;
	}

	return vaultPath;
}

/**
 * Removes a leading forward slash from a path string if present.
 */
export function removeLeadingSlash(path: string): string {
	return path.startsWith("/") ? path.slice(1) : path;
}

/**
 * Reduces a configured vault root folder to a bare, slash-free scope.
 *
 * Every vault-path operation derives from this so they cannot disagree about
 * what the user configured. `/`, `""`, `.` and `./` all mean the whole vault
 * and collapse to `""`.
 *
 * @param vaultPath - The configured subfolder, in any of its accepted spellings.
 * @returns The folder without surrounding slashes or dots, or `""` for the whole vault.
 */
export function vaultScope(vaultPath: string): string {
	return vaultPath.replace(/^[/.]+|\/+$/g, "");
}

/**
 * Reports whether a vault-relative path sits inside the configured vault
 * subfolder.
 *
 * A bare `startsWith` check is wrong here: with `vaultPath` set to `notes` it
 * also matches `notes-old/a.md`. Comparison happens on path boundaries so only
 * the folder itself and its descendants qualify. Leading slashes are stripped
 * from both sides first, because `vaultPath` is user-entered and may be written
 * as `/vault` while `TFile.path` is vault-relative.
 *
 * @param path - The path to test.
 * @param vaultPath - The configured subfolder. `/`, `""`, or `.` mean the whole vault.
 * @returns True when the path lies within the configured subfolder.
 */
export function isWithinVaultPath(path: string, vaultPath: string): boolean {
	const scope = vaultScope(vaultPath);

	if (scope === "") return true;

	const target = path.replace(/^\/+/, "");

	return target === scope || target.startsWith(`${scope}/`);
}

/**
 * Removes the configured vault root folder from a vault-relative path.
 *
 * Matching happens on path boundaries, so `notes` never strips a prefix off
 * `notes-old/a.md`, and the separator is removed with the folder so no leading
 * slash survives to reach {@link PathMapper.toRepoPath}. Paths outside the
 * configured folder are returned untouched.
 *
 * @param path - The vault-relative path to strip.
 * @param vaultPath - The configured subfolder, in any accepted spelling.
 * @returns The path relative to the configured folder.
 */
export function stripVaultPath(path: string, vaultPath: string): string {
	const scope = vaultScope(vaultPath);

	if (scope === "") return path;

	const target = path.replace(/^\/+/, "");

	if (target === scope) return "";

	if (target.startsWith(`${scope}/`)) return target.slice(scope.length + 1);

	return path;
}

/**
 * Converts user input for the vault root folder into its stored form.
 *
 * @param input - Raw text entered by the user.
 * @returns `/` for the whole vault, otherwise the folder with a trailing slash.
 */
export function normalizeVaultPath(input: string): string {
	const scope = vaultScope(normalizePath(input.trim()));

	if (scope === "") return "/";

	return `${scope}/`;
}

/**
 * Escapes special characters in a string for use in a regular expression.
 * This is useful to prevent regex injection attacks or unintended matches.
 *
 * @param string - The string to escape.
 * @returns The escaped string.
 */
function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); // $& means the whole matched string
}

/**
 * Fixes SVG elements for XML serialization by ensuring that style tags are not self-closed.
 * This is necessary because XMLSerializer tends to self-close empty style tags, which can cause issues.
 *
 * @param svgElement - The SVG element to fix.
 */
function fixSvgForXmlSerializer(svgElement: SVGSVGElement): void {
	// Insert a comment in the style tags to prevent XMLSerializer from self-closing it during serialization.
	const styles = svgElement.getElementsByTagName("style");

	if (styles.length > 0) {
		for (let i = 0; i < styles.length; i++) {
			const style = styles.item(i);
			if (!style) {
				continue;
			}

			if (!style.textContent?.trim()) {
				style.textContent = "/**/";
			}
		}
	}
}

/**
 * Sanitizes a permalink by ensuring it starts with a "/" and does not end with a "/".
 * This is useful for ensuring consistent permalink formatting.
 *
 * @param permalink - The permalink to sanitize.
 * @returns The sanitized permalink.
 */
function sanitizePermalink(permalink: string): string {
	if (permalink.endsWith("/")) {
		permalink = permalink.slice(0, -1);
	}

	if (!permalink.startsWith("/")) {
		permalink = "/" + permalink;
	}

	return permalink;
}

/**
 * Checks if a plugin is enabled in Obsidian.
 * It checks both the exact plugin ID and the lowercase version of it.
 *
 * @param pluginId - The ID of the plugin to check.
 * @returns True if the plugin is enabled, false otherwise.
 */
function isPluginEnabled(pluginId: string): boolean {
	const plugins = (
		window as {
			app?: { plugins?: { enabledPlugins?: Set<string> } };
		}
	).app?.plugins?.enabledPlugins;

	if (!plugins) {
		return false;
	}

	return plugins.has(pluginId) || plugins.has(pluginId.toLowerCase());
}

/**
 * Cleans a query result in Markdown format.
 * It decodes URI escape characters, rewrites tag links, removes `.md` extensions from file links,
 * and rewrites Markdown links to use the Obsidian wikilinks format.
 *
 * @param markdown - The Markdown string to clean.
 * @returns The cleaned Markdown string.
 */
function cleanQueryResult(markdown: string): string {
	// Strip leading YAML frontmatter blocks that appear when dataview
	// embeds render full notes (the frontmatter leaks into HTML output).
	markdown = markdown.replace(/^---\n[\s\S]*?\n---\n?/, "");

	// Replace URI escape characters with their actual characters. A `%` that does not start
	// an escape (`50%`) makes decodeURI throw; keep the text as it is then.
	try {
		markdown = decodeURI(markdown);
	} catch {
		// Not URI-encoded.
	}

	// Rewrite tag links
	markdown = markdown.replace(
		/\[#([^\]]+)\]\(#([^)]+)\)/g,
		`<a href="tags/$2" class="tag-link">$1</a>`,
	);

	// Convert `#tag` to `<a href="tags/tag" class="tag-link">tag</a>`
	markdown = markdown.replace(
		/#([\w\\/]+)/g,
		`<a href="tags/$1" class="tag-link">$1</a>`,
	);

	// remove `.md` extension from file links
	markdown = markdown.replace(/(\[.*?\]\()(.+?)\.md(\))/g, "$1$2$3");

	// rewrite markdown links to use the Obsidian wikilinks format
	markdown = markdown.replace(/\[([^\]]+)\]\(([^)]+)\)/g, "[[$2|$1]]");

	return markdown.trim();
}

/**
 * Delays the execution of a promise until a specific selector is observed in the DOM.
 * It uses a MutationObserver to watch for changes in the specified HTMLDivElement.
 * If the element with the specified selector is found, it resolves the promise.
 * If the element is not found within the specified milliseconds, it rejects the promise with a timeout error.
 *
 * @param div - The HTMLDivElement to observe for the presence of a `.statblock` element.
 * @param selector - The CSS selector to observe for changes in the div.
 * @param timeout - The number of milliseconds to delay.
 * @param interval - The interval to keep chacking after the selector is found.
 * @returns A promise that resolves after the specified delay.
 */
function renderPromise(
	div: HTMLDivElement,
	selector: string,
	timeout: number = 5000,
	interval: number = 500,
): Promise<void> {
	return new Promise<void>((resolve, reject) => {
		let intervalTimer: number;

		const clearIntervalTimer = () => {
			window.clearTimeout(intervalTimer);
		};

		const observer = new MutationObserver(() => {
			clearIntervalTimer();

			intervalTimer = window.setTimeout(() => {
				cleanUp();
				resolve();
			}, interval);

			/*
			if (div.querySelector(selector)) {
				observer.disconnect();
				resolve();
			}
			*/
		});

		const cleanUp = () => {
			observer.disconnect();
			clearIntervalTimer();
			window.clearTimeout(timeoutTimer);
		};

		observer.observe(div, { childList: true, subtree: true });

		const timeoutTimer = window.setTimeout(() => {
			cleanUp();
			reject(new Error(`Timeout waiting for selector: ${selector}`));
		}, timeout);
	});
}

/**
 * Surrounds the input with a callout block.
 * The depth of the callout block is determined by the depth parameter.
 *
 * @param input - The input text to surround with a callout block.
 * @param depth - The depth of the callout block (default is 1).
 * @returns The input text surrounded by a callout block.
 */
function surroundWithCalloutBlock(input: string, depth: number = 1): string {
	const tmp = input.split("\n");

	const calloutSymbol = "> ".repeat(depth);

	// The first line continues the callout line the query started on, which already has
	// its `>` markers. No space is added before it: a table header indented past the
	// delimiter row (`>  | a |` over `> | --- |`) is not a table in Obsidian.
	return tmp.join(`\n${calloutSymbol}`);
}

/**
 * Checks if a query is inside a callout block.
 * Removes the callout symbols and re-join sanitized parts.
 * Also returns the boolean that indicates if the query was inside a callout.
 *
 * @param query - The query to sanitize.
 * @returns
 */
function sanitizeQuery(query: string): {
	isInsideCalloutDepth: number;
	finalQuery: string;
} {
	let isInsideCalloutDepth = 0;
	const parts = query.split("\n");
	const sanitized: string[] = [];

	for (const part of parts) {
		let depthPivot = 0;

		if (part.startsWith(">")) {
			depthPivot += 1;
			let intermediate = part.substring(1).trim();

			while (intermediate.startsWith(">")) {
				intermediate = intermediate.substring(1).trim();
				depthPivot += 1;
			}
			sanitized.push(intermediate);
		} else {
			sanitized.push(part);
		}
		isInsideCalloutDepth = Math.max(isInsideCalloutDepth, depthPivot);
	}
	let finalQuery = query;

	if (isInsideCalloutDepth > 0) {
		finalQuery = sanitized.join("\n");
	}

	return { isInsideCalloutDepth, finalQuery };
}

/**
 * Sanitizes HTML content to a string.
 * It removes unwanted elements, cleans internal links, converts callouts to Quartz-compatible format,
 * and unwraps the container to remove unnecessary wrapper elements.
 *
 * @param div - The HTMLDivElement containing the HTML content to sanitize.
 * @param serializer - The XMLSerializer used to serialize the sanitized HTML back to a string.
 * @returns The sanitized HTML as a string.
 */
function sanitizeHTMLToString(
	div: HTMLDivElement,
	serializer: XMLSerializer,
): string {
	const styleTags = div.querySelectorAll("style");

	// Let Obsidian handle the sanitization
	const sanitizedHtml = sanitizeHTMLToDom(div.innerHTML);

	let container = createDiv();
	container.appendChild(sanitizedHtml);

	removeUnwantedElements(container, "link, meta, title");

	// Remove unwanted attributes from internal links
	const internalLinks = container.querySelectorAll(
		"a.internal-link, a.tag, a:not(.external-link):not(.internal-link):not(.tag)",
	);

	if (internalLinks.length > 0) {
		cleanAnchorLinks(container);
	}

	// Convert callouts Quartz-compatible format
	container = convertCallouts(container);

	// Unwrap the container to remove any unnecessary wrapper elements
	container = unwrap(container);

	const classes = container.classList;
	const classList = Array.from(classes);

	const markdownableClasses = ["datacore-table", "datacore-list"];

	const markdownableTagNames = [
		"p",
		//"blockquote",
		"h1",
		"h2",
		"h3",
		"h4",
		"h5",
		"h6",
		"ul",
		"ol",
		"li",
		"table",
		"thead",
		"tbody",
		"tr",
		"td",
		"th",
	];

	// Return markdown version if it contains any of the classes
	// This is useful for HTML that has a markdown representation
	if (
		(classList.length > 0 &&
			classList.some((cls) => markdownableClasses.includes(cls))) ||
		markdownableTagNames.includes(container.tagName.toLowerCase())
	) {
		const result = htmlToMarkdown(container) || "";

		return cleanQueryResult(result);
	}

	styleTags.forEach((styleTag) => {
		container.append(styleTag);
	});

	cleanDatacoreAttributes(container);

	// Serialize the sanitized HTML back to a string
	const serializedHtml = serializer.serializeToString(container);

	return serializedHtml.replace(' xmlns="http://www.w3.org/1999/xhtml"', "");
}

function cleanDatacoreAttributes(container: HTMLDivElement): void {
	const datacoreAttributes = ["__source", "__self"];

	const elements = container.querySelectorAll(
		`${datacoreAttributes.map((attr) => `[${attr}]`).join(", ")}`,
	);

	elements.forEach((element) => {
		datacoreAttributes.forEach((attr) => {
			element.removeAttribute(attr);
		});
	});
}

function convertCallouts(container: HTMLDivElement): HTMLDivElement {
	const callouts = container.querySelectorAll(".callout");

	if (callouts.length === 0) {
		return container;
	}

	callouts.forEach((callout) => {
		const blockquote = createEl("blockquote");

		// Map 'data-callout-fold' to the proper Quartz class
		if (callout.hasAttribute("data-callout-fold")) {
			if (callout.getAttribute("data-callout-fold") === "-") {
				blockquote.classList.add("is-collapsed");
			}

			callout.setAttribute("data-callout-fold", "");
		}

		if (!callout.hasAttribute("data-callout")) {
			// If the callout does not have a 'data-callout' attribute, we assume it's a default callout
			// In Quartz, the default callout is a note
			callout.setAttribute("data-callout", "note");
		}

		// Copy attributes from callout to blockquote
		for (let index = 0; index < callout.attributes.length; index++) {
			if (callout.attributes.item(index) !== null) {
				blockquote.setAttribute(
					callout.attributes.item(index)!.name,
					callout.attributes.item(index)!.value || "",
				);
			}
		}

		blockquote.replaceChildren(
			...Array.from(callout.childNodes, (n) => n.cloneNode(true)),
		);

		blockquote.classList.remove("datacore");

		// Add '.callout-content-inner' wrapper div to '.callout-content' if it exists
		// This is to ensure that the content is wrapped correctly for Quartz compatibility
		const calloutContent = blockquote.querySelector(".callout-content");

		if (calloutContent) {
			const innerWrapper = createDiv();
			innerWrapper.classList.add("callout-content-inner");

			const clonedNodes = Array.from(calloutContent.childNodes).map(
				(node) => node.cloneNode(true),
			);
			innerWrapper.replaceChildren(...clonedNodes);

			calloutContent.replaceChildren();
			calloutContent.appendChild(innerWrapper);
		}

		// Replace 'div.callout-fold' with 'div.callout-fold-icon'
		const calloutFold = blockquote.querySelector(".callout-fold");

		if (calloutFold) {
			calloutFold.classList.replace("callout-fold", "fold-callout-icon");
			const innerSVG = calloutFold.querySelector("svg");

			// Remove the 'svg' element from 'div.callout-fold-icon'
			if (innerSVG) {
				calloutFold.removeChild(innerSVG);
			}
		}

		// Add 'div.callout-icon' to 'div.callout-title' if it exists
		// This is to ensure that the icon is wrapped correctly for Quartz compatibility
		const calloutTitle = blockquote.querySelector(".callout-title");

		if (
			calloutTitle &&
			calloutTitle.children &&
			calloutTitle.children.length > 0
		) {
			const firstChild = calloutTitle.children[0];
			if (!firstChild) {
				return;
			}
			if (firstChild.classList.contains("callout-icon")) {
				return;
			}
			const icon = createDiv();
			icon.classList.add("callout-icon");
			calloutTitle.prepend(icon);
		}

		callout.replaceWith(blockquote);
	});

	return container;
}

function cleanAnchorLinks(container: HTMLDivElement): void {
	const internalLinks = container.querySelectorAll(
		"a.internal-link, a.tag, a:not(.external-link):not(.internal-link):not(.tag)",
	);

	internalLinks.forEach((link) => {
		link.removeAttribute("target");
		link.removeAttribute("rel");
		link.removeAttribute("data-href");

		if (link.hasAttribute("href")) {
			if (link.getAttribute("href")?.startsWith("http")) {
				link.classList.add("external-link");
			} else {
				link.classList.add("internal-link");
			}
		}
	});
}

/**
 * Removes unwanted elements from the container based on the provided selector.
 * This is useful for cleaning up the HTML content by removing scripts, styles, and other unwanted elements.
 *
 * @param container - The HTMLDivElement containing the elements to remove.
 * @param selector - The CSS selector for the elements to remove.
 */
function removeUnwantedElements(
	container: HTMLDivElement,
	selector: string,
): void {
	const elements = container.querySelectorAll(selector);

	elements.forEach((element) => {
		element.remove();
	});
}

function unwrap(container: HTMLDivElement): HTMLDivElement {
	// Remove wrapper elements that might have been added by Obsidian
	while (
		container.attributes.length === 0 &&
		container.children.length === 1
	) {
		const child = container.firstElementChild;

		if (child) {
			container.replaceWith(child);
			container = child as HTMLDivElement;
		} else {
			break; // No more children to unwrap
		}
	}

	return container;
}

/**
 * Creates an image element with the SVG embedded as a data URL.
 *
 * @param svgElement - The SVG element to embed in the image.
 * @returns The image element with the SVG embedded as a data URL.
 */
function svgToData(svgElement: SVGSVGElement): string {
	const serializer = new XMLSerializer();
	const svgString = serializer.serializeToString(svgElement);

	const encodedData = Buffer.from(svgString).toString("base64");

	return `data:image/svg+xml;base64,${encodedData}`;
}

/**
 * Run an async function over items with bounded concurrency.
 * Items are processed in chunks; within each chunk, all items run in parallel.
 *
 * @param items - The items to process.
 * @param fn - The async function to apply to each item.
 * @param concurrency - Maximum number of items to process in parallel (default 10).
 * @returns A flat array of results in the same order as the input items.
 */
async function batchParallel<T, R>(
	items: T[],
	fn: (item: T) => Promise<R>,
	concurrency = 10,
	onProgress?: (completed: number, total: number) => void,
): Promise<R[]> {
	const results: R[] = [];
	const total = items.length;

	for (let i = 0; i < total; i += concurrency) {
		const chunk = items.slice(i, i + concurrency);
		const chunkResults = await Promise.all(chunk.map(fn));
		results.push(...chunkResults);

		if (onProgress) {
			onProgress(Math.min(i + concurrency, total), total);
		}

		// Yield to the event loop so the UI can repaint progress updates.
		await new Promise((resolve) => window.setTimeout(resolve, 0));
	}

	return results;
}

/**
 * Concurrency for resolving media links, where a unit of work may be a compile.
 *
 * Must stay a function: the platform flag is reassigned by tests, so a module
 * constant would capture the wrong value at import time.
 *
 * @returns The maximum number of notes to resolve in parallel.
 */
function mediaResolveConcurrency(): number {
	return Platform.isMobileApp ? 2 : 5;
}

export {
	generateBlobHash,
	generateUrlPath,
	wrapAround,
	getRewriteRules,
	getSyncerPathForNote,
	escapeRegExp,
	fixSvgForXmlSerializer,
	sanitizePermalink,
	isPluginEnabled,
	cleanQueryResult,
	renderPromise,
	sanitizeHTMLToString,
	surroundWithCalloutBlock,
	sanitizeQuery,
	removeUnwantedElements,
	svgToData,
	batchParallel,
	mediaResolveConcurrency,
};
