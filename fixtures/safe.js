const a = new Date('2026-12-31T10:00:00Z');
const b = new Date("2026-12-31");
const c = Date.parse('2026-12-31T10:00:00.000+05:30');
const d = new Date(`2026-12-31T10:00`);
const e = new Date('2026-12-31T10:00+05:30');
// new Date('2026-12-31 10:00') inside a comment is skipped
