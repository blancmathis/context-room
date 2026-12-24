// A line of the console counts as a fault of the page, except what Firefox alone writes about a page that works:
// the code of a library, a frame measured while it loads, and a module left behind because the page changed or closed.
// A module that is really missing still fails its test in the two other engines, and wherever the page needs it.
const FIREFOX = [
  /unreachable code after return statement.*\/vendor\//,
  /Layout was forced before the page was fully loaded/,
  /Loading failed for the module with source/,
];
export const isFault = (message) => ["error", "warning"].includes(message.type()) && !FIREFOX.some((line) => line.test(message.text()));
