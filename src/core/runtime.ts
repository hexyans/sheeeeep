// Default runtime for userscripts and unit tests. The Chrome build substitutes
// extension/content.ts at this module boundary.
import { storage } from './gm.ts';
import { saveSettings, type Settings } from './config.ts';
export { request, storage, pageWindow } from './gm.ts';
export const prepareStorage: (() => Promise<void>) | undefined = undefined;
export const persist = (draft: Settings) => saveSettings(storage, draft);

export interface Editor {
  setContent(value: string): void;
  getContentTxt?(): string | undefined;
  getPlainTxt?(): string;
}

export function getEditor(page: Window, name: string) {
  return (page as Window & { UE?: { getEditor?(name: string): Editor } }).UE?.getEditor?.(name);
}

export function pageMethod(page: Window, name: string, _signal: AbortSignal) {
  return Reflect.get(page, name);
}
