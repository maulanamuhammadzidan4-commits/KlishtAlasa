// Builds dist/chrome and dist/firefox (same code, different manifest + build target).
import { build } from "esbuild";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf8"));

// Public half of a development key so the unpacked Chrome extension id is stable
// across machines (id: see README). Not a secret. Use your own key for store builds.
const CHROME_DEV_KEY = (await readFile(join(root, "scripts/chrome-dev-key.pub"), "utf8")).trim();

const common = {
  manifest_version: 3,
  name: "KlishtAlasa Activity Monitor",
  version: pkg.version,
  description:
    "Sends the foreground domain and time to your local KlishtAlasa backend. No URLs, titles or page content.",
  permissions: ["tabs", "storage", "alarms"],
  host_permissions: ["http://127.0.0.1/*", "http://localhost/*"],
  incognito: "not_allowed",
  options_ui: { page: "options.html", open_in_tab: true },
  // toolbar button: shows a "!" badge when storage problems threaten data; click opens the options page
  action: { default_title: "KlishtAlasa Activity Monitor" },
};

const manifests = {
  chrome: {
    ...common,
    minimum_chrome_version: "120",
    key: CHROME_DEV_KEY,
    background: { service_worker: "background.js" },
  },
  firefox: {
    ...common,
    background: { scripts: ["background.js"] },
    browser_specific_settings: {
      gecko: {
        id: "activity-monitor@klishtalasa.local",
        strict_min_version: "128.0",
        data_collection_permissions: { required: ["browsingActivity"] },
      },
    },
  },
};

for (const target of Object.keys(manifests)) {
  const out = join(root, "dist", target);
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  await build({
    entryPoints: {
      background: join(root, "src/background.ts"),
      options: join(root, "src/options/options.ts"),
    },
    outdir: out,
    bundle: true,
    format: "iife",
    target: "es2022",
    minify: false,
    sourcemap: false,
    define: { __BROWSER_TARGET__: JSON.stringify(target) },
    logLevel: "warning",
  });
  await cp(join(root, "src/options/options.html"), join(out, "options.html"));
  await writeFile(join(out, "manifest.json"), `${JSON.stringify(manifests[target], null, 2)}\n`);
  console.log(`built dist/${target}`);
}
