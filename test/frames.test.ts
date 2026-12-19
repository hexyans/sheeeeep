import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frameKind } from '../src/platforms/frames.ts';

test('classifies supported course frames by path rather than query keywords', () => {
  for (const [src, expected] of [
    ['/ananas/modules/video/index.html', 'video'],
    ['/modules/audio/index.html', 'audio'],
    ['/api/work?jobId=2', 'work'],
    ['/modules/ppt/index.html', 'document'],
    ['/ananas/modules/pdf/index.html', 'document'],
    ['/modules/docx/', 'document'],
    ['/modules/innerbook/index.html', 'book'],
    ['/page?return=/api/work', null],
    ['javascript:location="/api/work"', null],
    ['/unknown', null],
    ['https://video.example/cards', null],
    ['data:text/html,/api/work', null],
    ['HTTP://[malformed/', null],
  ] as const) {
    assert.equal(frameKind(src), expected);
  }
});
