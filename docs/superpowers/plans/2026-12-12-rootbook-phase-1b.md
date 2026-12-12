# Rootbook phase 1b: saved adapters for the other 34 tools

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every one of the 40 tools saves its input and output inside a `tool:<slug>` block, so a note keeps a record of what was run.

**Architecture:** Phase 1 shipped six synchronous adapters in a static registry, and the other 34 tools are embedded without saving. Task 1 extends the adapter contract and makes the registry load each adapter on demand. That keeps tool libraries such as marked, crypto-js, cronstrue and qrcode.react out of the editor chunk. Tasks 2–7 add the 34 adapters in families. Each one wraps the existing function in `src/utils` (or the library the tool page already uses) and does not change it.

**Tech Stack:** React 19, Vite 8, Vitest 3 (jsdom), js-yaml (`JSON_SCHEMA`), CodeMirror 6.

**Spec:** None. The user skipped design questions ("just dive in"), so the calls below are the controller's and serve as the spec:
- **Output:** every tool saves a plain-text snapshot of its output.
- **QR:** saves the encoded text, and the card draws the code from it.
- **Diff:** saves a unified diff.
- **Markdown:** saves the rendered HTML source as text. It is never rendered in the note.
- **New field kinds:** checkbox and number.
- **Regex:** runs off the main thread with a time limit, and is never run synchronously in the editor.
- **Secret fields:** the JWT encoder secret and any HMAC key are never written to the note.

The phase 1 plan (`docs/superpowers/plans/2026-12-12-rootbook-phase-1.md`) defines the block format and the card. This plan does not change them.

## Global Constraints

- **Dependencies:** add no npm dependencies. Use only libraries already in `package.json`.
- **Utils:** do not change the behaviour of any function in `src/utils/`. Adapters wrap them. If a tool page computes its output inline (ROT, Hash, Cron, Markdown, QR), move that logic into a new `src/utils/<name>.js` with its own test, and have the tool page import it. The page must keep its current behaviour, and its existing tests must still pass.
- **Adapter shape:** `{ slug, fields, defaults, run(input) }`, plus the optional keys from Task 1. `run` returns `{ output: string }` or `{ error: string }`, or a Promise of either (Task 1). It never throws for user input.
- **Field kinds:** `text`, `textarea`, `select` (with `options: string[]`), `checkbox` (boolean value) and `number` (number value, optional `min`/`max`/`step`). A field with `secret: true` is never written to the block body.
- **Empty input:** when the tool's primary input is blank or whitespace, `run` returns `{ output: '' }`, not an error. The primary input is the field the user types the thing to process into. Generators with no free-text input are exempt.
- **Output format:** plain text with no ANSI or HTML styling. Multi-part output uses the existing JWT/revshell convention: a section title on its own line, then the content, with sections separated by one blank line. Payload lists use one block per payload: the payload name on one line, then the payload, with blocks separated by a blank line, in catalog order.
- **Fields mirror the tool page:** each adapter's fields are the tool page's own primary controls (`src/tools/<Name>.jsx`), with the same labels and option values. Leave out presentation-only controls such as copy, download, clear, examples and theme toggles. A control that only filters or searches a catalog becomes a `select` over the catalog's categories.
- **Bundle budgets:** the main bundle stays at or below 141.5 kB gzip (it is 140.93 now). The lazy editor chunk stays at or below 110 kB gzip. marked, crypto-js, cronstrue and qrcode.react must not appear in the editor chunk.
- **Checks:** `npm test`, `npm run lint` and `npm run build` pass at the end of every task.
- **Secrets:** no adapter, test or fixture contains a real secret or token. Use the dummy values already in the util tests.

## Review Focus

