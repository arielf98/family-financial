import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
export default defineConfig(({ mode }) => {
  const url = loadEnv(mode, ".", "VITE_API_URL").VITE_API_URL;
  if (url && url !== "http://127.0.0.1:8787")
    throw Error(
      "Only the local Worker origin is allowed during local development",
    );
  const target =
    mode === "test" ? "http://127.0.0.1:18787" : url || "http://127.0.0.1:8787";
  const headers = {
    "Content-Security-Policy":
      "default-src 'self'; connect-src " +
      target +
      "; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; worker-src 'self'; script-src 'self'",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  };
  return {
    resolve: {
      alias: {
        "@": decodeURIComponent(new URL("./src", import.meta.url).pathname),
      },
    },
    plugins: [
      react(),
      tailwind(),
      {
        name: "pages-security-headers",
        generateBundle() {
          const source =
            "/*\n" +
            Object.entries(headers)
              .map(([key, value]) => "  " + key + ": " + value)
              .join("\n") +
            "\n";
          this.emitFile({ type: "asset", fileName: "_headers", source });
        },
      },
    ],
    server: {
      fs: {
        deny: [
          ".env",
          ".env.*",
          "*.{crt,pem,key,sqlite,sqlite3,db}",
          "**/.git/**",
          "**/.wrangler/**",
          "**/.dev.vars*",
        ],
      },
      headers: {
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy":
          "frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
      },
    },
    preview: { headers },
    build: { sourcemap: false },
    define: { __API__: JSON.stringify(target) },
  };
});
