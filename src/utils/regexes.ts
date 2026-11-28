// The body is optional, so an empty block (`---\n---`) is frontmatter too. As in
// Obsidian, it starts on the first line, and lines may end in CRLF: with `\n`
// only, a Windows note kept its frontmatter and got the compiled one on top.
export const FRONTMATTER_REGEX = /^---\r?\n(?:([\s\S]*?)\r?\n)?---(?=\r?\n|$)/g;

export const BLOCKREF_REGEX = /(\^\w+(\n|$))/g;

export const CODE_FENCE_REGEX = /`(.*?)`/g;

export const CODEBLOCK_REGEX = /```.*?\n[\s\S]+?```/g;

export const TRANSCLUDED_SVG_REGEX =
	/!\[\[(.*?)(\.(svg))\|(.*?)\]\]|!\[\[(.*?)(\.(svg))\]\]/g;

export const DATAVIEW_LINK_TARGET_BLANK_REGEX =
	/target=["']_blank["'] rel=["']noopener["']/g;

// A key never holds brackets: `(key:: value)` and `[key:: value]` are inline fields.
export const DATAVIEW_FIELD_REGEX = /^([^:\n[\]()]+)::[ \t](.*?)$/gm;

export const DATAVIEW_INLINE_FIELD_REGEX =
	/\[([^:\][\n]+)::[ \t](.*?)\]|\(([^:)(\n]+)::[ \t](.*?)\)/g;

export const TRANSCLUDED_FILE_REGEX =
	/!\[\[([^\]|]*)(\.(png|jpg|jpeg|gif|webp|mp4|mkv|mov|avi|mp3|wav|ogg|pdf))(?:#[^\]|]*)?\|([^\]]*)\]\]|!\[\[([^\]|]*)(\.(png|jpg|jpeg|gif|webp|mp4|mkv|mov|avi|mp3|wav|ogg|pdf))(?:#[^\]|]*)?\]\]/g;

export const FILE_REGEX =
	/!\[(.*?)\]\((.*?)(\.(png|jpg|jpeg|gif|webp|mp4|mkv|mov|avi|mp3|wav|ogg|pdf))(?:#[^)]*?)?\)/g;