1. **Huge paste:** a user pastes about 1 MB into a formatter, or a catastrophic pattern such as `(a+)+$` into Regex. The page must stay responsive. Regex shows a timeout error, and the formatters finish or show an error (Tasks 1 and 4).
2. **Reopened note with a secret field:** the secret field shows empty with a "Not saved in the note" hint. The saved output still shows, and the block is not rewritten until the user edits it (Task 1).
3. **Hand-edited YAML with the wrong type for a checkbox or number:** for example `"yes"`, `"12"` or `null`. The card coerces the value for display and does not crash. The value is saved with its proper type only after the user edits that field (Task 1).
4. **An adapter chunk fails to load:** for example offline after a deploy. The card shows the embedded tool with a "could not load" message instead of an empty card (Task 1).
5. **A late async result:** a regex result arrives after the user kept typing, or after the block was deleted or moved. It is dropped and never written over newer input or into the wrong block (Task 1).

---

### Task 1: Adapter contract: on-demand loading, new field kinds, secrets, async runs, preview

**Files:**
- Modify: `src/blocks/adapters.js` (the registry)
- Modify: `src/editor/ToolBlockCard.jsx` (Field, AdapterForm, CardBody)
- Modify: `src/shell/palette.js` (block insert uses `loadAdapter`)
- Modify: `src/blocks/adapters/adapters.test.js`, `src/editor/toolBlocks.test.jsx`, `src/shell/palette.test.js`
- Create: `src/blocks/adapterContract.test.js` (a shared contract test run over every registered adapter)
- Create: `src/editor/ToolBlockCard.test.jsx` if it does not exist; otherwise extend it
- Modify: `src/styles/shell/shell.css` (checkbox row, secret hint)

**Interfaces:**
- Produces:
  - `ADAPTER_LOADERS: Record<slug, () => Promise<{ default: Adapter }>>`: one `import()` per adapter file. The six existing adapters move here.
  - `hasAdapter(slug): boolean`: a synchronous own-key check against the loaders and the test override.
  - `loadAdapter(slug): Promise<Adapter | null>`: cached per slug. It rejects only if the chunk import fails.
  - `adapterFor(slug): Adapter | null`: synchronous. It returns the test override, or an already-loaded adapter, or null.
  - `setAdapters(map | null)`: the test hook. A map overrides the registry and its adapters count as loaded; null clears the override.
  - New optional adapter keys:
    - `secret: true` on a field.
    - `Preview`: a React component `({ input, output })` rendered under the output. It may be `React.lazy`.
- Consumes: from phase 1, `writeBlock(view, at, data)`, `parseBlockBody` and `serializeBlock`.

- [ ] **Step 1: Write the failing tests**

`src/blocks/adapterContract.test.js` loads every slug in `ADAPTER_LOADERS` through `loadAdapter` and asserts, for each one:

```js
expect(adapter.slug).toBe(slug)
expect(TOOL_SLUGS).toContain(slug)
for (const f of adapter.fields) {
  expect(['text','textarea','select','checkbox','number']).toContain(f.kind)
  if (f.secret) expect(adapter.defaults[f.name]).toBe('')
  else expect(Object.hasOwn(adapter.defaults, f.name)).toBe(true)
  if (f.kind === 'select') expect(f.options).toContain(adapter.defaults[f.name])
  if (f.kind === 'checkbox') expect(typeof adapter.defaults[f.name]).toBe('boolean')
  if (f.kind === 'number') expect(typeof adapter.defaults[f.name]).toBe('number')
}
const result = await adapter.run({ ...adapter.defaults })   // must not throw
expect(typeof (result.output ?? result.error)).toBe('string')
// the defaults survive a block round trip unchanged
const body = serializeBlock(slug, { input: adapter.defaults, output: '' })
expect(parseBlockBody(body.split('\n').slice(1, -1).join('\n')).input).toEqual(adapter.defaults)
```

Add these to the card tests. They use `setAdapters` with small test adapters.

