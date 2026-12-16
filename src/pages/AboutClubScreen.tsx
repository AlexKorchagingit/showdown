import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, FileText, GraduationCap, Trophy } from 'lucide-react';
import { CLUB_LEGAL_DOCUMENTS, type ClubLegalDocument } from '../data/legalDocuments';
import { CLUB_PHOTOS, clubPhotoSrc } from '../data/clubPhotos';
import { LegalImageModal } from '../components/LegalImageModal';

type AboutTab = 'general' | 'legal' | 'staff';

const TABS: { id: AboutTab; label: string }[] = [
  { id: 'general', label: 'Общая информация' },
  { id: 'legal', label: 'Юр. инфо' },
  { id: 'staff', label: 'Наши сотрудники' },
];

const RULES = [
  {
    title: 'Спортивно-развлекательный формат',
    body: 'В Клубе строго запрещена любая игра на деньги. Мы не проводим турниры с денежными призами, не формируем призовые фонды и не используем рейк.',
  },
  {
    title: 'Участие и аренда',
    body: 'Входной взнос составляет от 1000 до 1500 ₽ в зависимости от типа турнира. Это плата за организацию и аренду игрового оборудования. Игра считается завершенной при израсходовании фишек или победе в турнире.',
  },
  {
    title: 'Взаимное уважение',
    body: 'Мы за дружелюбную атмосферу. Помните: свобода одного заканчивается там, где начинается свобода другого. При нарушении комфорта участников Администрация вправе прекратить участие игрока.',
  },
];

function PhotoCarousel() {
  return (
    <div className="-mx-5 mb-6">
      <div className="flex overflow-x-auto snap-x snap-mandatory gap-4 px-5 pb-4 hide-scrollbar">
        {CLUB_PHOTOS.map((photo, index) => (
          <figure
            key={photo.file}
            className="w-[72vw] max-w-[280px] shrink-0 snap-center aspect-[3/4] rounded-2xl border border-white/10 overflow-hidden relative bg-[#231A16]"
          >
            <img
              src={clubPhotoSrc(photo.file)}
              alt={photo.label}
              className="absolute inset-0 h-full w-full object-cover"
              draggable={false}
            />
            <div
              className="absolute inset-x-0 bottom-0 px-3 pt-10 pb-3"
              style={{ background: 'linear-gradient(to top, rgba(10,9,8,0.88), transparent)' }}
            >
              <figcaption className="text-[12px] font-700 tracking-wide uppercase text-[#F2D8A7]">
                {photo.label}
              </figcaption>
            </div>
            <div className="absolute top-3 right-3 text-[11px] font-700 text-white/80 tabular-nums">
              {String(index + 1).padStart(2, '0')} / {String(CLUB_PHOTOS.length).padStart(2, '0')}
            </div>
          </figure>
        ))}
      </div>
    </div>
  );
}

function RulesSection() {
  return (
    <section className="mb-8">
      <h2 className="text-[13px] font-800 tracking-[0.22em] uppercase text-[#D99962] mb-4">
        Наши правила
      </h2>
      {RULES.map((rule, index) => (
        <div
          key={rule.title}
          className="bg-[#231A16] rounded-xl p-4 mb-4 relative overflow-hidden border border-white/[0.06]"
        >
          <span className="text-[#D99962]/10 text-6xl font-black absolute -right-2 -bottom-4 select-none pointer-events-none leading-none">
            {index + 1}
          </span>
          <p className="relative text-[14px] font-700 text-white mb-2 leading-snug">{rule.title}</p>
          <p className="relative text-[13px] font-500 text-[#A39B98] leading-relaxed">{rule.body}</p>
        </div>
      ))}
    </section>
  );
}

function AccentCard({
  icon,
  title,
  body,
}: {
  icon: ReactNode;
  title: string;
  body: string;
}) {
  return (
    <div
      className="rounded-xl p-4 mb-4 relative overflow-hidden border border-[#D99962]/50"
      style={{
        background: 'linear-gradient(135deg, rgba(70,49,41,0.55) 0%, rgba(35,26,22,0.95) 55%, rgba(17,11,9,0.98) 100%)',
      }}
    >
      <div className="flex items-center gap-2.5 mb-3">
        <div
          className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
          style={{ background: 'rgba(217,153,98,0.14)', border: '1px solid rgba(217,153,98,0.35)' }}
        >
          {icon}
        </div>
        <h3 className="text-[14px] font-800 text-white tracking-wide">{title}</h3>
      </div>
      <p className="text-[13px] font-500 text-[#C9C2BC] leading-relaxed">{body}</p>
    </div>
  );
}

