import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        durableObjects: { PERSONAL_ARCHIVES: { className: "PersonalArchive", useSQLite: true } },
        bindings: {
          GARMIN_INVITE_SECRET: "test-invite-secret-0123456789-abcdefghijk-lmnop",
          GARMIN_VAULT_SECRET: "test-vault-secret-0123456789-abcdefghijk-lmnopq",
          GARMIN_API_KEY: "test-garmin-key",
          ACCESS_KEY: "test-access-key-0123456789",
          GARMIN_API_BASE_URL: "https://garmin.mock",
          TIMEZONE: "Europe/Berlin",
        },
      },
    }),
  ],
  test: {
    include: ["test/**/*.test.ts"],
  },
});
