import { createApp } from "./app";
import { getExtensionApi } from "./browser/api";

declare const __BROWSER_TARGET__: string; // injected by scripts/build.mjs: "chrome" | "firefox"

createApp({ api: getExtensionApi(), browserName: __BROWSER_TARGET__ }).start();
