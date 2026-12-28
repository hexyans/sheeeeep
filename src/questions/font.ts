import { UserError } from '../core/async.ts';
import { readCache, request, storage } from '../core/runtime.ts';
import { tableUrl } from '../core/routes.ts';
const key = 'fontTable';
type Table = Record<string, number>;
let cache: Table | undefined;

function readTable(text: unknown): Table | undefined {
  if (typeof text !== 'string' || !text || text.length > 6 * 1024 * 1024) return;
  try {
    const table = JSON.parse(text);
    if (table && !Array.isArray(table) && typeof table === 'object' && Object.keys(table).length) {
      return table;
    }
  } catch {
    // A corrupt cache can be refreshed on the next request.
  }
}

async function getTable(signal: AbortSignal) {
  if (cache) return cache;
  const stored = await readCache(key);
  signal.throwIfAborted();
  cache = readTable(stored);
  if (cache) return cache;
  const response = await request({ method: 'GET', url: tableUrl, timeout: 20000 }, signal);
  signal.throwIfAborted();
  if (response.status !== 200) return;
  cache = readTable(response.responseText);
  if (cache) {
    try {
      await storage.set(key, response.responseText!);
    } catch {
      // A storage quota failure does not invalidate the in-memory table.
    }
  }
  return cache;
}

export type ReadText = (node: Node) => string;
export const plainText: ReadText = (node) => node.nodeValue || '';

// Preserve the source document. Process only the distinct glyphs encountered
// in actual question text, rather than scanning the entire CJK range.
export async function textReader(doc: Document, signal: AbortSignal): Promise<ReadText> {
  if (!doc.querySelector('.font-cxsecret')) return plainText;
  const style = [...doc.querySelectorAll('style')]
    .map((s) => s.textContent ?? '')
    .find((css) => css.includes('font-cxsecret') && css.includes('base64,'));
  const base64 = style?.match(/base64,([a-z0-9+/=\s]+)/i)?.[1];
  if (!base64 || base64.length > 16 * 1024 * 1024) return unavailable;
  try {
    const [{ Font }, { default: md5 }, table] = await Promise.all([
      import('@fredli74/typr'),
      import('blueimp-md5'),
      getTable(signal),
    ]);
    signal.throwIfAborted();
    if (!table) return unavailable;
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const font = new Font(bytes.buffer);
    const memo = new Map<string, string>();
    return (node) => {
      if (!node.parentElement?.closest('.font-cxsecret')) return plainText(node);
      return plainText(node).replace(/[\u4e00-\u9fff]/g, (char) => {
        const known = memo.get(char);
        if (known) return known;
        const glyph = font.codeToGlyph(char.charCodeAt(0));
        if (!glyph) return char;
        const hash = md5(JSON.stringify(font.glyphToPath(glyph))).slice(-8);
        const code = table[hash];
        if (typeof code !== 'number' || !Number.isInteger(code) || code < 0 || code > 65535) {
          throw new UserError('题目含有未识别的字体，请手动核对。');
        }
        const value = String.fromCharCode(code);
        memo.set(char, value);
        return value;
      });
    };
  } catch {
    signal.throwIfAborted();
    return unavailable;
  }
}

function unavailable(node: Node) {
  if (node.parentElement?.closest('.font-cxsecret')) {
    throw new UserError('题目字体未能加载，请手动核对。');
  }
  return plainText(node);
}
