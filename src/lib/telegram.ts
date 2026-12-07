export interface TelegramWebAppUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
}

export interface TelegramWebAppInstance {
  initData: string;
  initDataUnsafe?: {
    user?: TelegramWebAppUser;
    start_param?: string;
  };
  platform?: string;
  colorScheme?: 'light' | 'dark';
  isExpanded?: boolean;
  isFullscreen?: boolean;
  viewportStableHeight?: number;
  ready: () => void;
  expand: () => void;
  close: () => void;
  requestFullscreen?: () => void;
  exitFullscreen?: () => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  HapticFeedback?: {
    impactOccurred: (style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft') => void;
    notificationOccurred: (type: 'error' | 'success' | 'warning') => void;
    selectionChanged: () => void;
  };
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: TelegramWebAppInstance;
    };
    TelegramWebviewProxy?: unknown;
  }
}

export interface TelegramEnvironmentState {
  isTelegram: boolean;
  platform: string;
  initData: string;
  user: TelegramWebAppUser | null;
  startParam: string | null;
}

function parseUserFromHash(): { initData: string; user: TelegramWebAppUser | null; startParam: string | null } {
  if (typeof window === 'undefined') {
    return { initData: '', user: null, startParam: null };
  }
  const hash = window.location.hash.replace(/^#/, '');
  if (!hash) return { initData: '', user: null, startParam: null };

  const hashParams = new URLSearchParams(hash);
  const tgData = hashParams.get('tgWebAppData') || '';
  if (!tgData) return { initData: '', user: null, startParam: null };

  const dataParams = new URLSearchParams(tgData);
  const userStr = dataParams.get('user');
  let user: TelegramWebAppUser | null = null;
  if (userStr) {
    try {
      const parsed = JSON.parse(userStr);
      if (parsed && typeof parsed.id === 'number') {
        user = parsed;
      }
    } catch {
      user = null;
    }
  }
  return {
    initData: tgData,
    user,
    startParam: dataParams.get('start_param'),
  };
}

export function initTelegramWebApp(): TelegramEnvironmentState {
  if (typeof window === 'undefined') {
    return { isTelegram: false, platform: 'browser', initData: '', user: null, startParam: null };
  }

  const tg = window.Telegram?.WebApp;
  if (tg) {
    try {
      tg.ready();
      tg.expand();
      tg.setHeaderColor?.('#0b0f17');
      tg.setBackgroundColor?.('#0b0f17');
    } catch {
      // Ignore host bridge errors in preview
    }
    return {
      isTelegram: Boolean(tg.initData || tg.initDataUnsafe?.user || window.TelegramWebviewProxy),
      platform: tg.platform || 'telegram',
      initData: tg.initData || '',
      user: tg.initDataUnsafe?.user ?? null,
      startParam: tg.initDataUnsafe?.start_param ?? null,
    };
  }

  // Only load telegram-web-app.js if we detect an actual Telegram WebView proxy or tgWebAppData hash
  const hashInfo = parseUserFromHash();
  const isTgWebview = Boolean(window.TelegramWebviewProxy || hashInfo.initData);
  if (isTgWebview && !document.getElementById('tg-webapp-sdk')) {
    const script = document.createElement('script');
    script.id = 'tg-webapp-sdk';
    script.src = 'https://telegram.org/js/telegram-web-app.js';
    script.async = true;
    script.onload = () => {
      try {
        window.Telegram?.WebApp?.ready();
        window.Telegram?.WebApp?.expand();
        window.Telegram?.WebApp?.setHeaderColor?.('#0b0f17');
        window.Telegram?.WebApp?.setBackgroundColor?.('#0b0f17');
      } catch {
        // Ignore
      }
    };
    document.head.appendChild(script);
  }

  return {
    isTelegram: isTgWebview,
    platform: isTgWebview ? 'telegram' : 'browser',
    initData: hashInfo.initData,
    user: hashInfo.user,
    startParam: hashInfo.startParam,
  };
}

export function triggerTelegramHaptic(style: 'light' | 'medium' | 'heavy' = 'light') {
  try {
    window.Telegram?.WebApp?.HapticFeedback?.impactOccurred(style);
  } catch {
    // No-op in standard browser
  }
}

export function triggerTelegramNotification(type: 'success' | 'warning' | 'error') {
  try {
    window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred(type);
  } catch {
    // No-op in standard browser
  }
}

export async function toggleAppFullscreen(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  const tg = window.Telegram?.WebApp;
  if (tg && typeof tg.requestFullscreen === 'function') {
    try {
      if (tg.isFullscreen && typeof tg.exitFullscreen === 'function') {
        tg.exitFullscreen();
        return false;
      }
      tg.requestFullscreen();
      return true;
    } catch {
      // Fall through to standard browser fullscreen
    }
  }
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return false;
    }
    await document.documentElement.requestFullscreen();
    return true;
  } catch {
    return false;
  }
}

