import remarkObsidian from "@quartz-community/remark-obsidian";
import type { Root } from "mdast";
import { visit } from "unist-util-visit";
import remarkParse from "remark-parse";
import { unified } from "unified";

/** A replacement of `text.slice(start, end)`; `start === end` inserts. */
export interface TextEdit {
	start: number;
	end: number;
	text: string;
}

/** A span of a note's text, as character offsets. */
export type TextRange = readonly [start: number, end: number];

// remark-obsidian's default `legacy` preset replaces remark-parse's parser and
// reads a note as Obsidian does. `keepComments` keeps `%%` comments as nodes,
// so they can be found and removed.
const parser = unified()
	.use(remarkParse)
	.use(remarkObsidian, { keepComments: true });

/**
 * Parses a note as Obsidian reads it. Every node carries its offsets in
 * `text`, which is what lets the compiler change a node and leave the rest of
 * the note exactly as written.
 *
 * @param text - The note's text.
 * @returns Its syntax tree.
 */
export function parseNote(text: string): Root {
	return parser.parse(text);
}

/**
 * Applies edits to `text`. Edits are positions in the original `text`; they
 * are applied from the end so earlier offsets stay valid. An edit that
 * overlaps one already kept (the one starting earlier, or the longer one at
 * the same start) is dropped: a comment's removal wins over edits inside it.
 *
 * @param text - The original text.
 * @param edits - The edits, in any order.
 * @returns The edited text.
 */
export function applyEdits(text: string, edits: readonly TextEdit[]): string {
	if (edits.length === 0) return text;

	const ordered = [...edits].sort(
		(a, b) => a.start - b.start || b.end - a.end,
	);
	const kept: TextEdit[] = [];
	let reached = -1;

	for (const edit of ordered) {
		if (edit.start < reached) continue;
		kept.push(edit);
		reached = Math.max(reached, edit.end);
	}

	let result = text;

	for (let index = kept.length - 1; index >= 0; index -= 1) {
		const edit = kept[index]!;
		result =
			result.slice(0, edit.start) + edit.text + result.slice(edit.end);
	}

	return result;
}

/**
 * Whether `offset` lies inside one of `ranges`, past its first character.
 * A match that starts where a code block starts is that block; one that
 * starts later is text inside it.
 *
 * @param offset - The offset to test.
 * @param ranges - The ranges.
 * @returns True when `offset` is strictly inside a range.
 */
export function isInsideRange(
	offset: number,
	ranges: readonly TextRange[],
): boolean {
	return ranges.some(([start, end]) => offset > start && offset < end);
}

/**
 * The spans of a note that are code (fenced and indented blocks, inline
 * code, math) or `%%comments%%`: text there is not Markdown to act on.
 *
 * @param text - The note's text.
 * @returns The spans, in source order.
 */
export function codeAndCommentRanges(text: string): TextRange[] {
	const ranges: TextRange[] = [];

	visit(parseNote(text), (node) => {
		if (
			node.type !== "code" &&
			node.type !== "inlineCode" &&
			node.type !== "math" &&
			node.type !== "inlineMath" &&
			node.type !== "comment"
		) {
			return;
		}

		const start = node.position?.start.offset;
		const end = node.position?.end.offset;

		if (start !== undefined && end !== undefined) ranges.push([start, end]);
	});

	return ranges;
}
