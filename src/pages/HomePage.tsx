import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Cake, ChevronRight, MapPin, Calendar, Clock, Phone, Info, MessageCircle,
  ExternalLink, Mail, X, Send,
} from 'lucide-react';
import { useFullTournamentRosters, useTournaments } from '../context/TournamentContext';
import { compareByStart, isFinished, isHidden } from '../lib/tournamentStatus';
import { FetchErrorCard } from '../components/FetchErrorCard';
import { CLUB_ADDRESS_CITY, CLUB_ADDRESS_STREET } from '../lib/clubAddress';
import { TOURNAMENT_ART_FADE } from '../lib/tournamentArt';
import { TournamentArtImage } from '../components/TournamentArtImage';
import { BrandLogo } from '../components/BrandLogo';
import { Garland } from '../components/winter/WinterOrnaments';
import { useWinterTheme } from '../context/WinterThemeContext';
import { PlayerAvatar } from '../components/PlayerAvatar';
import { useProfile } from '../context/ProfileContext';
import { useUser } from '../context/UserContext';
import { attendedRatingPlayers, clubRatingPlayers } from '../lib/clubRating';
import type { RatingPlayer } from '../types/player';
import type { Tournament } from '../types/tournament';

const CLUB_TELEGRAM_URL = 'https://t.me/showdown_bryansk';
const SUPPORT_TELEGRAM_URL = 'https://t.me/alevvvtina';
const INSTAGRAM_URL = 'https://www.instagram.com/showdown_br?igsh=MW1peWJjbGZma3NmaA==';

function InstagramIcon({ size = 15, className = '' }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

function ModalShell({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="modal-root"
          className="absolute inset-0 z-[60] flex items-center justify-center bg-black/80 px-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
        >
          <motion.div
            key="modal-card"
            className="w-full max-w-[400px] rounded-2xl p-5 bg-[#231A16] border border-[#D99962]/30"
            style={{ boxShadow: '0 20px 60px rgba(0,0,0,0.55)' }}
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ type: 'spring', damping: 26, stiffness: 320 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-[16px] font-800 text-white tracking-wide">{title}</h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="Закрыть"
                className="w-9 h-9 rounded-full flex items-center justify-center active:opacity-70"
                style={{ background: 'rgba(17,11,9,0.7)', border: '1px solid rgba(217,153,98,0.3)' }}
              >
                <X size={18} className="text-[#D99962]" />
              </button>
            </div>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function SocialLinkRow({
  href,
  icon,
  label,
  subtitle,
}: {
  href: string;
  icon: ReactNode;
  label: string;
  subtitle?: string;
}) {
  const isLink = href && href !== '#';
  const className =
    'w-full flex items-center gap-3 rounded-xl px-4 py-3.5 text-left active:scale-[0.99] transition-transform';
  const style = {
    background: 'linear-gradient(to right, #1A1210, #2A211D)',
    border: '1px solid rgba(217,153,98,0.22)',
  } as const;

  const content = (
    <>
      <div
        className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
        style={{ background: 'rgba(217,153,98,0.12)', border: '1px solid rgba(217,153,98,0.3)' }}
      >
        {icon}
      </div>
      <div className="min-w-0">
        <p className="text-[14px] font-700 text-white truncate">{label}</p>
        {subtitle && (
          <p className="text-[12px] font-500 truncate" style={{ color: '#D99962' }}>
            {subtitle}
          </p>
        )}
      </div>
    </>
  );

  if (isLink) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={className} style={style}>
        {content}
      </a>
    );
  }

  return (
    <div className={className} style={{ ...style, opacity: 0.72 }}>
      {content}
    </div>
  );
}

// ─── Header ───────────────────────────────────────────────────────────────────
function Header({
  onOpenSocials,
  onOpenBirthdays,
  winter = false,
}: {
  onOpenSocials: () => void;
  /** Present only for admins. */
  onOpenBirthdays?: () => void;
  winter?: boolean;
}) {
  return (
    <header
      className={`flex-shrink-0 flex items-center justify-between px-5 py-2 ${winter ? 'pt-16' : ''}`}
      style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}
    >
      <div className="flex items-center gap-3 min-w-0">
        <BrandLogo
          className="h-16 w-auto object-contain"
          style={{ filter: 'drop-shadow(0 0 8px rgba(217,153,98,0.5))' }}
        />
        <span className="inline-block font-900 text-[17px] uppercase tracking-[0.18em] bg-gradient-to-r from-[#8C4C27] via-[#F2D8A7] to-[#D99962] bg-[length:200%_auto] animate-gradient bg-clip-text text-transparent">
          Showdown
        </span>
        {onOpenBirthdays ? (
          <button
            type="button"
            onClick={onOpenBirthdays}
            aria-label="Дни рождения"
            title="Дни рождения"
            className="shrink-0 w-9 h-9 rounded-full flex items-center justify-center active:scale-95 transition-transform"
            style={{
              background: 'linear-gradient(to right, #8C4C27, #D99962)',
              boxShadow: '0 0 12px rgba(217,153,98,0.3)',
            }}
          >
            <Cake size={17} strokeWidth={2.4} style={{ color: '#0A0908' }} />
          </button>
        ) : null}
      </div>

      <button
        type="button"
        onClick={onOpenSocials}
        aria-label="Мы в соцсетях"
        className="relative flex items-center -space-x-8 pr-1 active:scale-95 transition-transform"
      >
        <span className="w-9 h-9 rounded-full flex items-center justify-center bg-[#229ED9] border-[3px] border-[#229ED9] z-[1]">
          <Send size={15} strokeWidth={2.2} className="text-white" />
        </span>
        <span className="w-9 h-9 rounded-full flex items-center justify-center bg-gradient-to-br from-[#833ab4] to-[#e1306c] border-[3px] border-[#c13584] z-[2]">
          <InstagramIcon size={15} className="text-white" />
        </span>
        <span className="relative z-10 w-9 h-9 rounded-full flex items-center justify-center overflow-hidden bg-[#0A0908] shadow-[0_0_12px_rgba(59,130,246,0.4)] border border-blue-500/30 text-[10px] font-bold text-blue-200">
          <span className="absolute inset-0 rounded-full bg-blue-500/25 pointer-events-none" />
          <span className="relative">VK</span>
        </span>
      </button>
    </header>
  );
}

