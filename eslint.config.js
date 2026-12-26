import js from "@eslint/js";
import ts from "typescript-eslint";
export default [
  {
    ignores: [
      "**/.wrangler/**",
      "**/.msf-local/**",
      "**/dist/**",
      "**/dist-test/**",
      "**/dist-demo/**",
      "release-out/**",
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
