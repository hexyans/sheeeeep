export interface Editor {
  setContent(value: string): void;
  getContentTxt?(): string | undefined;
  getPlainTxt?(): string;
  hasContents?(): boolean;
}

export function getEditor(page: Window, name: string) {
  return (page as Window & { UE?: { getEditor?(name: string): Editor } }).UE?.getEditor?.(name);
}

export function readEditorText(editor: Editor) {
  const text = editor.getContentTxt?.() ?? editor.getPlainTxt?.();
  // An image or formula can produce an empty text representation.
  if (typeof text !== 'string' || (!text.trim() && editor.hasContents?.())) return;
  return text;
}