// ─── Hero card — layered design with background image ────────────────────────
function HeroCard({ tournament, onPress }: { tournament: Tournament; onPress: () => void }) {
  const dateObj = new Date(tournament.startDate);
  const weekday = dateObj.toLocaleDateString('ru-RU', { weekday: 'long' });
  const dayMonth = dateObj.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
  const dateStr = `${weekday.charAt(0).toUpperCase() + weekday.slice(1)}, ${dayMonth}`;

  return (
    <article
      role="link"
      tabIndex={0}
      onClick={onPress}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
        event.preventDefault();
        onPress();
      }}
      aria-label={`Открыть турнир ${tournament.title}`}
      className="relative w-full text-left rounded-2xl overflow-hidden active:scale-[0.984] transition-transform duration-150"
      style={{
        background: '#1d0b07',
        border: '1px solid rgba(255,255,255,0.07)',
        boxShadow: '0 4px 28px rgba(0,0,0,0.55)',
        minHeight: 168,
      }}
    >
      {/* Fully transparent art wrapper — no bg / border / ring / shadow */}
      <div className="absolute inset-0 z-0 overflow-hidden bg-transparent border-0 shadow-none ring-0 outline-none">
        <TournamentArtImage src={tournament.imageUrl} tournamentId={tournament.id} />
        <div
          className="absolute inset-0 pointer-events-none border-0 shadow-none ring-0"
          style={TOURNAMENT_ART_FADE}
        />
      </div>

      {/* Text content — over gradient */}
      <div className="relative z-20 flex flex-col gap-3 px-5 py-5" style={{ width: '68%' }}>
        <div>
          <p
            className="text-[10px] font-bold tracking-widest uppercase mb-1.5"
            style={{ color: '#D99962' }}
          >
            Ближайший турнир
          </p>
          <h2 className="text-2xl font-black text-white uppercase leading-tight" style={{ letterSpacing: '0.04em' }}>
            {tournament.title}
          </h2>
        </div>

        <div className="space-y-1.5">
          <div className="flex flex-col gap-1 text-[12px]" style={{ color: 'rgba(255,255,255,0.8)' }}>
            <div className="flex items-center gap-2">
              <Calendar size={12} style={{ color: '#c8a38e' }} />
              {dateStr}
            </div>
            <div className="flex items-center gap-2">
              <Clock size={12} style={{ color: '#c8a38e' }} />
              {tournament.startTime}
            </div>
          </div>
          <div className="flex items-start gap-2 text-[11px]" style={{ color: 'rgba(255,255,255,0.8)' }}>
            <MapPin size={11} className="shrink-0 mt-0.5" style={{ color: '#c8a38e' }} />
            <span className="whitespace-normal break-words text-wrap">
              {CLUB_ADDRESS_CITY}
              <br />
              {CLUB_ADDRESS_STREET}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onPress(); }}
          className="self-start py-2 px-4 rounded-xl text-[13px] font-bold active:scale-95 transition-transform"
          style={{
            background: 'linear-gradient(to right, #8C4C27, #D99962)',
            boxShadow: '0 0 16px rgba(217,153,98,0.28)',
            color: '#0A0908',
          }}
        >
          Записаться
        </button>
      </div>
    </article>
  );
}

