import { useState } from 'react';
import { Bot, Check, Copy, ExternalLink, X } from 'lucide-react';
import type { TelegramEnvironmentState } from '../lib/telegram';

export interface PublicAppConfig {
  appUrl: string;
  botConfigured: boolean;
  botUsername: string;
  webhookUrl: string;
}

interface TelegramBotModalProps {
  tgState: TelegramEnvironmentState;
  publicConfig: PublicAppConfig;
  getIdToken: () => Promise<string | null>;
  onClose: () => void;
}

export function TelegramBotModal({
  tgState,
  publicConfig,
  getIdToken,
  onClose,
}: TelegramBotModalProps) {
  const [copiedKey, setCopiedKey] = useState<'url' | 'cmd' | null>(null);
  const [setupStatus, setSetupStatus] = useState<string>('');
  const [settingUp, setSettingUp] = useState(false);

  const webAppUrl = publicConfig.appUrl || (typeof window !== 'undefined' ? window.location.origin : '');
  const botDeepLink = publicConfig.botUsername
    ? `https://t.me/${publicConfig.botUsername}`
    : null;

  const copyText = async (value: string, key: 'url' | 'cmd') => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleConfigureTelegramMenu = async () => {
    setSettingUp(true);
    setSetupStatus('');
    try {
      const token = await getIdToken();
      if (!token) {
        throw new Error('Увійдіть через Google у вкладці «Профіль», щоб активувати Webhook бота.');
      }
      const res = await fetch('/api/telegram/setup-menu', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; webhookUrl?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Не вдалося налаштувати меню бота.');
      }
      setSetupStatus(`Меню та Webhook активовано для ${webAppUrl}`);
    } catch (err) {
      setSetupStatus(err instanceof Error ? err.message : 'Помилка налаштування.');
    } finally {
      setSettingUp(false);
    }
  };

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/75 p-3 sm:p-6">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-sky-400/35 bg-[#101624] shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <Bot className="h-5 w-5 text-sky-400" />
            <h2 className="font-display text-xl font-bold text-sky-100">
              Telegram Mini App та Браузерний Портал
            </h2>
          </div>
          <button
            type="button"
            aria-label="Закрити панель Telegram бота"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          <div className="rounded-lg border border-slate-800 bg-[#0b101b] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Поточне середовище
              </span>
              <span className="text-xs font-semibold text-sky-300">
                {tgState.isTelegram
                  ? `Telegram WebApp (${tgState.user?.first_name || 'Гравець'})`
                  : 'Веб-браузер (готовий до запуску в Telegram)'}
              </span>
            </div>
            <p className="mt-2 text-sm text-slate-300">
              Цей 3D RPG-світ працює однаково добре і в повноекранному браузері, і як вбудований Mini App всередині Telegram-бота.
            </p>
          </div>

          {/* WebApp URL for BotFather / Browser */}
          <div>
            <p className="mb-1.5 text-xs font-semibold text-slate-300">
              URL світу для Telegram Mini App (/setmenubutton або Web App кнопка)
            </p>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                aria-label="URL світу Етерії"
                value={webAppUrl}
                className="min-h-[42px] flex-1 rounded-lg border border-slate-700 bg-[#0b0f17] px-3 py-2 font-mono-num text-xs text-sky-200"
              />
              <button
                type="button"
                onClick={() => void copyText(webAppUrl, 'url')}
                className="flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-700"
              >
                {copiedKey === 'url' ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                <span>{copiedKey === 'url' ? 'Скопійовано' : 'Копіювати'}</span>
              </button>
            </div>
          </div>

          {/* BotFather setup instructions */}
          <div className="rounded-lg border border-slate-800 bg-[#0b101b] p-4 space-y-2.5">
            <h3 className="text-sm font-semibold text-amber-200">
              Як підключити до власного Telegram-бота за 1 хвилину
            </h3>
            <ol className="list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-slate-300">
              <li>Відкрийте <strong className="text-white">@BotFather</strong> у Telegram та створіть бота командою <code className="text-sky-300">/newbot</code>.</li>
              <li>Виконайте <code className="text-sky-300">/setmenubutton</code> (або <code className="text-sky-300">/newapp</code>) та вставте посилання вище як URL веб-застосунку.</li>
              <li>Щоб бот автоматично надсилав кнопку <strong className="text-white">«Відкрити 3D Світ»</strong> у відповідь на <code className="text-sky-300">/start</code>, додайте <code className="text-amber-300">TELEGRAM_BOT_TOKEN</code> у Secrets та натисніть кнопку нижче.</li>
            </ol>

            <div className="flex flex-wrap items-center gap-2 pt-2">
              <button
                type="button"
                disabled={settingUp || !publicConfig.botConfigured}
                onClick={() => void handleConfigureTelegramMenu()}
                className="min-h-[40px] rounded-lg bg-sky-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
              >
                {settingUp ? 'Налаштування...' : 'Активувати Webhook і Кнопку Меню'}
              </button>

              {botDeepLink && (
                <a
                  href={botDeepLink}
                  target="_blank"
                  rel="noreferrer"
                  className="flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-700 px-3.5 py-2 text-xs font-semibold text-sky-200 hover:bg-slate-800"
                >
                  <span>Відкрити бота</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>

            {!publicConfig.botConfigured && (
              <p className="text-xs text-slate-400">
                Порада: Додайте секрет <code className="text-slate-200">TELEGRAM_BOT_TOKEN</code> у Settings &rarr; Secrets, якщо хочете керувати командою <code className="text-slate-200">/start</code> прямо з сервера. Посилання вище працює в @BotFather і без токена на сервері!
              </p>
            )}

            {setupStatus && (
              <p className="text-xs font-medium text-emerald-300">{setupStatus}</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
