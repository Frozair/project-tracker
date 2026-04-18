# Inline Markdown Viewer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Clicking an absolute `.md` link inside a card description opens the file in a stacked sheet viewer that renders the markdown inline, with support for nested relative links.

**Architecture:** A new tRPC `file.readMarkdown` procedure reads a guarded absolute path (1MB cap, `.md` only) and returns UTF-8 content. Client state is managed by a React context scoped to the card detail sheet, holding a stack of viewed paths. Clicking a qualifying link intercepts the default navigation and pushes onto the stack; a `<MarkdownViewerSheet>` renders the top-of-stack file using the existing `<Markdown>` component. Inside the viewer, relative `.md` links resolve against the viewed file's directory and stack recursively.

**Tech Stack:** Next.js 16 (App Router) · tRPC v11 · React Query v5 · React 19 · shadcn/ui Sheet (Radix Dialog) · vitest · Node `fs/promises`.

**Spec:** `docs/superpowers/specs/2026-04-18-markdown-viewer-design.md`

---

## File Structure

| File | Responsibility | New/Modified |
|---|---|---|
| `src/lib/resolve-md-href.ts` | Pure helper: classify an `<a href>` as viewable-md or not, resolving relative paths | New |
| `src/__tests__/resolve-md-href.test.ts` | Unit tests for the helper | New |
| `src/server/api/routers/file.ts` | tRPC `file` router with `readMarkdown` procedure (guards + fs read) | New |
| `src/__tests__/file-router.test.ts` | tRPC caller tests for the router | New |
| `src/server/api/root.ts` | Register `file` router on `appRouter` | Modified |
| `src/components/board/markdown-viewer-context.tsx` | React context, provider, `useMarkdownViewer` hook | New |
| `src/components/board/markdown-viewer-sheet.tsx` | The stacked Sheet that fetches and renders the current file | New |
| `src/components/ui/markdown.tsx` | Accept `basePath` prop; intercept clicks on qualifying md links | Modified |
| `src/components/board/card-detail-sheet.tsx` | Wrap return in `<MarkdownViewerProvider>`; render `<MarkdownViewerSheet />` as sibling | Modified |

---

## Task 1: `resolveMdHref` helper (TDD)

Pure function decides whether an anchor's href is a viewable `.md` path, and resolves relative paths against an optional `basePath`. Used by the Markdown component's click interception.

**Files:**
- Create: `src/lib/resolve-md-href.ts`
- Test: `src/__tests__/resolve-md-href.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `src/__tests__/resolve-md-href.test.ts`:

```ts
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
```

- [ ] **Step 2: Run test — expect FAIL (module missing)**

Run: `npx vitest run src/__tests__/resolve-md-href.test.ts`
Expected: fails with `Cannot find module '@/lib/resolve-md-href'` (or a similar resolution error).

- [ ] **Step 3: Write the implementation**

Create `src/lib/resolve-md-href.ts`:

```ts
export function resolveMdHref(href: string | undefined, basePath?: string): string | null {
	if (!href) return null;
	if (!href.endsWith(".md")) return null;
	if (href.startsWith("http://") || href.startsWith("https://")) return null;

	if (href.startsWith("/")) return href;

	if (!basePath) return null;

	const parts = basePath.split("/").filter(Boolean);
	for (const seg of href.split("/")) {
		if (seg === "" || seg === ".") continue;
		if (seg === "..") parts.pop();
		else parts.push(seg);
	}
	return "/" + parts.join("/");
}
```

- [ ] **Step 4: Run tests — expect PASS**

Run: `npx vitest run src/__tests__/resolve-md-href.test.ts`
Expected: all 8 tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/lib/resolve-md-href.ts src/__tests__/resolve-md-href.test.ts
git commit -m "feat(md-viewer): add resolveMdHref helper for link classification"
```

---

## Task 2: `file.readMarkdown` tRPC procedure (TDD)

Server procedure that validates an absolute `.md` path, caps file size at 1 MB, and returns UTF-8 content. All failure modes map to specific tRPC error codes consumed by the viewer sheet.

