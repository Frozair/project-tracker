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
