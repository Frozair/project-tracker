# Inline Markdown Viewer — Design Spec

**Date:** 2026-04-18
**Branch base:** `feat/card-sheet-keyboard-nav`
**Target diff:** ~150 lines

## Problem

Card descriptions frequently link to markdown files on disk — design specs, notes, external docs (e.g., card #11 in BlockRush links to `docs/superpowers/specs/2026-04-18-weekly-challenge-design.md`). Today, clicking such a link opens `http://localhost:3100/<path>` in a new tab and 404s. Users have to manually open the file in their editor to read it, breaking flow.

## Goal

Let users click an absolute `.md` link inside a card description and see the rendered markdown inside the Project Tracker UI without leaving the board.

## Non-Goals

- Editing markdown files (read-only).
- Enforcing agent link conventions via MCP (doc-only if anything; dropped for this spec).
- Supporting non-`.md` files (images, source code, PDFs).
- Opening files from outside the card detail sheet (board list view, activity sheet, comments). Upgrade path exists via swapping the context for a store.

## Decisions

| Decision | Choice | Rationale |
|---|---|---|
| Security scope | Any absolute path | App is local-first, single-user, no auth. Allowlisting is security theater for a tool that already reads the whole SQLite DB. |
| UX | Stacked sheet over card detail | Matches existing board pattern; close returns to card. Each nested `.md` link pushes a new sheet. |
| Relative links inside opened md | Resolved against viewed file's directory and opened in viewer | Makes cross-referenced specs navigable. |
| Agent rule | None | Absolute paths just work; relative paths fall through to current broken-in-browser behavior. No MCP changes. |
| Editing | Read-only | Out of scope for v1. |
| File not found / read error | Inline error message in sheet body | No toast, no 404 page. User stays in context. |
| File size cap | 1 MB, inline error on overrun | Keeps damage bounded if something weird slips through. |
| State management | React context scoped to card detail sheet | ~30 lines of plumbing; upgradeable to Zustand if triggers expand. |

## Architecture

Three pieces:

### 1. Server — tRPC router `file`

New file: `src/server/api/routers/file.ts`

One procedure: `readMarkdown({ path: string }) → { content: string }`.

Guards (return tRPC errors with appropriate codes):
- `path` not absolute → `BAD_REQUEST` "Path must be absolute"
- Path doesn't end in `.md` → `BAD_REQUEST` "Only .md files supported" (defense in depth)
- File doesn't exist / not readable → `NOT_FOUND` "Couldn't read {path}"
- File size > 1 MB → `PAYLOAD_TOO_LARGE` "File too large to preview ({size} MB)"

Implementation uses `fs.promises.stat` (for size check) and `fs.promises.readFile` (utf-8).

Registered in `src/server/api/root.ts` as `file: fileRouter`.

### 2. Client state — React context

New file: `src/components/board/markdown-viewer-context.tsx`

Exposes:

```ts
type MarkdownViewerState = {
  stack: string[];              // absolute paths; top = currently viewed
  open: (path: string) => void; // push
  close: () => void;            // pop
  closeAll: () => void;         // clear
};
```

`MarkdownViewerProvider` wraps `CardDetailSheet`'s root. `useMarkdownViewer()` hook consumes context.

### 3. Client UI — viewer sheet

New file: `src/components/board/markdown-viewer-sheet.tsx`

Reads `stack` from context. Open when `stack.length > 0`. Fetches top-of-stack file via `trpc.file.readMarkdown.useQuery({ path: stack[stack.length - 1] })`. Renders content using the existing `Markdown` component with `basePath={dirname(top)}`.

Header: filename (basename of top) + depth indicator if stack length > 1 + close button.

Body states:
- Loading → skeleton/shimmer
- Error → inline muted-red message
- Success → `<Markdown basePath={...}>{content}</Markdown>`

## Link interception

In `src/components/ui/markdown.tsx`:

Add an optional `basePath?: string` prop. The custom `<a>` component:

```ts
const resolved = resolveMdHref(href, basePath);
if (resolved) {
  return <a onClick={(e) => { e.preventDefault(); viewer.open(resolved); }} ...>{children}</a>;
}
// otherwise fall through to today's target="_blank" behavior
```

New helper `resolveMdHref(href, basePath)`:
- If `href` starts with `/` and ends in `.md` → return `href` (absolute md)
- If `basePath` is set, `href` doesn't start with `/` or `http`, and ends in `.md` → return `path.posix.resolve(basePath, href)` (relative md, resolved against viewed file's dir)
- Otherwise return `null`

