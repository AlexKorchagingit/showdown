import { useEffect, useMemo, useRef, useState } from 'react';
import { List, RotateCcw } from 'lucide-react';
import { CompactHeader } from '../../components/CompactHeader';
import { ScreenLoading } from '../../components/ScreenLoading';
import { RubyFortuneWheel } from '../../components/ruby/RubyFortuneWheel';
import {
  activeRubyWheelWords,
  addRubyWheelWords,
  applyRubyWheelSpin,
  clearRubyWheelHistory,
  defaultRubyWheelState,
  excludedRubyWheelWords,
  excludeRubyWheelWord,
  formatRubyWheelTime,
  pickRubyWheelWord,
  restoreAllRubyWheelWords,
  restoreRubyWheelWord,
  rubyWheelTargetRotation,
  setRubyWheelAutoExclude,
  type RubyWheelState,
} from '../../lib/rubyWheel';
import { loadRubyWheel, onRubyWheelSaveError, persistRubyWheel } from '../../lib/rubyWheelStorage';

const FIELD_CLASS =
  'w-full bg-[#231A16] text-white border border-[#D99962]/30 rounded-xl px-4 py-3 text-[14px] outline-none focus:border-[#D99962]/60 transition-colors';
const LABEL_CLASS =
  'block text-[11px] font-700 uppercase tracking-[0.18em] mb-2 text-[#D99962]';
const SPIN_MS = 4500;

type WordsTab = 'active' | 'history' | 'excluded';

