// Modo foco: sites que distraem ficam bloqueados por um tempo (ligado na mão) ou num horário
// (ex.: dias úteis, 8h–12h), nos workspaces escolhidos. Puro (sem Electron), para testar.

export interface FocusSchedule {
  /** Dias da semana (0 = domingo … 6 = sábado). */
  days: number[];
  /** "HH:MM". Se start > end, a faixa passa da meia-noite (ex.: 22:00–02:00). */
  start: string;
  end: string;
}

export interface FocusSettings {
  /** Sites bloqueados (domínio, ex.: youtube.com — vale para os subdomínios). */
  sites: string[];
  /** Ligar sozinho neste horário (null = só na mão). */
  schedule: FocusSchedule | null;
  /** Workspaces onde vale (null = todos). */
  workspaces: string[] | null;
}

export const DEFAULT_FOCUS: FocusSettings = {
  sites: ['youtube.com', 'instagram.com', 'facebook.com', 'x.com', 'twitter.com', 'tiktok.com', 'reddit.com', 'netflix.com'],
  schedule: null,
  workspaces: null,
};

/** Durações oferecidas para ligar na mão (minutos; null = até desligar). */
export const FOCUS_DURATIONS: (number | null)[] = [25, 50, 90, 180, null];
/** "Liberar este site" dura isso. */
export const FOCUS_ALLOW_MIN = 5;
export const FOCUS_MAX_SITES = 500;

/** "https://www.YouTube.com/watch?v=1" → "youtube.com". null se não parece um site. */
export function normalizeSite(input: string): string | null {
  let s = input.trim().toLowerCase();
  if (!s) return null;
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/[/?#].*$/, '').replace(/:\d+$/, '').replace(/^www\./, '').replace(/\.$/, '');
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s) || s.length > 253) return null;
  return s;
}

export function hostOfUrl(url: string): string | null {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) ? u.hostname.toLowerCase().replace(/\.$/, '') : null;
  } catch {
    return null;
  }
}

/** Qual item da lista bloqueia este endereço (o próprio domínio ou um subdomínio). */
export function blockedSite(sites: string[], url: string): string | null {
  const host = hostOfUrl(url);
  if (!host) return null;
  return sites.find((s) => host === s || host.endsWith(`.${s}`)) ?? null;
}

const minutes = (hhmm: string): number | null => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!m) return null;
  const h = Number(m[1]), mi = Number(m[2]);
  return h < 24 && mi < 60 ? h * 60 + mi : null;
};

export function validSchedule(s: FocusSchedule): boolean {
  const a = minutes(s.start), b = minutes(s.end);
  return a !== null && b !== null && a !== b && s.days.length > 0 && s.days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6);
}

/** Dentro do horário agora? E quando a faixa atual acaba (ms). */
export function scheduleWindow(s: FocusSchedule, now: Date): { active: boolean; endsAt: number | null } {
  if (!validSchedule(s)) return { active: false, endsAt: null };
  const start = minutes(s.start)!, end = minutes(s.end)!;
  const cur = now.getHours() * 60 + now.getMinutes();
  const day = now.getDay();
  const at = (dayOffset: number, min: number) => {
    const d = new Date(now);
    d.setDate(d.getDate() + dayOffset);
    d.setHours(Math.floor(min / 60), min % 60, 0, 0);
    return d.getTime();
  };
  if (start < end) {
    return s.days.includes(day) && cur >= start && cur < end ? { active: true, endsAt: at(0, end) } : { active: false, endsAt: null };
  }
  // Passa da meia-noite: a faixa começa num dia escolhido e termina no seguinte.
  if (s.days.includes(day) && cur >= start) return { active: true, endsAt: at(1, end) };
  if (s.days.includes((day + 6) % 7) && cur < end) return { active: true, endsAt: at(0, end) };
  return { active: false, endsAt: null };
}

export interface FocusStatus {
  active: boolean;
  /** Até quando (ms); null = até desligar. */
  until: number | null;
  reason: 'manual' | 'schedule' | null;
}

/**
 * Ligado na mão (manualUntil: Infinity = até desligar) ou pelo horário — a não ser que a pessoa
 * tenha desligado o horário de agora (skipScheduleUntil).
 */
export function focusStatus(settings: FocusSettings, manualUntil: number | null, skipScheduleUntil: number | null, now: number): FocusStatus {
  if (manualUntil !== null && manualUntil > now) return { active: true, until: Number.isFinite(manualUntil) ? manualUntil : null, reason: 'manual' };
  if (settings.schedule && !(skipScheduleUntil !== null && skipScheduleUntil > now)) {
    const w = scheduleWindow(settings.schedule, new Date(now));
    if (w.active) return { active: true, until: w.endsAt, reason: 'schedule' };
  }
  return { active: false, until: null, reason: null };
}

/** Lê as configurações guardadas (JSON), descartando o que não vale. */
export function parseFocusSettings(raw: string | null): FocusSettings {
  if (!raw) return DEFAULT_FOCUS;
  try {
    const o = JSON.parse(raw) as Partial<FocusSettings>;
    const sites = Array.isArray(o.sites) ? [...new Set(o.sites.flatMap((s) => (typeof s === 'string' ? normalizeSite(s) ?? [] : [])))].slice(0, FOCUS_MAX_SITES) : DEFAULT_FOCUS.sites;
    const sc = o.schedule;
    const schedule = sc && typeof sc === 'object' && Array.isArray(sc.days) && typeof sc.start === 'string' && typeof sc.end === 'string'
      && validSchedule(sc) ? { days: [...new Set(sc.days)].sort(), start: sc.start, end: sc.end } : null;
    const workspaces = Array.isArray(o.workspaces) ? o.workspaces.filter((w): w is string => typeof w === 'string') : null;
    return { sites, schedule, workspaces };
  } catch {
    return DEFAULT_FOCUS;
  }
}
