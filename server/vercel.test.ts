import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

// Vercel compiles api/index.ts with the nearest tsconfig (api/tsconfig.json). Node only loads the result if it is
// CommonJS: as ES modules, the extensionless relative imports (`../server/app`) can't be resolved.
describe("the Vercel Function build", () => {
  const configPath = path.join(__dirname, "../api/tsconfig.json");
  const { config, error } = ts.readConfigFile(configPath, ts.sys.readFile);
  const { options } = ts.parseJsonConfigFileContent(config, ts.sys, path.dirname(configPath));

  it("api/tsconfig.json parses and emits CommonJS", () => {
    expect(error).toBeUndefined();
    expect(options.module).toBe(ts.ModuleKind.CommonJS);
  });

  it("compiles api/index.ts to require() calls, not import statements", () => {
    const source = readFileSync(path.join(__dirname, "../api/index.ts"), "utf8");
    const out = ts.transpileModule(source, { compilerOptions: options }).outputText;
    expect(out).toContain('require("../server/app")');
    expect(out).not.toMatch(/^import /m);
  });
});
