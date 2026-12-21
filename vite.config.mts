import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const root = import.meta.dirname;

// The React client lives in client/ and builds to dist/, which Express (npm start) or Vercel serves as static files.
// Files in public/ (theme.js, favicon.ico, .well-known/) are copied to dist/ as they are.
export default defineConfig({
  root: path.join(root, "client"),
  publicDir: path.join(root, "public"),
  resolve: { alias: { "@": root } },
  plugins: [react()],
  build: { outDir: path.join(root, "dist"), emptyOutDir: true },
});
