import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

export async function request(path, payload) {
  const response = await fetch(path, payload === undefined ? undefined : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.ok) {
    throw new Error(data?.error || '模型服务不可用，请打开本机完整版馋念');
  }
  return data;
}

function videoEvent(video, name, start) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(fail, 10000);
    function cleanup() {
      clearTimeout(timer);
      video.removeEventListener(name, done);
      video.removeEventListener('error', fail);
    }
    function done() {
      cleanup();
      resolve();
    }
    function fail() {
      cleanup();
      reject(new Error('浏览器无法读取此视频，请换用可播放的 MP4'));
    }
    video.addEventListener(name, done);
    video.addEventListener('error', fail);
    start();
  });
}

export async function extractFrames(file) {
  const video = document.createElement('video');
  video.preload = 'auto';
  video.muted = true;
  const url = URL.createObjectURL(file);
  try {
    await videoEvent(video, 'loadeddata', () => { video.src = url; });
    if (!Number.isFinite(video.duration) || video.duration <= 0 || !video.videoWidth) {
      throw new Error('无法读取视频时长或画面');
    }
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const context = canvas.getContext('2d');
    const frames = [];
    const count = Math.min(12, Math.max(2, Math.ceil(video.duration)));
    for (let index = 0; index < count; index += 1) {
      const time = video.duration * (index + 0.5) / count;
      if (Math.abs(video.currentTime - time) > 0.001) {
        await videoEvent(video, 'seeked', () => { video.currentTime = time; });
      }
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      frames.push(canvas.toDataURL('image/jpeg', 0.75));
    }
    return frames;
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}

export default function ModelConnections() {
  const [models, setModels] = useState(null);
  const [presets, setPresets] = useState([]);
  const [visionPreset, setVisionPreset] = useState('zhipu');
  const [visionModel, setVisionModel] = useState('glm-4v-flash');
  const [customUrl, setCustomUrl] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [recipe, setRecipe] = useState(null);
  const dialog = useRef(null);

  function refreshModels() {
    request('/api/models')
      .then((data) => {
        setModels(data.models);
        if (Array.isArray(data.presets)) setPresets(data.presets);
        const cur = data.models?.analysis;
        if (cur?.preset) setVisionPreset(cur.preset);
        if (cur?.model) setVisionModel(cur.model);
        if (cur?.url) setCustomUrl(cur.url);
      })
      .catch((error) => setMessage(error.message));
  }

  useEffect(() => {
    refreshModels();
  }, []);

  function onPresetChange(nextId) {
    setVisionPreset(nextId);
    const spec = presets.find((item) => item.id === nextId);
    if (spec) {
      setVisionModel(spec.model || '');
      if (nextId !== 'custom') setCustomUrl('');
    }
  }

  async function connectVision(event) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setMessage('');
    try {
      const data = await request('/api/models', {
        role: 'analysis',
        key: new FormData(form).get('key'),
        preset: visionPreset,
        model: visionModel,
        baseUrl: visionPreset === 'custom' ? customUrl : undefined,
      });
      form.querySelector('input[name="key"]').value = '';
      setModels(data.models);
      setMessage(`已连接 ${data.models.analysis.label}（${data.models.analysis.model}）`);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function connectDeepseek(event) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setMessage('');
    try {
      const data = await request('/api/models', {
        role: 'classification',
        key: new FormData(form).get('key'),
      });
      form.reset();
      setModels(data.models);
      setMessage('DeepSeek 分类已连接，首次分析时会自动校验并统计用量。');
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function analyze(event) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setMessage('正在提取视频画面并分析…');
    setRecipe(null);
    try {
      const frames = await extractFrames(data.get('video'));
      const res = await request('/api/recipe', { frames, transcript: data.get('transcript') });
      setRecipe(res);
      if (res.models) setModels(res.models);
      setMessage('');
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  const activeSpec = presets.find((item) => item.id === visionPreset);
  const analysisInfo = models?.analysis;
  const dsInfo = models?.classification;

  return (
    <>
      <button
        type="button"
        className="model-settings-entry"
        onClick={() => { refreshModels(); dialog.current.showModal(); }}
        aria-haspopup="dialog"
      >
        模型连接
      </button>
      <dialog ref={dialog} className="model-dialog glass-strong" aria-labelledby="model-dialog-title"
        onClick={(event) => { if (event.target === event.currentTarget) dialog.current.close(); }}
        onClose={() => dialog.current.querySelectorAll('input[type="password"]').forEach((el) => { el.value = ''; })}>
        <section className="model-connections">
          <header className="model-dialog-head">
            <h3 id="model-dialog-title">模型连接</h3>
            <button type="button" className="ghost small" aria-label="关闭" onClick={() => dialog.current.close()}><X size={18} /></button>
          </header>

          <form data-model-key="" onSubmit={connectDeepseek}>
            <label htmlFor="model-classification" className="model-row-label">
              <span>
                <i className={`model-dot ${dsInfo?.configured ? 'on' : ''}`} />
                DeepSeek 分类 · {dsInfo?.configured ? '已配置' : '待配置'}
              </span>
              {dsInfo?.usage?.calls > 0 ? (
                <small className="model-usage">{dsInfo.usage.calls} 次 · {dsInfo.usage.total_tokens} tok</small>
              ) : null}
            </label>
            {models && <div className="model-key">
              <input id="model-classification" name="key" type="password" placeholder="DeepSeek API 密钥" autoComplete="off" required maxLength={512} />
              <button className="ghost small" disabled={busy}>{dsInfo?.configured ? '更新' : '连接'}</button>
            </div>}
          </form>

          <form data-model-key="" onSubmit={connectVision} className="model-vision-form">
            <label htmlFor="model-analysis" className="model-row-label">
              <span>
                <i className={`model-dot ${analysisInfo?.configured ? 'on' : ''}`} />
                视频分析（{analysisInfo?.label || '视觉模型'}）· {analysisInfo?.configured ? '已配置' : '待配置'}
              </span>
              {analysisInfo?.usage?.calls > 0 ? (
                <small className="model-usage">{analysisInfo.usage.calls} 次 · {analysisInfo.usage.total_tokens} tok</small>
              ) : null}
            </label>
            {models && (
              <>
                <div className="model-preset-row">
                  <select
                    aria-label="选择视频分析平台"
                    value={visionPreset}
                    onChange={(e) => onPresetChange(e.target.value)}
                    disabled={busy}
                  >
                    {presets.map((item) => (
                      <option key={item.id} value={item.id}>{item.label}</option>
                    ))}
                  </select>
                  <input
                    type="text"
                    aria-label="模型名称"
                    value={visionModel}
                    onChange={(e) => setVisionModel(e.target.value)}
                    placeholder={activeSpec?.modelHint || '模型名'}
                    maxLength={120}
                    required
                    disabled={busy}
                  />
                </div>
                {visionPreset === 'custom' ? (
                  <input
                    type="url"
                    aria-label="自定义接口地址"
                    value={customUrl}
                    onChange={(e) => setCustomUrl(e.target.value)}
                    placeholder="https://api.example.com/v1/chat/completions"
                    maxLength={300}
                    required
                    disabled={busy}
                  />
                ) : null}
                <div className="model-key">
                  <input id="model-analysis" name="key" type="password" placeholder="对应平台 API 密钥" autoComplete="off" required maxLength={512} />
                  <button className="ghost small" disabled={busy}>{analysisInfo?.configured ? '更新' : '连接'}</button>
                </div>
              </>
            )}
          </form>

          {analysisInfo?.configured && (
            <form onSubmit={analyze}>
              <label htmlFor="recipe-video">本地做菜视频</label>
              <input id="recipe-video" name="video" type="file" accept="video/*" required />
              <label htmlFor="recipe-transcript">字幕或口播稿（选填）</label>
              <textarea id="recipe-transcript" name="transcript" rows={3} maxLength={8000} />
              <p>提交会将抽取的画面和字幕发给「{analysisInfo.label}」，菜谱交 DeepSeek 分类。调用按平台用量计费。</p>
              <button className="primary small" disabled={busy}>分析并分类</button>
            </form>
          )}
          {message && <p role="status">{message}</p>}
          {recipe && <article>
            <h4>{recipe.title}</h4>
            <p>{recipe.category ? [recipe.category, ...recipe.tags].join(' · ') : `待分类 · ${recipe.classificationError}`}</p>
            <p>食材：{recipe.ingredients.join('、') || '未说明'}</p>
            <ol>{recipe.steps.map((step, index) => <li key={index}>{step}</li>)}</ol>
            {recipe.tips.length > 0 && <p>{recipe.tips.join(' ')}</p>}
          </article>}
        </section>
      </dialog>
    </>
  );
}