- `checkbox field saves a boolean`: tick the box, and the written body's input has `flag: true` (YAML `true`, not `"true"`).
- `number field saves a number`: type `12`, and the input has `n: 12`. Clearing the field saves the default.
- `hand-edited wrong types display without crashing`: a body with input `{flag: "yes", n: "abc"}` renders an unticked box and an empty number field, and nothing is written.
- `secret field is never written`: type into the secret field, and the written body has no key for it but has the output computed with it. After a remount the field is empty and shows the text `Not saved in the note`.
- `async run writes when it resolves`: the run returns a Promise that resolves `{output:'x'}`, and the body's output becomes `x`.
- `stale async result is dropped`: two edits, where the first run's Promise resolves after the second's. Only the second output is written.
- `async result for an unmounted card is dropped`: the editor is destroyed before the run resolves, so there is no write and no error.
- `Preview renders from output`: `Preview` gets the saved `{input, output}`.
- `chunk load failure falls back`: `loadAdapter` rejects, so the card shows `This tool's saved form could not be loaded.` followed by the embedded tool.
- `loading state`: while `loadAdapter` is pending, the card shows `Loading…` and never shows the embedded fallback in the meantime.

In `adapters.test.js`, assert `Object.keys(ADAPTER_LOADERS)` instead of `ADAPTERS`, and call the six existing adapters through `await loadAdapter(slug)`.

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `npx vitest run src/blocks src/editor src/shell/palette.test.js`
Expected: FAIL. `ADAPTER_LOADERS`, `loadAdapter` and the new field kinds do not exist yet.

- [ ] **Step 3: Implement the registry in `src/blocks/adapters.js`**

- `ADAPTER_LOADERS` maps each slug to `() => import('./adapters/<slug>.js')`. Files are named after the slug, for example `adapters/html-entities.js`.
- `loadAdapter` caches the Promise per slug. On a rejected import it removes the slug from the cache so a later call can retry.
- Keep `adapterFor` for synchronous callers.

- [ ] **Step 4: Implement the card in `src/editor/ToolBlockCard.jsx`**

- **`CardBody`:**
  - `hasAdapter(slug)` false → the embedded fallback, as today.
  - Otherwise use the synchronous `adapterFor(slug)` result when there is one. When there isn't, call `loadAdapter` in an effect and show `Loading…` until it settles. On rejection, show the message above and then the embedded tool.
- **`Field`:**
  - `checkbox`: an `<input type="checkbox">` with `checked={value === true}`.
  - `number`: an `<input type="number">` that shows `''` unless the value is a finite number. On change, `Number(v)`, or the default when the field is empty or the value is not finite.
  - A `secret` field gets `type="password"`, `autoComplete="off"` and a hint element reading `Not saved in the note`.
- **`AdapterForm`:**
  - Keeps the current values of secret fields in component state and merges them into the input given to `run`.
  - Strips them from the `input` it passes to `onChange`.
  - When `run` returns a thenable:
    - Increment a per-form run counter.
    - Write only if the counter is unchanged and the component is still mounted when it resolves.
    - Write through the same `onChange` path, so position mapping is the widget's existing concern.
  - A rejected or thrown run becomes `{ error }`, as today.
- If `adapter.Preview` is set, render it inside `<Suspense fallback={null}>` with the saved `{input: parsed.input, output: parsed.output}`, after the output `<pre>`.

- [ ] **Step 5: Update `src/shell/palette.js`**

Block insert uses `await loadAdapter(slug)` for the defaults. It falls back to `{}` when there is no adapter or the load fails.

- [ ] **Step 6: Run the tests, lint and build, then check the bundles**

Run: `npm test && npm run lint && npm run build`
Expected: all tests pass, and the build prints one chunk per adapter. The main bundle and the editor chunk stay within the budgets in Global Constraints.

- [ ] **Step 7: Commit**

`feat(blocks): load adapters on demand; checkbox, number, secret fields; async runs; previews`

---

### Tasks 2–7: the adapter families

Every family task follows the same steps:

