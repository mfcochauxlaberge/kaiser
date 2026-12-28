import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bot,
  CheckCircle2,
  Circle,
  Loader2,
  Target,
  User,
} from 'lucide-react';
import {
  QUEST_CATEGORY_LABELS,
  QUEST_CATEGORY_ORDER,
  QUESTS,
} from '../../shared/quests';
import { getRankForElo } from '../../shared/ranks';
import type { QuestsPageData } from '../../shared/types';
import { apiGetQuests } from '../api';
import { RankIcon } from '../components/RankBadge';

interface QuestsPageProps {
  entityType: 'user' | 'ai';
  entityId: string;
  currentUserId: string;
  onBack: () => void;
  onOpenProfile: (type: 'user' | 'ai', id: string) => void;
}

type QuestFilter = 'all' | 'unlocked' | 'todo';

export const QuestsPage: React.FC<QuestsPageProps> = ({
  entityType,
  entityId,
  currentUserId,
  onBack,
  onOpenProfile,
}) => {
  const [data, setData] = useState<QuestsPageData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<QuestFilter>('all');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    apiGetQuests(entityType, entityId)
      .then((res) => {
        if (active) setData(res.data);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Impossible de charger les quêtes.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [entityType, entityId]);

  const progressById = useMemo(() => {
    const map = new Map<string, QuestsPageData['quests'][number]>();
    if (data) {
      for (const q of data.quests) map.set(q.id, q);
    }
    return map;
  }, [data]);

  if (loading) {
    return (
      <div className="min-h-screen friendly-bg flex items-center justify-center p-4">
        <Loader2 className="w-8 h-8 text-teal-600 animate-spin" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen friendly-bg flex items-center justify-center p-4">
        <div className="max-w-md w-full rounded-3xl bg-white border border-stone-200 p-8 text-center shadow-xl space-y-4">
          <h2 className="font-display text-2xl font-bold text-stone-900">Quêtes introuvables</h2>
          <p className="text-sm text-stone-500">{error ?? 'Ce joueur est introuvable.'}</p>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 rounded-2xl bg-teal-600 hover:bg-teal-500 text-white font-bold px-5 py-2.5 transition cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Retour à l&apos;accueil
          </button>
        </div>
      </div>
    );
  }

  const isMe = data.entityType === 'user' && data.entityId === currentUserId;
  const completionPct =
    data.totalCount > 0 ? Math.round((data.completedCount / data.totalCount) * 100) : 0;

  return (
    <div className="min-h-screen friendly-bg pb-16">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-6 space-y-6">
        {/* Top bar */}
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 rounded-xl bg-white hover:bg-stone-100 border border-stone-200 px-4 py-2 text-sm font-bold text-stone-700 shadow-xs transition cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Retour
          </button>

          <button
            type="button"
            onClick={() => onOpenProfile(data.entityType, data.entityId)}
            className="inline-flex items-center gap-2 rounded-xl bg-white hover:bg-teal-50 border border-stone-200 hover:border-teal-300 px-4 py-2 text-sm font-bold text-stone-700 hover:text-teal-800 shadow-xs transition cursor-pointer"
          >
            {data.entityType === 'ai' ? <Bot className="w-4 h-4 text-indigo-600" /> : <User className="w-4 h-4 text-teal-600" />}
            Voir le profil
          </button>
        </div>

        {/* Header Card */}
        <div className="rounded-3xl bg-white/95 border border-stone-200/90 p-6 sm:p-7 shadow-lg shadow-stone-300/25 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-700 shrink-0">
                <Target className="w-6 h-6" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="font-display text-2xl sm:text-3xl font-bold text-stone-900">
                    {isMe ? 'Mes quêtes' : `Quêtes de ${data.entityName}`}
                  </h1>
                  <RankIcon rank={getRankForElo(data.elo)} className="w-6 h-6" />
                  {data.entityType === 'ai' && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 text-indigo-800 px-2.5 py-0.5 text-xs font-bold">
                      <Bot className="w-3.5 h-3.5" />
                      IA
                    </span>
                  )}
                </div>
                <p className="text-xs sm:text-sm text-stone-500 mt-0.5">
                  Les quêtes sont suivies en parties classées (mode pratique exclu).
                </p>
              </div>
            </div>

            <div className="text-right">
              <div className="font-mono text-2xl sm:text-3xl font-extrabold text-teal-800 leading-none">
                {data.completedCount}
                <span className="text-base text-stone-400 font-bold"> / {data.totalCount}</span>
              </div>
              <div className="text-xs font-bold text-stone-500 mt-1">
                {completionPct}% complétées
              </div>
            </div>
          </div>

          {/* Global Progress Bar */}
          <div className="space-y-1.5">
            <div className="h-3 rounded-full bg-stone-100 border border-stone-200/80 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-teal-500 to-emerald-500 transition-all duration-500"
                style={{ width: `${completionPct}%` }}
              />
            </div>
          </div>

          {/* Filter Pills */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="inline-flex gap-1 rounded-xl bg-stone-100 p-1 text-xs font-bold">
              {(
                [
                  { id: 'all', label: `Toutes (${data.totalCount})` },
                  { id: 'unlocked', label: `Débloquées (${data.completedCount})` },
                  { id: 'todo', label: `À faire (${data.totalCount - data.completedCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                    filter === tab.id
                      ? 'bg-white text-teal-800 shadow-xs'
                      : 'text-stone-500 hover:text-stone-800'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Quest Categories */}
        <div className="space-y-5">
          {QUEST_CATEGORY_ORDER.map((category) => {
            const catDefs = QUESTS.filter((q) => q.category === category);
            const catCompleted = catDefs.filter((q) => progressById.get(q.id)?.unlocked).length;
            const visibleDefs = catDefs.filter((q) => {
              const p = progressById.get(q.id);
              if (filter === 'unlocked') return Boolean(p?.unlocked);
              if (filter === 'todo') return !p?.unlocked;
              return true;
            });

            if (visibleDefs.length === 0) return null;

            return (
              <section
                key={category}
                className="rounded-3xl bg-white/95 border border-stone-200/90 p-5 sm:p-6 shadow-md shadow-stone-300/20 space-y-4"
              >
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-stone-100">
                  <h2 className="font-display text-xl font-bold text-stone-900">
                    {QUEST_CATEGORY_LABELS[category]}
                  </h2>
                  <span className="font-mono text-xs font-extrabold rounded-full bg-stone-100 border border-stone-200 text-stone-700 px-2.5 py-0.5">
                    {catCompleted} / {catDefs.length}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {visibleDefs.map((q) => {
                    const p = progressById.get(q.id);
                    const unlocked = Boolean(p?.unlocked);
                    const hasProgress =
                      p && p.targetValue !== null && p.currentValue !== null && p.targetValue > 0;
                    const clampedVal = hasProgress
                      ? Math.min(p.targetValue!, p.currentValue!)
                      : 0;
                    const pct = hasProgress
                      ? Math.min(100, Math.round((clampedVal / p.targetValue!) * 100))
                      : unlocked
                        ? 100
                        : 0;

                    return (
                      <div
                        key={q.id}
                        className={`rounded-2xl border p-4 flex flex-col justify-between gap-3 transition ${
                          unlocked
                            ? 'bg-emerald-50/70 border-emerald-200'
                            : 'bg-stone-50/80 border-stone-200/80'
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <div className="mt-0.5 shrink-0">
                            {unlocked ? (
                              <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                            ) : (
                              <Circle className="w-5 h-5 text-stone-300" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="font-bold text-stone-900 text-sm leading-snug">
                              {q.title}
                            </div>
                            <p className="text-xs text-stone-500 mt-0.5">{q.description}</p>
                          </div>
                        </div>

                        {hasProgress && (
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px] font-mono">
                              <span className={unlocked ? 'text-emerald-700 font-bold' : 'text-stone-600 font-semibold'}>
                                {clampedVal.toLocaleString('fr-CA')} / {p.targetValue!.toLocaleString('fr-CA')}
                                {q.progressUnit ? ` ${q.progressUnit}` : ''}
                              </span>
                              <span className="text-stone-400">{pct}%</span>
                            </div>
                            <div className="h-1.5 rounded-full bg-stone-200/80 overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  unlocked ? 'bg-emerald-500' : 'bg-teal-500'
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        )}

                        <div className="flex items-center justify-between gap-2 text-[11px] text-stone-400 pt-1 border-t border-stone-200/50">
                          <span>
                            Débloquée par{' '}
                            <strong className="text-stone-600">{p?.globalUnlockPct ?? 0}%</strong>{' '}
                            des joueurs
                          </span>
                          {unlocked && p?.unlockedAt ? (
                            <span className="text-emerald-700 font-semibold">
                              {new Date(p.unlockedAt).toLocaleDateString('fr-CA', {
                                day: 'numeric',
                                month: 'short',
                                year: 'numeric',
                              })}
                            </span>
                          ) : (
                            <span>Non débloquée</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
};