// ─── Podium ───────────────────────────────────────────────────────────────────
const TOP3_GLOW: Record<number, string> = {
  1: '#D99962',
  2: '#9ca3af',
  3: '#b87333',
};

type PodiumEntry = RatingPlayer & { rank: number; glowColor: string };

function PodiumPlayer({ player }: { player: PodiumEntry }) {
  const isFirst = player.rank === 1;
  const blockH = { 1: 76, 2: 52, 3: 38 }[player.rank as 1 | 2 | 3];
  const blockClass = {
    1: 'bg-gradient-to-b from-[#D99962] to-[#F2D8A7]',
    2: 'bg-gradient-to-t from-[#4a5568] to-[#9ca3af] border-t border-white/40',
    3: 'bg-gradient-to-t from-[#7b3f00] to-[#b87333] border-t border-[#fbd38d]/30',
  }[player.rank as 1 | 2 | 3];
  const avatarGlow = {
    1: 'shadow-[0_0_15px_rgba(217,153,98,0.7)]',
    2: 'shadow-[0_0_15px_rgba(156,163,175,0.6)]',
    3: 'shadow-[0_0_15px_rgba(184,115,51,0.6)]',
  }[player.rank as 1 | 2 | 3];

  return (
    <div className="flex flex-col items-center gap-2" style={{ minWidth: 88 }}>
      <div className={`relative rounded-full ${avatarGlow}`}>
        <PlayerAvatar
          playerId={player.id}
          nickname={player.nickname}
          size="md"
          glowColor={player.glowColor}
          className="w-10 h-10"
        />
      </div>
      <p
        className={`text-[11px] font-500 text-center truncate w-full ${
          isFirst ? 'text-[#F2D8A7]' : 'text-white/80'
        }`}
      >
        {player.nickname.split(' ')[0]}
      </p>
      <p
        className={`text-[12px] font-700 ${isFirst ? 'text-[#D99962]' : 'text-white'}`}
      >
        {player.points.toLocaleString('ru-RU')}
      </p>
      <div
        className={`w-full rounded-t-lg flex items-center justify-center font-900 text-[15px] text-[#0A0908] ${blockClass}`}
        style={{ height: blockH }}
      >
        {player.rank}
      </div>
    </div>
  );
}

function podiumLayout(players: RatingPlayer[]): PodiumEntry[] {
  const top = players.slice(0, 3).map((player, index) => ({
    ...player,
    rank: index + 1,
    glowColor: TOP3_GLOW[index + 1] ?? '#D99962',
  }));
  return [top[1], top[0], top[2]].filter((row): row is PodiumEntry => Boolean(row));
}

