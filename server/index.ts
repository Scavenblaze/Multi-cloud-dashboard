// Runs the whole app on one port: the API from server/app.ts plus the React client.
//   npm run dev    Vite serves the client with hot reload, through Express, so cookies and /api share an origin
//   npm start      serves the production build in dist/ (run `npm run build` first)
import path from "node:path";
import express from "express";
import { createApp } from "./app";

if (process.argv.includes("--prod")) process.env.NODE_ENV = "production";
const production = process.env.NODE_ENV === "production";
const port = Number(process.env.PORT ?? 3000);
const root = path.resolve(__dirname, "..");

async function main() {
  // Vite is only loaded in development; in production the client is plain files.
  const vite = production
    ? null
    : await (await import("vite")).createServer({ root: path.join(root, "client"), configFile: path.join(root, "vite.config.mts"), server: { middlewareMode: true }, appType: "spa" });

  const app = createApp({
    dev: !production,
    serveClient(app) {
      if (vite) {
        app.use(vite.middlewares);
        return;
      }
      const dist = path.join(root, "dist");
      app.use(
        express.static(dist, {
          dotfiles: "allow", // /.well-known/security.txt
          index: false,
          setHeaders(res, file) {
            // Vite puts a content hash in every asset name, so those can be cached for good.
            if (file.startsWith(path.join(dist, "assets") + path.sep)) res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
          },
        }),
      );
      // Every other path is a page of the single-page app.
      app.get("/{*path}", (_req, res) => res.sendFile(path.join(dist, "index.html"), { headers: { "Cache-Control": "no-cache" } }));
    },
  });

  app.listen(port, () => console.info(`Cloud Costs on http://localhost:${port} (${production ? "production" : "development"})`));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
