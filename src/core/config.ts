import { UserError } from './async.ts';

export interface StorageAdapter {
  get(key: string): unknown;
  set(key: string, value: string | boolean): void;
}

export const rates = [1, 1.25, 1.5, 1.75, 2, 2.5, 3];
export const efforts = {
  default: '模型默认',
  none: '关闭',
  low: '低',
  medium: '中',
  high: '高',
  max: '最大',
  custom: '自定义',
};

export const defaults = {
  endpoint: 'https://api.deepseek.com',
  model: 'deepseek-v4-flash',
  apiKey: '',
  reasoningEffort: 'default' as keyof typeof efforts,
  reasoningEffortCustom: '',
  sendImages: true,
  rate: 2,
  muted: true,
  autoSubmit: true,
  autoSubmitWork: true,
  nextChapter: true,
  autoAnswer: true,
  nextExam: true,
  nextZhs: true,
  interval: 1,
  submitThreshold: 100,
  similarity: 100,
};

export type Settings = typeof defaults;
export interface PanelState {
  x: number | null;
  y: number | null;
  minimized: boolean;
}

const keys = {
  settings: 'sheeeeep:settings:v1',
  credential: 'sheeeeep:credential:v1',
  enabled: 'sheeeeep:enabled',
  panel: 'sheeeeep:panel',
  theme: 'sheeeeep:theme',
  previewSettings: 'hexcourse:settings:v1',
  previewCredential: 'hexcourse:credential:v1',
  previewPanel: 'hexcourse:panel',
  previewEnabled: 'hexcourse:enabled',
  legacyConfig: 'config',
  legacyGlobal: 'globalConfig',
  legacyKey: 'llmApiKey',
};
export const configStorageKeys = Object.values(keys);

export type Theme = 'auto' | 'light' | 'dark';
export function loadTheme(storage: StorageAdapter): Theme {
  const theme = storage.get(keys.theme);
  return theme === 'light' || theme === 'dark' ? theme : 'auto';
}

export function saveTheme(storage: StorageAdapter, theme: Theme) {
  return storage.set(keys.theme, theme);
}

type RecordValue = Record<string, unknown>;
function record(value: unknown): RecordValue {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as RecordValue) : {};
}

function parse(value: unknown) {
  try {
    return record(typeof value === 'string' ? JSON.parse(value) : value);
  } catch {
    return {};
  }
}

function bool(value: unknown, fallback: boolean) {
  return typeof value === 'boolean' ? value : fallback;
}

function str(value: unknown, fallback: string) {
  return typeof value === 'string' ? value.trim() : fallback;
}

function int(value: unknown, fallback: number, minimum = 0) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(minimum, Math.min(100, Math.round(value)))
    : fallback;
}

function coordinate(value: unknown) {
  if (typeof value === 'string' && /^-?\d+(?:\.\d+)?px$/.test(value)) value = parseFloat(value);
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, Math.round(value))
    : null;
}

// The 0.01 bundle serialized labels, option lists and array ordering along
// with the values. Import only known fields and never trust a key in that JSON.
function legacySettings(legacy: RecordValue): RecordValue {
  const platforms = record(legacy.platformParams);
  function param(platform: string, name: string) {
    const parts = record(platforms[platform]).parts;
    if (!Array.isArray(parts)) return;
    for (const part of parts) {
      const params = record(part).params;
      if (!Array.isArray(params)) continue;
      const item = params.find((p) => record(p).name === name);
      if (item) return record(item).value;
    }
  }
  const other = record(legacy.otherParams).params;
  function option(text: string) {
    if (!Array.isArray(other)) return;
    return record(other.find((item) => str(record(item).name, '').includes(text))).value;
  }
  const llm = record(legacy.llm);
  return {
    endpoint: llm.endpoint,
    model: llm.model,
    reasoningEffort: llm.reasoningEffort,
    reasoningEffortCustom: llm.reasoningEffortCustom,
    rate: param('cx', '视频速率'),
    autoSubmit: param('cx', '章节作业自动提交'),
    nextChapter: param('cx', '是否自动下一章节'),
    nextExam: param('cx', '是否自动切换'),
    nextZhs: param('zhs', '是否自动切换'),
    interval: option('间隔'),
    submitThreshold: option('自动提交'),
    similarity: option('相似度'),
  };
}

function readSettings(source: RecordValue): Settings {
  const d = defaults;
  const effort = str(source.reasoningEffort, '');
  const rate = source.rate;
  return {
    endpoint: str(source.endpoint, d.endpoint),
    model: str(source.model, d.model),
    apiKey: '',
    reasoningEffort: Object.hasOwn(efforts, effort)
      ? (effort as keyof typeof efforts)
      : d.reasoningEffort,
    reasoningEffortCustom: str(source.reasoningEffortCustom, ''),
    sendImages: bool(source.sendImages, d.sendImages),
    rate: typeof rate === 'number' && rates.includes(rate) ? rate : d.rate,
    muted: bool(source.muted, d.muted),
    autoSubmit: bool(source.autoSubmit, d.autoSubmit),
    autoSubmitWork: bool(source.autoSubmitWork, d.autoSubmitWork),
    nextChapter: bool(source.nextChapter, d.nextChapter),
    autoAnswer: bool(source.autoAnswer, d.autoAnswer),
    nextExam: bool(source.nextExam, d.nextExam),
    nextZhs: bool(source.nextZhs, d.nextZhs),
    interval: int(source.interval, d.interval, 1),
    submitThreshold: int(source.submitThreshold, d.submitThreshold),
    similarity: int(source.similarity, d.similarity),
  };
}

