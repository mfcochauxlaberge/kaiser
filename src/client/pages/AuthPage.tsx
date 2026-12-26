import React, { useState } from 'react';
import { LogIn, UserPlus, Sparkles, ShieldCheck } from 'lucide-react';
import type { UserProfile } from '../../shared/types';
import { apiLogin, apiRegister } from '../api';
import { SuitEmblem } from '../components/SuitEmblem';

interface AuthPageProps {
  pendingGameCode?: string | null;
  pendingPartyCode?: string | null;
  onAuthenticated: (user: UserProfile) => void;
}

export const AuthPage: React.FC<AuthPageProps> = ({
  pendingGameCode,
  pendingPartyCode,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res =
        mode === 'login'
          ? await apiLogin(username, password)
          : await apiRegister(username, password);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Une erreur est survenue.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 friendly-bg">
      <div className="w-full max-w-md">
        {/* Brand header */}
        <div className="text-center mb-7">
          <div className="inline-flex items-center justify-center gap-2 rounded-full bg-white border border-stone-200 px-4 py-1.5 shadow-xs mb-4">
            <SuitEmblem suit="FR" className="w-4 h-4" />
            <SuitEmblem suit="RU" className="w-4 h-4" />
            <span className="text-amber-700 text-xs font-bold tracking-wider uppercase">
              Entre amis
            </span>
            <SuitEmblem suit="DE" className="w-4 h-4" />
            <SuitEmblem suit="EN" className="w-4 h-4" />
          </div>
          <h1 className="font-display text-4xl sm:text-5xl font-extrabold text-stone-900 tracking-tight">
            <span className="text-teal-700">Kaiser</span>
          </h1>
          <p className="mt-2 text-stone-500 text-sm">
            Une bonne partie de cartes à 4, autour de la table
          </p>
        </div>

        {pendingGameCode && (
          <div className="mb-4 rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3 text-sm text-amber-900 flex items-center gap-2.5 shadow-xs">
            <ShieldCheck className="w-5 h-5 shrink-0 text-amber-600" />
            <span>
              Connectez-vous pour rejoindre la partie{' '}
              <strong className="font-mono tracking-wider text-stone-900">{pendingGameCode}</strong>.
            </span>
          </div>
        )}

        {pendingPartyCode && !pendingGameCode && (
          <div className="mb-4 rounded-2xl bg-indigo-50 border border-indigo-200 px-4 py-3 text-sm text-indigo-900 flex items-center gap-2.5 shadow-xs">
            <ShieldCheck className="w-5 h-5 shrink-0 text-indigo-600" />
            <span>
              Connectez-vous pour rejoindre l&apos;équipe compétitive{' '}
              <strong className="font-mono tracking-wider text-stone-900">{pendingPartyCode}</strong>.
            </span>
          </div>
        )}

        <div className="rounded-3xl bg-white/95 backdrop-blur-md border border-stone-200/90 p-6 sm:p-8 shadow-xl shadow-stone-300/30">
          {/* Tabs */}
          <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-stone-100 p-1 mb-6">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-bold transition cursor-pointer ${
                mode === 'login'
                  ? 'bg-white text-teal-800 shadow-xs'
                  : 'text-stone-500 hover:text-stone-800'
              }`}
            >
              <LogIn className="w-4 h-4" />
              Connexion
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-bold transition cursor-pointer ${
                mode === 'register'
                  ? 'bg-white text-teal-800 shadow-xs'
                  : 'text-stone-500 hover:text-stone-800'
              }`}
            >
              <UserPlus className="w-4 h-4" />
              Inscription
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="username"
                className="block text-xs font-bold uppercase tracking-wider text-stone-500 mb-1.5"
              >
                Nom d&apos;utilisateur
              </label>
              <input
                id="username"
                type="text"
                required
                minLength={3}
                maxLength={24}
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Ex. JeanTremblay"
                className="w-full rounded-2xl bg-stone-50 border border-stone-200 px-4 py-3 text-stone-900 placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-teal-500/40 focus:border-teal-500 transition"
              />
            </div>

            <div>
              <label
                htmlFor="password"
                className="block text-xs font-bold uppercase tracking-wider text-stone-500 mb-1.5"
              >
                Mot de passe
              </label>
              <input
                id="password"
                type="password"
                required
                minLength={4}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-2xl bg-stone-50 border border-stone-200 px-4 py-3 text-stone-900 placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-teal-500/40 focus:border-teal-500 transition"
              />
            </div>

            {error && (
              <div className="rounded-2xl bg-rose-50 border border-rose-200 px-4 py-2.5 text-sm text-rose-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-2xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white font-bold py-3.5 shadow-md shadow-teal-600/20 transition flex items-center justify-center gap-2 cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              {loading
                ? 'Chargement...'
                : mode === 'login'
                  ? 'Se connecter'
                  : 'Créer mon compte'}
            </button>
          </form>

          <p className="mt-5 text-center text-xs text-stone-400">
            Il faut être connecté pour créer, rejoindre ou regarder une partie.
          </p>
        </div>
      </div>
    </div>
  );
};