1. **Read each tool.** For each tool, read `src/tools/<Name>.jsx` and its util's test file. Decide the fields under the "Fields mirror the tool page" constraint.
2. **Add the slugs.** Add the task's slugs to `ADAPTER_LOADERS`. The contract test from Task 1 now covers them and fails, because the files are missing.
3. **Write a known-value test per adapter** in `src/blocks/adapters/<family>.test.js`:
   - at least one known-value case, taken from that util's existing test file (or the tool page's example), with the exact output string;
   - the blank-input case (`{ output: '' }`) where the empty-input rule applies;
   - one invalid-input case returning `{ error }` where the util can fail.
4. **Run and confirm failure.** Run `npx vitest run src/blocks` and confirm it fails.
5. **Implement.** Write `src/blocks/adapters/<slug>.js` for each slug.
6. **Run the checks.** Run `npm test && npm run lint && npm run build` and confirm the bundle budgets.
7. **Commit.**

Each task lists only its slugs and the decisions an implementer cannot make alone.

### Task 2: Encoders and converters

Slugs: `rot`, `html-entities`, `hash`, `jwt-encode`, `number-base`, `color`, `dsl`.

- **`rot`:** move the cipher logic out of `ROT.jsx` into `src/utils/rotCipher.js`, keeping its tests. Fields: input, cipher type, shift (`number`, used only by Caesar), and mode, with the page's options.
- **`html-entities`:** mode select `encode` / `encode-all` / `decode`, mapped to `encodeHTMLStandard`, `encodeHTMLFull` and `decodeHTML`.
- **`hash`:**
  - Move the CryptoJS calls out of `HashGenerator.jsx` into `src/utils/hashGenerator.js`.
  - Output is lowercase hex.
  - If the page offers an HMAC key, that field is `secret: true`.
  - Known value: SHA-256 of `abc` = `ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad`.
- **`jwt-encode`:**
  - Fields: header (textarea, default `{"alg":"HS256","typ":"JWT"}`), payload (textarea, default `{}`), algorithm (`HS256` / `HS512`) and secret (`secret: true`).
  - A blank secret gives `{ output: '' }`. Invalid JSON gives an error.
  - Output is the signed token.
  - The page's verify half is not part of the adapter.