function GeneralTab() {
  return (
    <div>
      <PhotoCarousel />
      <RulesSection />

      <section className="mb-2">
        <h2 className="text-[13px] font-800 tracking-[0.22em] uppercase text-[#D99962] mb-4">
          Возможности клуба
        </h2>
        <AccentCard
          icon={<GraduationCap size={18} strokeWidth={2.1} className="text-[#D99962]" />}
          title="Бесплатное обучение"
          body="Обучение включает в себя основы Техасского Холдема, стратегии игры, позиционирование и диапазоны. Проводится в отдельный день согласно расписанию. Само обучение бесплатно, оплачивается только участие в последующем турнире (для подготовленных игроков)."
        />
        <AccentCard
          icon={<Trophy size={18} strokeWidth={2.1} className="text-[#D99962]" />}
          title="Финал месяца"
          body="Участвуют только игроки из Топ-27 рейтинга месяца. Формат: Freezeout (без re-entry). Глубокий стартовый стек: 50 000 фишек (500 ББ)."
        />
      </section>
    </div>
  );
}

function LegalTab() {
  const [active, setActive] = useState<ClubLegalDocument | null>(null);

  return (
    <div>
      <h2 className="text-[13px] font-800 tracking-[0.22em] uppercase text-[#D99962] mb-3">
        Документы
      </h2>

      <div className="space-y-2">
        {CLUB_LEGAL_DOCUMENTS.map((document) => (
          <button
            key={document.id}
            type="button"
            onClick={() => setActive(document)}
            className="w-full flex justify-between items-center p-4 bg-[#231A16] rounded-lg active:opacity-90 transition-opacity text-left"
          >
            <span className="flex items-center gap-3 min-w-0">
              <FileText size={18} strokeWidth={2.1} className="text-[#D99962] shrink-0" />
              <span className="min-w-0">
                <span className="block text-[13px] font-600 text-white leading-snug">{document.title}</span>
                {document.updatedAt ? (
                  <span className="block mt-1 text-[11px] font-600 text-[#D99962]">
                    Обновлено: {document.updatedAt}
                  </span>
                ) : null}
              </span>
            </span>
          </button>
        ))}
      </div>

      {active ? <LegalImageModal document={active} onClose={() => setActive(null)} /> : null}
    </div>
  );
}

export function AboutClubScreen() {
  const navigate = useNavigate();
  const [tab, setTab] = useState<AboutTab>('general');

  return (
    <div className="absolute inset-0 z-40 flex flex-col bg-[#110b09]">
      <div className="flex-shrink-0 px-5 pt-6 pb-4 space-y-4">
        <div className="relative flex items-center justify-center min-h-10">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="absolute left-0 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full flex items-center justify-center"
            style={{
              background: 'rgba(28,20,16,0.78)',
              backdropFilter: 'blur(12px)',
              WebkitBackdropFilter: 'blur(12px)',
              border: '1px solid rgba(217,153,98,0.28)',
            }}
            aria-label="Назад"
          >
            <ArrowLeft size={20} strokeWidth={2.2} style={{ color: '#D99962' }} />
          </button>
          <h1 className="text-center text-[17px] font-800 tracking-[0.25em] text-white uppercase">
            О клубе
          </h1>
        </div>

        <div
          className="grid grid-cols-3 gap-1 p-1 rounded-2xl"
          style={{ background: '#1A1210', border: '1px solid rgba(255,255,255,0.06)' }}
          role="tablist"
          aria-label="Разделы о клубе"
        >
          {TABS.map(({ id, label }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                id={`about-tab-${id}`}
                aria-selected={active}
                aria-controls={`about-panel-${id}`}
                onClick={() => setTab(id)}
                className={`flex min-h-11 items-center justify-center rounded-xl px-1 py-2 text-center text-[10px] font-800 uppercase leading-tight tracking-[0.04em] transition-all ${
                  active ? 'text-[#0A0908]' : 'text-[#8c8c88]'
                }`}
                style={
                  active
                    ? {
                        background: 'linear-gradient(to right, #8C4C27, #D99962)',
                        boxShadow: '0 0 18px rgba(217,153,98,0.28)',
                      }
                    : undefined
                }
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <div
        className="flex-1 scrollable px-5"
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 2rem)' }}
      >
        <AnimatePresence mode="wait">
          <motion.div
            key={tab}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.22 }}
          >
            <div
              role="tabpanel"
              id={`about-panel-${tab}`}
              aria-labelledby={`about-tab-${tab}`}
            >
              {tab === 'general' ? <GeneralTab /> : tab === 'legal' ? <LegalTab /> : null}
            </div>
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}