export class SettingsError extends UserError {
  field: keyof Settings;
  constructor(field: keyof Settings, message: string) {
    super(message);
    this.field = field;
  }
}

export function completionsUrl(endpoint: string) {
  let url: URL;
  try {
    url = new URL(endpoint.trim());
  } catch {
    throw new SettingsError('endpoint', '请输入完整的模型端点地址。');
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) {
    throw new SettingsError('endpoint', '模型端点须使用 HTTPS，仅本机可用 HTTP。');
  }
  if (url.username || url.password || url.href.includes('?') || url.href.includes('#')) {
    throw new SettingsError('endpoint', '端点不能包含账号、密码、查询参数或片段。');
  }
  const path = url.pathname.replace(/\/+$/, '');
  url.pathname = path.endsWith('/chat/completions') ? path : `${path}/chat/completions`;
  return url.href;
}

export function validateSettings(input: Settings): Settings {
  const settings = { ...readSettings(input), apiKey: input.apiKey.trim() };
  completionsUrl(settings.endpoint);
  if (!settings.model) throw new SettingsError('model', '请填写模型名称。');
  if (/\s/.test(settings.apiKey)) throw new SettingsError('apiKey', 'API Key 不能包含空白字符。');
  if (settings.reasoningEffort === 'custom' && !settings.reasoningEffortCustom) {
    throw new SettingsError('reasoningEffortCustom', '请填写自定义思考强度。');
  }
  return settings;
}

export function loadConfig(storage: StorageAdapter) {
  let legacy = parse(storage.get(keys.legacyConfig));
  if (!Object.keys(legacy).length) legacy = parse(storage.get(keys.legacyGlobal));
  // The unpublished hexcourse preview used a different prefix. Read its
  // credential only with its own settings, never after an explicit save.
  const saved = storage.get(keys.settings);
  const current = saved ?? storage.get(keys.previewSettings);
  const source = current == null ? legacySettings(legacy) : parse(current);
  const settings = readSettings(source);
  // A fallback endpoint from missing or corrupt preferences cannot authorize a saved key.
  if (str(source.endpoint, '')) {
    if (current == null) {
      settings.apiKey = str(storage.get(keys.legacyKey), '');
    } else {
      const credential = parse(
        storage.get(saved == null ? keys.previewCredential : keys.credential),
      );
      if (credential.endpoint === settings.endpoint) settings.apiKey = str(credential.apiKey, '');
    }
  }
  const view = parse(storage.get(keys.panel) ?? storage.get(keys.previewPanel));
  const position = Object.keys(view).length ? view : record(legacy.position);
  const panel: PanelState = {
    x: coordinate(position.x),
    y: coordinate(position.y),
    minimized: bool(view.minimized, bool(legacy.isMinus, false)),
  };
  const enabled = bool(
    storage.get(keys.enabled) ?? storage.get(keys.previewEnabled),
    bool(legacy.enabled, true),
  );
  return { settings, panel, enabled };
}

export function saveSettings(storage: StorageAdapter, input: Settings) {
  const settings = validateSettings(input);
  const { apiKey, ...preferences } = settings;
  const previous = storage.get(keys.credential);
  // Keep the two records consistent if the manager runs out of quota.
  storage.set(keys.credential, JSON.stringify({ endpoint: preferences.endpoint, apiKey }));
  try {
    storage.set(keys.settings, JSON.stringify(preferences));
  } catch (error) {
    storage.set(
      keys.credential,
      typeof previous === 'string' ? previous : JSON.stringify(record(previous)),
    );
    throw error;
  }
  return settings;
}

export function savePanel(storage: StorageAdapter, panel: PanelState) {
  return storage.set(keys.panel, JSON.stringify(panel));
}

export function saveEnabled(storage: StorageAdapter, enabled: boolean) {
  return storage.set(keys.enabled, enabled);
}

// A renamed userscript may receive a fresh storage area. The site controls
// localStorage, so this explicit import can only populate non-provider fields
// in an unsaved draft. It never selects the destination of a model request.
export function legacyPreferences(text: string | null): Partial<Settings> {
  const source = parse(text);
  const fields = legacySettings(source);
  const picked: Partial<Settings> = {};
  for (const key of ['autoSubmit', 'nextChapter', 'nextExam', 'nextZhs'] as const) {
    const value = fields[key];
    if (typeof value === 'boolean') picked[key] = value;
  }
  for (const key of ['interval', 'submitThreshold', 'similarity'] as const) {
    const value = fields[key];
    if (typeof value === 'number' && Number.isFinite(value))
      picked[key] = int(value, defaults[key], key === 'interval' ? 1 : 0);
  }
  if (typeof fields.rate === 'number' && rates.includes(fields.rate)) picked.rate = fields.rate;
  if (
    !Object.keys(picked).length ||
    !Array.isArray(record(record(source.platformParams).cx).parts)
  ) {
    throw new UserError('当前站点未找到旧版偏好。');
  }
  return picked;
}