- **`number-base`:**
  - Fields: value and from-base (select over the page's bases).
  - Output is one line per base from `convertToAllBases`, formatted `<label>: <value>`, in `BASE_LABELS` order.
- **`color`:**
  - Field: a single color string (hex, `rgb()` or `hsl()`).
  - Output lines are `HEX`, `RGB`, `HSL` and `HSV`, each as `<NAME>: <value>`, using the `format*` functions.
  - Unparseable input gives an error.
- **`dsl`:** one textarea. Output is `convertTextToDSL(input)` as text.

### Task 3: Formatters

Slugs: `yaml`, `markdown`, `xml`, `sql-format`, `csv`, `css`.

- **Mode select:** each formatter gets a mode select that matches the page (for example `format` / `minify`, or CSV's `format` / `to-json` / `from-json`), mapped to that util's functions. Leave out stats panels.
- **`markdown`:**
  - Move `marked` + `sanitizeHtml` out of `MarkdownPreview.jsx` into `src/utils/markdownRender.js`, as `renderMarkdown(md): string`.
  - Output is the sanitized HTML source as text. There is no `Preview`, so the HTML is never rendered in the note.
- **Large input:** each formatter test includes one about 200 kB input that finishes in under 2 s under Vitest. This is Review Focus 1.

### Task 4: Generators and parsers

Slugs: `uuid`, `password`, `qr`, `cron`, `regex`, `diff`, `subnet`.

- **`uuid` and `password`:**
  - Fields mirror the page (version and count for UUID; length, character-class checkboxes and count for password).
  - `run` generates fresh values each time it is called. Tests assert shape (count, length, `isValidUUID`), not values.
  - Output is one value per line.
  - Password strength goes on a final `Strength: <label>` line, only when count is 1.
- **`qr`:**
  - Fields: text, size (`number`) and error-correction level (select).
  - Output is the encoded text unchanged.
  - `Preview` is a `React.lazy` component in `src/blocks/adapters/qrPreview.jsx` that renders `QRCodeCanvas` from `input`, so qrcode.react loads only with it.
  - A blank text renders no preview.
- **`cron`:**
  - Move the `cronstrue` call out of `CronParser.jsx` into `src/utils/cronDescribe.js`.
  - Field: the raw cron expression only, not the five-part builder.
  - Output is the description. An invalid expression gives an error.
- **`regex`:**
  - Fields: pattern, flags as four checkboxes (`g`, `i`, `m`, `s`), test string (textarea) and replacement (text).
  - `run` returns `analyzeRegexInWorker(payload, { timeoutMs: 450 })` when `typeof Worker !== 'undefined' && !import.meta.env.VITEST`, otherwise `analyzeRegexSync` (tests only).
  - Output:
    - a `Matches` section with one line per match, as `<index>: <full>`;
    - a `Replaced` section, only when replacement is non-empty;
    - `Match limit reached` on its own last line when `limitReached`.
  - A timeout gives `{ error: 'Pattern took too long and was stopped.' }`.
  - Test: a worker stub that never answers makes `run` resolve to that error after the timeout, using fake timers.
- **`diff`:**
  - Fields: left (textarea), right (textarea), mode (select, the page's `normalizeDiffInput` modes).
  - Output is a unified-style diff from `buildDiffRows`. Each row is prefixed `  ` (unchanged), `- ` (removed) or `+ ` (added), with no `@@` headers.
  - The output starts with a `+<added> -<removed>` line from `getDiffStats`.
- **`subnet`:**
  - Field: CIDR.
  - Output is one `<Label>: <value>` line per field in `calculateSubnet`'s result, in its key order.

### Task 5: Web analyzers

Slugs: `http-headers`, `csp`, `cors`.

- **`http-headers`:** textarea. Output is `toHeadersJson(parseHttpHeaders(input))`.
- **`csp`:**
  - Analyze only: a textarea for an existing policy.
  - Output is a `Directives` section (from `parseCspPolicy`) and a `Findings` section (from `analyzeCspPolicy`), with one finding per line as `<severity>: <message>`.
  - The page's generator UI, presets and report-to builder are not part of the adapter.
- **`cors`:** fields mirror the page's inputs (request origin plus raw response headers). Output is `toCorsAnalysisJson(analyzeCorsResponse(...))`.

### Task 6: Payload generators A

Slugs: `xxe`, `xss`, `sqli`, `nosqli`, `graphql`, `ssti`.

- **Category field:** a select over `getAllCategories()` (or `getAllSstiEngines()` for SSTI), defaulting to the first one. Output is that category's payloads in the payload-list format from Global Constraints.
- **Placeholder fields:** where the page fills placeholders (for example NoSQL `fillPayloadTemplate`, SSTI `fillPayloadTemplate`, or an XXE target file or URL), add those fields as `text` with the page's defaults, and fill them before output.
- **SSTI:** gets a second mode, `analyze`: a select between `payloads` and `analyze`, plus a probe-response textarea. `analyze` outputs `analyzeSstiProbe`'s result as text.
- **No disclaimer:** the legal disclaimer is not part of the output.

### Task 7: Payload generators B, and coverage

Slugs: `hpp`, `ssrf`, `cmdi`, `ldapi`, `path-traversal`.

- Same rules as Task 6.
- **Coverage tests:** add a test to `src/blocks/adapterContract.test.js`:

  ```js
  expect(Object.keys(ADAPTER_LOADERS).sort()).toEqual([...TOOL_SLUGS].sort())
  ```

- **Docs:**
  - In `docs/superpowers/plans/2026-12-08-rootbook-phase-0-followups.md`, replace the "Phase 1b" list with one line saying all 40 tools have saved adapters. Add any deferred findings from this phase under a new "Phase 1b review follow-ups" heading.
  - Update the README's tool-blocks paragraph: every tool block saves its input and output, and secret fields are not saved.