The hook `useMarkdownViewer()` is consumed from context; if the provider isn't mounted (e.g., Markdown used outside the card detail sheet), the hook returns a no-op `open` so rendering doesn't break.

## Data flow

1. User clicks `/Users/frozair/.../weekly-challenge-design.md` in card #11's description
2. `<a>` onClick → `resolveMdHref` returns absolute path → `viewer.open(path)` pushes to stack
3. `<MarkdownViewerSheet>` detects `stack.length > 0` → opens
4. `trpc.file.readMarkdown.useQuery({ path })` fetches content
5. `<Markdown basePath={dirname(path)}>` renders; nested `.md` links use the same hook to push
6. Close button pops; when stack empty, sheet closes; focus returns to card detail sheet

## Edge cases

- **Duplicate path in stack** — still push. No cycle detection in v1 (user may genuinely want to re-open).
- **Close during pending fetch** — React Query cancels on unmount.
- **Plain-text content with no markdown** — react-markdown renders as paragraphs; safe.
- **Binary file slipping through `.md` check** — `readFile` returns utf-8 with replacement chars; 1 MB cap bounds damage.
- **Provider not mounted** — `useMarkdownViewer()` returns no-op; Markdown still renders normally.

## Testing

**Vitest (automated):**
1. `resolveMdHref` unit tests:
   - Absolute `.md` → passes through
   - Relative `.md` with basePath → resolved
   - Non-`.md` href → null
   - Absolute non-md path → null
2. `file.readMarkdown` tRPC procedure via `createCaller`, using `os.tmpdir()`:
   - Happy path — returns content
   - Relative path → `BAD_REQUEST`
   - Non-existent file → `NOT_FOUND`
   - Mock >1MB file → `PAYLOAD_TOO_LARGE`

**Manual:**
- Click the spec link in BlockRush card #11 → viewer opens with rendered spec
- Close → returns to card detail sheet
- Click a nested `.md` link (if present) → second sheet stacks; close pops back
- Click an http link inside opened md → opens in new tab unchanged
- Edit a card to include `[x](/nonexistent.md)`, click it → inline error in sheet

Not automated-tested: the context provider, the sheet component, the `<a>` onClick wiring. Verified by manual flow.

## Estimated diff

| File | Approx lines |
|---|---|
| `src/server/api/routers/file.ts` (new) | 35 |
| `src/server/api/root.ts` (register) | 2 |
| `src/components/board/markdown-viewer-context.tsx` (new) | 25 |
| `src/components/board/markdown-viewer-sheet.tsx` (new) | 60 |
| `src/components/ui/markdown.tsx` (basePath + onClick) | 20 |
| `src/components/board/card-detail-sheet.tsx` (provider wrap) | 3 |
| `src/__tests__/file-router.test.ts` + `resolve-md-href.test.ts` (new) | 40 |
| **Total raw** | **~185** |

Post-tightening target: ~150 lines. If over, fallback is to drop `basePath`/relative resolution (~20 lines) and defer nested-link support.

## Out of scope (future)

- Global store → trigger viewer from board list view, activity sheet, comments
- Image/source file support
- Markdown editing from the viewer
- MCP-side path auto-absolutizing for agent writes
- Cycle detection in the nav stack
