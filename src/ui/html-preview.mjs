/** A project's HTML page, shown and never run: the classic page and the new one share this text.
 * The region goes into the inline script of the classic page (see app.mjs), so it uses nothing from outside itself,
 * and its comments are here because every byte in it counts for that page.
 * - htmlPreviewFrame: WebKit also blocks parent-installed link handlers without allow-scripts. The sanitized
 *   document's explicit script-src 'none' still forbids all author scripts; do not relax that CSP when changing
 *   this sandbox.
 * - htmlPreviewDocument: the reader and the visual diff are always static, even for an accepted page.
 *   A picture of the project keeps its path in data-cr-src: look.links reads it and puts the picture itself there
 *   (inlineLinkedStyles). The frame never asks for an address.
 * - htmlAnchorTarget: the section an anchor names, its text without the sign, and its element, if any.
 * - wireHtmlFrame: handlers installed from outside the document, once for each document the frame loads. */
// #region html preview
function htmlPreviewDocument(source, look) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(String(source || ""), "text/html");
  const scripts = [...doc.querySelectorAll("script")].map((script) => (script.getAttribute("src") || "").split(/[/?#]/).filter(Boolean).pop() || "an inline script");
  doc.querySelectorAll("script, iframe, frame, object, embed, base, link:not([rel~=stylesheet i])").forEach((element) => element.remove());
  const shown = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT, { acceptNode: (node) => node.data.trim() && !node.parentElement.closest("style, noscript, template") ? 1 : 3 }).nextNode();
  if (scripts.length && !shown && !doc.body.querySelector("img, svg, picture, video, canvas")) {
    const note = doc.createElement("p");
    note.dataset.crBlank = "";
    note.setAttribute("style", "margin:24px;padding:16px;border:1px solid #c9c2b4;border-radius:8px;font:16px/1.5 system-ui,sans-serif;color:#2b2a27;background:#fffdf8");
    note.textContent = "This preview is blank. Its content comes from " + [...new Set(scripts)].join(", ") + ". Previews keep scripts off. Only inline JavaScript can run in the interactive view of an accepted page.";
    doc.body.prepend(note);
  }
  doc.querySelectorAll("*").forEach((element) => {
    for (const attribute of [...element.attributes]) {
      const name = attribute.name.toLowerCase();
      const value = attribute.value.trim();
      if (name.startsWith("on") || name === "xlink:href" || name === "action" || name === "formaction") {
        element.removeAttribute(attribute.name);
      } else if (name === "href" && !/^(?!\/\/)(?:(?:cr:\/\/|\.{0,2}\/|[A-Za-z0-9_.-])[A-Za-z0-9_./@~-]*)?(?:#[^\s]*)?$/i.test(value)) {
        element.removeAttribute(attribute.name);
      } else if (name === "data-cr-document" && !/^[a-z0-9]+(?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9]+(?:[a-z0-9-]*[a-z0-9])?)+$/i.test(value)) {
        element.removeAttribute(attribute.name);
      } else if (["src", "srcset", "poster"].includes(name) && !/^data:(?:image|font|audio|video)\//i.test(value)) {
        if (name === "src" && element.localName === "img") element.dataset.crSrc = value;
        element.removeAttribute(attribute.name);
      } else if (name === "http-equiv" && value.toLowerCase() === "refresh") {
        element.remove();
        break;
      }
    }
  });
  look.links?.(doc);
  const policy = doc.createElement("meta");
  policy.setAttribute("http-equiv", "Content-Security-Policy");
  policy.setAttribute("content", "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; form-action 'none'; base-uri 'none'; frame-src 'none'; connect-src 'none'");
  const theme = doc.createElement("style");
  theme.setAttribute("data-context-room-visual-system", look.theme);
  theme.textContent = look.styles;
  doc.documentElement.dataset.contextRoomTheme = look.theme;
  doc.head.prepend(theme);
  doc.head.prepend(policy);
  return "<!doctype html>\n" + doc.documentElement.outerHTML;
}

function htmlPreviewFrame(filePath, documentText, escape) {
  return '<iframe class="html-preview-frame" sandbox="allow-same-origin allow-scripts" referrerpolicy="no-referrer" title="HTML preview: ' + escape(filePath || "document") + '" srcdoc="' + escape(documentText) + '"></iframe>';
}

function htmlPreviewZoom(root, factor) {
  root.style.removeProperty("zoom");
  root.style.removeProperty("font-size");
  if (factor === 1) return;
  if ("zoom" in root.style) root.style.zoom = String(factor);
  else root.style.fontSize = Math.round(factor * 100) + "%";
}

function htmlDocumentHeadings(doc) {
  return [...doc.querySelectorAll("h1, h2, h3, h4, h5, h6")]
    .map((heading, index) => ({ text: (heading.textContent || "").replace(/\s+/g, " ").trim(), level: Number(heading.tagName.slice(1)), slug: String(index), node: heading }))
    .filter((heading) => heading.text);
}

function normalizedDocumentLinkPath(currentPath, href) {
  const cleanHref = String(href || "").split("#")[0];
  if (!cleanHref) return "";
  const base = String(currentPath || "").split("/").slice(0, -1);
  const parts = cleanHref.startsWith("/") ? [] : base;
  for (const segment of cleanHref.replace(/^\.\//, "").split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") parts.pop();
    else parts.push(segment);
  }
  return parts.join("/");
}

function htmlAnchorTarget(doc, anchor) {
  let id = String(anchor).replace(/^#/, "");
  try { id = decodeURIComponent(id); } catch {}
  return { id, node: id ? doc.getElementById(id) || [...doc.getElementsByName(id)].find((el) => el.localName === "a") : doc.body };
}

function showHtmlTarget(node) {
  node.scrollIntoView({ block: "start" });
  if (!node.hasAttribute("tabindex") && node.tabIndex < 0) node.tabIndex = -1;
  node.focus?.({ preventScroll: true });
}

function wireHtmlFrame(frame, { path, ready, moved, openId, openPath }) {
  const attach = () => {
    const frameDocument = frame.contentDocument;
    if (!frame.isConnected || frameDocument?.URL !== "about:srcdoc" || frameDocument.readyState === "loading" || frame.__contextRoomNavigationDocument === frameDocument) return;
    frame.__contextRoomNavigationDocument = frameDocument;
    ready(frameDocument);
    for (const type of ["pointerdown", "keydown", "wheel"]) frameDocument.addEventListener(type, moved, { passive: true });
    frameDocument.addEventListener("click", (event) => {
      const anchor = event.target?.closest?.("a[href], area[href], [data-cr-document]");
      if (!anchor) return;
      event.preventDefault();
      const explicitId = anchor.getAttribute("data-cr-document");
      const href = (anchor.getAttribute("href") || "").trim();
      const fragment = href.includes("#") ? href.slice(href.indexOf("#")) : "";
      const target = explicitId ? "cr://" + explicitId + fragment : href;
      const fresh = event.metaKey || event.ctrlKey;
      if (/^cr:\/\//i.test(target)) openId(target, fresh);
      else openPath(href.startsWith("#") ? path() : normalizedDocumentLinkPath(path(), href), fragment, fresh);
    });
  };
  frame.addEventListener("load", attach);
  attach();
}
// #endregion

export { htmlAnchorTarget, htmlDocumentHeadings, htmlPreviewDocument, htmlPreviewFrame, htmlPreviewZoom, normalizedDocumentLinkPath, showHtmlTarget, wireHtmlFrame };
