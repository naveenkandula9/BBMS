import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, "..", "");
  const target =
    process.env.BBMS_PROXY_TARGET ||
    `http://127.0.0.1:${process.env.PORT || env.PORT || "5000"}`;
  return {
    cacheDir:
      process.env.BBMS_CACHE_DIR ||
      (process.env.BBMS_WEB_PORT === "5180"
        ? "node_modules/.vite-e2e"
        : undefined),
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
    },
    server: {
      host: process.env.BBMS_PROXY_TARGET ? "0.0.0.0" : "localhost",
      port: Number(process.env.BBMS_WEB_PORT || "5173"),
      proxy: { "/api": { target }, "/socket.io": { target, ws: true } },
    },
  };
});
