import React from 'react';
import { X, Sparkles } from 'lucide-react';
import { SuitEmblem } from './SuitEmblem';

interface RulesModalProps {
  open: boolean;
  onClose: () => void;
}

export const RulesModal: React.FC<RulesModalProps> = ({ open, onClose }) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/45 backdrop-blur-xs p-4">
      <div className="relative w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-3xl bg-[#fffdf9] border border-stone-200 p-6 shadow-2xl">
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 rounded-xl p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-800 transition cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-2.5 mb-4">
          <div className="p-2 rounded-2xl bg-amber-100 text-amber-700">
            <Sparkles className="w-5 h-5" />
          </div>
          <h2 className="font-display text-2xl font-bold text-stone-900">
            Règles du Kaiser
          </h2>
        </div>

        <div className="space-y-4 text-sm text-stone-600 leading-relaxed">
          <section>
            <h3 className="font-bold text-teal-700 mb-1">1. Le jeu de 32 cartes et les équipes</h3>
            <p>
              Le Kaiser se joue à <strong>4 joueurs</strong> formant <strong>2 équipes</strong> de partenaires assis face à face :
              <strong> Équipe A (Nord &amp; Sud)</strong> contre <strong>Équipe B (Est &amp; Ouest)</strong>.
              Le paquet comprend <strong>4 couleurs</strong> :
            </p>
            <div className="mt-2 flex flex-wrap gap-2 text-xs font-bold">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-red-50 border border-red-200 text-[#b91c1c] px-2.5 py-1">
                <SuitEmblem suit="FR" className="w-3.5 h-3.5" /> Rouge
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-green-50 border border-green-200 text-[#15803d] px-2.5 py-1">
                <SuitEmblem suit="RU" className="w-3.5 h-3.5" /> Vert
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-300 text-[#7c4a21] px-2.5 py-1">
                <SuitEmblem suit="DE" className="w-3.5 h-3.5" /> Brun
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 border border-blue-200 text-[#1d4ed8] px-2.5 py-1">
                <SuitEmblem suit="EN" className="w-3.5 h-3.5" /> Bleu
              </span>
            </div>
            <p className="mt-2">
              Chaque couleur contient les cartes de <strong>7</strong> (la plus forte) à <strong>1</strong>, ainsi qu&apos;une{' '}
              <strong>carte personnage (0)</strong> : le{' '}
              <span className="text-[#b91c1c] font-bold">Maréchal Rouge (+5 points)</span>, le{' '}
              <span className="text-[#7c4a21] font-bold">Chancelier Brun (-3 points)</span>, le{' '}
              <span className="text-[#15803d] font-bold">Tsar Vert</span> et le{' '}
              <span className="text-[#1d4ed8] font-bold">Roi Bleu</span>.
            </p>
          </section>

          <section>
            <h3 className="font-bold text-teal-700 mb-1">2. Les enchères (1 à 12)</h3>
            <p>
              Chaque joueur reçoit 8 cartes. À tour de rôle à partir de la gauche du donneur, chacun choisit une mise de{' '}
              <strong>1 à 12 points</strong>. Le <strong>premier joueur à parler ne peut pas passer</strong> ; les suivants
              (y compris le donneur) doivent <strong>passer</strong> ou miser <strong>strictement plus haut</strong> que la mise actuelle.
            </p>
          </section>

          <section>
            <h3 className="font-bold text-teal-700 mb-1">3. L&apos;atout défini par la 1re carte</h3>
            <p>
              Le joueur ayant la <strong>mise la plus haute</strong> entame la première levée.{' '}
              <strong>La couleur de cette première carte jouée devient automatiquement l&apos;atout</strong> pour toute la manche.
              Ensuite, il est <strong>obligatoire de fournir</strong> la couleur demandée si l&apos;on en possède.
            </p>
          </section>

          <section>
            <h3 className="font-bold text-teal-700 mb-1">4. Pointage et victoire à 40 points</h3>
            <ul className="list-disc list-inside space-y-1">
              <li>Chaque levée remportée vaut <strong>+1 point</strong>.</li>
              <li>Capturer le <strong>Maréchal Rouge</strong> rapporte <strong>+5 points</strong> ; capturer le <strong>Chancelier Brun</strong> retire <strong>-3 points</strong>.</li>
              <li>Si l&apos;équipe qui a misé atteint son contrat, elle inscrit ses points. Sinon, elle <strong>chute</strong> et perd le montant de sa mise.</li>
              <li>L&apos;équipe adverse inscrit toujours ses points récoltés.</li>
              <li>
                La première équipe à atteindre <strong>40 points</strong> avec un pointage supérieur à
                l&apos;adversaire remporte la partie. Si les deux équipes sont à égalité à 40 points ou
                plus, la partie continue jusqu&apos;à ce que l&apos;égalité soit brisée !
              </li>
            </ul>
          </section>

          <section>
            <h3 className="font-bold text-teal-700 mb-1">5. Temps de jeu, compétition et spectateurs</h3>
            <p>
              Chaque joueur dispose de <strong>10 minutes</strong> pour jouer son tour ; passé ce
              délai d&apos;inactivité, son équipe <strong>perd par forfait</strong>. À la fin
              d&apos;une manche, un chrono de <strong>30 secondes</strong> et un bouton{' '}
              <strong>Manche suivante</strong> permettent d&apos;enchaîner sans risque de forfait.
              Toutes les parties comptent pour le <strong>classement Elo</strong>, ajusté à la fin
              de chaque match.
            </p>
          </section>
        </div>

        <div className="mt-6 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-2xl bg-teal-600 hover:bg-teal-500 text-white font-bold px-5 py-2.5 transition cursor-pointer"
          >
            Compris !
          </button>
        </div>
      </div>
    </div>
  );
};
