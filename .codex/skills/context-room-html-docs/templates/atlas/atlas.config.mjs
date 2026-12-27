// The whole system: names, map, threads, neighbours, words. Start here.
// Billy is a fictional invoicing tool: replace everything.
export const ATLAS = {
	file: "atlas.html",
	lang: "en",
	title: "Billy, from the map to the detail",
	name: "Billy",
	idea: "A small tool that sends your invoices and gets them paid. This is all of it.",

	// 6 to 10 regions: id: [name, one idea of 4 to 8 words]. "map" is a reserved id.
	// A region with no file in src/regions/ shows as "to draw".
	regions: {
		numbers: ["The invoice book", "A sent invoice never disappears."],
		reminders: ["Reminders", "Billy stops when it knows, not before."],
		sending: ["Sending", "One email, one link, one copy kept."],
		bank: ["The bank", "Each payment finds its invoice."],
		customers: ["Customers", "One card per company you bill."],
		access: ["Who sees what", "Same screen, three different people."],
	},

	// Where each region sits, as in CSS grid-template-areas. "wide" also makes the small map of the bar.
	map: {
		columns: "1fr 1fr 1fr 1fr",
		wide: ["numbers numbers reminders reminders", "sending bank customers access"],
		narrow: ["numbers numbers", "reminders reminders", "sending bank", "customers access"],
	},

	// Stories across regions: [name, [[region, what happens there], ...]]
	threads: {
		late: ["A customer pays late", [["numbers", "The invoice takes its number."], ["reminders", "Billy writes until it knows."], ["bank", "The transfer shows up, 3 days later."]]],
		wrong: ["An invoice is wrong", [["numbers", "A credit note cancels it."], ["sending", "The customer gets both."], ["access", "The accountant sees both."]]],
	},

	// 2 to 4 per drawn region, with the reason to go. Those not drawn yet stay hidden.
	neighbours: {
		numbers: [["reminders", "What happens when this invoice is not paid."], ["access", "What your accountant sees of the book."]],
		reminders: [["numbers", "Why the invoice stays, even when it is wrong."], ["bank", "How a transfer finds its invoice."]],
	},

	// [term, plain definition, optional pattern]. The first visible use in each region is underlined.
	words: [
		["credit note", "A document that cancels an invoice. It has its own number."],
		["draft", "An invoice you are still writing. Nobody has received it.", "drafts?"],
		["due date", "The last day to pay, written on the invoice."],	],

	// The words of the shell, to translate.
	say: { map: "The map", follow: "Follow a thread", next: "Next to this", todo: "to draw", go: "Go to", words: "Words" },
};
