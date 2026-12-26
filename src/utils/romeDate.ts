export const ROME_TIMEZONE = 'Europe/Rome';

const dateKeyFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: ROME_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const timeFormatter = new Intl.DateTimeFormat('it-IT', {
  timeZone: ROME_TIMEZONE,
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const hourMinutePartsFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: ROME_TIMEZONE,
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const shortDateFormatter = new Intl.DateTimeFormat('it-IT', {
  timeZone: ROME_TIMEZONE,
  day: 'numeric',
  month: 'short',
});

const weekdayShortFormatter = new Intl.DateTimeFormat('it-IT', {
  timeZone: ROME_TIMEZONE,
  weekday: 'short',
});

const monthLabelFormatter = new Intl.DateTimeFormat('it-IT', {
  timeZone: ROME_TIMEZONE,
  month: 'long',
  year: 'numeric',
});

const fullDateFormatter = new Intl.DateTimeFormat('it-IT', {
  timeZone: ROME_TIMEZONE,
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

const dateTimeFormatter = new Intl.DateTimeFormat('it-IT', {
  timeZone: ROME_TIMEZONE,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/**
 * Converte un timestamp (Date o stringa ISO) nella data locale YYYY-MM-DD
 * nel fuso orario Europe/Rome, gestendo correttamente mezzanotte e ora legale (CET/CEST).
 */
export function toRomeDateKey(input: Date | string = new Date()): string {
  const date = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) {
    throw new Error('Data non valida');
  }
  const parts = dateKeyFormatter.formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;
  return `${year}-${month}-${day}`;
}

export function isValidDateKey(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const probe = new Date(Date.UTC(y, m - 1, d));
  return (
    probe.getUTCFullYear() === y &&
    probe.getUTCMonth() === m - 1 &&
    probe.getUTCDate() === d
  );
}

/**
 * Sposta una data calendario YYYY-MM-DD di un certo numero di giorni.
 */
export function shiftDateKey(dateKey: string, deltaDays: number): string {
  if (!isValidDateKey(dateKey)) {
    throw new Error('Formato data non valido');
  }
  const [y, m, d] = dateKey.split('-').map(Number);
  const shifted = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = shifted.getUTCFullYear();
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(shifted.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/**
 * Costruisce un timestamp ISO UTC esatto corrispondente a una data locale YYYY-MM-DD
 * e a un orario HH:mm nel fuso Europe/Rome (gestendo CET/CEST).
 */
export function buildRomeTimestamp(dateKey: string, timeHHmm: string): string {
  if (!isValidDateKey(dateKey)) {
    throw new Error('Data non valida');
  }
  const match = /^(\d{2}):(\d{2})$/.exec(timeHHmm.trim());
  if (!match) {
    throw new Error('Orario non valido (usa formato HH:mm).');
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    throw new Error('Orario non valido.');
  }

  const [year, month, day] = dateKey.split('-').map(Number);
  // Stima iniziale in UTC, poi calcola lo scostamento effettivo in Europe/Rome (gestisce cambio ora legale)
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, 0);
  const probeDate = new Date(utcGuess);
  const romeKey = toRomeDateKey(probeDate);
  const romeHm = hourMinutePartsFormatter.format(probeDate);
  const [ry, rm, rd] = romeKey.split('-').map(Number);
  const [rh, rmin] = romeHm.split(':').map(Number);
  const romeAsUtc = Date.UTC(ry, rm - 1, rd, rh, rmin, 0);
  const offsetMs = romeAsUtc - utcGuess;
  return new Date(utcGuess - offsetMs).toISOString();
}

export function getRomeTimeHHmm(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '12:00';
  return hourMinutePartsFormatter.format(date);
}

export function getRomeCurrentHourFloat(now: Date = new Date()): number {
  const hm = hourMinutePartsFormatter.format(now);
  const [h, m] = hm.split(':').map(Number);
  return h + m / 60;
}

export function formatRomeTime(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '--:--';
  return timeFormatter.format(date);
}

export function formatRomeDateTime(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '—';
  return dateTimeFormatter.format(date);
}

export function formatRomeShortDate(isoOrDateKey: string): string {
  const date = isValidDateKey(isoOrDateKey)
    ? new Date(`${isoOrDateKey}T12:00:00Z`)
    : new Date(isoOrDateKey);
  if (Number.isNaN(date.getTime())) return isoOrDateKey;
  return shortDateFormatter.format(date);
}

export function formatRomeWeekdayShort(dateKey: string): string {
  const date = new Date(`${dateKey}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return '';
  const w = weekdayShortFormatter.format(date).replace('.', '');
  return w.charAt(0).toUpperCase() + w.slice(1, 3);
}

export function formatRomeMonthHeading(year: number, monthIndex0: number): string {
  const date = new Date(Date.UTC(year, monthIndex0, 15, 12, 0, 0));
  const raw = monthLabelFormatter.format(date);
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

export function formatRomeDayHeading(dateKey: string, todayKey = toRomeDateKey()): string {
  if (dateKey === todayKey) return 'Oggi';
  if (dateKey === shiftDateKey(todayKey, -1)) return 'Ieri';
  const date = new Date(`${dateKey}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return dateKey;
  const formatted = fullDateFormatter.format(date);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

export function formatDurationIt(hours: number): string {
  if (!Number.isFinite(hours) || hours <= 0) return 'Appena iniziato';
  const totalMinutes = Math.round(hours * 60);
  if (totalMinutes < 60) {
    return totalMinutes <= 1 ? '1 minuto' : `${totalMinutes} minuti`;
  }
  const wholeHours = Math.floor(totalMinutes / 60);
  if (wholeHours < 24) {
    return wholeHours === 1 ? '1 ora' : `${wholeHours} ore`;
  }
  const days = Math.floor(wholeHours / 24);
  const remHours = wholeHours % 24;
  const daysLabel = days === 1 ? '1 giorno' : `${days} giorni`;
  if (remHours === 0) return daysLabel;
  const hoursLabel = remHours === 1 ? '1 ora' : `${remHours} ore`;
  return `${daysLabel} e ${hoursLabel}`;
}
