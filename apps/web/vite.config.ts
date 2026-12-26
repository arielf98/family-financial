import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
export default defineConfig(({ mode }) => {
  const url = loadEnv(mode, ".", "VITE_API_URL").VITE_API_URL;
  if (url && url !== "http://127.0.0.1:8787")
    throw Error(
      "Only the local Worker origin is allowed during local development",
    );
  const demo = mode === "demo";
  const { MSF_RELEASE_API: api, MSF_RELEASE_SHA: sha } = loadEnv(
    mode,
    ".",
    "MSF_RELEASE_",
  );
  if (
    (api || sha) &&
    (mode !== "production" ||
      !/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(api ?? "") ||
      !/^[a-f0-9]{40}$/.test(sha ?? ""))
  )
    throw Error("Invalid release configuration");
  const target = demo
    ? "'none'"
    : api
      ? api
      : mode === "test"
        ? "http://127.0.0.1:18787"
        : url || "http://127.0.0.1:8787";
  const headers = {
    "Content-Security-Policy":
      "default-src 'self'; connect-src " +
      (demo ? target : "'self' " + target) +
      "; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; worker-src 'self'; script-src 'self'",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  };
  return {
    publicDir: demo ? false : "public",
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
        transformIndexHtml: {
          order: "pre",
          handler(html) {
            return demo
              ? html
                  .replace("/src/main.tsx", "/src/demo.tsx")
                  .replace(/<link rel="manifest"[^>]*>/, "")
              : html;
          },
        },
        generateBundle() {
          this.emitFile({
            type: "asset",
            fileName: "version.json",
            source: JSON.stringify({
              version: sha || (demo ? "demo" : "local"),
            }),
          });
          const source =
            "/*\n" +
            Object.entries(headers)
              .map(([key, value]) => "  " + key + ": " + value)
              .join("\n") +
            "\n  Cache-Control: no-cache\n/assets/*\n  ! Cache-Control\n  Cache-Control: public, max-age=31536000, immutable\n";
          this.emitFile({ type: "asset", fileName: "_headers", source });
        },
      },
    ],
    server: {
      fs: {
        deny: [
          ".env",
          ".env.*",
          "**/*.{crt,pem,asc,pfx,p12,key,gpg,age,sqlite,sqlite3,db,sql,csv}",
          "**/backups/**",
          "**/.git/**",
          "**/.wrangler/**",
          "**/.msf-local/**",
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
