// The Hub list follows what happens in its projects (T-c1 F2): a write asks for a rebuild, one rebuild at a time.
// A stream of writes by agents rebuilds a third of the time at most. A decision by a person does not wait that long:
// the page it leads to would list, for up to twice the time of a rebuild, a file that is already decided.
const SETTLE_MS = 300;
const DECISION_WAIT_MS = 2_000;

export function createHubFollow(rebuild) {
  let timer = null, dueAt = 0, running = false, again = "", closed = false, endedAt = 0, tookMs = 0;
  const run = async () => {
    timer = null;
    running = true;
    again = "";
    const startedAt = Date.now();
    try { await rebuild(); } catch {}
    running = false;
    endedAt = Date.now();
    tookMs = endedAt - startedAt;
    if (again) follow({ decision: again === "decision" });
  };
  const follow = ({ decision = false } = {}) => {
    // A closed server rebuilds nothing: a late rebuild would write the Hub home again after its owner removed it.
    if (closed) return;
    if (running) {
      if (decision || !again) again = decision ? "decision" : "write";
      return;
    }
    const rest = Math.max(SETTLE_MS, endedAt + 2 * tookMs - Date.now());
    const wait = decision ? Math.min(rest, DECISION_WAIT_MS) : rest;
    if (timer) {
      if (Date.now() + wait >= dueAt) return;
      clearTimeout(timer);
    }
    dueAt = Date.now() + wait;
    timer = setTimeout(run, wait);
    timer.unref?.();
  };
  return {
    follow,
    close() {
      closed = true;
      clearTimeout(timer);
      timer = null;
    },
  };
}