**Files:**
- Create: `src/server/api/routers/file.ts`
- Modify: `src/server/api/root.ts`
- Test: `src/__tests__/file-router.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `src/__tests__/file-router.test.ts`:

```ts
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { TRPCError } from "@trpc/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createCaller } from "@/server/api/root";
import { createTRPCContext } from "@/server/api/trpc";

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
```

- [ ] **Step 2: Run test — expect FAIL (router missing)**

Run: `npx vitest run src/__tests__/file-router.test.ts`
Expected: fails — `file` is not a property on the caller (router not registered).

- [ ] **Step 3: Write the router implementation**

Create `src/server/api/routers/file.ts`:

```ts
import fs from "node:fs/promises";
import path from "node:path";

import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { createTRPCRouter, publicProcedure } from "@/server/api/trpc";

const MAX_SIZE_BYTES = 1_048_576;

export const fileRouter = createTRPCRouter({
	readMarkdown: publicProcedure
		.input(z.object({ path: z.string().min(1) }))
		.query(async ({ input }) => {
			const filePath = input.path;

			if (!path.isAbsolute(filePath)) {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "Path must be absolute",
				});
			}
			if (!filePath.endsWith(".md")) {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "Only .md files are supported",
				});
			}

			let stats;
			try {
				stats = await fs.stat(filePath);
			} catch {
				throw new TRPCError({
					code: "NOT_FOUND",
					message: `Couldn't read ${filePath}`,
				});
			}

			if (stats.size > MAX_SIZE_BYTES) {
				const sizeMb = (stats.size / 1_048_576).toFixed(1);
				throw new TRPCError({
					code: "PAYLOAD_TOO_LARGE",
					message: `File too large to preview (${sizeMb} MB)`,
				});
			}

			const content = await fs.readFile(filePath, "utf-8");
			return { content };
		}),
});
```

- [ ] **Step 4: Register the router**

Modify `src/server/api/root.ts`. Add this import alongside the others:

```ts
import { fileRouter } from "@/server/api/routers/file";
```

And add `file: fileRouter,` to the `createTRPCRouter({ ... })` object (place it after `decision`).

After edit, the router object should include:

```ts
export const appRouter = createTRPCRouter({
	project: projectRouter,
	board: boardRouter,
	card: cardRouter,
	column: columnRouter,
	comment: commentRouter,
	checklist: checklistRouter,
	activity: activityRouter,
	note: noteRouter,
	milestone: milestoneRouter,
	relation: relationRouter,
	handoff: handoffRouter,
	decision: decisionRouter,
	file: fileRouter,
});
```

- [ ] **Step 5: Run tests — expect PASS**

Run: `npx vitest run src/__tests__/file-router.test.ts`
Expected: all 5 tests pass.

- [ ] **Step 6: Commit**

```bash
git add src/server/api/routers/file.ts src/server/api/root.ts src/__tests__/file-router.test.ts
git commit -m "feat(md-viewer): add file.readMarkdown tRPC procedure"
```

---

## Task 3: `MarkdownViewerContext` + provider + hook

Thin React context holding the navigation stack (`string[]` of absolute paths). `open(path)` pushes, `close()` pops, `closeAll()` empties. Default context value has no-op functions so Markdown rendered outside a provider doesn't crash.

**Files:**
- Create: `src/components/board/markdown-viewer-context.tsx`

No tests for this task — it's thin state plumbing verified by manual flow in Task 6. (Per spec: "Not automated-tested: the React context provider, the sheet component, the `<a>` onClick.")

- [ ] **Step 1: Create the provider and hook**

Create `src/components/board/markdown-viewer-context.tsx`:

```tsx
"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

type MarkdownViewerState = {
	stack: string[];
	open: (path: string) => void;
	close: () => void;
	closeAll: () => void;
};

const MarkdownViewerContext = createContext<MarkdownViewerState>({
	stack: [],
	open: () => {},
	close: () => {},
	closeAll: () => {},
});

