import { isInsideRange, type TextRange } from "src/compiler/textEdits";

/**
 * A table row: a line starting with `|`, optionally inside blockquotes or callouts (`> |`).
 */
const TABLE_ROW_REGEX = /^[ \t]*(?:>[ \t]?)*[ \t]*\|/;

/** A wikilink or embed on one line. */
const WIKILINK_REGEX = /!?\[\[[^[\]\n]*\]\]/g;

/**
 * Escapes the unescaped pipes inside the wikilinks of one line, so that a table does not read
 * an alias separator (`[[note|alias]]`) as a cell separator.
 *
 * @param line - The line.
 * @param isSkipped - Whether a wikilink starting at this offset in the line is left as written.
 */
function escapeWikilinkPipes(
	line: string,
	isSkipped: (offset: number) => boolean = () => false,
): string {
	return line.replace(WIKILINK_REGEX, (link, offset: number) =>
		isSkipped(offset) ? link : link.replace(/(?<!\\)\|/g, "\\|"),
	);
}

/** A code fence, optionally inside blockquotes or callouts or indented in a list. */
const FENCE_REGEX = /^[ \t]*(?:>[ \t]?)*[ \t]*(`{3,}|~{3,})/;

/**
 * Escapes the pipes inside wikilinks on every table row of `text`, outside
 * fenced code blocks: a fence holding `| [[a|b]] |` is code, written as is.
 *
 * @param text - The text.
 * @param skip - Spans of `text` left as written, such as preserved `%%comments%%`.
 * @returns The text, with the wikilinks on table rows escaped.
 */
export function escapeTableWikilinks(
	text: string,
	skip: readonly TextRange[] = [],
): string {
	let fence: string | null = null;
	let lineStart = 0;

	return text
		.split("\n")
		.map((line) => {
			const offset = lineStart;
			lineStart += line.length + 1;
			const marker = FENCE_REGEX.exec(line)?.[1];

			if (fence !== null) {
				if (
					marker &&
					marker[0] === fence[0] &&
					marker.length >= fence.length
				) {
					fence = null;
				}

				return line;
			}

			if (marker) {
				fence = marker;

				return line;
			}

			return TABLE_ROW_REGEX.test(line)
				? escapeWikilinkPipes(line, (at) =>
						isInsideRange(offset + at, skip),
					)
				: line;
		})
		.join("\n");
}

/**
 * Escapes the pipes inside wikilinks of an integration result that is inserted into `text` at
 * `index`, on the lines of the result that end up on a table row. The first line of the result
 * continues the line it is inserted into, so whether it is a row depends on that line's start.
 *
 * @param text - The text the result is inserted into.
 * @param index - Where the result goes in `text`.
 * @param result - The integration result.
 * @returns The result, with the wikilinks on table rows escaped.
 */
export function escapeInsertedTableWikilinks(
	text: string,
	index: number,
	result: string,
): string {
	if (index < 0 || !result.includes("|")) return result;

	const lineStart = text.lastIndexOf("\n", index - 1) + 1;
	const linePrefix = text.slice(lineStart, index);

	return result
		.split("\n")
		.map((line, i) => {
			const fullLine = i === 0 ? linePrefix + line : line;

			return TABLE_ROW_REGEX.test(fullLine)
				? escapeWikilinkPipes(line)
				: line;
		})
		.join("\n");
}
