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
