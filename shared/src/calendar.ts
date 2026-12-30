export type CalendarHorizon = 'week' | 'month';
export type CalendarViewMode = 'day' | 'week' | 'month' | 'list' | 'members';

export const DEFAULT_ESIEA_SPRINT_START_DATE = '2027-01-04';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

const FRENCH_WEEKDAYS = [
  'Dimanche',
  'Lundi',
  'Mardi',
  'Mercredi',
  'Jeudi',
  'Vendredi',
  'Samedi',
] as const;

const FRENCH_WEEKDAYS_SHORT = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'] as const;

const FRENCH_MONTHS = [
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre',
] as const;

const FRENCH_MONTHS_SHORT = [
  'janv.',
  'févr.',
  'mars',
  'avr.',
  'mai',
  'juin',
  'juil.',
  'août',
  'sept.',
  'oct.',
  'nov.',
  'déc.',
] as const;

function parseIsoDateToUtcMs(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function formatIsoDateUTC(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysIso(isoDate: string, days: number): string {
  const base = isValidIsoDate(isoDate) ? isoDate : DEFAULT_ESIEA_SPRINT_START_DATE;
  const ms = parseIsoDateToUtcMs(base) + days * DAY_MS;
  return formatIsoDateUTC(new Date(ms));
}

export function diffDaysIso(targetIso: string, baseIso: string): number {
  const safeTarget = isValidIsoDate(targetIso) ? targetIso : DEFAULT_ESIEA_SPRINT_START_DATE;
  const safeBase = isValidIsoDate(baseIso) ? baseIso : DEFAULT_ESIEA_SPRINT_START_DATE;
  return Math.round((parseIsoDateToUtcMs(safeTarget) - parseIsoDateToUtcMs(safeBase)) / DAY_MS);
}

/**
 * Retourne le lundi (YYYY-MM-DD) de la semaine contenant `isoDate`.
 */
export function getMondayOfWeekIso(isoDate: string): string {
  const safe = isValidIsoDate(isoDate) ? isoDate : DEFAULT_ESIEA_SPRINT_START_DATE;
  const dt = new Date(parseIsoDateToUtcMs(safe));
  const dow = dt.getUTCDay(); // 0 = Dim, 1 = Lun, ..., 6 = Sam
  const offsetToMonday = dow === 0 ? -6 : 1 - dow;
  return addDaysIso(safe, offsetToMonday);
}

/**
 * Retourne la date de début par défaut pour un Design Sprint ESIEA :
 * '2027-01-04' tant que la date de référence est antérieure ou égale,
 * sinon le lundi de la semaine de référence.
 */
export function getDefaultSprintStartDate(referenceIso?: string): string {
  const ref = referenceIso && isValidIsoDate(referenceIso) ? referenceIso : todayIsoDate();
  if (ref <= DEFAULT_ESIEA_SPRINT_START_DATE) {
    return DEFAULT_ESIEA_SPRINT_START_DATE;
  }
  return getMondayOfWeekIso(ref);
}

/**
 * Retourne les 7 dates ISO (lundi → dimanche) de la semaine contenant `anchorIso`.
 */
export function getWeekDatesIso(anchorIso: string): string[] {
  const monday = getMondayOfWeekIso(anchorIso);
  return Array.from({ length: 7 }, (_, i) => addDaysIso(monday, i));
}

export interface MonthGridCell {
  date: string;
  inCurrentMonth: boolean;
}

/**
 * Retourne la grille mensuelle complète alignée lundi → dimanche (4 à 6 semaines).
 */
export function getMonthGridDatesIso(year: number, monthIndex0: number): MonthGridCell[] {
  const firstOfMonth = formatIsoDateUTC(new Date(Date.UTC(year, monthIndex0, 1)));
  const lastDayDate = new Date(Date.UTC(year, monthIndex0 + 1, 0));
  const lastOfMonth = formatIsoDateUTC(lastDayDate);

  const startGrid = getMondayOfWeekIso(firstOfMonth);
  const lastDow = lastDayDate.getUTCDay(); // 0 = Dim
  const offsetToSunday = lastDow === 0 ? 0 : 7 - lastDow;
  const endGrid = addDaysIso(lastOfMonth, offsetToSunday);

  const totalDays = diffDaysIso(endGrid, startGrid) + 1;
  const cells: MonthGridCell[] = [];
  for (let i = 0; i < totalDays; i += 1) {
    const date = addDaysIso(startGrid, i);
    const m = Number(date.slice(5, 7)) - 1;
    const y = Number(date.slice(0, 4));
    cells.push({
      date,
      inCurrentMonth: y === year && m === monthIndex0,
    });
  }
  return cells;
}

export function addMonthsIso(anchorIso: string, deltaMonths: number): string {
  const safe = isValidIsoDate(anchorIso) ? anchorIso : DEFAULT_ESIEA_SPRINT_START_DATE;
  const y = Number(safe.slice(0, 4));
  const m = Number(safe.slice(5, 7)) - 1;
  const target = new Date(Date.UTC(y, m + deltaMonths, 1));
  return formatIsoDateUTC(target);
}

/**
 * Formate une date ISO en libellé français complet (ex. "Lundi 4 janv.").
 */
export function formatFrenchDayLabel(isoDate: string): string {
  const safe = isValidIsoDate(isoDate) ? isoDate : DEFAULT_ESIEA_SPRINT_START_DATE;
  const dt = new Date(parseIsoDateToUtcMs(safe));
  const weekday = FRENCH_WEEKDAYS[dt.getUTCDay()];
  const day = dt.getUTCDate();
  const monthShort = FRENCH_MONTHS_SHORT[dt.getUTCMonth()];
  return `${weekday} ${day} ${monthShort}`;
}

export function formatFrenchShortDay(isoDate: string): string {
  const safe = isValidIsoDate(isoDate) ? isoDate : DEFAULT_ESIEA_SPRINT_START_DATE;
  const dt = new Date(parseIsoDateToUtcMs(safe));
  const weekday = FRENCH_WEEKDAYS_SHORT[dt.getUTCDay()];
  const day = dt.getUTCDate();
  const monthShort = FRENCH_MONTHS_SHORT[dt.getUTCMonth()];
  return `${weekday} ${day} ${monthShort}`;
}

export function formatFrenchFullDate(isoDate: string): string {
  const safe = isValidIsoDate(isoDate) ? isoDate : DEFAULT_ESIEA_SPRINT_START_DATE;
  const dt = new Date(parseIsoDateToUtcMs(safe));
  const weekday = FRENCH_WEEKDAYS[dt.getUTCDay()];
  const day = dt.getUTCDate();
  const month = FRENCH_MONTHS[dt.getUTCMonth()];
  const year = dt.getUTCFullYear();
  return `${weekday} ${day} ${month} ${year}`;
}

export function formatFrenchMonthTitle(isoDate: string): string {
  const safe = isValidIsoDate(isoDate) ? isoDate : DEFAULT_ESIEA_SPRINT_START_DATE;
  const y = Number(safe.slice(0, 4));
  const m = Number(safe.slice(5, 7)) - 1;
  const label = `${FRENCH_MONTHS[m]} ${y}`;
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function formatFrenchWeekRange(anchorIso: string, workWeekOnly = false): string {
  const dates = getWeekDatesIso(anchorIso);
  const start = dates[0];
  const end = workWeekOnly ? dates[4] : dates[6];
  const sDt = new Date(parseIsoDateToUtcMs(start));
  const eDt = new Date(parseIsoDateToUtcMs(end));
  const sDay = sDt.getUTCDate();
  const eDay = eDt.getUTCDate();
  const sMonth = FRENCH_MONTHS_SHORT[sDt.getUTCMonth()];
  const eMonth = FRENCH_MONTHS_SHORT[eDt.getUTCMonth()];
  const sYear = sDt.getUTCFullYear();
  const eYear = eDt.getUTCFullYear();

  if (sYear !== eYear) {
    return `Semaine du ${sDay} ${sMonth} ${sYear} au ${eDay} ${eMonth} ${eYear}`;
  }
  if (sDt.getUTCMonth() !== eDt.getUTCMonth()) {
    return `Semaine du ${sDay} ${sMonth} au ${eDay} ${eMonth} ${eYear}`;
  }
  return `Semaine du ${sDay} au ${eDay} ${eMonth} ${eYear}`;
}
