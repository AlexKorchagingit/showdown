import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, LogOut, ShieldCheck, Snowflake } from 'lucide-react';
import { useProfile } from '../context/ProfileContext';
import { useUser } from '../context/UserContext';
import { useWinterTheme } from '../context/WinterThemeContext';
import { SLOGAN_PLACEHOLDER } from '../lib/userStorage';
import { endLocalSession } from '../lib/session';

interface Props {
  userEmail: string;
}

async function handleLogout(verifiedEmail: string) {
  await endLocalSession(verifiedEmail);
  window.location.reload();
}

export function SettingsPage({ userEmail }: Props) {
  const navigate = useNavigate();
  const { isAdmin, isSuperAdmin } = useUser();
  const { enabled: winterOn, saving: winterSaving, setWinterTheme } = useWinterTheme();
  const { nickname, birthDate, slogan, updateProfile } = useProfile();

  const [draftNickname, setDraftNickname] = useState(nickname);
  const [draftBirthDate, setDraftBirthDate] = useState(birthDate);
  const [draftSlogan, setDraftSlogan] = useState(slogan);
  const [saving, setSaving] = useState(false);
  const [winterConfirm, setWinterConfirm] = useState(false);

  useEffect(() => {
    setDraftNickname(nickname);
    setDraftBirthDate(birthDate);
    setDraftSlogan(slogan);
  }, [nickname, birthDate, slogan]);

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    const saved = await updateProfile({
      nickname: draftNickname.trim() || nickname,
      birthDate: draftBirthDate,
      slogan: draftSlogan.trim(),
    });
    setSaving(false);
    if (saved) navigate('/profile');
  };

  return (
    <div className="absolute inset-0 z-40 flex flex-col bg-[#110b09]">
      <button
        type="button"
        onClick={() => navigate('/profile')}
        className="absolute top-4 left-4 z-50 w-12 h-12 rounded-full flex items-center justify-center"
        style={{
          background: 'rgba(28,20,16,0.78)',
          backdropFilter: 'blur(12px)',
          WebkitBackdropFilter: 'blur(12px)',
          border: '1px solid rgba(217,153,98,0.28)',
        }}
      >
        <ArrowLeft size={22} strokeWidth={2.2} style={{ color: '#D99962' }} />
      </button>

      {isSuperAdmin && (
        <button
          type="button"
          onClick={() => navigate('/admin/users')}
          className="absolute top-4 right-4 z-50 w-12 h-12 rounded-full flex items-center justify-center"
          style={{
            background: 'rgba(28,20,16,0.78)',
            backdropFilter: 'blur(12px)',
            WebkitBackdropFilter: 'blur(12px)',
            border: '1px solid rgba(217,153,98,0.28)',
          }}
          aria-label="Управление администраторами"
        >
          <ShieldCheck size={22} strokeWidth={2.2} style={{ color: '#D99962' }} />
        </button>
      )}

      <div
        className="flex-1 scrollable px-5 pt-20"
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 2rem)' }}
      >
        <h1 className="text-center text-[17px] font-800 tracking-[0.25em] text-white uppercase mb-8">
          Настройки
        </h1>

        <div className="space-y-5">
          <section>
            <label className="block text-[11px] font-700 uppercase tracking-[0.18em] mb-2 text-[#D99962]">
              Никнейм
            </label>
            <input
              type="text"
              value={draftNickname}
              onChange={(e) => setDraftNickname(e.target.value)}
              maxLength={17}
              className="w-full bg-[#231A16] text-white border border-[#D99962]/30 rounded-xl px-4 py-3 outline-none focus:border-[#D99962]/60 transition-colors"
              placeholder="Ваш никнейм"
            />
            <p className="text-[11px] mt-1 text-[#6B6360]">(макс. 17 символов)</p>
          </section>

          <section>
            <label className="block text-[11px] font-700 uppercase tracking-[0.18em] mb-2 text-[#D99962]">
              Дата рождения
            </label>
            <input
              type="date"
              value={draftBirthDate}
              onChange={(e) => setDraftBirthDate(e.target.value)}
              className="w-full bg-[#231A16] text-white border border-[#D99962]/30 rounded-xl px-4 py-3 outline-none focus:border-[#D99962]/60 transition-colors [color-scheme:dark]"
            />
            <p className="text-[11px] mt-1.5 italic" style={{ color: '#8c8c88' }}>
              вдруг вы придете к нам в день рождения 😊
            </p>
          </section>

          <section>
            <label className="block text-[11px] font-700 uppercase tracking-[0.18em] mb-2 text-[#D99962]">
              Слоган
            </label>
            <textarea
              value={draftSlogan}
              onChange={(e) => setDraftSlogan(e.target.value)}
              maxLength={60}
              rows={2}
              className="w-full bg-[#231A16] text-white border border-[#D99962]/30 rounded-xl px-4 py-3 outline-none focus:border-[#D99962]/60 transition-colors whitespace-pre-wrap break-words resize-none"
              placeholder={SLOGAN_PLACEHOLDER}
            />
            <p className="text-right text-[11px] mt-1 text-[#6B6360]">{draftSlogan.length}/60</p>
          </section>

          <section>
            <label className="block text-[11px] font-700 uppercase tracking-[0.18em] mb-2 text-[#D99962]">
              Email
            </label>
            <div
              className="w-full rounded-xl px-4 py-3 text-[14px] font-500 break-all"
              style={{ background: '#2A211D', color: '#A39B98', border: '1px solid rgba(255,255,255,0.06)' }}
            >
              {userEmail || '—'}
            </div>
          </section>

          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            className="w-full bg-gradient-to-r from-[#8C4C27] to-[#D99962] text-white font-bold py-3 rounded-xl active:scale-[0.98] transition-transform disabled:opacity-50"
          >
            {saving ? 'Сохранение…' : 'Сохранить изменения'}
          </button>
        </div>

        <div className="mt-10">
          <button
            type="button"
            onClick={() => void handleLogout(userEmail)}
            className="w-full h-14 rounded-2xl flex items-center justify-center gap-2.5 text-[15px] font-700 text-white/90 active:scale-[0.98] transition-transform bg-gradient-to-r from-red-900/80 to-red-800/80 border border-red-700/50"
            style={{ boxShadow: '0 4px 20px rgba(127,29,29,0.25)' }}
          >
            <LogOut size={18} />
            Выйти из аккаунта
          </button>
        </div>

        {isAdmin ? (
          <div className="mt-4">
            <button
              type="button"
              onClick={() => setWinterConfirm(true)}
              className="w-full h-14 rounded-2xl flex items-center justify-center gap-2.5 text-[15px] font-700 text-[#0A0908] active:scale-[0.98] transition-transform"
              style={{
                background: 'linear-gradient(to right, #e8f4ff, #F2D8A7)',
                border: '1px solid rgba(226,240,255,0.8)',
              }}
            >
              <Snowflake size={18} />
              {winterOn ? 'Выключить зимнюю тему' : 'Включить зимнюю тему'}
            </button>
          </div>
        ) : null}
      </div>

      {winterConfirm ? createPortal(
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 px-5"
          onClick={() => {
            if (!winterSaving) setWinterConfirm(false);
          }}
        >
          <div
            className="w-full max-w-[360px] rounded-2xl p-5 bg-[#231A16] border border-[#D99962]/30"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 className="text-[16px] font-800 text-white">Зимняя тема</h2>
            <p className="mt-3 text-[14px] leading-relaxed text-white/80">
              {winterOn
                ? 'Выключить зимнюю тему для всех игроков?'
                : 'Включить зимнюю тему для всех игроков?'}
            </p>
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                disabled={winterSaving}
                onClick={() => setWinterConfirm(false)}
                className="flex-1 py-3 rounded-xl text-[14px] font-700 text-white bg-[#463129] disabled:opacity-50"
              >
                Отмена
              </button>
              <button
                type="button"
                disabled={winterSaving}
                onClick={() => {
                  void setWinterTheme(!winterOn).then((ok) => {
                    if (ok) setWinterConfirm(false);
                  });
                }}
                className="flex-1 py-3 rounded-xl text-[14px] font-800 text-[#0A0908] disabled:opacity-50"
                style={{ background: 'linear-gradient(to right, #e8f4ff, #D99962)' }}
              >
                {winterSaving ? 'Сохраняю…' : winterOn ? 'Выключить' : 'Включить'}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      ) : null}
    </div>
  );
}