export function MarkdownViewerProvider({ children }: { children: ReactNode }) {
	const [stack, setStack] = useState<string[]>([]);

	const open = useCallback((p: string) => setStack((s) => [...s, p]), []);
	const close = useCallback(() => setStack((s) => s.slice(0, -1)), []);
	const closeAll = useCallback(() => setStack([]), []);

	const value = useMemo(
		() => ({ stack, open, close, closeAll }),
		[stack, open, close, closeAll],
	);

	return (
		<MarkdownViewerContext.Provider value={value}>
			{children}
		</MarkdownViewerContext.Provider>
	);
}

export function useMarkdownViewer() {
	return useContext(MarkdownViewerContext);
}
```

- [ ] **Step 2: Typecheck**

Run: `npx tsc --noEmit`
Expected: no new errors. (Project may already have pre-existing errors; confirm no new ones referencing this file.)

- [ ] **Step 3: Commit**

```bash
git add src/components/board/markdown-viewer-context.tsx
git commit -m "feat(md-viewer): add MarkdownViewerProvider + useMarkdownViewer hook"
```

---

## Task 4: Update `<Markdown>` to intercept md links

Accept an optional `basePath` prop. Inside the custom `<a>` renderer, call `resolveMdHref(href, basePath)`. If it returns a path, render an anchor whose onClick calls `viewer.open(path)` and preventsDefault. Non-qualifying links keep today's `target="_blank"` behavior.

**Files:**
- Modify: `src/components/ui/markdown.tsx`

- [ ] **Step 1: Replace the file contents**

Replace the full file `src/components/ui/markdown.tsx` with:

```tsx
"use client";

import { memo } from "react";
import ReactMarkdown from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";

import { useMarkdownViewer } from "@/components/board/markdown-viewer-context";
import { resolveMdHref } from "@/lib/resolve-md-href";

type MarkdownProps = { children: string; basePath?: string };

export const Markdown = memo(function Markdown({ children, basePath }: MarkdownProps) {
	const viewer = useMarkdownViewer();

	return (
		<ReactMarkdown
			remarkPlugins={[remarkGfm, remarkBreaks]}
			components={{
				p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
				ul: ({ children }) => <ul className="mb-2 list-disc pl-4 last:mb-0">{children}</ul>,
				ol: ({ children }) => <ol className="mb-2 list-decimal pl-4 last:mb-0">{children}</ol>,
				li: ({ children }) => <li className="mb-0.5">{children}</li>,
				code: ({ children, className }) => {
					const isBlock = className?.includes("language-");
					if (isBlock) {
						return (
							<code className="block overflow-x-auto rounded bg-muted p-2 text-xs">
								{children}
							</code>
						);
					}
					return (
						<code className="rounded bg-muted px-1 py-0.5 text-xs">
							{children}
						</code>
					);
				},
				pre: ({ children }) => <pre className="mb-2 last:mb-0">{children}</pre>,
				a: ({ children, href }) => {
					const mdPath = resolveMdHref(href, basePath);
					if (mdPath) {
						return (
							<a
								href={href}
								onClick={(e) => {
									e.preventDefault();
									viewer.open(mdPath);
								}}
								className="cursor-pointer text-primary underline"
							>
								{children}
							</a>
						);
					}
					return (
						<a href={href} className="text-primary underline" target="_blank" rel="noopener noreferrer">
							{children}
						</a>
					);
				},
				strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
				blockquote: ({ children }) => (
					<blockquote className="mb-2 border-l-2 border-muted-foreground/30 pl-3 italic last:mb-0">
						{children}
					</blockquote>
				),
				h1: ({ children }) => <h3 className="mb-1 text-sm font-semibold">{children}</h3>,
				h2: ({ children }) => <h3 className="mb-1 text-sm font-semibold">{children}</h3>,
				h3: ({ children }) => <h3 className="mb-1 text-sm font-semibold">{children}</h3>,
				table: ({ children }) => (
					<table className="mb-2 w-full border-collapse text-xs last:mb-0">{children}</table>
				),
				th: ({ children }) => (
					<th className="border border-border bg-muted px-2 py-1 text-left font-medium">{children}</th>
				),
				td: ({ children }) => (
					<td className="border border-border px-2 py-1">{children}</td>
				),
			}}
		>
			{children}
		</ReactMarkdown>
	);
});
```

- [ ] **Step 2: Typecheck**

Run: `npx tsc --noEmit`
Expected: no new errors. Existing callers pass no `basePath` (it's optional) and still typecheck.

- [ ] **Step 3: Commit**

```bash
git add src/components/ui/markdown.tsx
git commit -m "feat(md-viewer): intercept absolute .md links in Markdown component"
```

---

## Task 5: `MarkdownViewerSheet` component

Sheet that opens when the context stack is non-empty. Reads the top-of-stack path, fetches via `trpc.file.readMarkdown`, and renders the result with `<Markdown basePath={dirname}>`. Uses string operations (no `path` module) to derive basename and dirname on the client.

**Files:**
- Create: `src/components/board/markdown-viewer-sheet.tsx`

- [ ] **Step 1: Create the sheet component**

Create `src/components/board/markdown-viewer-sheet.tsx`:

```tsx
"use client";

