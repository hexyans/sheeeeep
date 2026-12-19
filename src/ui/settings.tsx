import { useRef, useState, useLayoutEffect } from 'preact/hooks';
import { defaults, efforts, rates, legacyPreferences, type Settings } from '../core/config.ts';
import { messageOf } from '../core/async.ts';
import type { Model } from '../models/client.ts';
import { Icon } from './icons.tsx';

interface Props {
  settings: Settings;
  apply: (value: Settings) => Settings;
  model: Model;
  visible: boolean;
  enabled: boolean;
}

type BooleanField = {
  [K in keyof Settings]: Settings[K] extends boolean ? K : never;
}[keyof Settings];

export function SettingsPanel({ settings, apply, model, visible, enabled }: Props) {
  const [draft, setDraft] = useState(settings);
  const [show, setShow] = useState(false);
  const [testing, setTesting] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>();
  const controller = useRef<AbortController | null>(null);
  const dirty = Object.keys(draft).some(
    (key) => draft[key as keyof Settings] !== settings[key as keyof Settings],
  );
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
    setNotice(undefined);
    setDraft({ ...draft, ...changes });
  }

  async function test() {
    cancel();
    const active = new AbortController();
    controller.current = active;
    setNotice(undefined);
    setTesting(true);
    try {
      await model.test(draft, active.signal);
      if (!active.signal.aborted) setNotice({ text: '模型连接成功' });
    } catch (error) {
      if (!active.signal.aborted)
        setNotice({ text: messageOf(error, '测试失败，请检查模型配置。'), error: true });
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

  function save() {
    cancel();
    try {
      setDraft(apply(draft));
      setShow(false);
      setNotice({ text: '设置已保存' });
    } catch (error) {
      setNotice({ text: messageOf(error, '无法保存，请检查脚本管理器授权。'), error: true });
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

  return (
    <form
      class="settings"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      autocomplete="off"
    >
      <div class="scroll preferences">
        <section>
          <h3>
            模型服务
            <button type="button" class="link" onClick={testing ? cancel : test}>
              {testing ? '取消测试' : '测试连接'}
            </button>
          </h3>
          <label class="field">
            端点
            <input
              type="url"
              required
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
                value={draft.apiKey}
                spellcheck={false}
                autocomplete="off"
                placeholder={
                  draft.endpoint === settings.endpoint
                    ? '仅保存在脚本管理器中'
                    : '更换端点后请重新输入'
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
          <p class="hint">仅填写可信端点。测试会发送一条简短消息，可能消耗模型额度。</p>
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
                value={draft.reasoningEffortCustom}
                placeholder="填写模型支持的 reasoning_effort"
                onInput={(e) => edit({ reasoningEffortCustom: e.currentTarget.value })}
              />
            </label>
          )}
          {toggle('sendImages', '发送题目图片')}
          <p class="hint">答题时会将题干和选项发给所选模型。关闭图片发送后，图片题需手动处理。</p>
        </section>
        <section>
          <h3>学习通 · 章节</h3>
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
          {toggle('questionsOnly', '只处理题目')}
          {toggle('nextChapter', '自动下一章')}
          {toggle('autoSubmit', '自动提交章节作业')}
          {draft.autoSubmit && numberInput('submitThreshold', '提交所需填入率（%）')}
          <p class="hint">填入率不代表正确率。开启自动提交后，达到门槛就会请求提交章节作业。</p>
        </section>
        <section>
          <h3>答题与切换</h3>
          {toggle('nextExam', '学习通考试自动切题')}
          {toggle('nextZhs', '智慧树自动切题')}
          {numberInput('interval', '答题与切换间隔（秒）', 1)}
          {numberInput('similarity', '选项匹配相似度（%）')}
          <p class="hint">100% 要求选项文字完全匹配。模型直接返回选项字母时按字母定位。</p>
        </section>
        <section>
          <h3>从旧版迁移</h3>
          <p class="hint">
            读取本站 0.01 版的播放、切换与答题偏好。保留当前模型配置和密钥，保存后生效。
          </p>
          <button type="button" class="secondary import" onClick={importPreferences}>
            导入旧版偏好
          </button>
        </section>
        <div class="settings-actions">
          <button type="button" class="plain" onClick={() => edit({ ...defaults })}>
            恢复默认值
          </button>
          <button type="button" class="plain" onClick={() => edit(settings)} disabled={!dirty}>
            撤销修改
          </button>
        </div>
      </div>
      <footer>
        <div role="status" class={notice?.error ? 'error' : ''}>
          {notice?.text || (dirty ? '有未保存的改动' : '修改后保存生效')}
        </div>
        <button type="submit" class="primary">
          保存并应用
        </button>
      </footer>
    </form>
  );
}
