import { readFileSync } from "fs";
import { fileURLToPath, URL } from "url";

import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";

// The development server answers for the pages and the files that they are made of. For everything else the pages ask their
// own address too, so it goes on to the Caldera server.
const ownFiles = /^\/(@|__|src\/|node_modules\/|index\.html$)/;
const routerFile = fileURLToPath(new URL("./src/router.js", import.meta.url));
// Reads the router each time, so that a new page is known at once. Its last route is for all other addresses and no page here.
function isPage(path) {
  const pages = [...readFileSync(routerFile, "utf8").matchAll(/path: "([^"(]+)",\s*name:/g)].map(([, page]) => page.replace(/:\w+/g, "[^/]+"));
  return new RegExp(`^(${pages.join("|")})/?$`, "i").test(path);
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [vue()],
  server: {
    proxy: {
      "/": {
        target: process.env.CALDERA_URL || "http://127.0.0.1:8888",
        // Caldera accepts a change only when the Host header names the address of the page
        changeOrigin: false,
        // What gets its address back is not passed on
        bypass({ url }) {
          const [path] = url.split("?");
          return ownFiles.test(path) || isPage(path) ? url : undefined;
        },
      },
    },
    fs: {
      allow: ["../"],
    },
  },
  build: {
    rollupOptions: {
      // Two kinds of files are not part of the build: the pages in the folders of the other plugins, which PluginView.vue names
      // for the development server (the build takes the copies in src/plugins), and what Caldera itself gives at /gui/.
      // Each pattern starts at the first letter, so that the folder in which Caldera lies may have any name.
      external: [/^(\.\.\/){3}.+\/gui\/views\//, /^\/gui\//],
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
