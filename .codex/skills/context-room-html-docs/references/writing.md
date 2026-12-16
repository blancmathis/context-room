# Writing

## Sentences

- One idea per sentence. 20 words at most.
- Active voice, present tense, "you". "The checker rejects a changed text", not "A changed text is rejected".
- The condition first: "When the text changes, the file waits for you." A reader outside the condition skips at once.
- Simple words. No "leverage", "robust", "seamless", "simply".
- A paragraph has 4 sentences at most.

## Titles and headings

- The page title names the answer or the notion: "How a change becomes accepted", "Accepted version".
- A content heading states or asks something: "Why the check uses the text, not the file name".
- The fixed headings keep their text (see [navigation.md](navigation.md)).
- Test: read only the headings. They must give the outline of the answer.

## Words

- One word per notion in the whole set. Never "proposal" on one page and "change set" on the next.
- Use the word of the interface when one exists. The human sees it on the screen.
- Plain name first, name in the code second, once: "the exact-text check (`verifyHash`)".
- Define a term at first use on each page, in 3 to 6 words, and link it to the glossary.
- A word of the interface, a command and a code name are terms too, also inside `<details>`, a table or a diagram: "Hub", "nonce", `docs read`. Define each in place, or remove it. A name that only an agent needs goes under "Where it lives".
- 4 new terms per page. A fifth means the page needs a prerequisite.

## Gestures and commands

- When the page tells the human to do something, give the gesture: where on the screen, the exact label, the key. Form: "On (screen), press "(label)" (key X)."
- When the human or an agent must run something, write the complete command with its arguments in `<code>`, once. The complete reference stays with its owner, linked.
- A page about an object says what happens for each thing that can be done to it: create, change, delete, leave waiting. Name a case that has no source and mark it "Not verified". Do not pass over it: the reader will meet it.

## Numbers

- A number has a unit and a scale: "3 400 tokens, about 2 % of the window".
- Never "fast", "many", "often" when a number exists.
- "Example:" before a value that only illustrates.
- An exact limit names its owner: "30 seconds (owner: Review limits)".

## Examples

- Real names and values of the project. The anchor case of the set.
- One normal case and one case at the limit.
- An example that shows a wrong way says so in its first words: "Wrong:".
- Mark the example once, with an Example note: `<p class="set-note" data-kind="example"><b>Example</b> …</p>`. The same example serves the whole set.

## Word budgets

Each page type has a budget for its main content. The visual language carries a part of the meaning, so a page needs fewer words than prose.

| Page type | Main content |
|---|---|
| Home | 100 to 180 words |
| Tour | 180 to 320 words |
| Concept | 140 to 260 words |
| Mechanism | 200 to 380 words |
| Decision | 150 to 290 words |
| Troubleshooting | 30 to 55 words for each case |
| Glossary | 15 to 35 words for each entry |

- Main content is what the reader sees with each `<details>` closed: title, question, In short, sections, Remember. Tags, step numbers and chips count as words.
- The count leaves out the stepper and the pager (`nav`), the footer, the link cards, a line that only sends to a page ("Explained in: …"), and the body of a closed `<details>`.
- The checker prints the count in its table and warns above the maximum. It does not check the minimum: under it, make sure that the example and the Rule are there.
- Never delete a fact for a count. Move it: into `<details>`, to another page, or to its owner with a link.
- Never add words to reach a number.
- Troubleshooting and glossary are lookup pages. Nobody reads them from top to bottom, so the budget is for each entry, not for the page.
- 4 new terms for each page (see "Words").

## Do not say it twice

- Do not write in a paragraph what a visual shows. Keep a sentence near a visual only if it adds a fact.
- The actor tag replaces the subject. Write `<span class="set-who">Agent</span> pushes`, not "The agent pushes" after an Agent tag.
- One Rule note after a visual replaces the paragraph of conclusion.
- Exceptions and rare cases go into `<details>`.

## Marks

| Mark | Form | Use |
|---|---|---|
| Rule | `p.set-note[data-kind=rule]` | The one thing that a visual proves. One sentence. |
| Example | `p.set-note[data-kind=example]` | A value or a case that illustrates and is not the specification |
| Watch | `p.set-note[data-kind=watch]` | A trap that the reader must know before they act |
| Not verified | `p.set-note[data-kind=unverified]` | A fact with no source that you could check |
| Simplified: | first word of the sentence | A layer that leaves something out on purpose; say what, and link the full rule |
| ✓ Works · ○ Planned · ? Not verified | rows of `ul.set-status` | What the product does today, on the home page |
| ✓ · … · ✕ | `span.set-state` | The state of a thing: in effect, not decided, stopped ([visuals.md](visuals.md)) |

- The first word of a note is real text in `<b>`: a reader without CSS gets it.
- Never mix what works today and what is planned in the same paragraph or the same visual.
- Put a state mark only on the fact that has this state ([visuals.md](visuals.md)).

## Labels in visuals

- A node where an actor acts: a verb first, 3 words at most ("Edits the fee"). The actor is in the tag.
- A node that is a thing: its name, 3 words at most, with its state chip ("… waiting", "Preview").
- An arrow of a flow: a verb, 1 to 3 words ("pushes", "shown to").
- A step heading: the number, the actor tag, the verb. Use the verb of the track node.
- A fact card: a verb, then 8 words at most.
- A fork branch: "If …", one chip, one sentence.
- A stepper name: 1 or 2 words. A link card title: the question of the reader.
- A guide diagram (`cr-diagram`): a node is a noun of 4 words at most; an arrow is a verb of 4 words at most.
- A table header: one or two words. The unit sits in the header.

## Tone

- Say what the system does. Do not describe the code. "The Hub keeps the accepted text", not "The `acceptedStore` module persists a blob".
- No history of how the page was written. No praise of the system.
- Write in the language of the project's documentation. Keep code names and interface words in their own language.
