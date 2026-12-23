import { useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import type { Tournament } from '../types/tournament';
import { TournamentCard } from '../components/TournamentCard';
import { useTournaments } from '../context/TournamentContext';
import { compareByStart, isFinished, isHidden } from '../lib/tournamentStatus';
import { FetchErrorCard } from '../components/FetchErrorCard';
import { Garland } from '../components/winter/WinterOrnaments';
import { useWinterTheme } from '../context/WinterThemeContext';

type Tab = 'upcoming' | 'finished';

const TAB_ORDER: Tab[] = ['upcoming', 'finished'];
const FINISHED_PAGE_SIZE = 12;

export function TournamentsPage() {
  const { tournaments, isLoading, loadError, fetchTournaments } = useTournaments();
  const navigate        = useNavigate();
  const winter = useWinterTheme().enabled;

  const [activeTab, setActiveTab] = useState<Tab>('upcoming');
  const [finishedVisible, setFinishedVisible] = useState(FINISHED_PAGE_SIZE);

  // Track slide direction when switching tabs
  const directionRef = useRef<number>(1);

  const handleTabChange = (tab: Tab) => {
    if (tab === activeTab) return;
    directionRef.current = TAB_ORDER.indexOf(tab) > TAB_ORDER.indexOf(activeTab) ? 1 : -1;
    setActiveTab(tab);
  };

  const handleCardClick = (t: Tournament) => {
    navigate(`/tournaments/${t.id}`);
  };

  // Status is derived from the start moment: soonest first, latest finished first.
  const filtered = tournaments
    .filter((t) => !isHidden(t))
    .filter((t) => (activeTab === 'upcoming' ? !isFinished(t) : isFinished(t)))
    .sort((a, b) => (activeTab === 'upcoming' ? compareByStart(a, b) : compareByStart(b, a)));
  const shown = activeTab === 'finished' ? filtered.slice(0, finishedVisible) : filtered;
  const remaining = activeTab === 'finished' ? Math.max(0, filtered.length - shown.length) : 0;

  return (
    <div className="relative flex flex-col h-full bg-obsidian">
      {winter ? <Garland /> : null}
      {/* Header + tabs */}
      <div className={`flex-shrink-0 px-5 pb-4 space-y-4 ${winter ? 'pt-[4.75rem]' : 'pt-6'}`}>
        <h1 className="text-center text-[17px] font-800 tracking-[0.25em] text-white uppercase">
          ТУРНИРЫ
        </h1>

        {/* Tab switcher */}
        <div
          className="relative flex rounded-xl p-1"
          style={{ background: '#1E1612' }}
        >
          {(TAB_ORDER).map((tab) => (
            <button
              key={tab}
              onClick={() => handleTabChange(tab)}
              className="relative flex-1 py-2.5 text-[13px] font-600 rounded-lg transition-colors duration-200"
              style={{ color: activeTab === tab ? '#0A0908' : '#6B6360' }}
            >
              {activeTab === tab && (
                <motion.span
                  layoutId="tab-active"
                  className="absolute inset-0 rounded-lg"
                  style={{ background: 'linear-gradient(to right, #8C4C27, #D99962)' }}
                  transition={{ type: 'spring', bounce: 0.2, duration: 0.38 }}
                />
              )}
              <span className="relative z-10">
                {tab === 'upcoming' ? 'Текущие' : 'Прошедшие'}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Animated tab content */}
      <div className="flex-1 overflow-hidden relative">
        <AnimatePresence mode="wait" initial={false} custom={directionRef.current}>
          <motion.div
            key={activeTab}
            custom={directionRef.current}
            variants={{
              enter:  (d: number) => ({ opacity: 0, x: d * 28 }),
              center: { opacity: 1, x: 0 },
              exit:   (d: number) => ({ opacity: 0, x: d * -28 }),
            }}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ duration: 0.22, ease: [0.4, 0, 0.2, 1] }}
            className="absolute inset-0 scrollable px-4 space-y-3"
            style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 5rem)' }}
          >
            {isLoading && filtered.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-48 gap-3">
                <p className="text-[13px] font-500" style={{ color: '#6B6360' }}>
                  Загрузка турниров…
                </p>
              </div>
            ) : loadError && filtered.length === 0 ? (
              <FetchErrorCard message={loadError} onRetry={() => void fetchTournaments()} />
            ) : shown.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-48 gap-3">
                <span className="text-4xl opacity-10 text-white">♠</span>
                <p className="text-[13px] font-500" style={{ color: '#6B6360' }}>
                  {activeTab === 'upcoming' ? 'Предстоящих турниров пока нет' : 'Прошедших турниров нет'}
                </p>
              </div>
            ) : (
              <>
                {shown.map((tournament) => (
                  <div
                    key={tournament.id}
                    style={
                      isFinished(tournament)
                        ? { opacity: 0.52, filter: 'grayscale(0.35)' }
                        : undefined
                    }
                  >
                    <TournamentCard tournament={tournament} onClick={handleCardClick} />
                  </div>
                ))}
                {remaining > 0 ? (
                  <button
                    type="button"
                    onClick={() => setFinishedVisible((count) => (
                      count <= FINISHED_PAGE_SIZE && remaining > FINISHED_PAGE_SIZE
                        ? count + FINISHED_PAGE_SIZE
                        : filtered.length
                    ))}
                    className="w-full mt-1 py-3 rounded-xl text-[13px] font-800 active:scale-[0.98]"
                    style={{ color: '#F2D8A7', border: '1px solid rgba(217,153,98,0.45)' }}
                  >
                    {finishedVisible <= FINISHED_PAGE_SIZE && remaining > FINISHED_PAGE_SIZE
                      ? 'Показать ещё 12'
                      : 'Показать все'}
                  </button>
                ) : null}
              </>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}
