# date-parse-portable

Your date works in Chrome. On Safari it may be Invalid Date.

Zero-dependency Node scan for date strings that may give Invalid Date on Safari or Hermes, with the rewrite

![date strings the spec does not require, with the rewrite](demo.png)

`new Date("2026-12-31 10:00")` works in Chrome and Node, so it passes your tests. The spec only requires one date string format. Everything else is up to each engine. This tool reads your JS and TS files, finds `new Date('...')` and `Date.parse('...')` with a plain string, and says which strings are outside that format and what to write instead.

## Quick start

Needs Node 22. One file, nothing to install.

```
node date-parse-portable.js --check "2026-12-31 10:00"
node date-parse-portable.js ./src
node date-parse-portable.js ./src --fail
```

- `--check "<string>"` classifies one string and prints the fix.
- `<dir or file>` scans `.js .jsx .ts .tsx` (also `.mjs .cjs`). It skips `node_modules`, `.git`, `build`, `dist`, `Pods` and `coverage`, and does not follow symlinks.
- `--fail` exits 1 when any string is RISKY, for CI. Without it the exit code is 0. A usage error exits 2.

## What the labels mean

| Label | Meaning | Source |
| --- | --- | --- |
| SAFE | The format the spec requires: `YYYY`, `YYYY-MM`, `YYYY-MM-DD`, or a date with `THH:mm`, `THH:mm:ss` or `THH:mm:ss.sss`, then an optional `Z` or `+HH:mm`. | MDN-format |
| COMMON | Not in the spec, but MDN says RFC 2822 strings (`Fri, 06 Sep 2019 18:45:29 GMT`) work in all major implementations. | MDN-rfc2822 |
| RISKY | Anything else. The spec leaves it to each engine. | MDN-format |
| dynamic | A template literal with `${...}` or a string joined with `+`. Listed as "check by hand". Never counts as RISKY. | none |

SAFE does not mean the same time everywhere. A date with no time (`2026-12-31`) is read as UTC. A date with a time and no offset is read as local time (MDN). The `--check` output says so.

## Rules, each with its source

| String shape | Why it is RISKY | Source |
| --- | --- | --- |
| `2026-12-31 10:00` (space) | Spec requires the letter T between date and time | MDN-format |
| `2022-6-01` | Month, day, hour, minute and second must be two digits | MDN-format |
| `+0530` | Offset must be `Z` or `+HH:mm` with a colon | MDN-format |
| `+05` | Same: hours only is not listed | MDN-format |
| `12/31/2026` | Slashes are not in the format. The order is also unclear (M/D/Y or D/M/Y) | MDN-format |
| `Jul 18, 2018` | Month names are not in the format. Also named in the React Native issue below | MDN-format, RN-26187 |
| `18-07-2018 12:00` | Day first with dashes is not in the format. Also named in the React Native issue | MDN-format, RN-26187 |
| `Fri, 06 Sep 2019 18:45:29 +0000 (UTC)` | Text in parentheses after the offset. A commenter in the React Native issue reports it as Invalid Date on Hermes | RN-26187 |
| `2026-02-30` | Day does not exist. MDN lists `2014-02-30` as parsed differently across engines | MDN-format |
| fraction not 3 digits, lowercase `t` or `z`, space before offset | Not in the format | MDN-format |
| any other string, like `tomorrow` | MDN: non-standard strings can be parsed "in any way as desired by the implementation" | MDN-format |

Note that `2026-12-31T10:00+05:30` (no seconds, with offset) is SAFE: MDN lists `THH:mm` followed by an optional offset.

## Real output

Lines from a run on the files in `fixtures/`:

```
risky.js:1  "2026-12-31 10:00"  RISKY: space instead of T
  may fail on: any engine | fix: "2026-12-31T10:00"
  src: MDN-format
risky.js:3  "2026-12-31T10:00:00+0530"  RISKY: offset without colon
  may fail on: any engine | fix: "2026-12-31T10:00:00+05:30"
  src: MDN-format
risky.js:5  "12/31/2026"  RISKY: slashes are not in the spec format
  may fail on: any engine | fix: "2026-12-31"
  src: MDN-format
```

## Related work

[eslint-plugin-no-date-parsing](https://www.npmjs.com/package/eslint-plugin-no-date-parsing) is an ESLint rule on the same topic. This tool is not an ESLint rule: it reads files with plain line regex, so there is no lint setup. It tells you which literal is outside the spec format, why, and what to write instead, and it leaves spec-format strings alone. The rule was not run side by side with this tool.

## Limits, said plainly

- **No Safari, JavaScriptCore or Hermes was run to build this.** Every rule comes from the sources below, not from a test on those engines. The test suite runs only on the Node it ships with.
- That is why the engine column says `any engine`. The spec leaves non-standard strings to each engine, and this tool does not know which engines accept which string today. It marks what is not guaranteed, not what is broken. Engines also change.
- The React Native issue is from 2019 and was closed as stale, not as fixed. It names `Jul 18, 2018` and `18-07-2018 12:00` (opening post) and the `(UTC)` string (a comment). It does not name Safari.
- No WebKit bug report with a readable bug number was found for the space, unpadded and no-colon cases, so none are cited. Nothing here is claimed from WebKit.
- It only sees a string literal directly inside `new Date(` or `Date.parse(` on one line. It does not follow variables, and a call split over two lines is missed. Whole lines that start with a comment mark are skipped; a comment after code on the same line is not.
- Fixes are suggestions. `+05` becomes `+05:00` on the guess that hours only means whole hours. An ambiguous `01/02/2026` gets no rewrite, because only you know the order.
- Read only. It never writes, deletes or opens the network.

## Tests

`./test.sh` runs the tool on the files in `fixtures/` (safe strings, each risky shape, a dynamic template, a generated binary file and a broken file) and compares the exact output to `expected-scan.txt`.

## Credit

No code was copied. The rules come from reading:

- MDN, [Date: date time string format](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date) and [Date.parse](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date/parse). They describe the ECMAScript format. The spec text itself was not read for this tool.
- facebook/react-native [issue 26187](https://github.com/facebook/react-native/issues/26187), "With Hermes engine, certain date formats crash on production but works in debug", by roydipti23 and its commenters.

## License

MIT, see LICENSE.
