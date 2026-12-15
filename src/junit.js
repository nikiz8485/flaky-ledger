// Minimal JUnit XML reader: returns [{ id, outcome: 'pass'|'fail' }], skipped testcases are dropped.
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export function decode(s) {
  return s.replace(/&(?:#(\d+)|#x([0-9a-fA-F]+)|(amp|lt|gt|quot|apos));/g, (m, d, h, n) =>
    n ? ENT[n] : String.fromCodePoint(d ? +d : parseInt(h, 16)));
}
const ATTR = /([^\s=\/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const TAG = /<testcase((?:\s+[^\s=\/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;

export function parseJunit(xml) {
  if (!/<testsuites?\b|<testcase\b/.test(xml)) throw new Error('no JUnit XML found (no <testsuite> or <testcase>)');
  xml = xml.replace(/<!--[\s\S]*?-->/g, '');
  const out = [];
  let m;
  TAG.lastIndex = 0;
  while ((m = TAG.exec(xml))) {
    const attrs = {};
    for (const a of m[1].matchAll(ATTR)) attrs[a[1]] = decode(a[2] ?? a[3]);
    let body = '';
    if (!m[2]) {
      const end = xml.indexOf('</testcase>', TAG.lastIndex);
      if (end < 0) throw new Error('unclosed <testcase>');
      // drop CDATA and captured output so text inside cannot fake a <failure> tag
      body = xml.slice(TAG.lastIndex, end).replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '')
        .replace(/<system-(out|err)>[\s\S]*?<\/system-\1>/g, '');
      TAG.lastIndex = end;
    }
    const name = attrs.name;
    if (name === undefined) continue;
    const id = attrs.classname ? `${attrs.classname}::${name}` : name;
    if (/<(failure|error)\b/.test(body)) out.push({ id, outcome: 'fail' });
    else if (!/<skipped\b/.test(body)) out.push({ id, outcome: 'pass' });
  }
  return out;
}
