// Repas décalés : repère les blocs « Déjeuner » et « Dîner » placés par le coach
// en dehors des heures de service du self du CREPS, et prépare le mail de demande.

import { addDays, format, parseISO } from 'date-fns';
import { fr } from 'date-fns/locale';

export const MEAL_RECIPIENTS = [
  'simone.kany@creps-lorraine.sports.gouv.fr',
  'florence.moreau@creps-lorraine.sports.gouv.fr',
];
export const MEAL_SUBJECT = 'Demande de repas décalés';

// Vacances scolaires zone B (académie de Nancy-Metz) : du premier jour de vacances
// au dernier jour inclus. À compléter chaque année.
const SCHOOL_HOLIDAYS = [
  ['2026-10-17', '2026-11-01'], // Toussaint
  ['2026-12-19', '2027-01-03'], // Noël
  ['2027-02-20', '2027-03-07'], // Hiver
  ['2027-04-17', '2027-05-02'], // Printemps
  ['2027-05-06', '2027-05-09'], // Pont de l'Ascension
  ['2027-07-03', '2027-09-01'], // Été
];

function easterSunday(year) {
  // Algorithme de Meeus (calendrier grégorien)
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

function publicHolidays(year) {
  const easter = easterSunday(year);
  const fixed = ['01-01', '05-01', '05-08', '07-14', '08-15', '11-01', '11-11', '12-25']
    .map(md => `${year}-${md}`);
  const moving = [1, 39, 50].map(n => format(addDays(easter, n), 'yyyy-MM-dd')); // lundi de Pâques, Ascension, Pentecôte
  return new Set([...fixed, ...moving]);
}

export function isWeekendHours(date) {
  const iso = format(date, 'yyyy-MM-dd');
  const dow = date.getDay(); // 0 = dimanche, 6 = samedi
  if (dow === 0 || dow === 6) return true;
  if (publicHolidays(date.getFullYear()).has(iso)) return true;
  return SCHOOL_HOLIDAYS.some(([from, to]) => iso >= from && iso <= to);
}

// Heures de service (heure d'ouverture → dernière heure de service), en minutes.
export function serviceWindow(date, meal) {
  const weekendHours = isWeekendHours(date);
  if (meal === 'dejeuner') return { open: 12 * 60, end: weekendHours ? 12 * 60 + 45 : 13 * 60 };
  const friday = date.getDay() === 5;
  return { open: 19 * 60, end: weekendHours || friday ? 19 * 60 + 30 : 19 * 60 + 45 };
}

function normalize(s) {
  return (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

// « Déjeuner » → 'dejeuner', « Dîner » → 'diner' ; le petit-déjeuner est ignoré.
export function mealKind(title) {
  const t = normalize(title);
  if (t.includes('petit')) return null;
  if (t.startsWith('dejeuner')) return 'dejeuner';
  if (t.startsWith('diner')) return 'diner';
  return null;
}

const toMin = t => { const [h, m] = (t || '0:0').split(':').map(Number); return h * 60 + m; };
export const fmtHour = min => `${Math.floor(min / 60)}h${String(min % 60).padStart(2, '0')}`;

// Repas placés hors service pour un archer et une semaine.
export function offHourMeals(archer, weekStart, sessions) {
  const monday = parseISO(weekStart);
  return (sessions || []).flatMap(s => {
    const kind = mealKind(s.training_type?.title);
    if (!kind) return [];
    const date = addDays(monday, (s.day_of_week || 1) - 1);
    const start = toMin(s.start_time);
    const { open, end } = serviceWindow(date, kind);
    if (start >= open && start <= end) return [];
    return [{
      id: s.id,
      archer,
      date,
      kind,
      start,
      open,
      end,
    }];
  }).sort((a, b) => a.date - b.date || a.start - b.start);
}

// Noms complets des archers du pôle, tels qu'ils doivent apparaître dans le mail.
const FULL_NAMES = [
  "Siham Er'rahmouni",
  'Alexis Renaudineau',
  'Lena Seychal',
  'Pierre Mouton',
  'Baptiste Bellot',
  'Alex Pomarat',
];

// Retrouve le nom complet à partir du nom enregistré dans l'app
// (nom complet, ou seulement le prénom).
function fullName(name) {
  const n = normalize(name);
  const first = n.split(/\s+/)[0];
  return FULL_NAMES.find(f => normalize(f) === n)
    || FULL_NAMES.find(f => normalize(f).split(/\s+/)[0] === first)
    || name;
}

// « Alex Pomarat » → « Alex POMARAT »
export function displayName(name) {
  const parts = fullName((name || '').trim()).split(/\s+/);
  if (parts.length < 2) return name || '';
  return `${parts[0]} ${parts.slice(1).join(' ').toUpperCase()}`;
}

function dayLabel(d) {
  return d.getDate() === 1 ? '1er' : String(d.getDate());
}

// [3 nov, 4 nov] → « 3 & 4 novembre » ; [30 nov, 1er déc] → « 30 novembre & 1er décembre »
function datesLabel(dates) {
  const parts = [];
  dates.forEach((d, i) => {
    const next = dates[i + 1];
    const sameMonthAsNext = next && next.getMonth() === d.getMonth() && next.getFullYear() === d.getFullYear();
    parts.push(sameMonthAsNext ? dayLabel(d) : `${dayLabel(d)} ${format(d, 'MMMM', { locale: fr })}`);
  });
  if (parts.length === 1) return parts[0];
  return `${parts.slice(0, -1).join(', ')} & ${parts[parts.length - 1]}`;
}

export function buildMealMail(meals) {
  const byArcher = new Map();
  meals.forEach(m => {
    if (!byArcher.has(m.archer.id)) byArcher.set(m.archer.id, { archer: m.archer, meals: [] });
    byArcher.get(m.archer.id).meals.push(m);
  });
  const groups = [...byArcher.values()];
  const n = groups.length;

  let body = 'Bonjour,\n\n';
  body += n > 1
    ? `Je souhaiterais que les ${n} athlètes ci-dessous puissent bénéficier de repas à des horaires décalés :\n\n`
    : `Je souhaiterais que l'athlète ci-dessous puisse bénéficier de repas à des horaires décalés :\n\n`;

  groups.forEach(({ archer, meals: list }) => {
    body += `${displayName(archer.name)}\n`;
    const lines = new Map(); // même repas à la même heure → une seule ligne
    list.forEach(m => {
      const key = `${m.kind}|${m.start}`;
      if (!lines.has(key)) lines.set(key, { kind: m.kind, start: m.start, dates: [] });
      lines.get(key).dates.push(m.date);
    });
    [...lines.values()]
      .sort((a, b) => a.dates[0] - b.dates[0])
      .forEach(({ kind, start, dates }) => {
        const word = kind === 'diner' ? 'dîner' : 'déjeuner';
        const plural = dates.length > 1 ? 's' : '';
        body += `    ➢ ${datesLabel(dates)}, ${word}${plural} à ${fmtHour(start)}.\n`;
      });
    body += '\n';
  });
  body += 'Merci';

  const mailto = `mailto:${MEAL_RECIPIENTS.join(',')}`
    + `?subject=${encodeURIComponent(MEAL_SUBJECT)}`
    + `&body=${encodeURIComponent(body)}`;
  // Outlook (Microsoft 365, version web) : nouveau message déjà rempli.
  const outlook = 'https://outlook.office.com/mail/deeplink/compose'
    + `?to=${encodeURIComponent(MEAL_RECIPIENTS.join(';'))}`
    + `&subject=${encodeURIComponent(MEAL_SUBJECT)}`
    + `&body=${encodeURIComponent(body)}`;
  // Application Outlook sur téléphone (iPhone, Android).
  const outlookApp = 'ms-outlook://compose'
    + `?to=${encodeURIComponent(MEAL_RECIPIENTS.join(','))}`
    + `&subject=${encodeURIComponent(MEAL_SUBJECT)}`
    + `&body=${encodeURIComponent(body)}`;
  return { body, mailto, outlook, outlookApp };
}
