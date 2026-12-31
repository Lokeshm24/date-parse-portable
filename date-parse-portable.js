#!/usr/bin/env node
'use strict';
// date-parse-portable: read-only scan for date string literals that only some JS engines parse.
// Zero dependencies, Node 22. It does not run any date engine other than the one Node ships;
// the rules come from the sources listed in README.md.

const fs = require('node:fs');
const path = require('node:path');

const EXTS = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs']);
const SKIP_DIRS = new Set(['node_modules', '.git', 'build', 'dist', 'Pods', 'coverage']);

const SRC_FORMAT = 'MDN-format';
const SRC_RN = 'RN-26187';
const SRC_RFC = 'MDN-rfc2822';
const ANY_ENGINE = 'any engine';
const SOURCES = {
  'MDN-format': 'MDN Date, "Date time string format": only the ISO subset is required, all else is implementation-defined',
  'MDN-rfc2822': 'MDN Date.parse: RFC 2822 strings work in all major implementations',
  'RN-26187': 'facebook/react-native issue 26187 (Hermes, reported 2019, closed as stale)',
};

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function pad(n, w) {
  return String(n).padStart(w || 2, '0');
}

function daysIn(y, m) {
  if (m === 2) {
    const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    return leap ? 29 : 28;
  }
  return [4, 6, 9, 11].includes(m) ? 30 : 31;
}

// Returns a short text when a field is out of range, else ''.
function rangeProblem(y, mo, d, h, mi, s) {
  if (mo < 1 || mo > 12) return 'month ' + mo + ' is out of range';
  if (d < 1 || d > daysIn(y, mo)) return 'day ' + d + ' does not exist in ' + y + '-' + pad(mo);
  if (h !== undefined && h > 24) return 'hour ' + h + ' is out of range';
  if (mi !== undefined && mi > 59) return 'minute ' + mi + ' is out of range';
  if (s !== undefined && s > 59) return 'second ' + s + ' is out of range';
  return '';
}

