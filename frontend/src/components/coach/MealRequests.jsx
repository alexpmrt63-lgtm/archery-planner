import { useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale';
import api from '../../api/client.js';
import WeekPicker from '../shared/WeekPicker.jsx';
import {
  MEAL_RECIPIENTS, MEAL_SUBJECT, offHourMeals, buildMealMail, displayName, fmtHour,
} from '../../utils/meals.js';

// Charge les blocs « Déjeuner » / « Dîner » hors service de tout l'effectif pour une semaine.
export function useOffHourMeals(archers, weekStart, refreshKey = 0) {
  const [meals, setMeals] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!archers?.length || !weekStart) { setMeals([]); return; }
    let cancelled = false;
    setLoading(true);
    Promise.all(archers.map(a =>
      api.get(`/planning/${a.id}/${weekStart}`)
        .then(r => offHourMeals(a, weekStart, r.data))
        .catch(() => [])
    )).then(lists => {
      if (!cancelled) setMeals(lists.flat());
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [archers, weekStart, refreshKey]);

  return { meals, loading };
}

const KIND = {
  dejeuner: { label: 'Déjeuner', cls: 'bg-amber-50 text-amber-700' },
  diner:    { label: 'Dîner',    cls: 'bg-indigo-50 text-indigo-700' },
};

export default function MealRequests({ weekStart, onWeekChange, meals, loading, compact = false }) {
  const [unchecked, setUnchecked] = useState(() => new Set());
  const [copied, setCopied] = useState(false);

  useEffect(() => { setUnchecked(new Set()); }, [weekStart]);

  const groups = useMemo(() => {
    const map = new Map();
    meals.forEach(m => {
      if (!map.has(m.archer.id)) map.set(m.archer.id, { archer: m.archer, meals: [] });
      map.get(m.archer.id).meals.push(m);
    });
    return [...map.values()].sort((a, b) => a.archer.name.localeCompare(b.archer.name));
  }, [meals]);

  const selected = meals.filter(m => !unchecked.has(m.id));
  const mail = selected.length ? buildMealMail(selected) : null;

  function toggle(id) {
    setUnchecked(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  async function copy() {
    if (!mail) return;
    try {
      await navigator.clipboard.writeText(mail.body);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* presse-papiers indisponible */ }
  }

  const list = (
    <div className="space-y-3 min-w-0">
      {loading ? (
        <p className="text-sm text-gray-400">Chargement des plannings…</p>
      ) : meals.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-6 text-center text-sm text-gray-500">
          Aucun déjeuner ni dîner placé en dehors des heures du self cette semaine.
        </div>
      ) : (
        <p className="text-sm text-gray-600">
          {meals.length} repas {meals.length > 1 ? 'sont placés' : 'est placé'} en dehors des heures de service du self.
          Décochez ceux à ne pas demander. Pour changer une heure, déplacez le bloc dans le planning.
        </p>
      )}

      {!loading && groups.map(({ archer, meals: list }) => (
        <div key={archer.id} className="bg-white rounded-xl border border-gray-200 p-4 space-y-2">
          <p className="font-semibold text-gray-900">{displayName(archer.name)}</p>
          {list.map(m => (
            <label key={m.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm cursor-pointer">
              <input type="checkbox" checked={!unchecked.has(m.id)} onChange={() => toggle(m.id)} className="accent-blue-600" />
              <span className="w-28 text-gray-800 capitalize">{format(m.date, 'EEE d MMM', { locale: fr })}</span>
              <span className={`px-2 py-0.5 rounded-full text-xs ${KIND[m.kind].cls}`}>{KIND[m.kind].label}</span>
              <span className="text-gray-500 text-xs">Self : {fmtHour(m.open)}–{fmtHour(m.end)}</span>
              <span className="ml-auto font-semibold text-gray-900">Repas à {fmtHour(m.start)}</span>
            </label>
          ))}
        </div>
      ))}

      <details className="bg-blue-50 border border-blue-100 rounded-xl p-3 text-xs text-blue-900">
        <summary className="cursor-pointer font-semibold">Horaires du self pris en compte</summary>
        <div className="overflow-x-auto mt-2">
          <table className="w-full text-left">
            <thead>
              <tr className="text-blue-700"><th className="py-1 pr-3"></th><th className="pr-3">Lun.–ven.</th><th>Week-ends, fériés, vacances</th></tr>
            </thead>
            <tbody>
              <tr><td className="py-1 pr-3 font-semibold">Déjeuner</td><td className="pr-3">12h00–13h00</td><td>12h00–12h45</td></tr>
              <tr><td className="py-1 pr-3 font-semibold">Dîner</td><td className="pr-3">19h00–19h45 (ven. 19h30)</td><td>19h00–19h30</td></tr>
            </tbody>
          </table>
        </div>
        <p className="mt-2">Un bloc « Déjeuner » ou « Dîner » qui commence avant l'ouverture ou après la dernière heure de service est signalé. Le petit-déjeuner n'est pas vérifié. Vacances : zone B.</p>
      </details>
    </div>
  );

  const preview = (
    <div className="bg-white rounded-xl border border-gray-200 flex flex-col min-w-0">
      <div className="px-4 py-3 border-b border-gray-100 text-xs space-y-1 text-gray-600 break-words">
        <p><span className="text-gray-400 inline-block w-10">À</span>{MEAL_RECIPIENTS.join(', ')}</p>
        <p><span className="text-gray-400 inline-block w-10">Objet</span><span className="text-gray-900 font-medium">{MEAL_SUBJECT}</span></p>
      </div>
      <pre className="flex-1 p-4 text-sm text-gray-800 whitespace-pre-wrap font-sans min-h-[160px]">
        {mail ? mail.body : <span className="text-gray-400">Aucun repas sélectionné.</span>}
      </pre>
      <div className="p-3 border-t border-gray-100 flex flex-wrap gap-2 justify-end">
        <button onClick={copy} disabled={!mail}
          className="px-3 py-1.5 rounded-lg text-sm font-medium text-blue-700 border border-blue-200 hover:bg-blue-50 transition disabled:opacity-40">
          {copied ? 'Texte copié' : 'Copier le texte'}
        </button>
        <a href={mail ? mail.mailto : undefined}
          aria-disabled={!mail}
          title="Ouvre l'application de messagerie de l'appareil (Outlook si c'est celle par défaut)"
          className={`px-3 py-1.5 rounded-lg text-sm font-medium text-blue-700 border border-blue-200 hover:bg-blue-50 transition ${mail ? '' : 'opacity-40 pointer-events-none'}`}>
          Autre messagerie
        </a>
        <a href={mail ? mail.outlook : undefined}
          target="_blank" rel="noopener noreferrer"
          aria-disabled={!mail}
          className={`px-3 py-1.5 rounded-lg text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 transition ${mail ? '' : 'opacity-40 pointer-events-none'}`}>
          ✉️ Ouvrir dans Outlook
        </a>
      </div>
    </div>
  );

  return (
    <div className={compact ? 'p-4 space-y-4' : 'p-6 space-y-4'}>
      {onWeekChange && (
        <div className={compact ? 'flex justify-center' : ''}>
          <WeekPicker weekStart={weekStart} onChange={onWeekChange} />
        </div>
      )}
      <div className={compact ? 'space-y-4' : 'grid lg:grid-cols-2 gap-4 items-start'}>
        {list}
        {preview}
      </div>
      <p className="text-xs text-gray-400">
        « Ouvrir dans Outlook » ouvre un nouveau message Outlook déjà rempli (connectez-vous à Outlook si besoin). Rien n'est envoyé tant que vous n'avez pas cliqué sur Envoyer.
      </p>
    </div>
  );
}
