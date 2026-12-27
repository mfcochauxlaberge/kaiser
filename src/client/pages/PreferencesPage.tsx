import React, { useState } from 'react';
import { ArrowLeft, Check, Loader2, Palette, SlidersHorizontal } from 'lucide-react';
import type { Card, CardAppearance, UserProfile } from '../../shared/types';
import { apiUpdatePreferences } from '../api';
import { PlayingCard } from '../components/PlayingCard';

interface PreferencesPageProps {
  user: UserProfile;
  onUserUpdated: (user: UserProfile) => void;
  onBack: () => void;
}

const PREVIEW_CARDS: Card[] = [
  { suit: 'FR', rank: '0', id: '0FR' },
  { suit: 'RU', rank: '0', id: '0RU' },
  { suit: 'DE', rank: '0', id: '0DE' },
  { suit: 'EN', rank: '0', id: '0EN' },
];

const APPEARANCE_OPTIONS: Array<{
  id: CardAppearance;
  title: string;
  subtitle: string;
}> = [
  {
    id: 'classic',
    title: 'Classique',
    subtitle: 'Cartes vintage illustrées : Maréchal (+5), Tsar, Chancelier (-3) et Roi.',
  },
  {
    id: 'hockey',
    title: 'Hockey',
    subtitle: 'Logos dessinés à la main : Canadiens (+5), Maple Leafs, Bruins (-3) et Sénateurs.',
  },
  {
    id: 'elements',
    title: 'Éléments',
    subtitle: 'Dessins pleine carte : Sang (+5), Nature, Pollution (-3) et Ciel.',
  },
  {
    id: 'pokemon',
    title: 'Pokémon',
    subtitle: "Dracaufeu (+5), Florizarre, Ossatueur (-3) et Tortank, logos d'énergie classiques.",
  },
];

export const PreferencesPage: React.FC<PreferencesPageProps> = ({
  user,
  onUserUpdated,
  onBack,
}) => {
  const [selected, setSelected] = useState<CardAppearance>(user.appearance ?? 'classic');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSelectAppearance = async (appearance: CardAppearance) => {
    if (saving || appearance === selected) return;
    setSelected(appearance);
    setSaving(true);
    setError(null);
    setSavedNotice(null);
    try {
      const res = await apiUpdatePreferences({ appearance });
      onUserUpdated(res.user);
      setSavedNotice('Apparence enregistrée !');
      window.setTimeout(() => setSavedNotice(null), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible d'enregistrer les préférences.");
      setSelected(user.appearance ?? 'classic');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen friendly-bg pb-16">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 pt-6 space-y-6">
        {/* Top Bar */}
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 rounded-xl bg-white hover:bg-stone-100 border border-stone-200 px-4 py-2 text-sm font-bold text-stone-700 shadow-xs transition cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Retour
          </button>

          {savedNotice && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 border border-emerald-200 px-3 py-1 text-xs font-bold text-emerald-800">
              <Check className="w-3.5 h-3.5" />
              {savedNotice}
            </span>
          )}
          {saving && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-stone-100 border border-stone-200 px-3 py-1 text-xs font-semibold text-stone-600">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Enregistrement…
            </span>
          )}
        </div>

        {/* Page Title */}
        <div className="rounded-3xl bg-white/95 border border-stone-200/90 p-6 sm:p-8 shadow-lg shadow-stone-300/25 space-y-6">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-700 shrink-0">
              <SlidersHorizontal className="w-6 h-6" />
            </div>
            <div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-stone-900">
                Préférences
              </h1>
              <p className="text-sm text-stone-500">
                Personnalisez vos paramètres de jeu, {user.username}.
              </p>
            </div>
          </div>

          {error && (
            <div className="rounded-2xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700">
              {error}
            </div>
          )}

          {/* Section: Apparence */}
          <section className="space-y-4 pt-2 border-t border-stone-100">
            <div>
              <h2 className="font-display text-xl font-bold text-stone-900 flex items-center gap-2">
                <Palette className="w-5 h-5 text-teal-600" />
                Apparence des cartes
              </h2>
              <p className="text-xs sm:text-sm text-stone-500 mt-1">
                Lors d&apos;une partie, c&apos;est l&apos;apparence du joueur qui a créé le salon
                qui est utilisée pour toute la table.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {APPEARANCE_OPTIONS.map((opt) => {
                const isActive = selected === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={saving}
                    onClick={() => handleSelectAppearance(opt.id)}
                    className={`rounded-3xl border-2 p-5 text-left transition flex flex-col justify-between gap-4 cursor-pointer ${
                      isActive
                        ? 'bg-teal-50/70 border-teal-500 shadow-md shadow-teal-600/10'
                        : 'bg-stone-50/70 hover:bg-white border-stone-200 hover:border-stone-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="font-display text-xl font-bold text-stone-900">
                          {opt.title}
                        </div>
                        <p className="text-xs text-stone-500 mt-1">{opt.subtitle}</p>
                      </div>
                      <span
                        className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 border transition ${
                          isActive
                            ? 'bg-teal-600 border-teal-600 text-white'
                            : 'bg-white border-stone-300 text-transparent'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5" />
                      </span>
                    </div>

                    {/* Live card preview fan */}
                    <div className="rounded-2xl friendly-table border-2 border-[#c9a982] py-4 px-2 flex items-center justify-center">
                      {PREVIEW_CARDS.map((c, idx) => (
                        <div
                          key={c.id}
                          style={{
                            marginLeft: idx === 0 ? 0 : -14,
                            transform: `rotate(${(idx - 1.5) * 5}deg) translateY(${Math.abs(idx - 1.5) * 3}px)`,
                            zIndex: idx + 1,
                          }}
                        >
                          <PlayingCard
                            card={c}
                            size="sm"
                            appearance={opt.id}
                            isTrump={c.suit === 'FR'}
                          />
                        </div>
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
