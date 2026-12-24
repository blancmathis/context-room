// A line of the console counts as a fault of the page, except what Firefox alone writes about a page that works:
// the code of a library, a frame measured while it loads, and a module left behind because the page changed or closed.
// A module that is really missing still fails its test in the two other engines, and wherever the page needs it.
// The machine that runs the tests can change its network (a container starts): Chromium cuts what was on its way, and the page asks again.
// The specs block the service worker (see their first lines), and Playwright says so in the console.
const NOISE = [
  /^Service Worker registration blocked by Playwright$/,
  /unreachable code after return statement.*\/vendor\//,
  /Layout was forced before the page was fully loaded/,
  /Loading failed for the module with source/,
  /The connection to \S+\/api\/runtime-events\S* was interrupted while the page was loading/,
  /net::ERR_NETWORK_CHANGED/,
];
export const isFault = (message) => ["error", "warning"].includes(message.type()) && !NOISE.some((line) => line.test(message.text()));
