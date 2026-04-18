import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
	plugins: [react()],
	test: {
		environment: "jsdom",
		globals: true,
		setupFiles: ["./src/__tests__/setup.ts"],
		environmentMatchGlobs: [["**/file-router.test.ts", "node"]],
	},
	resolve: {
		alias: {
			"@": path.resolve(__dirname, "./src"),
			"prisma/generated/client": path.resolve(__dirname, "./prisma/generated/client.ts"),
			"server-only": path.resolve(__dirname, "./src/__tests__/mock-server-only.ts"),
		},
	},
});
