import {
    cloudflareTest,
    readD1Migrations,
} from "@cloudflare/vitest-plugin";

import { defineConfig } from "vitest/config";

export default defineConfig({
    test: {
        include: ["src/**/*.test.ts", "test/**/*.spec.ts"],
    },

    plugins: [
        cloudflareTest(async () => {
            const migrations =
                await readD1Migrations("./drizzle");

            return {
                wrangler: {
                    configPath: "./wrangler.jsonc",
                },

                miniflare: {
                    bindings: {
                        TEST_MIGRATIONS: migrations,
                    },
                },
            };
        }),
    ],
});