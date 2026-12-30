import { defineConfig } from "vitest/config";

// Fixed zone so the expansion tests are deterministic wherever they run.
process.env.TZ = "Africa/Johannesburg";

export default defineConfig({
  test: {
    environment: "happy-dom",
    env: { TZ: "Africa/Johannesburg" },
  },
});
