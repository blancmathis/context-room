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

## Marks

| Mark | Use |
|---|---|
| Example: | A value that illustrates and is not the specification |
| Simplified: | A layer that leaves something out on purpose; say what, and link the full rule |
| Planned | Behaviour that does not exist yet; keep it apart from what works today |
| Not verified | A fact with no source that you could check |

Never mix what works today and what is planned in the same paragraph or the same diagram.

## Labels in visuals

- A node: a noun with its role or state, 4 words at most.
- An arrow: a verb, 4 words at most.
- A table header: one or two words. The unit sits in the header.

## Tone

- Say what the system does. Do not describe the code. "The Hub keeps the accepted text", not "The `acceptedStore` module persists a blob".
- No history of how the page was written. No praise of the system.
- Write in the language of the project's documentation. Keep code names and interface words in their own language.
