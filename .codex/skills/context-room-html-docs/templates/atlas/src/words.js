// Words: the first visible use of each term in a region opens its definition in place.
const Words = (() => {
	const NOT_IN = "button,a,summary,h1,h2,h3,svg,code,label,dfn,.bubble";
	const LIST = ATLAS.words.map(([term, means, pattern]) => ({ term, means, find: new RegExp("(?<![\\p{L}\\p{N}])(?:" + (pattern || term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) + ")(?![\\p{L}\\p{N}])", "iu") }));
	const bubble = h("div", { cls: "bubble", role: "tooltip", id: "bubble", hidden: true }); document.body.append(bubble);
	let open = null;
	const target = (e) => e.target.closest?.("dfn"), seen = (el) => !!el && el.getClientRects().length > 0;
	const close = () => { open?.removeAttribute("aria-describedby"); open = null; bubble.hidden = true; };
	const place = () => { const r = open.getBoundingClientRect(), b = bubble.getBoundingClientRect(), above = r.top - b.height - 8; bubble.style.left = Math.max(12, Math.min(r.left, innerWidth - b.width - 12)) + "px"; bubble.style.top = (above > 8 ? above : r.bottom + 8) + "px"; };
	const show = (d) => { if (open !== d) { close(); open = d; } bubble.textContent = LIST.find((w) => w.term === d.dataset.term).means; bubble.hidden = false; d.setAttribute("aria-describedby", "bubble"); place(); };
	for (const n of ["pointerover", "pointerout"]) addEventListener(n, (e) => { if (e.pointerType === "mouse" && target(e)) n === "pointerover" ? show(target(e)) : close(); });
	addEventListener("focusin", (e) => target(e) && show(target(e))); addEventListener("focusout", close);
	addEventListener("click", (e) => target(e) && show(target(e)));
	addEventListener("pointerdown", (e) => target(e) || close());
	addEventListener("keydown", (e) => e.key === "Escape" && close());
	addEventListener("scroll", () => open && place(), { passive: true });

	function pass(page) {
		const done = new Set();
		for (const d of page.querySelectorAll("dfn")) if (seen(d)) done.has(d.dataset.term) ? d.replaceWith(...d.childNodes) : done.add(d.dataset.term);
		const left = LIST.filter((w) => !done.has(w.term)), walk = document.createTreeWalker(page, NodeFilter.SHOW_TEXT), texts = [];
		while (walk.nextNode()) texts.push(walk.currentNode);
		for (let n of texts) {
			const p = n.parentElement;
			if (!p || !n.data.trim() || p.closest(NOT_IN) || !seen(p) || /flex|grid/.test(getComputedStyle(p).display)) continue;
			for (let i = 0; i < left.length; i++) {
				const found = left[i].find.exec(n.data); if (!found) continue;
				const word = n.splitText(found.index), rest = word.splitText(found[0].length), d = h("dfn", { "data-term": left[i].term, tabindex: "0" });
				word.replaceWith(d); d.append(word); left.splice(i, 1); i = -1; n = rest;
			}
		}
	}
	// A region redraws itself: look again after each change.
	const watch = (page) => {
		let t; const again = () => { if (page.classList.contains("on")) pass(page); if (open && !open.isConnected) close(); seer.takeRecords(); };
		const seer = new MutationObserver(() => { clearTimeout(t); t = setTimeout(again, 90); });
		seer.observe(page, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "open"] }); again();
	};
	return { watch, close };
})();
