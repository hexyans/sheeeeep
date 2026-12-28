import { useRef, useState, useLayoutEffect } from 'preact/hooks';
import {
  defaults,
  efforts,
  rates,
  legacyPreferences,
  SettingsError,
  type Settings,
} from '../core/config.ts';
import { messageOf } from '../core/async.ts';
import type { Model } from '../models/client.ts';
import { Icon } from './icons.tsx';

interface Props {
  settings: Settings;
  apply: (value: Settings) => Promise<Settings>;
  model: Model;
  visible: boolean;
  enabled: boolean;
  onDirty: (dirty: boolean) => void;
  destination: { current: SettingsSection | null };
}

type BooleanField = {
  [K in keyof Settings]: Settings[K] extends boolean ? K : never;
}[keyof Settings];

const sections = ['模型', '章节', '答题', '迁移'] as const;
export type SettingsSection = (typeof sections)[number];
export function SettingsPanel({
  settings,
  apply,
  model,
  visible,
  enabled,
  onDirty,
  destination,
}: Props) {
  const [draft, setDraft] = useState(settings);
  const [show, setShow] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const pendingSave = useRef<{ edited: boolean } | null>(null);
  const [section, setSection] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const offset = useRef(0);
  const [confirmReset, setConfirmReset] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error?: boolean; field?: keyof Settings }>();
  const controller = useRef<AbortController | null>(null);
  const dirty = Object.keys(draft).some(
    (key) => draft[key as keyof Settings] !== settings[key as keyof Settings],
  );
  useLayoutEffect(() => {
    onDirty(dirty);
  }, [dirty, onDirty]);
  useLayoutEffect(() => {
    if (!visible) return setConfirmReset(false);
    if (destination.current) {
      jump(sections.indexOf(destination.current));
      if (destination.current === '模型' && !draft.apiKey)
        scroller.current?.querySelector<HTMLInputElement>('#api-key')?.focus();
      destination.current = null;
    } else if (scroller.current) {
      scroller.current.scrollTop = offset.current;
    }
  }, [visible, destination]);
  function jump(index: number) {
    const el = scroller.current;
    const target = el?.querySelectorAll('section')[index];
    if (!el || !target) return;
    el.scrollTop += target.getBoundingClientRect().top - el.getBoundingClientRect().top - 4;
    target.focus({ preventScroll: true });
    setSection(index);
  }
  function cancel() {
    controller.current?.abort();
    controller.current = null;
    setTesting(false);
  }
  useLayoutEffect(() => {
    if (!visible) {
      cancel();
      setShow(false);
    }
    return () => controller.current?.abort();
  }, [visible]);
  useLayoutEffect(() => {
    if (!enabled) cancel();
  }, [enabled]);

  function edit(changes: Partial<Settings>) {
    cancel();
    if (pendingSave.current) pendingSave.current.edited = true;
    setNotice(undefined);
    setConfirmReset(false);
    setDraft({ ...draft, ...changes });
  }

  function report(error: unknown, fallback: string) {
    const field = error instanceof SettingsError ? error.field : undefined;
    setNotice({ text: messageOf(error, fallback), error: true, field });
    if (field)
      scroller.current?.querySelector<HTMLInputElement>('input[name="' + field + '"]')?.focus();
  }

  function modelField(name: keyof Settings) {
    return {
      name,
      'aria-invalid': notice?.field === name || undefined,
      'aria-describedby': notice?.field === name ? 'settings-status' : undefined,
    };
  }

  async function test() {
    setShow(false);
    cancel();
    const active = new AbortController();
    controller.current = active;
    setNotice(undefined);
    setTesting(true);
    try {
      await model.test(draft, active.signal);
      if (!active.signal.aborted)
        setNotice({ text: dirty ? '模型连接成功，请点击「保存并应用」' : '模型连接成功' });
    } catch (error) {
      if (!active.signal.aborted) report(error, '测试失败，请检查模型配置。');
    } finally {
      if (!active.signal.aborted) setTesting(false);
    }
  }

  function importPreferences() {
    try {
      const legacy = legacyPreferences(localStorage.getItem('config'));
      edit(legacy);
      setNotice({ text: '已导入草稿，请核对自动提交和切换选项。' });
    } catch (error) {
      setNotice({ text: messageOf(error, '无法读取此站点的旧设置。'), error: true });
    }
  }

  async function save() {
    if (pendingSave.current) return;
    cancel();
    setConfirmReset(false);
    setShow(false);
    const invalid = scroller.current?.querySelector<HTMLInputElement>('input[type=number]:invalid');
    if (invalid) {
      invalid.focus();
      setNotice({ text: '请检查标记的输入框及数值范围。', error: true });
      return;
    }
    // Extension storage is asynchronous. Keep edits made while the write is pending.
    pendingSave.current = { edited: false };
    setSaving(true);
    setNotice(undefined);
    try {
      // Turning off answering or submission unmounts the numeric input, so native
      // validation can no longer stop an invalid value from being clamped to 0%.
      const threshold = draft.submitThreshold;
      const saved = await apply(
        Number.isInteger(threshold) && threshold >= 0 && threshold <= 100
          ? draft
          : { ...draft, submitThreshold: settings.submitThreshold },
      );
      if (pendingSave.current.edited) return;
      setDraft(saved);
      setNotice({
        text:
          !saved.autoAnswer || saved.apiKey
            ? '设置已保存'
            : '设置已保存，未配置 API Key，暂不答题。',
      });
    } catch (error) {
      if (pendingSave.current.edited)
        setNotice({ text: '上次保存失败，请重新保存。', error: true });
      else report(error, '无法保存，请检查存储权限。');
    } finally {
      pendingSave.current = null;
      setSaving(false);
    }
  }

  function toggle(key: BooleanField, label: string) {
    return (
      <label class="row">
        {label}
        <input
          type="checkbox"
          role="switch"
          checked={draft[key]}
          onChange={(e) => edit({ [key]: e.currentTarget.checked })}
        />
      </label>
    );
  }
  function numberInput(key: 'interval' | 'submitThreshold' | 'similarity', label: string, min = 0) {
    return (
      <label class="row">
        {label}
        <input
          type="number"
          min={min}
          max="100"
          step="1"
          required
          value={Number.isFinite(draft[key]) ? draft[key] : ''}
          onInput={(e) => edit({ [key]: e.currentTarget.valueAsNumber })}
        />
      </label>
    );
  }

  if (!visible) return null;
  return (
    <form
      noValidate
      class="settings"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      autocomplete="off"
    >
      <div class="section-links" role="group" aria-label="设置分组">
        {sections.map((label, index) => (
          <button
            type="button"
            key={index}
            aria-pressed={section === index}
            onClick={() => jump(index)}
          >
            {label}
          </button>
        ))}
      </div>
      <div
        class="scroll preferences"
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          if (!el.clientHeight) return;
          offset.current = el.scrollTop;
          const top = el.getBoundingClientRect().top;
          let current = 0;
          el.querySelectorAll('section').forEach((section, i) => {
            if (section.getBoundingClientRect().top <= top + 12) current = i;
          });
          if (el.scrollTop + el.clientHeight >= el.scrollHeight - 3) current = sections.length - 1;
          setSection(current);
        }}
      >
        <section tabIndex={-1} aria-label="模型服务">
          <h3>
            <Icon name="plug" />
            模型服务
            <button type="button" class="link" disabled={saving} onClick={testing ? cancel : test}>
              {testing ? '取消测试' : '测试连接'}
            </button>
          </h3>
          <label class="field">
            端点
            <input
              type="url"
              required
              {...modelField('endpoint')}
              value={draft.endpoint}
              spellcheck={false}
              placeholder={defaults.endpoint}
              onInput={(e) => {
                edit({ endpoint: e.currentTarget.value, apiKey: '' });
                setShow(false);
              }}
            />
          </label>
          <label class="field">
            模型名称
            <input
              type="text"
              required
              {...modelField('model')}
              value={draft.model}
              spellcheck={false}
              onInput={(e) => edit({ model: e.currentTarget.value })}
              placeholder={defaults.model}
            />
          </label>
          <div class="field">
            <label for="api-key">API Key</label>
            <div class="key-field">
              <input
                id="api-key"
                {...(show ? { type: 'text' as const } : { type: 'password' as const })}
                {...modelField('apiKey')}
                value={draft.apiKey}
                spellcheck={false}
                autocomplete="off"
                placeholder={
                  draft.endpoint === settings.endpoint ? '仅保存在本地' : '更换端点后请重新输入'
                }
                onInput={(e) => edit({ apiKey: e.currentTarget.value })}
              />
              <button
                type="button"
                class="icon"
                aria-label={show ? '隐藏密钥' : '显示密钥'}
                onClick={() => setShow(!show)}
              >
                <Icon name={show ? 'hidden' : 'eye'} />
              </button>
            </div>
          </div>
          <p class="hint">仅填写可信端点。测试连接可能消耗少量模型额度。</p>
          <label class="row">
            思考强度
            <select
              value={draft.reasoningEffort}
              onChange={(e) =>
                edit({ reasoningEffort: e.currentTarget.value as Settings['reasoningEffort'] })
              }
            >
              {Object.entries(efforts).map(([id, text]) => (
                <option key={id} value={id}>
                  {text}
                </option>
              ))}
            </select>
          </label>
          {draft.reasoningEffort === 'custom' && (
            <label class="field">
              自定义强度
              <input
                type="text"
                required
                {...modelField('reasoningEffortCustom')}
                value={draft.reasoningEffortCustom}
                placeholder="填写模型支持的 reasoning_effort"
                onInput={(e) => edit({ reasoningEffortCustom: e.currentTarget.value })}
              />
            </label>
          )}
          {toggle('sendImages', '发送题目图片')}
          <p class="hint">题干和选项会发给模型。关闭后请手动处理图片题。</p>
        </section>
        <section tabIndex={-1} aria-label="学习通章节">
          <h3>
            <Icon name="book" />
            学习通 · 章节
          </h3>
          <label class="row">
            播放速率
            <select
              value={String(draft.rate)}
              onChange={(e) => edit({ rate: Number(e.currentTarget.value) })}
            >
              {rates.map((rate) => (
                <option key={rate} value={rate}>
                  {rate} 倍速
                </option>
              ))}
            </select>
          </label>
          {toggle('muted', '静音播放')}
          {toggle('nextChapter', '自动下一章')}
          {draft.autoAnswer && (
            <>
              {toggle('autoSubmit', '自动提交章节作业')}
              {draft.autoSubmit && numberInput('submitThreshold', '提交所需填入率（%）')}
              <p class="hint">填入率不代表正确率。开启自动提交后，达到门槛就会请求提交章节作业。</p>
            </>
          )}
        </section>
        <section tabIndex={-1} aria-label="答题与切换">
          <h3>
            <Icon name="answers" />
            答题与切换
          </h3>
          {toggle('autoAnswer', '自动答题')}
          <p class="hint">关闭后跳过章节作业、独立作业和考试，继续处理音视频、文档和电子书。</p>
          {draft.autoAnswer && (
            <>
              {toggle('nextExam', '学习通考试自动切题')}
              {toggle('nextZhs', '智慧树自动切题')}
            </>
          )}
          {numberInput('interval', '答题与切换间隔（秒）', 1)}
          {numberInput('similarity', '选项匹配相似度（%）')}
          <p class="hint">100% 要求选项文字完全匹配。模型直接返回选项字母时按字母定位。</p>
        </section>
        <section tabIndex={-1} aria-label="从旧版迁移">
          <h3>
            <Icon name="import" />
            从旧版迁移
          </h3>
          <p class="hint">
            读取本站 0.01 版的播放、切换与答题偏好。保留当前模型配置和密钥，保存后生效。
          </p>
          <button type="button" class="secondary import" onClick={importPreferences}>
            导入旧版偏好
          </button>
        </section>
        <div class="settings-actions">
          {confirmReset ? (
            <>
              <p class="hint">将重置模型、密钥与学习偏好，保存前可撤销。</p>
              <div class="confirm-buttons">
                <button type="button" class="plain" onClick={() => setConfirmReset(false)}>
                  取消
                </button>
                <button
                  type="button"
                  class="secondary"
                  onClick={() => {
                    edit({ ...defaults });
                    setShow(false);
                    jump(0);
                  }}
                >
                  确认恢复
                </button>
              </div>
            </>
          ) : (
            <button type="button" class="plain" onClick={() => setConfirmReset(true)}>
              恢复默认值
            </button>
          )}
        </div>
      </div>
      <footer>
        <div
          id="settings-status"
          role="status"
          class={notice?.error ? 'error' : notice ? 'success' : ''}
        >
          {saving
            ? '正在保存…'
            : testing
              ? '正在测试连接…'
              : notice?.text || (dirty ? '有未保存的改动' : '修改后保存生效')}
        </div>
        {dirty && (
          <button
            type="button"
            class="plain undo"
            aria-label="撤销修改"
            title="撤销修改"
            onClick={() => {
              edit(settings);
              setShow(false);
            }}
          >
            <Icon name="undo" />
            <span>撤销</span>
          </button>
        )}
        <button type="submit" class="primary" disabled={saving}>
          <Icon name="check" />
          保存并应用
        </button>
      </footer>
    </form>
  );
}