import { useMarkdownViewer } from "@/components/board/markdown-viewer-context";
import { Markdown } from "@/components/ui/markdown";
import {
	Sheet,
	SheetContent,
	SheetHeader,
	SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/trpc/react";

function splitPath(absolute: string): { filename: string; dir: string } {
	const lastSlash = absolute.lastIndexOf("/");
	if (lastSlash <= 0) return { filename: absolute, dir: "/" };
	return {
		filename: absolute.slice(lastSlash + 1),
		dir: absolute.slice(0, lastSlash),
	};
}

export function MarkdownViewerSheet() {
	const { stack, close, closeAll } = useMarkdownViewer();
	const current = stack[stack.length - 1];
	const isOpen = stack.length > 0;

	const { data, error, isLoading } = api.file.readMarkdown.useQuery(
		{ path: current ?? "" },
		{ enabled: isOpen && !!current, retry: false },
	);

	const { filename, dir } = current ? splitPath(current) : { filename: "", dir: "/" };

	return (
		<Sheet open={isOpen} onOpenChange={(open) => { if (!open) closeAll(); }}>
			<SheetContent className="flex w-full flex-col overflow-y-auto p-0 sm:max-w-2xl">
				<SheetHeader className="border-b px-6 py-4">
					<SheetTitle className="flex items-baseline gap-2 text-base font-semibold tracking-tight">
						{filename}
						{stack.length > 1 && (
							<span className="font-mono text-2xs text-muted-foreground">
								{stack.length} deep
							</span>
						)}
					</SheetTitle>
				</SheetHeader>

				<div className="flex-1 px-6 py-4 text-sm">
					{isLoading ? (
						<div className="space-y-2">
							<Skeleton className="h-4 w-3/4" />
							<Skeleton className="h-4 w-full" />
							<Skeleton className="h-4 w-1/2" />
						</div>
					) : error ? (
						<p className="text-destructive">{error.message}</p>
					) : data ? (
						<Markdown basePath={dir}>{data.content}</Markdown>
					) : null}
				</div>

				{stack.length > 1 && (
					<div className="border-t px-6 py-3">
						<button
							type="button"
							onClick={close}
							className="text-xs text-muted-foreground hover:text-foreground"
						>
							← Back
						</button>
					</div>
				)}
			</SheetContent>
		</Sheet>
	);
}
```

- [ ] **Step 2: Typecheck**

Run: `npx tsc --noEmit`
Expected: no new errors.

- [ ] **Step 3: Commit**

```bash
git add src/components/board/markdown-viewer-sheet.tsx
git commit -m "feat(md-viewer): add MarkdownViewerSheet with stacked navigation"
```

---

## Task 6: Wire provider + viewer into `CardDetailSheet`; manual verification

Wrap the CardDetailSheet's return in `<MarkdownViewerProvider>` and render `<MarkdownViewerSheet />` as a sibling of the existing `<Sheet>`. Both Sheets portal to `document.body` via Radix, so they stack naturally by DOM order.

**Files:**
- Modify: `src/components/board/card-detail-sheet.tsx`

- [ ] **Step 1: Add the imports**

In `src/components/board/card-detail-sheet.tsx`, add near the other `@/components/board/*` and `@/components/ui/markdown` imports:

```tsx
import { MarkdownViewerProvider } from "@/components/board/markdown-viewer-context";
import { MarkdownViewerSheet } from "@/components/board/markdown-viewer-sheet";
```

- [ ] **Step 2: Wrap the returned Sheet**

The current top-level return in `card-detail-sheet.tsx` (around line 288) looks like:

```tsx
return (
	<Sheet open={!!cardId} onOpenChange={(open) => { if (!open) onClose(); }}>
		<SheetContent className="w-full overflow-y-auto sm:max-w-2xl">
			...
		</SheetContent>
	</Sheet>
);
```

Change it to:

```tsx
return (
	<MarkdownViewerProvider>
		<Sheet open={!!cardId} onOpenChange={(open) => { if (!open) onClose(); }}>
			<SheetContent className="w-full overflow-y-auto sm:max-w-2xl">
				...
			</SheetContent>
		</Sheet>
		<MarkdownViewerSheet />
	</MarkdownViewerProvider>
);
```

(Leave the `...` body of `<SheetContent>` untouched — that's the existing card detail UI.)

- [ ] **Step 3: Typecheck + run all tests**

Run: `npx tsc --noEmit && npx vitest run`
Expected: no new type errors; all tests (including the two new test files) pass.

- [ ] **Step 4: Manual verification in the dev server**

Run: `npm run dev`

In the browser:

1. Open the BlockRush board → click card #11 ("Weekly Challenge mode — seeded runs + server-distributed config").
2. In the description, click the spec link `docs/superpowers/specs/2026-04-18-weekly-challenge-design.md`. **Note:** this link in card #11 is currently relative (`../../docs/...`). For manual verification, temporarily edit a card's description (via the in-app editor, not agent) to include an absolute link like `[spec](/Users/frozair/Dev/open-source/project-tracker/docs/superpowers/specs/2026-04-18-markdown-viewer-design.md)` — this spec file exists as of this branch.
3. Click the link → a second sheet should slide in showing the rendered design spec.
4. Close the viewer sheet → focus returns to the card detail sheet (still open).
5. If the opened md contains an absolute `.md` link, click it → a third sheet stacks; "2 deep" shows in the title; `← Back` button appears at bottom.
6. Edit a card to contain `[broken](/nonexistent.md)`, click it → viewer opens and shows a red error message "Couldn't read /nonexistent.md".
7. Click a normal http link inside a card description → opens in a new tab (unchanged).

- [ ] **Step 5: Commit**

```bash
git add src/components/board/card-detail-sheet.tsx
git commit -m "feat(md-viewer): wire viewer provider + sheet into CardDetailSheet"
```

- [ ] **Step 6: Final diff size check**

Run: `git diff --stat feat/card-sheet-keyboard-nav..HEAD`

Expected: total additions around 200 lines, deletions small. If significantly over 250 lines, consider dropping the `basePath`/relative-resolution branch in `resolveMdHref` (saves ~15 lines) and removing relative-link tests (saves ~5 lines). Record the final number in the PR description.

---

## Self-Review Summary

**Spec coverage:** All decisions in `docs/superpowers/specs/2026-04-18-markdown-viewer-design.md` are implemented — absolute-path scope (Task 2), stacked-sheet UX (Task 5 + 6), relative-link resolution (Task 1 + 5), no agent rule (no task), read-only (no write procedure), inline error rendering (Task 5), 1 MB size cap (Task 2), React context state management (Task 3).

**Placeholder scan:** No TBDs, TODOs, or "handle appropriately" instructions. Every code step includes full implementation or exact patch instructions.

**Type consistency:** `MarkdownViewerState` shape (Task 3) — `{ stack, open, close, closeAll }` — is used identically in `MarkdownViewerSheet` (Task 5) and in the Markdown `<a>` handler (Task 4). `basePath` is optional in both `Markdown` props (Task 4) and `resolveMdHref` signature (Task 1). tRPC input shape `{ path: string }` (Task 2) matches the client call site in `MarkdownViewerSheet` (Task 5).
