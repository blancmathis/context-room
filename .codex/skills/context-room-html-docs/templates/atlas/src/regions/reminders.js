// EXAMPLE OF FORM: delete this file, reminders.css and checks/reminders.mjs.
// What the reader gets wrong: "The customer pays, so Billy stops writing."
// What they must see: time is a line. Between the payment and the news of it, Billy still writes.
REGION.reminders = (() => {
	const FIRST = -4, LAST = 27, MAX = 24, MAILS = [3, 10, 20];
	const x = (day) => ((Math.min(day, LAST) - FIRST) / (LAST - FIRST)) * 100 + "%";
	// Three ways to pay, one rail each.
	const WAYS = [
		{ id: "card", name: "Card link", how: "Billy knows at once.", knows: (d) => d },
		{ id: "transfer", name: "Bank transfer", how: "On by default. Billy knows 3 days later.", knows: (d) => d + 3 },
		{ id: "broken", name: "Transfer, bank link expired", how: "Billy never knows, unless you tell it.", knows: () => Infinity },
	];
	const plural = (n, w) => n + " " + w + (n > 1 ? "s" : ""), when = (d) => d < 0 ? plural(-d, "day") + " early" : d ? plural(d, "day") + " late" : "on the due date";
	// Reminders leave in the morning, payments come in the afternoon.
	const fate = (mail, paid, knows) => mail <= paid ? "sent" : mail < knows ? "wrong" : "stopped";
	const end = (way, paid) => {
		const f = MAILS.map((m) => fate(m, paid, way.knows(paid))), sent = f.filter((v) => v === "sent").length, wrong = f.filter((v) => v === "wrong").length;
		if (wrong) return (sent ? plural(sent, "reminder") + " before the payment, then " : "") + wrong + " to a customer who has paid.";
		return (sent ? plural(sent, "reminder") + (sent > 1 ? ", all before the payment." : ", before the payment.") : "No reminder at all.") + (way.id === "broken" ? " The invoice still shows as unpaid." : "");
	};

	function draw(host) {
		const out = h("output", {}), rails = WAYS.map((way) => {
			const gap = h("i", { cls: "gap" }), paid = h("i", { cls: "paid" }), knows = h("i", { cls: "knows" }, h("span", {}, "Billy knows")), says = h("p", { cls: "end", "aria-live": "polite" });
			const mails = MAILS.map((d) => h("i", { cls: "mail", style: { left: x(d) } }, h("svg", { viewBox: "0 0 34 24", "aria-hidden": "true" }, h("rect", { x: 1.5, y: 1.5, width: 31, height: 21, rx: 3 }), h("path", { d: "M3 4l14 10L31 4" })), h("span", {})));
			const el = h("div", { cls: "rail", "data-way": way.id }, h("div", { cls: "way" }, h("h3", {}, way.name), h("p", {}, way.how)), h("div", { cls: "line" }, h("i", { cls: "track" }), gap, mails, paid, knows), says);
			return { el, set(day) {
				const k = way.knows(day); gap.style.left = paid.style.left = x(day); gap.style.width = "calc(" + x(k) + " - " + x(day) + ")";
				knows.hidden = k === Infinity; knows.style.left = x(k); knows.classList.toggle("flip", k > 17);
				MAILS.forEach((m, i) => { const f = fate(m, day, k); mails[i].className = "mail " + f; mails[i].lastChild.textContent = { sent: "sent", wrong: "by mistake", stopped: "not sent" }[f]; });
				says.textContent = end(way, day); says.classList.toggle("bad", MAILS.some((m) => fate(m, day, k) === "wrong"));
			} };
		});
		const slide = h("input", { type: "range", min: FIRST, max: MAX, step: 1, value: 8, cls: "live", "aria-label": "Day of the payment", style: { "--share": (MAX - FIRST) / (LAST - FIRST) }, oninput: () => set(+slide.value) });
		const set = (day) => { out.textContent = when(day); slide.setAttribute("aria-valuetext", when(day)); rails.forEach((r) => r.set(day)); };
		host.append(
			h("div", { cls: "rail top" }, h("div", { cls: "way" }, h("h3", {}, "The customer pays"), out), h("div", { cls: "line" }, slide, h("div", { cls: "days", "aria-hidden": "true" }, [[0, "due"], ...MAILS.map((d) => [d, "+" + d])].map(([d, t]) => h("span", { style: { left: x(d) } }, t)))), h("p", { cls: "live" }, "Move the day. The three rails get the same payment.")),
			...rails.map((r) => r.el),
			h("div", { cls: "foot" }, h("p", {}, "Hatched: the customer has paid, and Billy does not know it. Days count from the due date. The payment is an example.")));
		set(8);
	}

	return {
		lead: "A late customer gets up to three emails. Billy stops when it knows about the payment. That can be days later.",
		draw,
		text: () => WAYS.map((w) => [w.name + ", paid 8 days late", w.how + " " + end(w, 8)]),
		exact: [
			["The three emails", "3, 10 and 20 days after the due date.", table([["3 days", "“Invoice F-043 is waiting for you.”"], ["10 days", "“Invoice F-043 is 10 days late.”"], ["20 days", "“Last reminder for invoice F-043.”"]]) + "<p>They leave at 9:00, from <code>sendReminders()</code>.</p>"],
			["When the bank link expires", "Every 90 days.", "<p>Until you renew it, press <b>Mark as paid</b> on each invoice.</p>"],
			["Not verified", "Bank holidays.", "<p>Whether a transfer then takes more than 3 days.</p>"],
		],
		mini: () => svg(300, 150, [0, 1, 2].map((r) => { const y = 36 + r * 48, paid = 120, knows = [120, 160, 298][r]; return [line("M2 " + y + "H298", "mini-line"), knows > paid && line("M" + paid + " " + y + "H" + knows, "mini-gap"), [66, 142, 240].map((m) => box(m - 12, y - 28, 24, 16, m < paid ? "mini-billy" : m < knows ? "mini-bad" : "mini-hollow")), dot(paid, y, 7, "mini-customer"), r < 2 && dot(knows + (r ? 0 : 12), y, 7, "mini-billy")]; })),
	};
})();
