import remarkObsidian from "@quartz-community/remark-obsidian";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { visit } from "unist-util-visit";

// The same parser the compiler uses (its `legacy` preset replaces
// remark-parse's), so no second copy of it is bundled.
const commentParser = unified()
	.use(remarkParse)
	.use(remarkObsidian, { keepComments: true });

/** A `%%comment%%` span in a note's source, as character offsets. */
export type CommentRange = readonly [start: number, end: number];

/**
 * The `%%comment%%` spans in a note's source, as Obsidian reads them (code
 * blocks and inline code hold no comments).
 *
 * Obsidian's metadata cache lists the embeds and links inside comments like
 * any other, although it never renders them. Published notes drop comments,
 * so a reference found only in one must not upload its file either.
 *
 * @param text - The note's full source, frontmatter included, so offsets
 * match the metadata cache's.
 * @returns The comment spans, in source order.
 */
export function commentRanges(text: string): CommentRange[] {
	if (!text.includes("%%")) return [];

	const ranges: CommentRange[] = [];

	visit(commentParser.parse(text), "comment", (node) => {
		const start = node.position?.start.offset;
		const end = node.position?.end.offset;

		if (start !== undefined && end !== undefined) ranges.push([start, end]);
	});

	return ranges;
}

/**
 * Whether a metadata-cache reference lies inside one of the comment spans.
 *
 * @param reference - An embed or link from Obsidian's metadata cache.
 * @param ranges - The note's comment spans, from {@link commentRanges}.
 * @returns True when the reference starts inside a comment.
 */
export function isInComment(
	reference: { position?: { start: { offset: number } } },
	ranges: readonly CommentRange[],
): boolean {
	const offset = reference.position?.start.offset;

	if (offset === undefined) return false;

	return ranges.some(([start, end]) => offset >= start && offset < end);
}
