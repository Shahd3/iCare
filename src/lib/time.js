// Pure time and date helpers. Everything here uses the phone's LOCAL time:
// a dose taken at 01:00 in Abu Dhabi belongs to that local day, not to the
// previous UTC day.

export const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const MINUTES_PER_DAY = 1440;

// "YYYY-MM-DD" for the local calendar day of `date`.
export function localDateKey(date = new Date()) {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

// "Mon", "Tue", ... for the local weekday of `date`.
export function weekdayShort(date = new Date()) {
  return DAY_SHORT[date.getDay()];
}

// Expo's weekly trigger counts weekdays 1..7 starting on Sunday.
export function expoWeekday(dayShort) {
  const i = DAY_SHORT.indexOf(dayShort);
  if (i === -1) throw new Error(`Unknown day: ${dayShort}`);
  return i + 1;
}

// "08:30 PM" -> 1230 (minutes after midnight). Returns null when unparseable.
export function parseTime12h(str) {
  const m = typeof str === "string" && str.match(/^\s*(\d{1,2}):(\d{2})\s*(AM|PM)\s*$/i);
  if (!m) return null;
  let h = parseInt(m[1], 10);
  const minutes = parseInt(m[2], 10);
  if (h < 1 || h > 12 || minutes > 59) return null;
  if (h === 12) h = 0;
  if (m[3].toUpperCase() === "PM") h += 12;
  return h * 60 + minutes;
}

// 1230 -> "08:30 PM". Wraps around midnight in both directions.
export function minutesTo12h(mins) {
  const m = ((Math.round(mins) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  const h24 = Math.floor(m / 60);
  const ap = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, "0")}:${String(m % 60).padStart(2, "0")} ${ap}`;
}

export function hourMinuteTo12h(hour, minute) {
  return minutesTo12h(hour * 60 + minute);
}

export function minutesToHourMinute(mins) {
  const m = ((Math.round(mins) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  return { hour: Math.floor(m / 60), minute: m % 60 };
}

export function minutesOfDay(date = new Date()) {
  return date.getHours() * 60 + date.getMinutes();
}

// Signed difference a - b in minutes, folded into (-720, 720] so that
// 23:50 vs 00:10 is -20, not 1420.
export function signedDayDiff(aMin, bMin) {
  let d = aMin - bMin;
  if (d > 720) d -= MINUTES_PER_DAY;
  if (d <= -720) d += MINUTES_PER_DAY;
  return d;
}

const DAY_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTH_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

// "08:05 PM" -> "8:05 PM", for display.
export function displayTime(time12h) {
  return typeof time12h === "string" ? time12h.trim().replace(/^0(\d)/, "$1") : "";
}

// "Saturday, 5 December"
export function longDate(date = new Date()) {
  return `${DAY_LONG[date.getDay()]}, ${date.getDate()} ${MONTH_LONG[date.getMonth()]}`;
}

// "Good morning" / "Good afternoon" / "Good evening"
export function greeting(date = new Date()) {
  const h = date.getHours();
  if (h >= 5 && h < 12) return "Good morning";
  if (h >= 12 && h < 17) return "Good afternoon";
  return "Good evening";
}

// ["Mon","Tue","Wed","Thu","Fri"] -> "Weekdays"; seven days -> "Every day".
export function daysSummary(days) {
  const set = new Set(Array.isArray(days) ? days : []);
  const ordered = DAY_SHORT.filter((d) => set.has(d));
  if (ordered.length === 7) return "Every day";
  if (ordered.length === 0) return "No days";
  const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri"];
  if (ordered.length === 5 && weekdays.every((d) => set.has(d))) return "Weekdays";
  if (ordered.length === 2 && set.has("Sat") && set.has("Sun")) return "Weekends";
  return ordered.join(", ");
}
