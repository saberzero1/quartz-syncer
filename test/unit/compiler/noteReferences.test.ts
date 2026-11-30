import { describe, expect, it } from "vitest";
import { compileReferences } from "src/compiler/noteReferences";
import { applyEdits, parseNote } from "src/compiler/textEdits";

const MEDIA: Record<string, string> = {
	"img.png": "attachments/img.png",
	"My Image.png": "attachments/My Image.png",
	"report.pdf": "docs/report.pdf",
	"Blog/pic.png": "Blog/pic.png",
};

function compile(text: string, vaultPath = "/") {
	return compileReferences(parseNote(text), text, {
		vaultPath,
		resolveAsset: (target) => MEDIA[target] ?? null,
	});
}

describe("compileReferences", () => {
	it("leaves everything it does not need to change byte for byte", () => {
		const text = [
			"* star bullet, snake_case_word and 2*3*4",
			"line with a hard break  ",
			"next line\\",
			"Setext",
			"======",
			"",
			"| a | b |",
			"|:-|-:|",
			"| x | y |",
			"",
			"- [/] custom task",
			"",
		].join("\n");

		expect(compile(text).text).toBe(text);
	});

	it("never touches code", () => {
		const text = [
			"```js",
			"const r = /\\[^abc]/; // ![[img.png]] %%not a comment%% ~x~",
			"```",
			"",
			"`![[img.png]]` and `\\[^x]`",
			"",
		].join("\n");

		const result = compile(text);

		expect(result.text).toBe(text);
		expect(result.assets).toEqual([]);
	});

	it("rewrites the real embed, not an identical one in code before it", () => {
		const text = "`![[img.png]]`\n\n![[img.png]]\n";

		expect(compile(text).text).toBe(
			"`![[img.png]]`\n\n![[attachments/img.png]]\n",
		);
	});

	it("keeps a wikilink embed's anchor, size and escaped table pipe", () => {
		expect(compile("![[img.png#right|300]]").text).toBe(
			"![[attachments/img.png#right|300]]",
		);
		expect(compile("| ![[img.png\\|300]] |\n|---|\n").text).toBe(
			"| ![[attachments/img.png\\|300]] |\n|---|\n",
		);
	});

	it("writes a Markdown image path with spaces so it stays an image", () => {
		expect(compile("![alt](My%20Image.png)").text).toBe(
			"![alt](<attachments/My Image.png>)",
		);
	});

	it("collects linked media without rewriting the link", () => {
		const result = compile("[[report.pdf]] and [r](report.pdf)");

		expect(result.text).toBe("[[report.pdf]] and [r](report.pdf)");
		expect(result.assets).toEqual(["docs/report.pdf"]);
	});

	it("removes comments and does not upload what they mention", () => {
		const result = compile(
			"Before %%![[img.png]]%% after\n\n%%\n![[report.pdf]]\n%%\n",
		);

		expect(result.text).toBe("Before  after\n\n\n");
		expect(result.assets).toEqual([]);
	});

	it("keeps comments as written with keepComments, touching nothing inside", () => {
		const text =
			"Before %%![[img.png]] [[Blog/note]] ~x%% after [x](Blog/y.md)\n\n%%\n![[report.pdf]]\n%%\n";
		const result = compileReferences(parseNote(text), text, {
			vaultPath: "Blog/",
			resolveAsset: (target) => MEDIA[target] ?? null,
			keepComments: true,
		});

		expect(result.text).toBe(
			"Before %%![[img.png]] [[Blog/note]] ~x%% after [x](y.md)\n\n%%\n![[report.pdf]]\n%%\n",
		);
		expect(result.assets).toEqual([]);
	});

	it("drops the vault root folder from targets, encoded or not", () => {
		const result = compile(
			"[[Blog/note|Note]] [x](Blog/other.md) [y](My%20Blog/z.md) ![[Blog/pic.png]]",
			"Blog/",
		);

		expect(result.text).toBe(
			"[[note|Note]] [x](other.md) [y](My%20Blog/z.md) ![[pic.png]]",
		);

		expect(compile("[y](My%20Blog/z.md)", "My Blog/").text).toBe(
			"[y](z.md)",
		);
	});

	it("escapes a lone tilde, not strikethrough or code", () => {
		expect(compile("~350 kB, H~2~O, ~~gone~~, `~x~`").text).toBe(
			"\\~350 kB, H\\~2\\~O, ~~gone~~, `~x~`",
		);
	});
});

describe("applyEdits", () => {
	it("applies edits from the end and drops ones inside a kept edit", () => {
		expect(
			applyEdits("abcdef", [
				{ start: 4, end: 5, text: "E" },
				{ start: 1, end: 3, text: "" },
				{ start: 2, end: 2, text: "X" },
				{ start: 6, end: 6, text: "!" },
			]),
		).toBe("adEf!");
	});
});
