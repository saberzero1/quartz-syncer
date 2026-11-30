import type { Node, Root } from "mdast";
import { SKIP, visit } from "unist-util-visit";
import { applyEdits, type TextEdit } from "src/compiler/textEdits";
import { stripVaultPath, vaultScope } from "src/utils/utils";

/** What the reference pass needs from the vault. */
export interface ReferenceContext {
	/**
	 * The vault path of the media file a link target resolves to, from the
	 * note being compiled, or null for notes, missing files and other types.
	 */
	resolveAsset(target: string): string | null;
	/** The configured vault root folder. */
	vaultPath: string;
	/**
	 * Keep `%%comments%%` exactly as written instead of removing them (the
	 * opt-in "Preserve" comment mode). Either way, nothing inside a comment
	 * is rewritten or collected for upload.
	 */
	keepComments?: boolean;
}

/** The result of {@link compileReferences}. */
export interface CompiledReferences {
	text: string;
	/** Vault paths of the media the note embeds or links to, in order. */
	assets: string[];
}

function offsets(node: Node): [number, number] | null {
	const start = node.position?.start.offset;
	const end = node.position?.end.offset;

	return start === undefined || end === undefined ? null : [start, end];
}

/** Removes the vault root folder from the start of a target, if it is there. */
function stripScope(target: string, scope: string): string {
	if (scope === "") return target;

	for (const prefix of [`${scope}/`, `${encodeURI(scope)}/`]) {
		if (target.startsWith(prefix)) return target.slice(prefix.length);
	}

	return target;
}

function safeDecode(value: string): string {
	try {
		return decodeURI(value);
	} catch {
		return value;
	}
}

/**
 * Where a wikilink's target ends in its source: at the heading `#` or the
 * alias pipe (`|`, or `\|` in a table), whichever comes first.
 */
function wikilinkTargetEnd(inner: string): number {
	const match = /\\?\||#/.exec(inner);

	return match ? match.index : inner.length;
}

/**
 * The destination of an inline link or image in its source: `[text](dest)`
 * or `[text](<dest> "title")`.
 */
function destinationSpan(
	raw: string,
): { start: number; end: number; value: string; angled: boolean } | null {
	const open = raw.lastIndexOf("](");

	if (open < 0 || !raw.endsWith(")")) return null;

	const start = open + 2;
	const rest = raw.slice(start, -1);
	const leading = rest.length - rest.trimStart().length;

	if (rest.trimStart().startsWith("<")) {
		const close = rest.indexOf(">", leading);

		if (close < 0) return null;

		return {
			start: start + leading,
			end: start + close + 1,
			value: rest.slice(leading + 1, close),
			angled: true,
		};
	}

	const body = rest.slice(leading);
	const space = body.search(/\s/);
	const length = space < 0 ? body.length : space;

	return {
		start: start + leading,
		end: start + leading + length,
		value: body.slice(0, length),
		angled: false,
	};
}

/** A destination as Markdown accepts it, keeping spaces and parentheses. */
function formatDestination(value: string, angled: boolean): string {
	return angled || /[\s()<>]/.test(value) ? `<${value}>` : value;
}

/**
 * Prepares a compiled note's references for Quartz, by editing only the
 * nodes that change and leaving the rest of the note exactly as written:
 *
 * - `%%comments%%` are removed (or, with `keepComments`, kept as written):
 *   Obsidian never shows them, and what they mention is not uploaded.
 * - Media embeds (`![[img.png]]`, `![](img.png)`) point at the file they
 *   resolve to, as published, so Quartz finds it wherever the note is.
 * - Links and media are collected for upload.
 * - Targets written with the vault root folder (`[[Blog/note]]` under root
 *   `Blog/`) lose it, as the site has no such folder.
 * - A lone `~` is escaped, so Quartz v4 (remark-gfm) does not read `H~2~O`
 *   as strikethrough; Obsidian does not, and Quartz v5 renders `\~` as `~`.
 *
 * Code blocks and inline code are never touched: they hold no nodes.
 *
 * @param tree - `text` parsed with `parseNote`.
 * @param text - The compiled note, frontmatter and integration output included.
 * @param context - Asset resolution and the vault root folder.
 * @returns The edited text and the media to upload.
 */
export function compileReferences(
	tree: Root,
	text: string,
	context: ReferenceContext,
): CompiledReferences {
	const scope = vaultScope(context.vaultPath);
	const edits: TextEdit[] = [];
	const assets: string[] = [];
	const addAsset = (path: string) => {
		if (!assets.includes(path)) assets.push(path);
	};

	visit(tree, (node) => {
		const span = offsets(node);

		if (!span) return;

		const [start, end] = span;

		switch (node.type) {
			case "comment":
				if (!context.keepComments) {
					edits.push({ start, end, text: "" });
				}

				return SKIP;

			case "wikilink": {
				const wikilink = node;
				const raw = text.slice(start, end);
				const opener = raw.startsWith("!") ? "![[" : "[[";

				if (!raw.startsWith(opener) || !raw.endsWith("]]")) return;

				const inner = raw.slice(opener.length, -2);
				const targetEnd = wikilinkTargetEnd(inner);
				const target = inner.slice(0, targetEnd);
				const asset = wikilink.path
					? context.resolveAsset(wikilink.path)
					: null;
				let newTarget = stripScope(target, scope);

				if (asset) {
					addAsset(asset);

					if (wikilink.embedded) {
						newTarget = stripVaultPath(asset, context.vaultPath);
					}
				}

				if (newTarget !== target) {
					edits.push({
						start,
						end,
						text: `${opener}${newTarget}${inner.slice(targetEnd)}]]`,
					});
				}

				return SKIP;
			}

			case "image":
			case "link": {
				const raw = text.slice(start, end);
				const destination = destinationSpan(raw);

				if (!destination) return;

				const url = node.url;
				const hashIndex = destination.value.indexOf("#");
				const anchor =
					hashIndex >= 0 ? destination.value.slice(hashIndex) : "";
				const pathPart =
					hashIndex >= 0
						? destination.value.slice(0, hashIndex)
						: destination.value;
				const asset = /^[a-z][a-z0-9+.-]*:/i.test(url)
					? null
					: context.resolveAsset(safeDecode(pathPart));
				let newValue = stripScope(pathPart, scope) + anchor;

				if (asset) {
					addAsset(asset);

					if (node.type === "image") {
						newValue =
							stripVaultPath(asset, context.vaultPath) + anchor;
					}
				}

				if (newValue !== destination.value) {
					edits.push({
						start: start + destination.start,
						end: start + destination.end,
						text: formatDestination(newValue, destination.angled),
					});
				}

				// A link's label can hold more references.
				return node.type === "image" ? SKIP : undefined;
			}

			case "text": {
				const raw = text.slice(start, end);
				const tilde = /(?<![~\\])~(?!~)/g;
				let match: RegExpExecArray | null;

				while ((match = tilde.exec(raw)) !== null) {
					const at = start + match.index;
					edits.push({ start: at, end: at, text: "\\" });
				}

				return;
			}

			default:
				return;
		}
	});

	return { text: applyEdits(text, edits), assets };
}
