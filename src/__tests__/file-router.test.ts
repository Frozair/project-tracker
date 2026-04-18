/// <reference types="vitest" />

import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { TRPCError } from "@trpc/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createCaller } from "@/server/api/root";
import { createTRPCContext } from "@/server/api/trpc";

// @vitest-environment node

describe("file.readMarkdown", () => {
	let tmpDir: string;
	let caller: Awaited<ReturnType<typeof createCallerWithCtx>>;

	async function createCallerWithCtx() {
		const ctx = await createTRPCContext({ headers: new Headers() });
		return createCaller(ctx);
	}

	beforeAll(async () => {
		tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "md-viewer-test-"));
		caller = await createCallerWithCtx();
	});

	afterAll(async () => {
		await fs.rm(tmpDir, { recursive: true, force: true });
	});

	it("reads an existing absolute .md file", async () => {
		const file = path.join(tmpDir, "hello.md");
		await fs.writeFile(file, "# Hello", "utf-8");
		const result = await caller.file.readMarkdown({ path: file });
		expect(result.content).toBe("# Hello");
	});

	it("rejects relative paths with BAD_REQUEST", async () => {
		await expect(caller.file.readMarkdown({ path: "./foo.md" })).rejects.toMatchObject({
			code: "BAD_REQUEST",
		});
	});

	it("rejects non-.md extensions with BAD_REQUEST", async () => {
		const file = path.join(tmpDir, "foo.txt");
		await expect(caller.file.readMarkdown({ path: file })).rejects.toMatchObject({
			code: "BAD_REQUEST",
		});
	});

	it("returns NOT_FOUND for missing files", async () => {
		const file = path.join(tmpDir, "missing.md");
		await expect(caller.file.readMarkdown({ path: file })).rejects.toMatchObject({
			code: "NOT_FOUND",
		});
	});

	it("rejects files larger than 1 MB with PAYLOAD_TOO_LARGE", async () => {
		const file = path.join(tmpDir, "big.md");
		await fs.writeFile(file, "x".repeat(1_048_577), "utf-8");
		await expect(caller.file.readMarkdown({ path: file })).rejects.toMatchObject({
			code: "PAYLOAD_TOO_LARGE",
		});
	});
});

// Silence unused-import lint for TRPCError if code-style demands explicit import:
void TRPCError;
