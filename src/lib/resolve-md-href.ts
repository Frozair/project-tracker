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
