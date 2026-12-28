import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const ui = new URL('../src/ui/', import.meta.url);
const files = readdirSync(ui);
const read = (file: string) => readFileSync(new URL(file, ui), 'utf8');

test('the panel uses one token sheet and a 4px spacing scale', () => {
  const tokens = read('tokens.css');
  const scale = [...tokens.matchAll(/--space-(\d+):\s*(\d+)px/g)];
  assert.ok(scale.length);
  for (const [, step, size] of scale) assert.equal(Number(size), 4 * Number(step));
  const defined = new Set([...tokens.matchAll(/(--[\w-]+)\s*:/g)].map((match) => match[1]));
  for (const name of files.filter((name) => name.endsWith('.css'))) {
    const css = read(name);
    for (const [, token] of css.matchAll(/var\((--[\w-]+)/g)) {
      assert.ok(defined.has(token), `${name} references undefined ${token}`);
    }
    if (name === 'tokens.css') continue;
    // Media queries need literal breakpoints. Property values consume tokens.
    const declarations = css.replace(/@media[^{]+\{/g, '{');
    assert.doesNotMatch(declarations, /--[\w-]+\s*:|#[\da-f]{3,8}\b|\dpx\b/i, name);
  }
});

test('panel views use the component library for interactive controls', () => {
  for (const name of files.filter((name) => name.endsWith('.tsx') && name !== 'components.tsx')) {
    assert.doesNotMatch(read(name), /<(button|input|select|progress)\b/, name);
  }
});
