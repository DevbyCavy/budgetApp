import { configDefaults, defineConfig } from "vitest/config";

// `vitest run` runs the unit tests; `--mode integration` runs *.int.test.ts against the Docker database.
export default defineConfig(({ mode }) => ({
  test:
    mode === "integration"
      ? { include: ["src/**/*.int.test.ts"], fileParallelism: false }
      : { exclude: [...configDefaults.exclude, "src/**/*.int.test.ts"] },
}));