function RatingSection({ onNavigate }: { onNavigate: () => void }) {
  const { nickname, equippedAvatar } = useProfile();
  const { userId, clubUsers } = useUser();
  const { tournaments } = useTournaments();
  useFullTournamentRosters();
  const players = attendedRatingPlayers(clubRatingPlayers(clubUsers, tournaments, new Date().getMonth()));
  const podium = podiumLayout(players);
  const meIndex = players.findIndex((player) => player.id === userId);
  const me = meIndex >= 0 ? players[meIndex] : null;
  const meRank = meIndex >= 0 ? meIndex + 1 : null;

  return (
    <div className="space-y-4">
      <button onClick={onNavigate}
              className="flex items-center justify-start gap-2.5 active:opacity-70 transition-opacity">
        <span className="text-xl font-800 uppercase tracking-[0.15em] text-white">Рейтинг</span>
        <ChevronRight size={19} style={{ color: '#D99962' }} strokeWidth={2.5} />
      </button>

      {podium.length > 0 ? (
        <div className="flex items-end justify-center gap-3 px-2">
          {podium.map((p) => <PodiumPlayer key={p.id} player={p} />)}
        </div>
      ) : null}

      {/* Current user — warm gradient + gold border */}
      <div
        className="flex items-center gap-3 rounded-2xl px-4 py-3"
        style={{
          background:
            'linear-gradient(to right, #231A16, rgba(217,153,98,0.4) 40%, rgba(217,153,98,0.8) 100%)',
          border: '1px solid #D99962',
        }}
      >
        <span className="text-[14px] font-800 w-10 shrink-0" style={{ color: '#D99962' }}>
          {meRank != null ? `#${meRank}` : '—'}
        </span>
        <PlayerAvatar src={equippedAvatar} playerId="me" nickname={nickname} size="md" className="w-10 h-10" />
        <div className="flex-1 min-w-0">
          <p className="text-[13px] font-700 truncate text-white">
            {nickname.trim() || me?.nickname || 'Вы'}
          </p>
        </div>
        <p className="text-[13px] font-bold tracking-wide shrink-0 text-black">
          {(me?.points ?? 0).toLocaleString('ru-RU')}
        </p>
      </div>
    </div>
  );
}

// ─── Info grid ────────────────────────────────────────────────────────────────
const CLUB_ADDRESS_SHORT = 'Проспект Ленина, 2';
const CLUB_MAP_URL =
  'https://yandex.ru/maps/191/bryansk/?ll=34.355364%2C53.235208&mode=poi&poi%5Bpoint%5D=34.355289%2C53.235202&poi%5Buri%5D=ymapsbm1%3A%2F%2Forg%3Foid%3D105044684204&source=serp_navig&z=19';

const TILE_CLASS = 'text-left rounded-2xl p-4 active:brightness-110 transition-all';
const TILE_STYLE = {
  background: 'linear-gradient(to right, #231A16, #463129)',
  border: '1px solid rgba(255,255,255,0.06)',
} as const;

function TileIcon({ icon: Icon }: { icon: typeof MapPin }) {
  return (
    <div
      className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
      style={{ background: 'rgba(140,76,39,0.2)' }}
    >
      <Icon size={17} style={{ color: '#D99962' }} />
    </div>
  );
}

function InfoGrid({
  onAboutClub,
  onQa,
  onSupport,
}: {
  onAboutClub: () => void;
  onQa: () => void;
  onSupport: () => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <button type="button" onClick={onSupport} className={TILE_CLASS} style={TILE_STYLE}>
        <div className="flex items-center gap-3">
          <TileIcon icon={Phone} />
          <p className="text-xs font-700 text-white leading-tight">Поддержка</p>
        </div>
      </button>

      <button type="button" onClick={onAboutClub} className={TILE_CLASS} style={TILE_STYLE}>
        <div className="flex items-center gap-3">
          <TileIcon icon={Info} />
          <p className="text-sm font-700 text-white leading-tight">О клубе</p>
        </div>
      </button>

      <a
        href={CLUB_MAP_URL}
        target="_blank"
        rel="noopener noreferrer"
        className={TILE_CLASS}
        style={TILE_STYLE}
      >
        <div className="flex flex-col gap-1.5">
          <div className="flex items-start gap-3">
            <TileIcon icon={MapPin} />
            <div className="flex flex-col gap-0.5 pt-0.5 min-w-0">
              <p className="text-sm font-700 text-white leading-tight">Адрес</p>
              <p className="text-[11px] font-500 leading-snug" style={{ color: '#8c8c88' }}>
                {CLUB_ADDRESS_SHORT}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1" style={{ color: '#D99962' }}>
            <ExternalLink size={10} />
            <span className="text-[11px] font-600">Открыть в картах</span>
          </div>
        </div>
      </a>

      <button type="button" onClick={onQa} className={TILE_CLASS} style={TILE_STYLE}>
        <div className="flex items-center gap-3">
          <TileIcon icon={MessageCircle} />
          <p className="text-sm font-700 text-white leading-tight">Q&A</p>
        </div>
      </button>
    </div>
  );
}

