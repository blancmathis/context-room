// Finds Playwright and esbuild in the folder you give: --tools DIR, or ATLAS_TOOLS=DIR (or DIR1:DIR2).
import { createRequire } from "node:module";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { mute } from "./mute.mjs";

export const HERE = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2), at = argv.indexOf("--tools");
const given = at >= 0 ? argv.splice(at, 2)[1] : process.env.ATLAS_TOOLS;
export const args = argv; // what is left once --tools is read

export function tool(name) {
	for (const dir of [...(given || "").split(delimiter).filter(Boolean), HERE]) {
		try { return createRequire(join(resolve(dir), "package.json"))(name); } catch (e) { if (e.code !== "MODULE_NOT_FOUND") throw e; }
	}
	return null;
}

// CHROMIUM_BIN, optional: another Chromium.
export async function launch(name = "chromium") {
	const pw = tool("playwright");
	if (!pw) { console.error("Playwright not found: give --tools DIR or ATLAS_TOOLS=DIR"); process.exit(2); }
	return mute(pw[name]).launch(name === "chromium" && process.env.CHROMIUM_BIN ? { executablePath: process.env.CHROMIUM_BIN } : {});
}
