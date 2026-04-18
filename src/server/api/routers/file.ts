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