// ─── Main ─────────────────────────────────────────────────────────────────────
export function HomePage() {
  const navigate = useNavigate();
  const { isAdmin } = useUser();
  const { tournaments, isLoading, loadError, fetchTournaments } = useTournaments();
  const [isSupportOpen, setIsSupportOpen] = useState(false);
  const [isSocialsOpen, setIsSocialsOpen] = useState(false);
  const winter = useWinterTheme().enabled;

  const board = tournaments.filter((t) => !isHidden(t));
  const nextTournament =
    board.filter((t) => !isFinished(t)).sort(compareByStart)[0] ?? board[0];

  return (
    <div className="relative flex flex-col h-full bg-obsidian">
      {winter ? <Garland /> : null}
      <Header
        onOpenSocials={() => setIsSocialsOpen(true)}
        onOpenBirthdays={isAdmin ? () => navigate('/admin/birthdays') : undefined}
        winter={winter}
      />
      <div
        className="flex-1 scrollable"
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 5rem)' }}
      >
        <div className="px-5 pt-5 space-y-6">
          {loadError && !nextTournament && !isLoading ? (
            <FetchErrorCard message={loadError} onRetry={() => void fetchTournaments()} />
          ) : nextTournament ? (
            <HeroCard
              tournament={nextTournament}
              onPress={() =>
                navigate(`/tournaments/${nextTournament.id}`, { state: { from: '/' } })
              }
            />
          ) : null}

          <RatingSection onNavigate={() => navigate('/rating')} />
          <InfoGrid
            onAboutClub={() => navigate('/about')}
            onQa={() => navigate('/qa')}
            onSupport={() => setIsSupportOpen(true)}
          />
        </div>
      </div>

      <ModalShell
        open={isSupportOpen}
        onClose={() => setIsSupportOpen(false)}
        title="Поддержка"
      >
        <p className="text-xs text-[#8c8c88] mb-4 text-center">
          Делитесь своими пожеланиями/вопросами здесь:
        </p>
        <div className="space-y-2.5">
          <SocialLinkRow
            href="mailto:showdown_br@mail.ru"
            icon={<Mail size={18} className="text-[#D99962]" />}
            label="Почта"
            subtitle="showdown_br@mail.ru"
          />
          <SocialLinkRow
            href={SUPPORT_TELEGRAM_URL}
            icon={<Send size={18} className="text-[#D99962]" />}
            label="Telegram"
            subtitle="@alevvvtina"
          />
          <SocialLinkRow
            href="https://vk.ru/idbananablue"
            icon={<span className="text-[11px] font-800 text-[#D99962]">VK</span>}
            label="VK (Админ)"
            subtitle="vk.ru/idbananablue"
          />
          <SocialLinkRow
            href="https://vk.ru/tri3flee"
            icon={<span className="text-[11px] font-800 text-[#D99962]">VK</span>}
            label="VK (Админ 2)"
            subtitle="vk.ru/tri3flee"
          />
        </div>
      </ModalShell>

      <ModalShell
        open={isSocialsOpen}
        onClose={() => setIsSocialsOpen(false)}
        title="Мы в..."
      >
        <div className="space-y-2.5">
          <SocialLinkRow
            href="https://vk.ru/showdown_br"
            icon={<span className="text-[11px] font-800 text-[#D99962]">VK</span>}
            label="ВКонтакте"
            subtitle="vk.ru/showdown_br"
          />
          <SocialLinkRow
            href={INSTAGRAM_URL}
            icon={<InstagramIcon size={18} className="text-[#D99962]" />}
            label="Instagram"
            subtitle="@showdown_br"
          />
          <SocialLinkRow
            href={CLUB_TELEGRAM_URL}
            icon={<Send size={18} className="text-[#D99962]" />}
            label="Telegram"
            subtitle="@showdownbryansk"
          />
        </div>
      </ModalShell>
    </div>
  );
}
