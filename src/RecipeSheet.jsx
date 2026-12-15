import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Check,
  ChefHat,
  Clock,
  Copy,
  ExternalLink,
  Info,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  ShoppingBasket,
  Timer,
  Utensils,
  X,
} from 'lucide-react';
import { RECIPE_STEPS } from './recipeData';
import { formatClock, parseStepDuration, parseTitle } from './titleUtils';

function playTimerChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    [587.33, 880].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.001, ctx.currentTime + idx * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.14, ctx.currentTime + idx * 0.16 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.16 + 0.36);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + idx * 0.16);
      osc.stop(ctx.currentTime + idx * 0.16 + 0.4);
    });
  } catch {
    // AudioContext blocked or unavailable
  }
}

export function RecipeLoading({ record, onClose }) {
  const { headline } = parseTitle(record.title);
  return (
    <motion.div className="sheet-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.section
        className="analysis-modal glass-strong"
        initial={{ y: 24, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 20, opacity: 0 }}
      >
        <div className="empty-icon"><ChefHat size={24} /></div>
        <Loader2 size={20} className="spin" />
        <h2>正在整理菜谱</h2>
        <p>拆食材、理步骤、标火候，稍等一下…</p>
        <small>{headline}</small>
      </motion.section>
    </motion.div>
  );
}

