/** The guide of the agent commands, for the classic page and the new one (/?ui=juice).
 * The classic page reads the text between the two region marks in its own script (app.mjs). */
// #region agent cli guide
/** `instruction`: what an agent never decides, as the server writes it (review_authority.mjs). */
function agentCliPrompt(instruction) {
  return "Use context-room docs search and docs read for accepted documentation. Resume readerToken with --reader to receive changes to documents already read. Use changes list, changes begin --scope local|shared, changes status, and changes submit for isolated proposals. Edit only the returned editRoot. Consult the relevant capabilities section for other operations. Never write directly to Shared main. " + instruction;
}
function renderAgentCliGuide(prompt, escapeHtml) {
  return '<div class="agent-cli-guide">'
    + '<div class="agent-cli-capabilities">'
      + '<section><h4>What your agent can do</h4><ul>'
        + '<li>Search accepted documentation and read exact documents or sections without launching a model.</li>'
        + '<li>Prepare, inspect, and submit isolated local or Shared proposals.</li>'
        + '<li>Inspect the complete advanced command contract only when it is needed.</li>'
      + '</ul></section>'
      + '<section><h4>What remains human-owned</h4><ul>'
        + '<li>Accepting or rejecting each file awaiting review through direct human controls. An agent never makes these decisions. Once every file is reviewed, the human explicitly puts the selected result on main or rejects the exact proposal.</li>'
      + '</ul></section>'
    + '</div>'
    + '<details class="agent-cli-more">'
      + '<summary><span class="agent-cli-more-summary"><strong>Advanced capabilities</strong><span>Keep the root workflow small and inspect specialized operations only when needed.</span></span><span class="agent-cli-more-chevron" aria-hidden="true">›</span></summary>'
      + '<ul>'
        + '<li><strong>Docs:</strong> search, read, and inspect accepted documentation.</li>'
        + '<li><strong>Changes:</strong> begin, inspect, and submit proposals without making review decisions.</li>'
        + '<li><strong>Capabilities:</strong> list every advanced command without choosing one automatically.</li>'
        + '<li><strong>Administration:</strong> Explicit project, UI, watch, review, proposal, shared, settings, and doctor operations.</li>'
        + '<li><strong>Diagnostics:</strong> Context inspection, deterministic document inspection, shared security, hooks, and Hub diagnostics.</li>'
        + '<li>Use <code>context-room capabilities</code> to inspect them. No command interprets an objective or chooses another command.</li>'
      + '</ul>'
    + '</details>'
    + '<div class="agent-cli-handoff">'
      + '<div class="agent-cli-handoff-head"><strong>Give this to your agent</strong><p>Paste these instructions into any coding agent. It can then inspect the installed CLI for the complete, current command set.</p></div>'
      + '<pre class="agent-cli-prompt" data-agent-cli-prompt>' + escapeHtml(prompt) + '</pre>'
      + '<div class="settings-body-toolbar"><code class="agent-cli-command">context-room docs search "&lt;query&gt;" --root .</code><button id="copyAgentCliInstructions" class="secondary" type="button" data-copy-agent-cli-prompt>Copy instructions</button></div>'
    + '</div>'
  + '</div>';
}
// #endregion
export { agentCliPrompt, renderAgentCliGuide };
