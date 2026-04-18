import { describe, expect, it } from "vitest";

import { resolveMdHref } from "@/lib/resolve-md-href";

describe("resolveMdHref", () => {
	it("returns absolute .md paths as-is", () => {
		expect(resolveMdHref("/Users/x/doc.md")).toBe("/Users/x/doc.md");
	});

	it("resolves relative .md paths against basePath with ./ prefix", () => {
		expect(resolveMdHref("./other.md", "/Users/x/docs")).toBe("/Users/x/docs/other.md");
	});

	it("resolves relative .md paths against basePath with ../ prefix", () => {
		expect(resolveMdHref("../other.md", "/Users/x/docs/sub")).toBe("/Users/x/docs/other.md");
	});

	it("resolves bare-filename relative paths against basePath", () => {
		expect(resolveMdHref("other.md", "/Users/x/docs")).toBe("/Users/x/docs/other.md");
	});

	it("returns null for absolute non-md paths", () => {
		expect(resolveMdHref("/Users/x/image.png")).toBeNull();
	});

	it("returns null for http(s) urls even when ending in .md", () => {
		expect(resolveMdHref("https://example.com/doc.md")).toBeNull();
		expect(resolveMdHref("http://example.com/doc.md")).toBeNull();
	});

	it("returns null for relative paths without basePath", () => {
		expect(resolveMdHref("./other.md")).toBeNull();
	});

	it("returns null for undefined or empty href", () => {
		expect(resolveMdHref(undefined)).toBeNull();
		expect(resolveMdHref("")).toBeNull();
	});
});