export function AdminRubyWheelScreen() {
  const [state, setState] = useState<RubyWheelState>(defaultRubyWheelState);
  const [loading, setLoading] = useState(true);
  const [wordsOpen, setWordsOpen] = useState(false);
  const [tab, setTab] = useState<WordsTab>('active');
  const [draft, setDraft] = useState('');
  const [notice, setNotice] = useState('');
  const [spinning, setSpinning] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [saveError, setSaveError] = useState('');
  const spinTimer = useRef<number | null>(null);
  const spinningRef = useRef(false);

  const activeWords = useMemo(() => activeRubyWheelWords(state), [state]);
  const excludedWords = useMemo(() => excludedRubyWheelWords(state), [state]);

  const commit = (next: RubyWheelState) => {
    setState(next);
    persistRubyWheel(next);
  };

  useEffect(() => {
    let cancelled = false;
    onRubyWheelSaveError((error) => {
      setSaveError(error instanceof Error ? error.message : 'Не удалось сохранить колесо');
    });
    void loadRubyWheel()
      .then((loaded) => {
        if (!cancelled) setState(loaded);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      onRubyWheelSaveError(null);
      if (spinTimer.current !== null) window.clearTimeout(spinTimer.current);
    };
  }, []);

  const handleAdd = () => {
    const result = addRubyWheelWords(state, draft);
    if (result.added.length === 0 && result.duplicates.length === 0 && result.rejected.length === 0) {
      setNotice('Введите хотя бы одно слово.');
      return;
    }
    commit(result.state);
    setDraft('');
    const parts: string[] = [];
    if (result.added.length > 0) parts.push(`Добавлено: ${result.added.length}`);
    if (result.duplicates.length > 0) parts.push(`Уже есть: ${result.duplicates.join(', ')}`);
    if (result.rejected.length > 0) parts.push('Часть строк слишком длинная или список заполнен');
    setNotice(parts.join('. '));
  };

  const handleSpin = () => {
    if (spinningRef.current) return;
    const pick = pickRubyWheelWord(state);
    if (!pick) return;
    spinningRef.current = true;
    setSpinning(true);
    const nextRotation = rubyWheelTargetRotation(rotation, pick.index, activeWords.length);
    setRotation(nextRotation);
    const next = applyRubyWheelSpin(state, pick);
    commit(next);
    if (spinTimer.current !== null) window.clearTimeout(spinTimer.current);
    spinTimer.current = window.setTimeout(() => {
      spinningRef.current = false;
      setSpinning(false);
      spinTimer.current = null;
    }, SPIN_MS);
  };

  const handleClearHistory = () => {
    if (!window.confirm('Очистить историю вращений? Исключённые слова останутся вне колеса.')) return;
    commit(clearRubyWheelHistory(state));
  };

  const handleRestoreAll = () => {
    if (!window.confirm('Вернуть все исключённые слова в колесо? История вращений сохранится.')) return;
    commit(restoreAllRubyWheelWords(state));
  };

  if (loading) {
    return (
      <div className="absolute inset-0 z-40 flex flex-col bg-[#110b09]">
        <CompactHeader title="Колесо" backTo="/admin/ruby" />
        <ScreenLoading label="Загрузка колеса…" />
      </div>
    );
  }

  return (
    <div className="absolute inset-0 z-40 flex flex-col bg-[#110b09]">
      <CompactHeader
        title="Колесо"
        backTo="/admin/ruby"
        right={
          <button
            type="button"
            disabled={spinning}
            onClick={() => setWordsOpen(true)}
            className="h-9 px-3 rounded-lg text-[11px] font-800 uppercase tracking-wide active:scale-[0.97]"
            style={{
              background: 'rgba(217,153,98,0.14)',
              border: '1px solid rgba(217,153,98,0.4)',
              color: '#F2D8A7',
            }}
          >
            Список слов
          </button>
        }
      />

      <div
        className="flex-1 scrollable px-4"
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 2rem)' }}
      >
        <RubyFortuneWheel words={activeWords} rotation={rotation} spinning={spinning} />

        <div
          className="mt-4 rounded-2xl px-4 py-4 text-center"
          style={{ background: '#231A16', border: '1px solid rgba(217,153,98,0.22)' }}
        >
          {state.lastResult && !spinning ? (
            <>
              <p className="text-[11px] font-700 uppercase tracking-[0.18em]" style={{ color: '#D99962' }}>
                Результат
              </p>
              <p className="mt-1 text-[26px] font-900 leading-tight text-white">
                Выпало: {state.lastResult.wordText}
              </p>
              <p className="mt-1 text-[12px] font-500" style={{ color: '#A39B98' }}>
                {state.lastResult.excluded ? 'Слово убрано из колеса' : 'Слово осталось в колесе'}
              </p>
            </>
          ) : (
            <p className="text-[15px] font-600" style={{ color: '#A39B98' }}>
              {spinning ? 'Колесо крутится…' : 'Нажмите «Крутить», чтобы выбрать слово'}
            </p>
          )}
        </div>

        {activeWords.length === 0 ? (
          <p className="mt-3 text-center text-[13px] font-500 px-2" style={{ color: '#F2D8A7' }}>
            В колесе нет слов. Откройте «Список слов» и добавьте варианты.
          </p>
        ) : null}

        <button
          type="button"
          disabled={spinning || activeWords.length === 0}
          onClick={handleSpin}
          className={`mt-4 w-full h-12 rounded-xl text-[16px] font-800 transition-transform ${
            spinning || activeWords.length === 0
              ? 'opacity-45 cursor-not-allowed text-white/50'
              : 'text-[#0A0908] active:scale-[0.98]'
          }`}
          style={
            spinning || activeWords.length === 0
              ? { background: '#463129' }
              : { background: 'linear-gradient(to right, #8C4C27, #D99962)' }
          }
        >
          {spinning ? 'Крутится…' : 'Крутить'}
        </button>

        <label
          className="mt-4 flex items-center justify-between gap-3 rounded-2xl px-4 py-3"
          style={{ background: '#231A16', border: '1px solid rgba(255,255,255,0.06)' }}
        >
          <span className="text-[13px] font-600 text-white leading-snug">
            Убирать выпавшее слово из колеса
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={state.autoExclude}
            disabled={spinning}
            onClick={() => commit(setRubyWheelAutoExclude(state, !state.autoExclude))}
            className="relative h-7 w-12 rounded-full shrink-0"
            style={{ background: state.autoExclude ? '#D99962' : '#463129' }}
          >
            <span
              className="absolute top-0.5 h-6 w-6 rounded-full bg-white transition-transform"
              style={{ left: state.autoExclude ? 22 : 2 }}
            />
          </button>
        </label>

        {saveError ? (
          <p className="mt-3 text-[12px] font-500" style={{ color: '#fca5a5' }}>
            {saveError}
          </p>
        ) : null}

        <section className="mt-5">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-[12px] font-800 uppercase tracking-[0.16em]" style={{ color: '#D99962' }}>
              История
            </h2>
            {state.history.length > 0 ? (
              <button
                type="button"
                onClick={handleClearHistory}
                className="text-[11px] font-700"
                style={{ color: '#F2D8A7' }}
              >
                Очистить историю
              </button>
            ) : null}
          </div>
          {state.history.length === 0 ? (
            <p className="text-[13px] font-500 py-3" style={{ color: '#6B6360' }}>
              Пока нет вращений
            </p>
          ) : (
            <div className="space-y-2">
              {[...state.history].reverse().map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-xl px-3 py-2.5"
                  style={{ background: '#231A16', border: '1px solid rgba(255,255,255,0.06)' }}
                >
                  <p className="text-[14px] font-700 text-white">
                    #{entry.attempt} · {entry.wordText}
                  </p>
                  <p className="text-[11px] font-500 mt-0.5" style={{ color: '#8c8c88' }}>
                    {formatRubyWheelTime(entry.spunAt)} · {entry.excluded ? 'исключено' : 'осталось в колесе'}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>

        {excludedWords.length > 0 ? (
          <button
            type="button"
            onClick={handleRestoreAll}
            className="mt-4 w-full h-11 rounded-xl text-[13px] font-800 active:scale-[0.98]"
            style={{
              background: 'rgba(217,153,98,0.14)',
              border: '1px solid rgba(217,153,98,0.4)',
              color: '#F2D8A7',
            }}
          >
            Вернуть все слова в колесо
          </button>
        ) : null}
      </div>

      {wordsOpen ? (
        <div className="absolute inset-0 z-50 flex flex-col bg-[#110b09]">
          <CompactHeader title="Список слов" onBack={() => setWordsOpen(false)} />
          <div
            className="flex-1 scrollable px-4"
            style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 2rem)' }}
          >
            <section className="mb-4">
              <label className={LABEL_CLASS}>Добавить слова</label>
              <textarea
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                placeholder={'Одно слово на строку\nМожно вставить список'}
                rows={4}
                className={`${FIELD_CLASS} resize-none`}
              />
              <button
                type="button"
                onClick={handleAdd}
                className="mt-3 w-full h-11 rounded-xl text-[14px] font-800 text-[#0A0908] active:scale-[0.98]"
                style={{ background: 'linear-gradient(to right, #8C4C27, #D99962)' }}
              >
                Добавить
              </button>
              {notice ? (
                <p className="mt-2 text-[12px] font-500" style={{ color: '#A39B98' }}>
                  {notice}
                </p>
              ) : null}
            </section>

            <div className="flex gap-2 mb-3">
              {(
                [
                  ['active', `В колесе (${activeWords.length})`],
                  ['history', `Уже выпадали (${state.history.length})`],
                  ['excluded', `Исключены (${excludedWords.length})`],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className="flex-1 h-9 rounded-lg text-[10px] font-800 uppercase tracking-wide"
                  style={
                    tab === id
                      ? { background: 'linear-gradient(to right, #8C4C27, #D99962)', color: '#0A0908' }
                      : { background: '#231A16', color: '#D99962', border: '1px solid rgba(217,153,98,0.28)' }
                  }
                >
                  {label}
                </button>
              ))}
            </div>

            {tab === 'active' ? (
              activeWords.length === 0 ? (
                <p className="text-center text-[13px] py-6" style={{ color: '#6B6360' }}>
                  Активных слов нет
                </p>
              ) : (
                <div className="space-y-2">
                  {activeWords.map((word) => (
                    <div
                      key={word.id}
                      className="flex items-center gap-2 rounded-xl px-3 py-2.5"
                      style={{ background: '#231A16', border: '1px solid rgba(255,255,255,0.06)' }}
                    >
                      <p className="flex-1 min-w-0 text-[14px] font-700 text-white truncate">{word.text}</p>
                      <button
                        type="button"
                        onClick={() => commit(excludeRubyWheelWord(state, word.id))}
                        className="h-8 px-2.5 rounded-lg text-[11px] font-800"
                        style={{
                          background: 'rgba(217,153,98,0.14)',
                          border: '1px solid rgba(217,153,98,0.4)',
                          color: '#F2D8A7',
                        }}
                      >
                        Исключить
                      </button>
                    </div>
                  ))}
                </div>
              )
            ) : null}

            {tab === 'history' ? (
              state.history.length === 0 ? (
                <p className="text-center text-[13px] py-6" style={{ color: '#6B6360' }}>
                  Пока ничего не выпадало
                </p>
              ) : (
                <div className="space-y-2">
                  {[...state.history].reverse().map((entry) => (
                    <div
                      key={entry.id}
                      className="rounded-xl px-3 py-2.5"
                      style={{ background: '#231A16', border: '1px solid rgba(255,255,255,0.06)' }}
                    >
                      <p className="text-[14px] font-700 text-white">
                        #{entry.attempt} · {entry.wordText}
                      </p>
                      <p className="text-[11px] font-500 mt-0.5" style={{ color: '#8c8c88' }}>
                        {formatRubyWheelTime(entry.spunAt)} · {entry.excluded ? 'исключено' : 'осталось в колесе'}
                      </p>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={handleClearHistory}
                    className="w-full h-10 rounded-xl text-[12px] font-800"
                    style={{
                      background: 'rgba(217,153,98,0.14)',
                      border: '1px solid rgba(217,153,98,0.4)',
                      color: '#F2D8A7',
                    }}
                  >
                    Очистить историю
                  </button>
                </div>
              )
            ) : null}

            {tab === 'excluded' ? (
              excludedWords.length === 0 ? (
                <p className="text-center text-[13px] py-6" style={{ color: '#6B6360' }}>
                  Исключённых слов нет
                </p>
              ) : (
                <div className="space-y-2">
                  {excludedWords.map((word) => (
                    <div
                      key={word.id}
                      className="flex items-center gap-2 rounded-xl px-3 py-2.5"
                      style={{ background: '#231A16', border: '1px solid rgba(255,255,255,0.06)' }}
                    >
                      <p className="flex-1 min-w-0 text-[14px] font-700 text-white truncate">{word.text}</p>
                      <button
                        type="button"
                        onClick={() => commit(restoreRubyWheelWord(state, word.id))}
                        className="h-8 px-2.5 rounded-lg text-[11px] font-800"
                        style={{
                          background: 'rgba(217,153,98,0.14)',
                          border: '1px solid rgba(217,153,98,0.4)',
                          color: '#F2D8A7',
                        }}
                      >
                        Вернуть в колесо
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={handleRestoreAll}
                    className="w-full h-10 rounded-xl text-[12px] font-800 flex items-center justify-center gap-2"
                    style={{
                      background: 'rgba(217,153,98,0.14)',
                      border: '1px solid rgba(217,153,98,0.4)',
                      color: '#F2D8A7',
                    }}
                  >
                    <RotateCcw size={14} />
                    Вернуть все слова в колесо
                  </button>
                </div>
              )
            ) : null}

            <p className="mt-4 flex items-center gap-2 text-[11px] font-500" style={{ color: '#6B6360' }}>
              <List size={12} />
              Новые слова сразу появляются на колесе.
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
