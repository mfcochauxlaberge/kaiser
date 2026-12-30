export type QuestCategory =
  | 'games'
  | 'wins'
  | 'streaks'
  | 'bids'
  | 'feats'
  | 'speed'
  | 'margins'
  | 'close_wins'
  | 'comebacks'
  | 'ranks';

export interface QuestDefinition {
  id: string;
  category: QuestCategory;
  title: string;
  description: string;
  /** Target value for cumulative progress bars (null for one-shot feats) */
  target: number | null;
  /** Progress metric key when target !== null */
  progressMetric?: 'games' | 'wins' | 'bestStreak' | 'peakElo';
  /** Unit suffix for progress display */
  progressUnit?: string;
}

export const QUEST_CATEGORY_LABELS: Record<QuestCategory, string> = {
  games: 'Parties jouées',
  wins: 'Victoires',
  streaks: 'Séries de victoires',
  bids: 'Mises audacieuses',
  feats: 'Exploits',
  speed: 'Victoires éclair',
  margins: 'Écarts de points',
  close_wins: 'Fins serrées',
  comebacks: 'Remontadas',
  ranks: 'Rangs Elo',
};

export const QUEST_CATEGORY_ORDER: readonly QuestCategory[] = [
  'games',
  'wins',
  'streaks',
  'bids',
  'feats',
  'speed',
  'margins',
  'close_wins',
  'comebacks',
  'ranks',
];

