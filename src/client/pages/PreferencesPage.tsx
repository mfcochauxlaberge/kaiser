import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Eye,
  KeyRound,
  Layers,
  Loader2,
  Palette,
  SlidersHorizontal,
  User,
  X,
} from 'lucide-react';
import {
  type Card,
  type CardAppearance,
  type Rank,
  type Suit,
  SUIT_NAMES_FR,
  type TableStyle,
  type UserProfile,
} from '../../shared/types';
import { apiUpdatePassword, apiUpdatePreferences, apiUpdateUsername } from '../api';
import { PlayingCard } from '../components/PlayingCard';
import { SuitEmblem } from '../components/SuitEmblem';
import {
  getTabletopSurfaceClass,
  TABLE_STYLE_OPTIONS,
  TabletopDecor,
} from '../components/TabletopDecor';

const ALL_SUITS: Suit[] = ['FR', 'RU', 'DE', 'EN'];
const ALL_RANKS: Rank[] = ['0', '7', '6', '5', '4', '3', '2', '1'];

interface PreferencesPageProps {
  user: UserProfile;
  onUserUpdated: (user: UserProfile) => void;
  onBack: () => void;
}

const PREVIEW_CARDS: Card[] = [
  { suit: 'FR', rank: '0', id: '0FR' },
  { suit: 'EN', rank: '7', id: '7EN' },
  { suit: 'DE', rank: '0', id: '0DE' },
  { suit: 'RU', rank: '5', id: '5RU' },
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
    id: 'high-contrast',
    title: 'Contraste élevé',
    subtitle: 'Style classique sur fond blanc pur avec couleurs plus vives et bordures colorées par sorte.',
  },
  {
    id: 'traditional',
    title: 'Traditionnel',
    subtitle: 'Cartes à jouer classiques : Cœur rouge (+5), Trèfle vert, Pique brun (-3) et Carreau bleu.',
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
  {
    id: 'fruits',
    title: 'Fruits',
    subtitle: 'Illustrations dessinées à la main : Pomme (+5), Kiwi, Noix de coco (-3) et Bleuet.',
  },
  {
    id: 'wildlife',
    title: 'Faune du Québec',
    subtitle: 'Illustrations naturalistes : Cardinal (+5), Grenouille, Castor (-3) et Geai bleu.',
  },
  {
    id: 'gems',
    title: 'Pierres précieuses',
    subtitle: 'Gemmes facettées à la main : Rubis (+5), Émeraude, Ambre (-3) et Saphir.',
  },
  {
    id: 'cosmos',
    title: 'Cosmos',
    subtitle: 'Astronomie rétro illustrée : Mars (+5), Comète, Astéroïde (-3) et Neptune.',
  },
  {
    id: 'seasons',
    title: 'Saisons',
    subtitle: "Estampes botaniques : Feuille d'érable (+5), Fougère, Pomme de pin (-3) et Flocon.",
  },
  {
    id: 'medieval',
    title: 'Médiéval',
    subtitle: 'Enluminures fantasy : Dragon (+5), Potion, Coffre piégé (-3) et Cristal magique.',
  },
];

