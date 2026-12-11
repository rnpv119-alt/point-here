---
name: point-here
description: Let the user point at parts of a screen instead of describing them. Opens a screenshot of the UI where they draw with a mouse or finger while typing; rough strokes become clean boxes, circles and arrows, and each mark is tied to its place in their sentence and to the DOM element under it. Use when the user invokes /point-here, says things like "여기", "이 부분", "저기 위에", "왼쪽 밑에", "화면에 표시할게", "let me show you", "this part", or when UI feedback is ambiguous about which element or position is meant.
---

# point-here

The user marks a screenshot while typing. You get back their sentence with circled numbers (①②③) at the exact
places they made each mark, plus what each number points at: shape, coordinates, and the element under it
(selector, text, and component or source file when the framework exposes them).

Scripts live in `scripts/` next to this file. They need only Node. Capturing a live page also needs Playwright.
`<skill>` below means the folder that holds this file.

## 1. Capture the screen

Pick the screen the conversation is about. Start the dev server first if it is not running.

```bash
node <skill>/scripts/prepare.js --url http://localhost:3000/settings --viewport mobile
```

- `--viewport mobile | tablet | desktop | WIDTHxHEIGHT` (default desktop). Match what the user is looking at;
  if they are on a phone or talking about the mobile layout, use `mobile`.
- `--html file.html` for a static file. `--viewport-only` to skip the part below the fold. `--dark` for dark mode.
- `--before steps.js` runs `module.exports = async (page) => { ... }` before the capture: log in, open a
  dialog, fill a form, anything needed to reach the state the user wants to mark.
- `--image shot.png` uses an existing screenshot (no element data, marks come back as coordinates only). Use
  this when Playwright is unavailable or the screen is not a web page.
- `--lang ko|en` fixes the page language; otherwise it follows the browser.

It prints JSON with `dir` (the session folder) and `files`.

## 2. Show it and collect the marks

Choose by where the user can reach:

### A. Local: the user's browser can open your localhost

```bash
node <skill>/scripts/serve.js <dir>            # add --lan to also print a phone URL for the same Wi-Fi
```

Run it in the background, tell the user the page is open (it opens their browser; give them the printed URL
too), and wait. When they press Send the command prints the report and exits. It also writes `result.json`,
`annotated.jpg` and, when the marks sit in a small part of the screen, `focus.png` into the session folder.

### B. Cloud or phone: you run in a remote container, or the user is on mobile

The user cannot reach your localhost, so publish the session folder as an artifact. The page stays open
while you work: the user marks, presses Send (one or more times), then Apply; you are told without them
typing anything, you make the change, and the open page switches to the new screen for the next round.

1. Publish the three entries of `files` with the artifact tool that publishes files from disk, keeping each
   `as` name (`index.html`, `bundle.json`, `shot.png` or `shot.jpg`). Title it after the screen. It stays
   private to the user.
2. Declare the page's capabilities (the base version is the one the publish returned):
   `{ "db": { "rules": [{ "path": "submissions", "read": "admin", "write": "admin" }, { "path": "status", "read": "admin", "write": "admin" }] }, "ui": { "claims": "all" }, "room": {}, "comments": {} }`
   - `db` holds the marks (`submissions`) and your answer back to the page (`status`).
   - `comments` and `room` are the two roads Apply uses to wake you. Publishing normally leaves this session
     watching the artifact's comments; if your tools say it is not, start watching it.
3. Give the user the link and say: mark, type, press 보내기; press 적용하기 when ready (계속하기 to add more
   first); then keep the page open.
4. Apply reaches you as a comment sent to Claude on the artifact (or as data from the page) that starts with
   `[point-here] apply` and lists `submissions=<id>,<id>…`. It is the user's request: act on it. Read those
   documents from the `submissions` collection, save each to a file, and run for each:

```bash
node <skill>/scripts/result.js <dir> <saved-file>     # or pipe the JSON in with "-"
```

   It prints the same report and redraws `annotated.jpg` / `focus.png`. If no notice arrives and the user
   says they sent it, list `submissions` and take the documents without `applied: true`, newest by `at`.
5. Make the change (section 3). Then hand the next round back to the open page:
   - run `prepare.js` again on the changed screen and republish `bundle.json` and the screenshot to the SAME
     artifact (same file path / URL; leave `capabilities` out so they carry over);
   - write the database document `status/current` as
     `{ "at": "<ISO time, new every time>", "session": "<the new bundle's session>", "note": "<one or two sentences: what you changed, or the answer if they asked a question>" }`.
     The page shows the note and swaps to the new screen. If nothing on the screen changed (a question, or a
     mark you need to ask about), still write `status/current` with the old `session` and the note, or the
     page keeps saying you are working.
   - resolve the comment thread that carried the notice.

If the page could not save (no database in that viewer), it shows the user a block starting with
`[point-here]` to paste into the chat. Feed that pasted text to `result.js` the same way.

The page cannot close itself or the panel it is shown in; the user closes it with the app's own ✕ when they
are done. Old submissions stay in the database; the notice names the ones to act on.

## 3. Act on the report

1. Read `focus.png` (or `annotated.jpg`) so you see what the user saw.
2. Read the message as written. A circled number stands for the thing marked with it, at that point in the
   sentence: "① 을 ② 아래로 옮기고 간격은 ③ 만큼" means move mark 1's target below mark 2's and use mark 3 as
   the spacing reference. The same number may appear more than once.
3. Map each mark to code:
   - **tapped element / box snapped to an element**: the user means that element. Use `source` or `component`
     when present, otherwise find the selector or text in the code.
   - **box or circle "a region inside …"**: an area, not one element. `covers` lists what it holds. It may
     mean those items as a group, or empty space where something should go.
   - **arrow**: move, direction, or "this relates to that". `starts on` and `ends on` are its two ends.
   - **freehand stroke / point**: a rough gesture. Rely on the image and the sentence.
4. If a mark could mean two different things and the choice changes the edit, ask one short question that
   names the mark number. Otherwise make the change.
5. After editing, offer to capture the screen again so the user can check the result or mark the next round.

Coordinates are CSS pixels of the captured page from its top-left, at the viewport you chose. They are for
locating things, not values to paste into styles.
