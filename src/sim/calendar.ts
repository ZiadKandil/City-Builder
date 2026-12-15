export const MINUTES_PER_DAY = 24 * 60;
export const GAME_MINUTES_PER_REAL_SECOND_AT_NORMAL_SPEED = MINUTES_PER_DAY / 240;
export const START_YEAR = 2027;
export const START_HOUR = 8;

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const DAYS_PER_YEAR = 365;

export interface CalendarDate {
  year: number;
  monthIndex: number;
  dayOfMonth: number;
  hour: number;
  minute: number;
  absoluteDay: number;
  absoluteMonth: number;
}

export function dateFromElapsedMinutes(elapsedMinutes: number): CalendarDate {
  const totalMinutes = Math.floor(elapsedMinutes) + START_HOUR * 60;
  const absoluteDay = Math.floor(totalMinutes / MINUTES_PER_DAY);
  const minuteOfDay = totalMinutes - absoluteDay * MINUTES_PER_DAY;
  const yearOffset = Math.floor(absoluteDay / DAYS_PER_YEAR);
  let dayOfYear = absoluteDay - yearOffset * DAYS_PER_YEAR;
  let monthIndex = 0;
  while (dayOfYear >= DAYS_IN_MONTH[monthIndex]) {
    dayOfYear -= DAYS_IN_MONTH[monthIndex];
    monthIndex++;
  }
  return {
    year: START_YEAR + yearOffset,
    monthIndex,
    dayOfMonth: dayOfYear + 1,
    hour: Math.floor(minuteOfDay / 60),
    minute: minuteOfDay % 60,
    absoluteDay,
    absoluteMonth: yearOffset * 12 + monthIndex,
  };
}

export function formatShortDate(date: CalendarDate): string {
  return `${date.dayOfMonth} ${MONTH_NAMES[date.monthIndex]} ${date.year}`;
}

export function formatClock(date: CalendarDate): string {
  return `${String(date.hour).padStart(2, "0")}:${String(date.minute).padStart(2, "0")}`;
}

export function formatMonthYear(date: CalendarDate): string {
  return `${MONTH_NAMES[date.monthIndex]} ${date.year}`;
}