export default function RecipeSheet({ record, recipe: recipeProp, onClose }) {
  const recipe = recipeProp || RECIPE_STEPS[record.id];
  const [done, setDone] = useState(new Set());
  const [haveItems, setHaveItems] = useState(new Set());
  const [cookMode, setCookMode] = useState(false);
  const [activeStep, setActiveStep] = useState(0);
  const [copied, setCopied] = useState(false);
  const [copiedList, setCopiedList] = useState(false);
  const [timer, setTimer] = useState(null);

  const { headline } = parseTitle(record.title);
  const stepDurations = useMemo(
    () => (recipe?.steps || []).map((step) => parseStepDuration(step)),
    [recipe],
  );

  useEffect(() => {
    if (!timer?.running) return undefined;
    const id = setInterval(() => {
      setTimer((current) => {
        if (!current || !current.running) return current;
        if (current.left <= 1) {
          playTimerChime();
          return { ...current, left: 0, running: false, finished: true };
        }
        return { ...current, left: current.left - 1 };
      });
    }, 1000);
    return () => clearInterval(id);
  }, [timer?.running]);

  if (!recipe) return null;
  const progress = Math.round((done.size / recipe.steps.length) * 100);
  const missingIngredients = recipe.ingredients.filter((item) => !haveItems.has(item));

  function toggle(index) {
    setDone((previous) => {
      const next = new Set(previous);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  }

  function toggleIngredient(item) {
    setHaveItems((previous) => {
      const next = new Set(previous);
      if (next.has(item)) next.delete(item);
      else next.add(item);
      return next;
    });
  }

  function startTimer(duration, stepIndex) {
    setTimer({
      label: `第 ${stepIndex + 1} 步 · ${duration.label}`,
      total: duration.seconds,
      left: duration.seconds,
      running: true,
      stepIndex,
      finished: false,
    });
  }

  async function copyShoppingList() {
    const items = missingIngredients.length ? missingIngredients : recipe.ingredients;
    const text = [
      `买菜清单 · ${headline}`,
      ...items.map((item) => `[ ] ${item}`),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedList(true);
      setTimeout(() => setCopiedList(false), 1800);
    } catch {
      setCopiedList(false);
    }
  }

  async function copyRecipe() {
    const text = [
      headline,
      '',
      '食材：',
      recipe.ingredients.join('、'),
      '',
      ...recipe.steps.map((step, index) => `${index + 1}. ${step}`),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  function openVideo() {
    window.open(record.url || `https://www.douyin.com/video/${record.id}`, '_blank', 'noopener,noreferrer');
  }

  const currentStepText = recipe.steps[activeStep] || '';
  const currentDuration = stepDurations[activeStep];

  return (
    <motion.div className="sheet-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.article
        className={`recipe-sheet glass-strong ${cookMode ? 'cook-mode' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={headline}
        initial={{ y: 36, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 28, opacity: 0 }}
        transition={{ type: 'spring', stiffness: 300, damping: 30 }}
        onClick={(event) => event.stopPropagation()}
      >
        <button className="detail-close" onClick={onClose} aria-label="关闭"><X size={17} /></button>

        <div className="detail-scroll">
          <div className="recipe-hero">
            {record.cover ? <img src={record.cover} alt="" /> : <div className="cover-fallback"><Utensils size={28} /></div>}
            <div className="recipe-hero-shade" />
            <div className="recipe-hero-copy">
              <div className="recipe-hero-top">
                <p className="eyebrow light"><ChefHat size={13} /> 文字菜谱</p>
                <button
                  type="button"
                  className={`cook-mode-btn ${cookMode ? 'active' : ''}`}
                  onClick={() => setCookMode((v) => !v)}
                >
                  {cookMode ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
                  {cookMode ? '退出大字模式' : '大字厨房模式'}
                </button>
              </div>
              <h2>{headline}</h2>
              <p>{record.city || '在家复刻'} · {recipe.steps.length} 步 · 约 {Math.max(10, recipe.steps.length * 4)} 分钟</p>
            </div>
          </div>

          <div className="recipe-body">
            <p className="recipe-disclaimer"><Info size={13} /> {recipe.note}</p>

            {cookMode ? (
              <section className="cook-stage">
                <div className="cook-stage-head">
                  <span>第 {activeStep + 1} / {recipe.steps.length} 步</span>
                  <button
                    type="button"
                    className={`ghost small ${done.has(activeStep) ? 'cook-done-btn' : ''}`}
                    onClick={() => toggle(activeStep)}
                  >
                    <Check size={13} /> {done.has(activeStep) ? '已完成' : '标记完成'}
                  </button>
                </div>
                <p className="cook-stage-text">{currentStepText}</p>
                {currentDuration ? (
                  <button
                    type="button"
                    className="step-timer-chip large"
                    onClick={() => startTimer(currentDuration, activeStep)}
                  >
                    <Timer size={14} /> 开启本步倒计时 · {currentDuration.label}
                  </button>
                ) : null}
                <div className="cook-stage-nav">
                  <button
                    type="button"
                    className="ghost"
                    disabled={activeStep <= 0}
                    onClick={() => setActiveStep((i) => Math.max(0, i - 1))}
                  >
                    上一步
                  </button>
                  <button
                    type="button"
                    className="primary"
                    disabled={activeStep >= recipe.steps.length - 1}
                    onClick={() => setActiveStep((i) => Math.min(recipe.steps.length - 1, i + 1))}
                  >
                    下一步
                  </button>
                </div>
              </section>
            ) : null}

            <section className="recipe-block">
              <div className="recipe-block-head">
                <div>
                  <h3>食材</h3>
                  <p className="recipe-sub">点选划掉家里已有的 · 待买 {missingIngredients.length} 项</p>
                </div>
                <button type="button" className="ghost small" onClick={copyShoppingList}>
                  <ShoppingBasket size={13} />
                  {copiedList ? '已复制清单' : '买菜清单'}
                </button>
              </div>
              <div className="ingredient-chips">
                {recipe.ingredients.map((item) => {
                  const owned = haveItems.has(item);
                  return (
                    <button
                      type="button"
                      key={item}
                      className={`ingredient-chip ${owned ? 'owned' : ''}`}
                      onClick={() => toggleIngredient(item)}
                    >
                      {owned ? <Check size={11} /> : null}
                      <span>{item}</span>
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="recipe-block">
              <div className="recipe-progress">
                <h3>做法 <small>{done.size}/{recipe.steps.length}</small></h3>
                <div><i style={{ width: `${progress}%` }} /></div>
              </div>
              <div className="step-list">
                {recipe.steps.map((step, index) => {
                  const duration = stepDurations[index];
                  return (
                    <div
                      key={`${index}-${step}`}
                      className={`step-row ${done.has(index) ? 'done' : ''} ${cookMode && activeStep === index ? 'focused' : ''}`}
                    >
                      <button
                        type="button"
                        className="step-main-btn"
                        onClick={() => {
                          if (cookMode) setActiveStep(index);
                          else toggle(index);
                        }}
                      >
                        <span className="step-check">{done.has(index) ? <Check size={12} /> : index + 1}</span>
                        <span>{step}</span>
                      </button>
                      {duration ? (
                        <button
                          type="button"
                          className="step-timer-chip"
                          onClick={() => startTimer(duration, index)}
                          title={`启动 ${duration.label} 倒计时`}
                        >
                          <Timer size={12} /> {duration.label}
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </section>

            {recipe.tips?.length ? (
              <section className="recipe-tips">
                <Clock size={14} /> <span>{recipe.tips.join(' ')}</span>
              </section>
            ) : null}

            <div className="recipe-actions">
              <button className="ghost" onClick={copyRecipe}>
                {copied ? <Check size={14} /> : <Copy size={14} />}
                {copied ? '已复制' : '复制菜谱'}
              </button>
              <button className="primary" onClick={openVideo}>
                <ExternalLink size={14} /> 看原视频
              </button>
            </div>
          </div>
        </div>

        {timer ? (
          <section className={`kitchen-timer pinned ${timer.finished ? 'finished' : ''}`} role="status">
            <div className="kitchen-timer-info">
              <Timer size={16} />
              <div>
                <strong>{timer.finished ? '时间到' : formatClock(timer.left)}</strong>
                <span>{timer.label}</span>
              </div>
            </div>
            <div className="kitchen-timer-actions">
              {!timer.finished ? (
                <button
                  type="button"
                  className="ghost small"
                  onClick={() => setTimer((t) => (t ? { ...t, running: !t.running } : t))}
                >
                  {timer.running ? <Pause size={13} /> : <Play size={13} />}
                  {timer.running ? '暂停' : '继续'}
                </button>
              ) : null}
              <button
                type="button"
                className="ghost small"
                onClick={() => setTimer((t) => (t ? { ...t, left: t.left + 60, total: Math.max(t.total, t.left + 60), finished: false } : t))}
              >
                +1分
              </button>
              <button
                type="button"
                className="ghost small"
                onClick={() => setTimer((t) => (t ? { ...t, left: t.total, running: true, finished: false } : t))}
                aria-label="重置计时器"
              >
                <RotateCcw size={13} />
              </button>
              <button
                type="button"
                className="ghost small"
                onClick={() => setTimer(null)}
                aria-label="关闭计时器"
              >
                <X size={13} />
              </button>
            </div>
          </section>
        ) : null}
      </motion.article>
    </motion.div>
  );
}
