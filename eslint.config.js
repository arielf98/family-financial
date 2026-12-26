import js from "@eslint/js";
import ts from "typescript-eslint";
export default [
  {
    ignores: [
      "**/.wrangler/**",
      "**/dist/**",
      "**/dist-test/**",
      "**/dist-demo/**",
      "release-out/**",
      "**/worker-configuration.d.ts",
      "playwright-report/**",
      "test-results/**",
    ],
  },
  js.configs.recommended,
  ...ts.configs.recommended,
  {
    files: ["**/*.mjs"],
    languageOptions: {
      globals: {
        process: "readonly",
        console: "readonly",
        URL: "readonly",
        crypto: "readonly",
        Buffer: "readonly",
      },
    },
  },
];