// The one format the spec requires, as MDN describes it.
const STRICT = /^(?:[+-]\d{6}|\d{4})(?:-(\d{2})(?:-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{3})?)?(?:Z|[+-]\d{2}:\d{2})?)?)?)?$/;
// A looser shape of the same idea, to explain what is wrong and to build a fix.
const LOOSE = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:([Tt ])(\d{1,2}):(\d{1,2})(?::(\d{1,2})(?:[.,](\d+))?)?(\s*)([Zz]|[+-]\d{2}(?::?\d{2})?)?)?$/;
const SLASH = /^(\d{1,4})\/(\d{1,2})\/(\d{1,4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/;
const DMY_DASH = /^(\d{1,2})-(\d{1,2})-(\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/;
const RFC_2822 = /^[A-Z][a-z]{2}, \d{1,2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}(?::\d{2})? (?:GMT|UT|Z|[+-]\d{4})$/;
const RFC_PAREN = /^([A-Z][a-z]{2}, \d{1,2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}(?::\d{2})? (?:GMT|UT|Z|[+-]\d{4})) \([^)]*\)$/;
const NAME_MDY = /^(?:[A-Za-z]{3,9},?\s+)?([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/;
const NAME_DMY = /^(?:[A-Za-z]{3,9},?\s+)?(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/;

function monthIndex(name) {
  const i = MONTHS.indexOf(name.slice(0, 3).toLowerCase());
  return i < 0 ? 0 : i + 1;
}

function isoFrom(y, mo, d, h, mi, s) {
  let out = pad(y, 4) + '-' + pad(mo) + '-' + pad(d);
  if (h !== undefined && h !== null && h !== '') {
    out += 'T' + pad(h) + ':' + pad(mi);
    if (s !== undefined && s !== null && s !== '') out += ':' + pad(s);
  }
  return out;
}

function risky(reasons, fix, source, reported) {
  return { kind: 'RISKY', reasons, fix, source, engines: ANY_ENGINE, reported: reported || '' };
}

function classify(str) {
  const m = STRICT.exec(str);
  if (m) {
    const y = parseInt(str.slice(0, 4), 10);
    if (str.length >= 10 && /^\d{4}-\d{2}-\d{2}/.test(str)) {
      const p = rangeProblem(y, +m[1], +m[2], m[3] === undefined ? undefined : +m[3],
        m[4] === undefined ? undefined : +m[4], m[5] === undefined ? undefined : +m[5]);
      if (p) {
        return risky([p + ' (engines disagree: MDN lists 2014-02-30 as parsed differently)'], '', SRC_FORMAT);
      }
    } else if (m[1] !== undefined && (+m[1] < 1 || +m[1] > 12)) {
      return risky(['month ' + (+m[1]) + ' is out of range'], '', SRC_FORMAT);
    }
    let note = '';
    if (/^\d{4}(?:-\d{2}){0,2}$/.test(str)) note = 'date only: read as UTC midnight';
    else if (!/(?:Z|[+-]\d{2}:\d{2})$/.test(str)) note = 'no offset: read as local time';
    return { kind: 'SAFE', reasons: [], fix: '', source: SRC_FORMAT, engines: '', reported: '', note };
  }

  let r = LOOSE.exec(str);
  if (r) {
    const reasons = [];
    const hasTime = r[5] !== undefined;
    if (r[4] === ' ') reasons.push('space instead of T');
    if (r[4] === 't') reasons.push('lowercase t');
    if (r[2].length < 2 || r[3].length < 2) reasons.push('month or day not zero padded');
    if (hasTime && (r[5].length < 2 || r[6].length < 2 || (r[7] !== undefined && r[7].length < 2))) {
      reasons.push('hour, minute or second not zero padded');
    }
    if (r[9]) reasons.push('space before the offset');
    let off = r[10];
    if (off === 'z') {
      reasons.push('lowercase z');
      off = 'Z';
    } else if (off && /^[+-]\d{2}$/.test(off)) {
      reasons.push('offset has hours only');
      off += ':00';
    } else if (off && /^[+-]\d{4}$/.test(off)) {
      reasons.push('offset without colon');
      off = off.slice(0, 3) + ':' + off.slice(3);
    }
    let frac = '';
    if (r[8] !== undefined) {
      if (r[8].length !== 3 || /,/.test(str)) reasons.push('seconds fraction is not exactly 3 digits after a dot');
      frac = '.' + (r[8] + '000').slice(0, 3);
    }
    const prob = rangeProblem(+r[1], +r[2], +r[3], hasTime ? +r[5] : undefined, hasTime ? +r[6] : undefined, r[7] === undefined ? undefined : +r[7]);
    if (prob) reasons.push(prob);
    let fix = '';
    if (!prob) {
      fix = isoFrom(+r[1], +r[2], +r[3], hasTime ? r[5] : undefined, hasTime ? r[6] : undefined, r[7]);
      if (hasTime && r[7] !== undefined) fix += frac;
      if (off) fix += off;
    }
    if (reasons.length) return risky(reasons, fix, SRC_FORMAT);
  }

  r = SLASH.exec(str);
  if (r) {
    const a = +r[1];
    const b = +r[2];
    const c = +r[3];
    const hasTime = r[4] !== undefined;
    let y;
    let mo;
    let d;
    let how = '';
    if (r[1].length === 4) {
      y = a; mo = b; d = c;
    } else if (r[3].length === 4) {
      y = c;
      if (a > 12 && b <= 12) { d = a; mo = b; } else if (b > 12 && a <= 12) { mo = a; d = b; } else { how = 'ambiguous'; mo = a; d = b; }
    }
    const reasons = ['slashes are not in the spec format'];
    let fix = '';
    if (y === undefined) {
      reasons.push('year is not four digits');
    } else if (how === 'ambiguous') {
      reasons.push('month/day order is ambiguous (' + str.split(/[ T]/)[0] + ' is M/D/Y in en-US, D/M/Y elsewhere)');
      fix = 'pick the order, then write YYYY-MM-DD' + (hasTime ? 'THH:mm' : '');
    } else if (!rangeProblem(y, mo, d)) {
      fix = isoFrom(y, mo, d, hasTime ? r[4] : undefined, hasTime ? r[5] : undefined, r[6]);
    }
    return risky(reasons, fix, SRC_FORMAT);
  }

  r = DMY_DASH.exec(str);
  if (r) {
    const hasTime = r[4] !== undefined;
    const reasons = ['day-month-year with dashes is not in the spec format'];
    let fix = 'pick the order, then write YYYY-MM-DD' + (hasTime ? 'THH:mm' : '');
    if (+r[1] > 12 && +r[2] <= 12 && !rangeProblem(+r[3], +r[2], +r[1])) {
      fix = isoFrom(+r[3], +r[2], +r[1], hasTime ? r[4] : undefined, hasTime ? r[5] : undefined, r[6]);
    } else if (+r[1] <= 12 && +r[2] > 12 && !rangeProblem(+r[3], +r[1], +r[2])) {
      fix = isoFrom(+r[3], +r[1], +r[2], hasTime ? r[4] : undefined, hasTime ? r[5] : undefined, r[6]);
    } else if (+r[1] <= 12 && +r[2] <= 12) {
      reasons.push('day/month order is ambiguous');
    }
    const reported = str === '18-07-2018 12:00' ? 'Hermes (' + SRC_RN + ', opening post)' : '';
    return risky(reasons, fix, reported ? SRC_RN : SRC_FORMAT, reported);
  }

  if (RFC_2822.test(str)) {
    return {
      kind: 'COMMON', reasons: [], fix: '', engines: '', reported: '',
      source: SRC_RFC,
      note: 'not the spec format, but MDN says all major engines accept it',
    };
  }
  r = RFC_PAREN.exec(str);
  if (r) {
    return risky(['text in parentheses after the offset'], r[1],
      SRC_RN, 'Hermes (' + SRC_RN + ', comment of 8 Sep 2019 about "Fri, 06 Sep 2019 18:45:29 +0000 (UTC)")');
  }

  r = NAME_MDY.exec(str);
  if (r && monthIndex(r[1])) {
    const hasTime = r[4] !== undefined;
    const mo = monthIndex(r[1]);
    const fix = rangeProblem(+r[3], mo, +r[2]) ? '' : isoFrom(+r[3], mo, +r[2], hasTime ? r[4] : undefined, hasTime ? r[5] : undefined, r[6]);
    const reported = str === 'Jul 18, 2018' ? 'Hermes (' + SRC_RN + ', opening post)' : '';
    return risky(['month name format (Mon D, YYYY) is not in the spec format'], fix, reported ? SRC_RN : SRC_FORMAT, reported);
  }
  r = NAME_DMY.exec(str);
  if (r && monthIndex(r[2])) {
    const hasTime = r[4] !== undefined;
    const mo = monthIndex(r[2]);
    const fix = rangeProblem(+r[3], mo, +r[1]) ? '' : isoFrom(+r[3], mo, +r[1], hasTime ? r[4] : undefined, hasTime ? r[5] : undefined, r[6]);
    return risky(['month name format (D Mon YYYY) is not in the spec format'], fix, SRC_FORMAT);
  }
  if (MONTHS.some((mn) => new RegExp('\\b' + mn, 'i').test(str)) && /\d/.test(str)) {
    return risky(['month name in an unusual order is not in the spec format'],
      'write YYYY-MM-DDTHH:mm:ss+HH:mm or ...Z', SRC_FORMAT);
  }

  return risky(['not the spec format, each engine decides'],
    'write YYYY-MM-DDTHH:mm:ss+HH:mm or ...Z', SRC_FORMAT);
}

// Short form for the scan, one or two lines per finding. verbose adds the full source text.
function show(str, verbose) {
  const c = classify(str);
  const lines = [];
  lines.push(JSON.stringify(str) + '  ' + c.kind + (c.reasons.length ? ': ' + c.reasons.join('; ') : ''));
  if (c.note) lines.push('  note: ' + c.note);
  if (c.kind === 'RISKY') {
    lines.push('  may fail on: ' + c.engines + ' | fix: ' + (c.fix ? JSON.stringify(c.fix) : 'none to suggest'));
    if (c.reported) lines.push('  reported on: ' + c.reported);
  }
  lines.push('  src: ' + c.source + (verbose ? ' = ' + SOURCES[c.source] : ''));
  return { c, text: lines.join('\n') };
}

const CALL = /(?:new\s+Date|Date\.parse)\s*\(\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1\s*(.?)/g;

function scanText(text) {
  const out = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const t = line.trim();
    if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) continue;
    CALL.lastIndex = 0;
    let m = CALL.exec(line);
    while (m) {
      const raw = m[2];
      const next = m[3];
      if (m[1] === '`' && raw.includes('${')) {
        out.push({ line: i + 1, literal: m[1] + raw + m[1], kind: 'DYNAMIC', why: 'template literal with variables' });
      } else if (next !== '' && next !== ')' && next !== ',') {
        out.push({ line: i + 1, literal: m[1] + raw + m[1], kind: 'DYNAMIC', why: 'string is joined with something else' });
      } else {
        const str = raw.replace(/\\(.)/g, '$1');
        out.push({ line: i + 1, literal: str, kind: 'LITERAL' });
      }
      m = CALL.exec(line);
    }
  }
  return out;
}

function walk(p, files, skipped) {
  let st;
  try {
    st = fs.lstatSync(p);
  } catch (e) {
    skipped.push([p, 'unreadable']);
    return;
  }
  if (st.isSymbolicLink()) return;
  if (st.isDirectory()) {
    let names = [];
    try {
      names = fs.readdirSync(p).sort();
    } catch (e) {
      skipped.push([p, 'unreadable']);
      return;
    }
    for (const n of names) {
      if (SKIP_DIRS.has(n)) continue;
      walk(path.join(p, n), files, skipped);
    }
  } else if (st.isFile() && EXTS.has(path.extname(p))) {
    files.push(p);
  }
}

function usage() {
  return [
    'usage:',
    '  node date-parse-portable.js --check "2026-12-31 10:00"   classify one string',
    '  node date-parse-portable.js <dir|file> [--fail]          scan js, jsx, ts, tsx (also mjs, cjs)',
    '',
    'SAFE = the format the spec requires. COMMON = not in the spec, but MDN says all major engines accept it.',
    'RISKY = outside both. --fail exits 1 when anything is RISKY.',
  ].join('\n');
}

function main(argv) {
  const args = argv.slice(2);
  const fail = args.includes('--fail');
  const rest = args.filter((a) => a !== '--fail');
  if (rest.length === 0 || rest.includes('-h') || rest.includes('--help')) {
    console.log(usage());
    return rest.length === 0 ? 2 : 0;
  }
  if (rest[0] === '--check') {
    if (rest.length !== 2) {
      console.error('--check needs exactly one string');
      return 2;
    }
    const r = show(rest[1], true);
    console.log(r.text);
    return fail && r.c.kind === 'RISKY' ? 1 : 0;
  }
  if (rest.length !== 1 || rest[0].startsWith('--')) {
    console.error(usage());
    return 2;
  }
  if (!fs.existsSync(rest[0])) {
    console.error('not found: ' + rest[0]);
    return 2;
  }
  const files = [];
  const skipped = [];
  walk(rest[0], files, skipped);
  const count = { SAFE: 0, COMMON: 0, RISKY: 0, DYNAMIC: 0 };
  for (const f of files) {
    let buf;
    try {
      buf = fs.readFileSync(f);
    } catch (e) {
      skipped.push([f, 'unreadable']);
      continue;
    }
    if (buf.includes(0)) {
      skipped.push([f, 'binary']);
      continue;
    }
    const found = scanText(buf.toString('utf8'));
    for (const x of found) {
      if (x.kind === 'DYNAMIC') {
        count.DYNAMIC += 1;
        console.log(f + ':' + x.line + '  ' + x.literal + '  dynamic, check by hand (' + x.why + ')');
        continue;
      }
      const r = show(x.literal);
      count[r.c.kind] += 1;
      if (r.c.kind === 'SAFE') continue;
      const rows = r.text.split('\n');
      console.log(f + ':' + x.line + '  ' + rows[0]);
      for (const row of rows.slice(1)) console.log(row);
    }
  }
  for (const s of skipped) console.log('skipped ' + s[0] + ' (' + s[1] + ')');
  console.log('files: ' + files.length + '  safe: ' + count.SAFE + '  common: ' + count.COMMON +
    '  risky: ' + count.RISKY + '  dynamic: ' + count.DYNAMIC + '  skipped: ' + skipped.length);
  return fail && count.RISKY > 0 ? 1 : 0;
}

process.exitCode = main(process.argv);
