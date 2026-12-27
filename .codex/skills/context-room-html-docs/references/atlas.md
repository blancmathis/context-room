# Atlas: a whole system on one page, drawn mechanism by mechanism

An atlas is one self-contained page. It opens on a map of the whole system. One press opens a region, and each region is one mechanism with its own drawing, made for it, that the reader handles. Nothing plays from start to end. The only goal is that a person who knows nothing understands fast.

**When.** The human wants to understand a whole product or project, or says the pages are heavy, flat or hard to follow. A single hard mechanism can be one region alone, with no map. Exact facts, contracts and procedures stay in Markdown.

**Not the `models.md` generator.** It draws every mechanism with the same parts, which is right for a small model inside a text page. In an atlas, the same animation with other words is the main failure: each region gets its own form.

**Start from [templates/atlas/](../templates/atlas/README.md).** It has the map, the bar, the frozen text, the checks and two example regions. Copy the folder outside the skill, change `atlas.config.mjs`, then delete the examples: they show form, not a model to repeat.

## The shape

1. **The map.** 6 to 10 regions. Each is a button with a true miniature of its drawing, a name and one idea of 4 to 8 words. The whole map fits one screen. A few threads ("A client calls", "A part fails") number the stops across regions; all stops show at once, and the reader presses the one they want.
2. **A region.** A title, one or two sentences, then the drawing, large. Under it, closed rows for the exact part: limits, code names, rare cases, "Not verified". Last, 2 to 4 neighbours, each with the reason to go there. A region not made yet stays on the map, marked "to draw".
3. **The bar.** The map in small, then every region name: any region is one press away.
4. **Words.** A term the reader may not know opens its definition in place.

## What makes a drawing clear

1. **Look for the form of this mechanism.** Ask what the reader gets wrong today, then what they must see to stop. Time is a line, a limit is places, a choice is two rails, access is the same screen seen by two people.
2. **Show what passes from one step to the next**, and how it changes: sound, then text, then a decision, then an answer, then sound.
3. **The first look is enough.** The idea is clear before any press. Then each press shows a consequence at once.
4. **Never a control whose effect depends on another choice**, or that sometimes does nothing. Draw the outcomes side by side instead.
5. **Two versions of a behaviour** (today and planned, old and new) run on two rails, one above the other, on the same input. Mark the place where they part. Say which one is on by default.
6. **The real object**, not a metaphor: the real planning, the real row, the real menu, the real sentence.
7. **One colour per actor**, the same in all regions. Green and red are only for a true state.
8. **Each thing is said once**, in the region that owns it. The others name it and link to it.
9. **Failures have their place** in the drawing. A part that breaks shows what each person hears, sees or receives.
10. **The effect stays next to the press.** On a phone too, the reader sees what changed without a scroll.
11. **An invented value is called an example.** A calculated one is called calculated.

Sound is allowed when hearing is the point (a wait, an interruption): on a press only, with the same content readable.

## Work order

1. **Facts first.** One facts file per region (`facts/<id>.md`, outside the page), from the code, each line with `path:line`. The code wins over the documents. Write what nobody could verify.
2. **Two regions by yourself**, the hardest ones, with the map. Show them to the human before the rest. Their correction becomes a rule for all the others.
3. **The others, one child per region** if you can launch agents. Each gets its facts file, the shared kit, one finished region as the standard, your concept in 3 lines and the 11 rules above. Each works in its own copy and writes only its region. You look at the images, then integrate.
4. **A fresh reader**, with the page alone: no source, no notes. About 20 questions a new colleague would ask, in the order of the system. For each: the answer, the presses, sure or not. Then every hesitation, every contradiction between two regions, and a mark out of 10 per region.
5. **Correct, then a second fresh reader.** Redraw a region marked under 7: another sentence will not save it. Then look only at what changed, and stop.

Contradictions between regions are the most common defect, since each one was drawn alone. Fix the fact at its owner, then every mention.

## Build and medium

- **One file**, 750 000 bytes at most: fonts, sounds and code are inside, and nothing loads from the network. Subset the fonts, minify the code, put the sounds in one strip.
- **Readable with no script.** In Context Room a script runs only after "Run JavaScript", on an accepted version. So the build freezes each region at rest into the HTML: drawing, cases and their ends as text. An agent and a review read that. Freeze last, or that text is old. A control that needs the script is left out of it, so the drawing at rest must be clear alone.
- **Sources stay in small files** (one script and one style sheet per region). A build command makes the page. Never edit the page by hand.
- **Prefix each region's CSS** with its own root class. Short shared names leak from one region to another.
- The kit is vanilla. Keep a region under about 18 KB.

## Done when

This replaces G1, G2, G5 and G7 for an atlas; `check-set.mjs` does not read it. G3, G4, G6, G8 and G9 still hold.

- Real presses are tested in Chromium and WebKit: each control, each case, its end. Also inside a sandboxed frame, and with scripts off.
- Tests make no sound on the human's computer. Playwright mutes headless Chromium, not WebKit: launch both through the mute wrapper.
- No sideways scroll and no page error at 1400, 780 and 390 px, light and dark. You looked at the images, failure states included.
- Targets of 44 px, text of 13 px or more, AA contrast, keyboard reach; a reader who asked for less motion sees each end at once (`transition: none`, not a very short time: it falsifies the colours a test reads).
- Every question of the second reader is answered. The report gives the doubts that remain and the marks.
- The report says what nobody tested: sounds by ear, a real phone, the live system.