export const QUESTS: readonly QuestDefinition[] = [
  // 1. Parties jouées (9)
  {
    id: 'games_1',
    category: 'games',
    title: 'Première donne',
    description: 'Compléter 1 partie classée.',
    target: 1,
    progressMetric: 'games',
  },
  {
    id: 'games_10',
    category: 'games',
    title: 'Habitué de la table',
    description: 'Compléter 10 parties classées.',
    target: 10,
    progressMetric: 'games',
  },
  {
    id: 'games_50',
    category: 'games',
    title: 'Soirées bien remplies',
    description: 'Compléter 50 parties classées.',
    target: 50,
    progressMetric: 'games',
  },
  {
    id: 'games_100',
    category: 'games',
    title: 'Centurion',
    description: 'Compléter 100 parties classées.',
    target: 100,
    progressMetric: 'games',
  },
  {
    id: 'games_200',
    category: 'games',
    title: 'Passionné',
    description: 'Compléter 200 parties classées.',
    target: 200,
    progressMetric: 'games',
  },
  {
    id: 'games_500',
    category: 'games',
    title: 'Vétéran du tapis',
    description: 'Compléter 500 parties classées.',
    target: 500,
    progressMetric: 'games',
  },
  {
    id: 'games_1000',
    category: 'games',
    title: 'Millénaire',
    description: 'Compléter 1 000 parties classées.',
    target: 1000,
    progressMetric: 'games',
  },
  {
    id: 'games_2000',
    category: 'games',
    title: 'Infatigable',
    description: 'Compléter 2 000 parties classées.',
    target: 2000,
    progressMetric: 'games',
  },
  {
    id: 'games_5000',
    category: 'games',
    title: 'Légende vivante',
    description: 'Compléter 5 000 parties classées.',
    target: 5000,
    progressMetric: 'games',
  },

  // 2. Victoires (8)
  {
    id: 'wins_1',
    category: 'wins',
    title: 'Première victoire',
    description: 'Remporter 1 partie classée.',
    target: 1,
    progressMetric: 'wins',
  },
  {
    id: 'wins_10',
    category: 'wins',
    title: 'Bon départ',
    description: 'Remporter 10 parties classées.',
    target: 10,
    progressMetric: 'wins',
  },
  {
    id: 'wins_50',
    category: 'wins',
    title: 'Valeur sûre',
    description: 'Remporter 50 parties classées.',
    target: 50,
    progressMetric: 'wins',
  },
  {
    id: 'wins_100',
    category: 'wins',
    title: 'Cent victoires',
    description: 'Remporter 100 parties classées.',
    target: 100,
    progressMetric: 'wins',
  },
  {
    id: 'wins_200',
    category: 'wins',
    title: 'Fin stratège',
    description: 'Remporter 200 parties classées.',
    target: 200,
    progressMetric: 'wins',
  },
  {
    id: 'wins_500',
    category: 'wins',
    title: 'Maître de la table',
    description: 'Remporter 500 parties classées.',
    target: 500,
    progressMetric: 'wins',
  },
  {
    id: 'wins_1000',
    category: 'wins',
    title: 'Grand conquérant',
    description: 'Remporter 1 000 parties classées.',
    target: 1000,
    progressMetric: 'wins',
  },
  {
    id: 'wins_2000',
    category: 'wins',
    title: 'Invincible',
    description: 'Remporter 2 000 parties classées.',
    target: 2000,
    progressMetric: 'wins',
  },

  // 3. Séries de victoires (3)
  {
    id: 'streak_3',
    category: 'streaks',
    title: 'Triplé',
    description: 'Remporter 3 parties classées de suite.',
    target: 3,
    progressMetric: 'bestStreak',
  },
  {
    id: 'streak_5',
    category: 'streaks',
    title: 'Main chaude',
    description: 'Remporter 5 parties classées de suite.',
    target: 5,
    progressMetric: 'bestStreak',
  },
  {
    id: 'streak_10',
    category: 'streaks',
    title: 'Inarrêtable',
    description: 'Remporter 10 parties classées de suite.',
    target: 10,
    progressMetric: 'bestStreak',
  },

  // 4. Mises audacieuses (5)
  {
    id: 'bid_8',
    category: 'bids',
    title: 'Prise de risque',
    description: 'Miser 8 et réussir la manche.',
    target: null,
  },
  {
    id: 'bid_9',
    category: 'bids',
    title: 'Coup de maître',
    description: 'Miser 9 et réussir la manche.',
    target: null,
  },
  {
    id: 'bid_10',
    category: 'bids',
    title: 'Dix sur dix',
    description: 'Miser 10 et réussir la manche.',
    target: null,
  },
  {
    id: 'bid_11',
    category: 'bids',
    title: 'Audace extrême',
    description: 'Miser 11 et réussir la manche.',
    target: null,
  },
  {
    id: 'bid_12',
    category: 'bids',
    title: 'Le pari ultime',
    description: 'Miser 12 et réussir la manche.',
    target: null,
  },

  // 5. Exploits (9)
  {
    id: 'grand_slam',
    category: 'feats',
    title: 'Grand chelem',
    description: "Remporter les 8 levées d'une même manche.",
    target: null,
  },
  {
    id: 'perfect_bids',
    category: 'feats',
    title: 'Sans faute',
    description: 'Gagner une partie en ayant réussi toutes ses mises (au moins 2 mises prises).',
    target: null,
  },
  {
    id: 'win_round_with_penalty',
    category: 'feats',
    title: 'Malgré le fardeau',
    description: 'Réussir sa mise et gagner la manche tout en ayant capturé le bonhomme brun (-3).',
    target: null,
  },
  {
    id: 'poison_gift_3',
    category: 'feats',
    title: 'Cadeau empoisonné',
    description: "Faire capturer le bonhomme brun (-3) à l'équipe adverse 3 manches de suite dans une même partie.",
    target: null,
  },
  {
    id: 'bonus_magnet',
    category: 'feats',
    title: 'Aimant à +5',
    description: "Capturer le bonhomme rouge (+5) à toutes les manches d'une partie gagnée.",
    target: null,
  },
  {
    id: 'claim_all_round',
    category: 'feats',
    title: 'Tout manger !',
    description: 'Terminer une manche en utilisant le bouton « Tout manger ».',
    target: null,
  },
  {
    id: 'no_red_round_win',
    category: 'feats',
    title: 'Main sans rouge',
    description: 'Gagner une manche sans avoir aucune carte rouge dans sa main de départ.',
    target: null,
  },
  {
    id: 'beat_red_arsenal',
    category: 'feats',
    title: "Briseur d'arsenal",
    description: 'Gagner une manche contre une équipe détenant les 5, 6, 7 rouges et le bonhomme rouge (+5).',
    target: null,
  },
  {
    id: 'modest_hand_win',
    category: 'feats',
    title: 'Main modeste',
    description: 'Gagner une manche sans avoir aucun 7 ni aucun bonhomme dans sa main de départ.',
    target: null,
  },

  // 6. Victoires éclair (3)
  {
    id: 'speed_6',
    category: 'speed',
    title: 'Partie rapide',
    description: 'Gagner une partie en 6 manches ou moins.',
    target: null,
  },
  {
    id: 'speed_5',
    category: 'speed',
    title: 'Victoire express',
    description: 'Gagner une partie en 5 manches ou moins.',
    target: null,
  },
  {
    id: 'speed_4',
    category: 'speed',
    title: 'Éclair foudroyant',
    description: 'Gagner une partie en 4 manches ou moins.',
    target: null,
  },

  // 7. Écarts de points (5)
  {
    id: 'margin_20',
    category: 'margins',
    title: 'Bel écart',
    description: "Gagner une partie avec au moins 20 points d'avance.",
    target: null,
  },
  {
    id: 'margin_30',
    category: 'margins',
    title: 'Victoire nette',
    description: "Gagner une partie avec au moins 30 points d'avance.",
    target: null,
  },
  {
    id: 'margin_40',
    category: 'margins',
    title: 'Domination',
    description: "Gagner une partie avec au moins 40 points d'avance.",
    target: null,
  },
  {
    id: 'margin_50',
    category: 'margins',
    title: 'Écrasante avance',
    description: "Gagner une partie avec au moins 50 points d'avance.",
    target: null,
  },
  {
    id: 'margin_60',
    category: 'margins',
    title: 'Sans pitié',
    description: "Gagner une partie avec au moins 60 points d'avance.",
    target: null,
  },

  // 8. Fins serrées (6)
  {
    id: 'close_opp_36',
    category: 'close_wins',
    title: 'Sur le fil',
    description: 'Gagner une partie contre un adversaire qui termine avec au moins 36 points.',
    target: null,
  },
  {
    id: 'close_opp_38',
    category: 'close_wins',
    title: 'Sous haute tension',
    description: 'Gagner une partie contre un adversaire qui termine avec au moins 38 points.',
    target: null,
  },
  {
    id: 'close_opp_40',
    category: 'close_wins',
    title: 'Photo finish',
    description: 'Gagner une partie contre un adversaire qui termine avec au moins 40 points.',
    target: null,
  },
  {
    id: 'close_opp_42',
    category: 'close_wins',
    title: 'Duel de titans',
    description: 'Gagner une partie contre un adversaire qui termine avec au moins 42 points.',
    target: null,
  },
  {
    id: 'win_by_1',
    category: 'close_wins',
    title: "Victoire d'un cheveu",
    description: "Gagner une partie par exactement 1 point d'avance.",
    target: null,
  },
  {
    id: 'david_vs_goliath',
    category: 'close_wins',
    title: 'David contre Goliath',
    description: "Gagner une partie contre une équipe ayant au moins 100 points Elo de moyenne de plus.",
    target: null,
  },

  // 8. Remontadas (5)
  {
    id: 'comeback_15',
    category: 'comebacks',
    title: 'Retour en force',
    description: 'Gagner une partie après avoir été mené par au moins 15 points.',
    target: null,
  },
  {
    id: 'comeback_20',
    category: 'comebacks',
    title: 'Remontée héroïque',
    description: 'Gagner une partie après avoir été mené par au moins 20 points.',
    target: null,
  },
  {
    id: 'comeback_25',
    category: 'comebacks',
    title: 'Miracle à la table',
    description: 'Gagner une partie après avoir été mené par au moins 25 points.',
    target: null,
  },
  {
    id: 'comeback_30',
    category: 'comebacks',
    title: 'Résurrection',
    description: 'Gagner une partie après avoir été mené par au moins 30 points.',
    target: null,
  },
  {
    id: 'comeback_negative',
    category: 'comebacks',
    title: 'Sorti des abysses',
    description: 'Gagner une partie après avoir eu un score négatif.',
    target: null,
  },

  // 9. Rangs Elo (4)
  {
    id: 'rank_or',
    category: 'ranks',
    title: "Éclat d'or",
    description: 'Atteindre le rang Or (1 340 Elo).',
    target: 1340,
    progressMetric: 'peakElo',
    progressUnit: 'Elo',
  },
  {
    id: 'rank_platine',
    category: 'ranks',
    title: 'Reflet de platine',
    description: 'Atteindre le rang Platine (1 400 Elo).',
    target: 1400,
    progressMetric: 'peakElo',
    progressUnit: 'Elo',
  },
  {
    id: 'rank_diamant',
    category: 'ranks',
    title: 'Sommet de diamant',
    description: 'Atteindre le rang Diamant (1 460 Elo).',
    target: 1460,
    progressMetric: 'peakElo',
    progressUnit: 'Elo',
  },
  {
    id: 'rank_diamant_noir',
    category: 'ranks',
    title: 'Diamant noir',
    description: 'Atteindre le rang Diamant noir (1 520 Elo).',
    target: 1520,
    progressMetric: 'peakElo',
    progressUnit: 'Elo',
  },
] as const;

export const TOTAL_QUESTS_COUNT = QUESTS.length;

export const QUEST_BY_ID: Record<string, QuestDefinition> = Object.fromEntries(
  QUESTS.map((q) => [q.id, q])
);
