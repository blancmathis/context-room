// One Hub in a process of its own, so that a restart is a real one. It tells what it read; "stop" ends it as a signal does.
import { createMemoryServer, keptAnswerStats } from "../../src/context_room.mjs";

const room = createMemoryServer({ root: process.env.TEST_HUB_ROOT, registerInHub: false, landOnHubHome: true });
room.server.listen(0, "127.0.0.1", () => process.send({ port: room.server.address().port, nonce: room.ownerMutationNonce, projectId: room.projectId }));
process.on("message", (message) => { if (message === "stop") process.exit(0); else process.send({ stats: keptAnswerStats() }); });
