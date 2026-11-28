/**
 * A table row: a line starting with `|`, optionally inside blockquotes or callouts (`> |`).
 */
const TABLE_ROW_REGEX = /^[ \t]*(?:>[ \t]?)*[ \t]*\|/;

/** A wikilink or embed on one line. */
const WIKILINK_REGEX = /!?\[\[[^[\]\n]*\]\]/g;

/**
 * Escapes the unescaped pipes inside the wikilinks of one line, so that a table does not read
 * an alias separator (`[[note|alias]]`) as a cell separator.
 */
function escapeWikilinkPipes(line: string): string {
	return line.replace(WIKILINK_REGEX, (link) =>
		link.replace(/(?<!\\)\|/g, "\\|"),
	);
}

/**
 * Escapes the pipes inside wikilinks on every table row of `text`.
 */
export function escapeTableWikilinks(text: string): string {
	return text
		.split("\n")
		.map((line) =>
			TABLE_ROW_REGEX.test(line) ? escapeWikilinkPipes(line) : line,
		)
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