export const PreferencesPage: React.FC<PreferencesPageProps> = ({
  user,
  onUserUpdated,
  onBack,
}) => {
  const [selected, setSelected] = useState<CardAppearance>(user.appearance ?? 'classic');
  const [selectedTable, setSelectedTable] = useState<TableStyle>(user.tableStyle ?? 'classic');
  const [preselectCard, setPreselectCard] = useState<boolean>(user.preselectCard ?? true);
  const [savingAppearance, setSavingAppearance] = useState(false);
  const [savingTable, setSavingTable] = useState(false);
  const [savingPreselect, setSavingPreselect] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [appearanceError, setAppearanceError] = useState<string | null>(null);
  const [tableError, setTableError] = useState<string | null>(null);
  const [previewAppearance, setPreviewAppearance] = useState<CardAppearance | null>(null);
  const [previewTableStyle, setPreviewTableStyle] = useState<TableStyle | null>(null);
  const [previewTrump, setPreviewTrump] = useState(false);

  const hasOpenModal = Boolean(previewAppearance || previewTableStyle);

  useEffect(() => {
    if (!hasOpenModal) return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPreviewAppearance(null);
        setPreviewTableStyle(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
    };
  }, [hasOpenModal]);

  const previewOption = previewAppearance
    ? APPEARANCE_OPTIONS.find((opt) => opt.id === previewAppearance) ?? null
    : null;

  const previewTableOption = previewTableStyle
    ? TABLE_STYLE_OPTIONS.find((opt) => opt.id === previewTableStyle) ?? null
    : null;

  // Username change state
  const [usernameInput, setUsernameInput] = useState(user.username);
  const [savingUsername, setSavingUsername] = useState(false);
  const [usernameError, setUsernameError] = useState<string | null>(null);
  const [usernameSuccess, setUsernameSuccess] = useState<string | null>(null);

  // Password change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  const handleSelectAppearance = async (appearance: CardAppearance) => {
    if (savingAppearance || appearance === selected) return;
    setSelected(appearance);
    setSavingAppearance(true);
    setAppearanceError(null);
    setSavedNotice(null);
    try {
      const res = await apiUpdatePreferences({ appearance });
      onUserUpdated(res.user);
      setSavedNotice('Apparence enregistrée !');
      window.setTimeout(() => setSavedNotice(null), 3000);
    } catch (err) {
      setAppearanceError(
        err instanceof Error ? err.message : "Impossible d'enregistrer les préférences."
      );
      setSelected(user.appearance ?? 'classic');
    } finally {
      setSavingAppearance(false);
    }
  };

  const handleSelectTableStyle = async (tableStyle: TableStyle) => {
    if (savingTable || tableStyle === selectedTable) return;
    setSelectedTable(tableStyle);
    setSavingTable(true);
    setTableError(null);
    setSavedNotice(null);
    try {
      const res = await apiUpdatePreferences({ tableStyle });
      onUserUpdated(res.user);
      setSavedNotice('Table de jeu enregistrée !');
      window.setTimeout(() => setSavedNotice(null), 3000);
    } catch (err) {
      setTableError(
        err instanceof Error ? err.message : "Impossible d'enregistrer la table de jeu."
      );
      setSelectedTable(user.tableStyle ?? 'classic');
    } finally {
      setSavingTable(false);
    }
  };

  const handleTogglePreselect = async () => {
    if (savingPreselect) return;
    const next = !preselectCard;
    setPreselectCard(next);
    setSavingPreselect(true);
    setAppearanceError(null);
    setSavedNotice(null);
    try {
      const res = await apiUpdatePreferences({ preselectCard: next });
      onUserUpdated(res.user);
      setSavedNotice(
        next ? 'Pré-sélection des cartes activée !' : 'Pré-sélection des cartes désactivée.'
      );
      window.setTimeout(() => setSavedNotice(null), 3000);
    } catch (err) {
      setAppearanceError(
        err instanceof Error ? err.message : "Impossible d'enregistrer les préférences."
      );
      setPreselectCard(user.preselectCard ?? true);
    } finally {
      setSavingPreselect(false);
    }
  };

  const handleUsernameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = usernameInput.trim();
    if (savingUsername || !trimmed || trimmed === user.username) return;
    setSavingUsername(true);
    setUsernameError(null);
    setUsernameSuccess(null);
    try {
      const res = await apiUpdateUsername(trimmed);
      onUserUpdated(res.user);
      setUsernameInput(res.user.username);
      setUsernameSuccess("Nom d'utilisateur mis à jour !");
      window.setTimeout(() => setUsernameSuccess(null), 3500);
    } catch (err) {
      setUsernameError(
        err instanceof Error ? err.message : "Impossible de modifier le nom d'utilisateur."
      );
    } finally {
      setSavingUsername(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingPassword) return;
    setPasswordError(null);
    setPasswordSuccess(null);

    if (!currentPassword || !newPassword || !confirmPassword) {
      setPasswordError('Veuillez remplir tous les champs.');
      return;
    }
    if (newPassword.length < 4) {
      setPasswordError('Le nouveau mot de passe doit contenir au moins 4 caractères.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('Les nouveaux mots de passe ne correspondent pas.');
      return;
    }

    setSavingPassword(true);
    try {
      await apiUpdatePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordSuccess('Mot de passe modifié avec succès !');
      window.setTimeout(() => setPasswordSuccess(null), 4000);
    } catch (err) {
      setPasswordError(
        err instanceof Error ? err.message : 'Impossible de modifier le mot de passe.'
      );
    } finally {
      setSavingPassword(false);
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
          {(savingAppearance || savingTable) && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-stone-100 border border-stone-200 px-3 py-1 text-xs font-semibold text-stone-600">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Enregistrement…
            </span>
          )}
        </div>

        {/* Main Card */}
        <div className="rounded-3xl bg-white/95 border border-stone-200/90 p-6 sm:p-8 shadow-lg shadow-stone-300/25 space-y-8">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-700 shrink-0">
              <SlidersHorizontal className="w-6 h-6" />
            </div>
            <div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-stone-900">
                Préférences
              </h1>
              <p className="text-sm text-stone-500">
                Personnalisez vos paramètres de jeu et votre compte, {user.username}.
              </p>
            </div>
          </div>

          {/* Section: Jouabilité */}
          <section className="space-y-4 pt-4 border-t border-stone-100">
            <div>
              <h2 className="font-display text-xl font-bold text-stone-900 flex items-center gap-2">
                <SlidersHorizontal className="w-5 h-5 text-teal-600" />
                Jouabilité
              </h2>
              <p className="text-xs sm:text-sm text-stone-500 mt-1">
                Ajustez le comportement de vos cartes pendant une partie.
              </p>
            </div>

            <div className="rounded-2xl bg-stone-50/80 border border-stone-200 p-4 flex items-center justify-between gap-4 max-w-xl">
              <div className="min-w-0">
                <div className="text-sm font-bold text-stone-900">
                  Pré-sélectionner ma carte d&apos;avance
                </div>
                <p className="text-xs text-stone-500 mt-0.5">
                  Dès que la 1re carte d&apos;une levée est posée, cliquez sur une carte légale
                  pendant le tour des autres joueurs pour la jouer automatiquement à votre tour.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={preselectCard}
                disabled={savingPreselect}
                onClick={handleTogglePreselect}
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border-2 transition-colors cursor-pointer disabled:opacity-60 ${
                  preselectCard
                    ? 'bg-teal-600 border-teal-600'
                    : 'bg-stone-300 border-stone-300'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                    preselectCard ? 'translate-x-5' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>
          </section>

          {/* Section: Nom d'utilisateur */}
          <section className="space-y-4 pt-4 border-t border-stone-100">
            <div>
              <h2 className="font-display text-xl font-bold text-stone-900 flex items-center gap-2">
                <User className="w-5 h-5 text-teal-600" />
                Nom d&apos;utilisateur
              </h2>
              <p className="text-xs sm:text-sm text-stone-500 mt-1">
                Ce nom est affiché dans les salons, les parties et le classement Elo (3 à 24
                caractères).
              </p>
            </div>

            {usernameError && (
              <div className="rounded-2xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700">
                {usernameError}
              </div>
            )}
            {usernameSuccess && (
              <div className="rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm font-medium text-emerald-800 flex items-center gap-2">
                <Check className="w-4 h-4 shrink-0" />
                {usernameSuccess}
              </div>
            )}

            <form
              onSubmit={handleUsernameSubmit}
              className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 max-w-xl"
            >
              <input
                type="text"
                value={usernameInput}
                onChange={(e) => setUsernameInput(e.target.value)}
                minLength={3}
                maxLength={24}
                autoComplete="username"
                className="flex-1 rounded-2xl bg-stone-50 border border-stone-200 px-4 py-3 text-sm font-medium text-stone-900 placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-teal-500/40 focus:border-teal-500"
              />
              <button
                type="submit"
                disabled={
                  savingUsername ||
                  !usernameInput.trim() ||
                  usernameInput.trim() === user.username
                }
                className="rounded-2xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-sm font-bold px-6 py-3 shadow-xs transition inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {savingUsername ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Enregistrement…
                  </>
                ) : (
                  'Enregistrer'
                )}
              </button>
            </form>
          </section>

          {/* Section: Apparence */}
          <section className="space-y-4 pt-6 border-t border-stone-100">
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

            {appearanceError && (
              <div className="rounded-2xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700">
                {appearanceError}
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-3">
              {APPEARANCE_OPTIONS.map((opt) => {
                const isActive = selected === opt.id;
                return (
                  <div
                    key={opt.id}
                    className={`rounded-2xl border-2 p-2.5 sm:p-3 transition flex flex-col justify-between gap-2 ${
                      isActive
                        ? 'bg-teal-50/75 border-teal-500 shadow-sm shadow-teal-600/10'
                        : 'bg-stone-50/70 hover:bg-white border-stone-200 hover:border-stone-300'
                    }`}
                  >
                    <button
                      type="button"
                      disabled={savingAppearance}
                      onClick={() => handleSelectAppearance(opt.id)}
                      className="text-left flex flex-col gap-2 cursor-pointer disabled:opacity-60"
                    >
                      <div className="flex items-center justify-between gap-1.5 min-w-0">
                        <span className="font-display text-sm sm:text-[15px] font-bold text-stone-900 truncate">
                          {opt.title}
                        </span>
                        <span
                          className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 border transition ${
                            isActive
                              ? 'bg-teal-600 border-teal-600 text-white'
                              : 'bg-white border-stone-300 text-transparent'
                          }`}
                        >
                          <Check className="w-3 h-3" />
                        </span>
                      </div>

                      {/* Compact live mini card fan */}
                      <div
                        className={`relative rounded-xl ${getTabletopSurfaceClass(selectedTable, true)} py-2 px-1 flex items-center justify-center overflow-hidden`}
                      >
                        {PREVIEW_CARDS.map((c, idx) => (
                          <div
                            key={c.id}
                            style={{
                              marginLeft: idx === 0 ? 0 : -8,
                              transform: `rotate(${(idx - 1.5) * 5}deg) translateY(${Math.abs(idx - 1.5) * 2}px)`,
                              zIndex: idx + 1,
                            }}
                          >
                            <PlayingCard
                              card={c}
                              size="xs"
                              appearance={opt.id}
                            />
                          </div>
                        ))}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setPreviewTrump(false);
                        setPreviewAppearance(opt.id);
                      }}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-white hover:bg-stone-100 border border-stone-200 px-2.5 py-1.5 text-xs font-bold text-stone-700 transition cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5 text-teal-600" />
                      Voir
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Section: Table de jeu */}
          <section className="space-y-4 pt-6 border-t border-stone-100">
            <div>
              <h2 className="font-display text-xl font-bold text-stone-900 flex items-center gap-2">
                <Layers className="w-5 h-5 text-teal-600" />
                Table de jeu
              </h2>
              <p className="text-xs sm:text-sm text-stone-500 mt-1">
                Lors d&apos;une partie, la table jouée est celle choisie par l&apos;hôte du salon.
              </p>
            </div>

            {tableError && (
              <div className="rounded-2xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700">
                {tableError}
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3">
              {TABLE_STYLE_OPTIONS.map((opt) => {
                const isActive = selectedTable === opt.id;
                return (
                  <div
                    key={opt.id}
                    className={`rounded-2xl border-2 p-2.5 sm:p-3 transition flex flex-col justify-between gap-2 ${
                      isActive
                        ? 'bg-teal-50/75 border-teal-500 shadow-sm shadow-teal-600/10'
                        : 'bg-stone-50/70 hover:bg-white border-stone-200 hover:border-stone-300'
                    }`}
                  >
                    <button
                      type="button"
                      disabled={savingTable}
                      onClick={() => handleSelectTableStyle(opt.id)}
                      className="text-left flex flex-col gap-2 cursor-pointer disabled:opacity-60"
                    >
                      <div className="flex items-center justify-between gap-1.5 min-w-0">
                        <div className="min-w-0 flex items-center gap-1.5">
                          <span className="font-display text-sm sm:text-[15px] font-bold text-stone-900 truncate">
                            {opt.title}
                          </span>
                          {opt.isDefault && (
                            <span className="hidden sm:inline-flex rounded-full bg-stone-200/80 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-stone-600 shrink-0">
                              Défaut
                            </span>
                          )}
                        </div>
                        <span
                          className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 border transition ${
                            isActive
                              ? 'bg-teal-600 border-teal-600 text-white'
                              : 'bg-white border-stone-300 text-transparent'
                          }`}
                        >
                          <Check className="w-3 h-3" />
                        </span>
                      </div>

                      {/* Live miniature tabletop preview */}
                      <div
                        className={`relative h-24 sm:h-28 rounded-xl ${getTabletopSurfaceClass(opt.id, true)} overflow-hidden flex items-center justify-center`}
                      >
                        <TabletopDecor style={opt.id} compact />
                        {/* Miniature 4-card trick cross */}
                        <div className="relative z-10 w-16 h-14 flex items-center justify-center">
                          <div className="absolute -top-0.5 left-1/2 -translate-x-1/2 w-4 h-5.5 rounded-[3px] bg-white border border-stone-300 shadow-xs flex items-center justify-center text-[8px] font-black text-red-600">
                            7
                          </div>
                          <div className="absolute top-1/2 left-1 -translate-y-1/2 w-4 h-5.5 rounded-[3px] bg-white border border-stone-300 shadow-xs flex items-center justify-center text-[8px] font-black text-blue-600">
                            6
                          </div>
                          <div className="absolute top-1/2 right-1 -translate-y-1/2 w-4 h-5.5 rounded-[3px] bg-white border border-stone-300 shadow-xs flex items-center justify-center text-[8px] font-black text-emerald-700">
                            5
                          </div>
                          <div className="absolute -bottom-0.5 left-1/2 -translate-x-1/2 w-4 h-5.5 rounded-[3px] bg-white border border-stone-300 shadow-xs flex items-center justify-center text-[8px] font-black text-amber-800">
                            0
                          </div>
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setPreviewTableStyle(opt.id)}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-white hover:bg-stone-100 border border-stone-200 px-2.5 py-1.5 text-xs font-bold text-stone-700 transition cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5 text-teal-600" />
                      Voir
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Section: Mot de passe */}
          <section className="space-y-4 pt-6 border-t border-stone-100">
            <div>
              <h2 className="font-display text-xl font-bold text-stone-900 flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-teal-600" />
                Changer de mot de passe
              </h2>
              <p className="text-xs sm:text-sm text-stone-500 mt-1">
                Choisissez un nouveau mot de passe d&apos;au moins 4 caractères.
              </p>
            </div>

            {passwordError && (
              <div className="rounded-2xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700">
                {passwordError}
              </div>
            )}
            {passwordSuccess && (
              <div className="rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm font-medium text-emerald-800 flex items-center gap-2">
                <Check className="w-4 h-4 shrink-0" />
                {passwordSuccess}
              </div>
            )}

            <form onSubmit={handlePasswordSubmit} className="space-y-3.5 max-w-md">
              <div>
                <label className="block text-xs font-bold text-stone-600 mb-1.5">
                  Mot de passe actuel
                </label>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  autoComplete="current-password"
                  placeholder="••••••••"
                  className="w-full rounded-2xl bg-stone-50 border border-stone-200 px-4 py-3 text-sm text-stone-900 placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-teal-500/40 focus:border-teal-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-stone-600 mb-1.5">
                  Nouveau mot de passe
                </label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  autoComplete="new-password"
                  minLength={4}
                  maxLength={100}
                  placeholder="••••••••"
                  className="w-full rounded-2xl bg-stone-50 border border-stone-200 px-4 py-3 text-sm text-stone-900 placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-teal-500/40 focus:border-teal-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-stone-600 mb-1.5">
                  Confirmer le nouveau mot de passe
                </label>
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  minLength={4}
                  maxLength={100}
                  placeholder="••••••••"
                  className="w-full rounded-2xl bg-stone-50 border border-stone-200 px-4 py-3 text-sm text-stone-900 placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-teal-500/40 focus:border-teal-500"
                />
              </div>

              <div className="pt-1">
                <button
                  type="submit"
                  disabled={
                    savingPassword || !currentPassword || !newPassword || !confirmPassword
                  }
                  className="rounded-2xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-sm font-bold px-6 py-3 shadow-xs transition inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  {savingPassword ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Modification…
                    </>
                  ) : (
                    'Modifier le mot de passe'
                  )}
                </button>
              </div>
            </form>
          </section>
        </div>
      </div>

      {/* Full-Deck Appearance Preview Modal */}
      {previewOption && (
        <div
          className="fixed inset-0 z-50 bg-stone-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overscroll-contain touch-none"
          onClick={() => setPreviewAppearance(null)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="appearance-preview-title"
        >
          <div
            className="w-full max-w-3xl max-h-[90dvh] rounded-3xl bg-white border border-stone-200 shadow-2xl flex flex-col overflow-hidden touch-auto"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-3 px-4 sm:px-6 py-4 border-b border-stone-100">
              <div className="min-w-0">
                <h3
                  id="appearance-preview-title"
                  className="font-display text-xl sm:text-2xl font-bold text-stone-900"
                >
                  {previewOption.title}
                </h3>
                <p className="text-xs sm:text-sm text-stone-500 mt-0.5">
                  {previewOption.subtitle}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewAppearance(null)}
                aria-label="Fermer l'aperçu"
                className="w-9 h-9 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-600 flex items-center justify-center shrink-0 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body: All 32 cards (4 suits x 8 ranks) */}
            <div className="flex-1 overflow-y-auto overscroll-contain touch-pan-y p-3 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-stone-500">
                  Les 32 cartes du jeu (0 et 7 à 1)
                </span>
                <label className="inline-flex items-center gap-2 text-xs font-bold text-stone-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={previewTrump}
                    onChange={(e) => setPreviewTrump(e.target.checked)}
                    className="rounded border-stone-300 text-teal-600 focus:ring-teal-500 cursor-pointer"
                  />
                  Aperçu atout
                </label>
              </div>

              <div
                className={`relative rounded-2xl ${getTabletopSurfaceClass(selectedTable, true)} p-3 sm:p-4 space-y-4 overflow-hidden`}
              >
                <TabletopDecor style={selectedTable} />
                {ALL_SUITS.map((suit) => (
                  <div key={suit} className="relative z-10 space-y-2">
                    <div className="inline-flex items-center gap-1.5 rounded-full bg-white/90 border border-stone-200/80 px-2.5 py-0.5 text-xs font-bold text-stone-800 shadow-2xs">
                      <SuitEmblem suit={suit} appearance={previewOption.id} className="w-4 h-4" />
                      <span>{SUIT_NAMES_FR[suit]}</span>
                    </div>
                    <div className="grid grid-cols-4 sm:grid-cols-8 gap-2 justify-items-center">
                      {ALL_RANKS.map((rank) => {
                        const card: Card = { suit, rank, id: `${rank}${suit}` };
                        return (
                          <PlayingCard
                            key={card.id}
                            card={card}
                            size="md"
                            isTrump={previewTrump}
                            appearance={previewOption.id}
                          />
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Modal Footer */}
            <div className="flex items-center justify-end gap-2.5 px-4 sm:px-6 py-3.5 border-t border-stone-100 bg-stone-50/70">
              <button
                type="button"
                onClick={() => setPreviewAppearance(null)}
                className="rounded-xl bg-white hover:bg-stone-100 border border-stone-200 px-4 py-2 text-sm font-bold text-stone-700 transition cursor-pointer"
              >
                Fermer
              </button>
              {selected === previewOption.id ? (
                <span className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-100 border border-emerald-200 px-4 py-2 text-sm font-bold text-emerald-800">
                  <Check className="w-4 h-4" />
                  Apparence active
                </span>
              ) : (
                <button
                  type="button"
                  disabled={savingAppearance}
                  onClick={async () => {
                    await handleSelectAppearance(previewOption.id);
                    setPreviewAppearance(null);
                  }}
                  className="rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white px-4 py-2 text-sm font-bold shadow-xs transition cursor-pointer"
                >
                  Choisir cette apparence
                </button>
              )}
            </div>
          </div>
        </div>
      )}
      {/* Large Tabletop Preview Modal */}
      {previewTableOption && (
        <div
          className="fixed inset-0 z-50 bg-stone-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overscroll-contain touch-none"
          onClick={() => setPreviewTableStyle(null)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="table-preview-title"
        >
          <div
            className="w-full max-w-2xl max-h-[90dvh] rounded-3xl bg-white border border-stone-200 shadow-2xl flex flex-col overflow-hidden touch-auto"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-3 px-4 sm:px-6 py-4 border-b border-stone-100">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h3
                    id="table-preview-title"
                    className="font-display text-xl sm:text-2xl font-bold text-stone-900"
                  >
                    {previewTableOption.title}
                  </h3>
                  {previewTableOption.isDefault && (
                    <span className="rounded-full bg-stone-100 border border-stone-200 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-stone-600">
                      Par défaut
                    </span>
                  )}
                </div>
                <p className="text-xs sm:text-sm text-stone-500 mt-0.5">
                  {previewTableOption.subtitle}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewTableStyle(null)}
                aria-label="Fermer l'aperçu"
                className="w-9 h-9 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-600 flex items-center justify-center shrink-0 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body: Full-scale tabletop sample with active card deck */}
            <div className="p-4 sm:p-6">
              <div
                className={`relative h-[320px] sm:h-[380px] rounded-[1.75rem] ${getTabletopSurfaceClass(previewTableOption.id)} overflow-hidden flex items-center justify-center`}
              >
                <TabletopDecor style={previewTableOption.id} />

                {/* Sample 4-card trick using the player's currently active card appearance */}
                <div className="relative z-10 w-56 h-56 flex items-center justify-center">
                  <div className="absolute top-0 left-1/2 -translate-x-1/2">
                    <PlayingCard
                      card={{ suit: 'FR', rank: '7', id: '7FR' }}
                      size="sm"
                      appearance={selected}
                    />
                  </div>
                  <div className="absolute left-0 top-1/2 -translate-y-1/2">
                    <PlayingCard
                      card={{ suit: 'EN', rank: '6', id: '6EN' }}
                      size="sm"
                      appearance={selected}
                    />
                  </div>
                  <div className="absolute right-0 top-1/2 -translate-y-1/2">
                    <PlayingCard
                      card={{ suit: 'RU', rank: '5', id: '5RU' }}
                      size="sm"
                      appearance={selected}
                    />
                  </div>
                  <div className="absolute bottom-0 left-1/2 -translate-x-1/2">
                    <PlayingCard
                      card={{ suit: 'DE', rank: '0', id: '0DE' }}
                      size="sm"
                      appearance={selected}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="flex items-center justify-end gap-2.5 px-4 sm:px-6 py-3.5 border-t border-stone-100 bg-stone-50/70">
              <button
                type="button"
                onClick={() => setPreviewTableStyle(null)}
                className="rounded-xl bg-white hover:bg-stone-100 border border-stone-200 px-4 py-2 text-sm font-bold text-stone-700 transition cursor-pointer"
              >
                Fermer
              </button>
              {selectedTable === previewTableOption.id ? (
                <span className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-100 border border-emerald-200 px-4 py-2 text-sm font-bold text-emerald-800">
                  <Check className="w-4 h-4" />
                  Table active
                </span>
              ) : (
                <button
                  type="button"
                  disabled={savingTable}
                  onClick={async () => {
                    await handleSelectTableStyle(previewTableOption.id);
                    setPreviewTableStyle(null);
                  }}
                  className="rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white px-4 py-2 text-sm font-bold shadow-xs transition cursor-pointer"
                >
                  Choisir cette table
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
