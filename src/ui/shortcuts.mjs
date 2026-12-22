/** Keyboard shortcuts as text ("Mod+Shift+L"), for the classic page and the new one (/?ui=juice).
 * The classic page reads the text between the two region marks in its own script (app.mjs). */
// #region shortcuts
function isMacPlatform() {
  const platform = navigator.userAgentData?.platform || navigator.platform || "";
  return /mac|iphone|ipad|ipod/i.test(platform);
}

function formatShortcutForPlatform(shortcut = "") {
  const parts = String(shortcut || "").split("+").filter(Boolean);
  if (!parts.length) return "";
  if (!isMacPlatform()) return parts.map((part) => part === "Mod" ? "Ctrl" : part).join("+");
  const labels = { Mod: "\u2318", Meta: "\u2318", Ctrl: "\u2303", Alt: "\u2325", Shift: "\u21e7", Enter: "\u21b5", Space: "Space", Backspace: "\u232b", Delete: "\u2326", ArrowUp: "\u2191", ArrowDown: "\u2193", ArrowLeft: "\u2190", ArrowRight: "\u2192", PageUp: "PgUp", PageDown: "PgDn" };
  return parts.map((part) => labels[part] || part).join("");
}

function keyboardShortcutFromEvent(event) {
  if (["Meta", "Control", "Alt", "Shift"].includes(event.key)) return "";
  const modifiers = [];
  if (event.metaKey || (!isMacPlatform() && event.ctrlKey)) modifiers.push("Mod");
  if (isMacPlatform() && event.ctrlKey) modifiers.push("Ctrl");
  if (event.altKey) modifiers.push("Alt");
  if (event.shiftKey) modifiers.push("Shift");
  if (!modifiers.some((modifier) => ["Mod", "Ctrl", "Alt"].includes(modifier))) return "";
  let key = String(event.key || "");
  if (key === " ") key = "Space";
  else if (key.length === 1) key = key.toUpperCase();
  const allowed = /^[A-Z0-9]$/.test(key) || ["Enter", "Space", "Backspace", "Delete", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"].includes(key);
  return allowed ? [...modifiers, key].join("+") : "";
}
// #endregion

export { formatShortcutForPlatform, keyboardShortcutFromEvent };
