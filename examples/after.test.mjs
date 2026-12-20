import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const html = readFileSync(new URL('./after.html', import.meta.url), 'utf8');
const script = html.split('<script>')[1].split('</script>')[0];

for (const [count, selected, page] of [[12, 2, 1], [12, 2, 3], [11, 3, 1]]) {
  test(`Export identifies all ${count} filtered devices with ${selected} selected on page ${page}`, () => {
    const root = {};
    const context = { root, location: { hash: '#' + page }, document: { getElementById: () => ({}) } };
    // Vary the static selection fixture and trim the filtered array only in this VM.
    runInNewContext(script.replaceAll('first+i<2', 'first+i<' + selected)
      .replace('2 selected', selected + ' selected'), context);
    runInNewContext(`filtered.length = ${count}; render()`, context);
    const markup = root.innerHTML;
    assert.ok(markup.includes(selected + ' selected'));
    assert.equal(markup.split('☑').length - 1, page === 1 ? selected : 0);
    assert.equal(markup.split('<article').length - 1, page === 1 ? 5 : 2);
    assert.equal(markup.match(/<button id="exporter">([^<]*)<\/button>/)?.[1],
      `Export all ${count} filtered devices`);
    assert.ok(markup.includes(count + ' filtered'));
  });
}
