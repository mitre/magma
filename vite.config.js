import { fileURLToPath, URL } from "url";

import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [vue()],
  server: {
    fs: {
      allow: ["../"],
    },
  },
  build: {
    rollupOptions: {
      external: [
        /gui/
      ]
    }
  },
  esbuild: {
    // Keep the license banners (/*! ... */) of bundled libraries in dist/;
    // vite 7.3 strips legal comments from minified output by default.
    legalComments: "inline",
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: "./src/tests/setup.js",
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url))
    },
  }
});
