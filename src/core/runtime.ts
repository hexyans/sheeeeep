// Default runtime for userscripts and unit tests. The Chrome build substitutes
// extension/content.ts at this module boundary.
import { storage } from './gm.ts';
import { saveSettings, type Settings } from './config.ts';
export { request, storage, pageWindow } from './gm.ts';
export { getEditor } from './editor.ts';
export const prepareStorage: (() => Promise<void>) | undefined = undefined;
export const readCache = storage.get;
export const persist = (draft: Settings) => saveSettings(storage, draft);

export function pageMethod(page: Window, name: string, _signal: AbortSignal) {
  return Reflect.get(page, name);
}
