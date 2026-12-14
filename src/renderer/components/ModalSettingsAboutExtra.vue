<template>
   <Teleport to="#window-content">
      <div id="about-extra" class="modal active">
         <a
            class="modal-overlay c-hand"
            aria-hidden="true"
            @click="emit('close')"
         />
         <div ref="trapRef" class="modal-container">
            <div class="modal-header pl-2">
               <div class="modal-title h6">
                  <div class="d-flex">
                     <img
                        :src="logo"
                        width="20"
                        height="20"
                        class="mr-1"
                        alt=""
                     >
                     <span class="cut-text">Antares' Gambling Den</span>
                  </div>
               </div>
               <a
                  v-button="'Close'"
                  class="btn btn-clear c-hand"
                  @click="emit('close')"
               />
            </div>
            <div class="modal-body">
               <div class="extra-table">
                  <div class="extra-scores">
                     <div
                        :key="milestone"
                        class="extra-streak"
                        :class="{'extra-streak--hot': streak >= 3, 'extra-streak--milestone': milestone > 0 && !!title}"
                     >
                        <BaseIcon icon-name="bolt" :size="16" />
                        <span>Win streak <strong>{{ streak }}</strong></span>
                     </div>
                     <div class="extra-best">
                        Best <strong>{{ best }}</strong>
                     </div>
                     <div v-if="title" class="extra-title">
                        {{ title }}
                     </div>
                  </div>
                  <div
                     v-if="rain.length"
                     class="extra-rain"
                     aria-hidden="true"
                  >
                     <BaseIcon
                        v-for="drop in rain"
                        :key="drop.id"
                        :icon-name="`brand:${drop.suit}`"
                        :size="drop.size"
                        :class="`extra-drop extra-card--${drop.suit}`"
                        :style="{left: `${drop.left}%`, animationDelay: `${drop.delay}s`, animationDuration: `${drop.duration}s`}"
                     />
                  </div>
                  <div
                     v-for="row in rows"
                     :key="row.key"
                     class="extra-row"
                  >
                     <div class="extra-row-head">
                        <span class="extra-label">{{ row.label }}</span>
                        <span
                           v-if="row.total !== null"
                           class="extra-total"
                           :class="{'extra-total--bust': row.total > 21}"
                        >{{ row.total }}</span>
                     </div>
                     <div class="extra-cards">
                        <div
                           v-for="(card, i) in row.cards"
                           :key="`${i}-${row.hideSecond && i === 1}`"
                           class="extra-card"
                           :class="[
                              row.hideSecond && i === 1 ? 'extra-card--back' : `extra-card--${card.suit}`,
                              {'extra-card--flip': row.key === 'dealer' && i === 1 && !row.hideSecond}
                           ]"
                           role="img"
                           :aria-label="row.hideSecond && i === 1 ? 'Hidden card' : `${card.rank} of ${suitNames[card.suit]}`"
                        >
                           <div v-if="row.hideSecond && i === 1" class="extra-back">
                              <img
                                 :src="backLogo"
                                 width="34"
                                 height="34"
                                 alt=""
                              >
                           </div>
                           <template v-else>
                              <span class="extra-corner">
                                 {{ card.rank }}
                                 <BaseIcon :icon-name="`brand:${card.suit}`" :size="12" />
                              </span>
                              <BaseIcon
                                 :icon-name="`brand:${card.suit}`"
                                 :size="38"
                                 class="extra-suit"
                              />
                              <span class="extra-corner extra-corner--bottom">
                                 {{ card.rank }}
                                 <BaseIcon :icon-name="`brand:${card.suit}`" :size="12" />
                              </span>
                           </template>
                        </div>
                     </div>
                  </div>
                  <div class="extra-result" aria-live="polite">
                     <template v-if="result">
                        <span class="extra-badge" :class="`extra-result--${result}`">{{ resultLabel }}</span>
                        <em class="extra-quip">“{{ quip }}”</em>
                     </template>
                  </div>
               </div>
            </div>
            <div class="modal-footer">
               <template v-if="!result">
                  <button
                     v-if="player.length === 2"
                     class="btn btn-dark d-inline-flex mr-2"
                     :disabled="dealerTurn"
                     @click="double"
                  >
                     <BaseIcon
                        icon-name="arrow-up"
                        class="mr-1"
                        :size="18"
                     />
                     <span>Double</span>
                  </button>
                  <button
                     class="btn btn-primary d-inline-flex mr-2"
                     :disabled="dealerTurn"
                     @click="hit"
                  >
                     <BaseIcon
                        icon-name="plus"
                        class="mr-1"
                        :size="18"
                     />
                     <span>Hit</span>
                  </button>
                  <button
                     class="btn btn-dark d-inline-flex"
                     :disabled="dealerTurn"
                     @click="stand"
                  >
                     <BaseIcon
                        icon-name="check"
                        class="mr-1"
                        :size="18"
                     />
                     <span>Stand</span>
                  </button>
               </template>
               <button
                  v-else
                  ref="againButton"
                  class="btn btn-primary d-inline-flex"
                  @click="deal()"
               >
                  <BaseIcon
                     icon-name="refresh"
                     class="mr-1"
                     :size="18"
                  />
                  <span>Deal again</span>
               </button>
            </div>
         </div>
      </div>
   </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, Ref, ref } from 'vue';

import BaseIcon from '@/components/BaseIcon.vue';
import { useFocusTrap } from '@/composables/useFocusTrap';
import { isKeyboardModality } from '@/libs/a11y/inputModality';
import { Card, handValue, isBlackjack, newDeck, nextStreak, Outcome, outcome, pickQuip, streakTitle, Suit, SUITS } from '@/libs/aboutExtra';
import { isReducedMotion } from '@/libs/reducedMotion';

const emit = defineEmits(['close']);

const { trapRef } = useFocusTrap();

const logo = require('../images/logo.svg');
const backLogo = require('../images/logo-light.svg');
const suitNames: Record<Suit, string> = { mysql: 'MySQL', mariadb: 'MariaDB', postgresql: 'PostgreSQL', sqlite: 'SQLite' };
const resultLabels: Record<Outcome, string> = { blackjack: 'Blackjack!', win: 'You win', lose: 'You lose', push: 'Push' };

const againButton: Ref<HTMLButtonElement> = ref(null);
const deck: Ref<Card[]> = ref([]);
const player: Ref<Card[]> = ref([]);
const dealer: Ref<Card[]> = ref([]);
const revealed = ref(false);
const result: Ref<Outcome | null> = ref(null);
const streak = ref(0);
const BEST_KEY = 'about-extra-best';
const best = ref(Number(localStorage.getItem(BEST_KEY)) || 0);
const doubled = ref(false);
const dealerTurn = ref(false);
const quip = ref('');
/** Bumped when the streak earns a new title: remounts the badge, which pulses */
const milestone = ref(0);
const rain: Ref<{ id: number; suit: Suit; left: number; delay: number; duration: number; size: number }[]> = ref([]);
const alive = ref(true);
let rainTimer: ReturnType<typeof setTimeout>;

const title = computed(() => streakTitle(streak.value));

const wait = (ms: number) => isReducedMotion() ? Promise.resolve() : new Promise(resolve => setTimeout(resolve, ms));

const startRain = () => {
   if (isReducedMotion()) return;
   rain.value = Array.from({ length: 28 }, (_, id) => ({
      id,
      suit: SUITS[id % SUITS.length],
      left: Math.random() * 94,
      delay: Math.random() * 0.8,
      duration: 1.4 + Math.random() * 0.9,
      size: 16 + Math.round(Math.random() * 14)
   }));
   clearTimeout(rainTimer);
   rainTimer = setTimeout(() => {
      rain.value = [];
   }, 3500);
};

// A lost hand that ended on the deal: the dealer had a natural
const resultLabel = computed(() => {
   if (result.value === 'lose' && player.value.length === 2 && isBlackjack(dealer.value)) return 'Dealer blackjack';
   if (result.value === 'win' && doubled.value) return 'Double win!';
   return resultLabels[result.value];
});

const rows = computed(() => [
   { key: 'dealer', label: 'Dealer', cards: dealer.value, hideSecond: !revealed.value, total: revealed.value ? handValue(dealer.value) : null },
   { key: 'player', label: 'You', cards: player.value, hideSecond: false, total: handValue(player.value) }
]);

/** The dealer flips the hidden card, then draws one card at a time up to 17 */
const finish = async (dealerPlays: boolean) => {
   revealed.value = true;
   if (dealerPlays) {
      dealerTurn.value = true;
      await wait(650);
      while (alive.value && handValue(dealer.value) < 17 && deck.value.length) {
         dealer.value = [...dealer.value, deck.value.pop()];
         await wait(650);
      }
      dealerTurn.value = false;
      if (!alive.value) return;
   }

   result.value = outcome(player.value, dealer.value);
   quip.value = pickQuip(result.value);
   const previousTitle = title.value;
   streak.value = nextStreak(streak.value, result.value, doubled.value);
   if (streak.value > best.value) {
      best.value = streak.value;
      localStorage.setItem(BEST_KEY, String(best.value));
   }
   if (title.value && title.value !== previousTitle) milestone.value++;
   if (result.value === 'blackjack') startRain();
   await nextTick();
   keepFocus(againButton.value);
};

/**
 * The focused button disappears when the buttons change: keep the focus inside the dialog,
 * on the next button only for keyboard users (no focus ring after a click)
 */
const keepFocus = (next: HTMLElement) => {
   if (document.activeElement !== document.body && trapRef.value?.contains(document.activeElement)) return;
   if (isKeyboardModality()) next?.focus();
   else trapRef.value?.focus();
};

/** `playable`: no natural on either side, so that the first hand does not open already decided */
const deal = (playable = false) => {
   const replay = !!result.value;
   for (;;) {
      deck.value = newDeck();
      player.value = [deck.value.pop(), deck.value.pop()];
      dealer.value = [deck.value.pop(), deck.value.pop()];
      if (!playable || !(isBlackjack(player.value) || isBlackjack(dealer.value))) break;
   }
   revealed.value = false;
   result.value = null;
   doubled.value = false;
   if (isBlackjack(player.value) || isBlackjack(dealer.value)) finish(false);
   else if (replay) nextTick(() => keepFocus(trapRef.value?.querySelector<HTMLElement>('.modal-footer .btn')));
};

const hit = () => {
   player.value = [...player.value, deck.value.pop()];
   if (handValue(player.value) > 21) finish(false);
};

const stand = () => finish(true);

/** One more card, then the hand is over; a win counts twice in the streak */
const double = () => {
   doubled.value = true;
   player.value = [...player.value, deck.value.pop()];
   finish(handValue(player.value) <= 21);
};

const onKey = (e: KeyboardEvent) => {
   if (e.key === 'Escape') emit('close');
};

deal(true);
window.addEventListener('keydown', onKey);

onBeforeUnmount(() => {
   alive.value = false;
   clearTimeout(rainTimer);
   window.removeEventListener('keydown', onKey);
});
</script>

<style lang="scss">
// Fixed colors, like a real table and real cards: they do not follow the theme
$felt: #1b6b3f;
$felt-dark: #0e3f24;
$card-ink: #1e2430;

#about-extra {
  .modal-container {
    max-width: 480px;
  }

  .extra-table {
    position: relative;
    padding: 0.8rem 1rem 0.4rem;
    border-radius: 10px;
    background: radial-gradient(ellipse at 50% 30%, $felt 0%, $felt-dark 100%);
    box-shadow: inset 0 0 0 3px rgba(0, 0, 0, 0.25), inset 0 0 24px rgba(0, 0, 0, 0.45);
    overflow: hidden;
    color: #f1f5ef;
  }

  .extra-scores {
    position: absolute;
    top: 0.7rem;
    right: 0.8rem;
    z-index: 1;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 0.25rem;
  }

  .extra-best {
    padding: 0 0.55rem;
    font-size: 0.7rem;
    opacity: 0.75;
  }

  .extra-title {
    padding: 0.05rem 0.5rem;
    border-radius: 4px;
    background: rgba(255, 211, 77, 0.18);
    color: #ffd34d;
    font-size: 0.7rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .extra-streak {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    padding: 0.1rem 0.55rem;
    border-radius: 999px;
    background: rgba(0, 0, 0, 0.3);
    font-size: 0.75rem;

    strong {
      font-size: 0.85rem;
    }

    &--hot {
      background: #c58b00;
      color: #fff;
    }

    &--milestone {
      animation: extra-pulse 0.6s ease-in-out 3;
    }
  }

  .extra-rain {
    position: absolute;
    inset: 0;
    z-index: 2;
    pointer-events: none;
  }

  .extra-drop {
    position: absolute;
    top: -40px;
    animation-name: extra-fall;
    animation-timing-function: ease-in;
    animation-fill-mode: both;
  }

  .extra-row {
    margin-bottom: 0.7rem;
  }

  .extra-row-head {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    margin-bottom: 0.35rem;
  }

  .extra-label {
    font-size: 0.75rem;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    opacity: 0.8;
  }

  .extra-total {
    min-width: 1.6rem;
    padding: 0 0.4rem;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.9);
    color: $card-ink;
    font-size: 0.75rem;
    font-weight: 700;
    text-align: center;

    &--bust {
      background: #d64545;
      color: #fff;
    }
  }

  .extra-cards {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
    min-height: 100px;
  }

  .extra-card {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 70px;
    height: 100px;
    border-radius: 7px;
    background: #fff;
    color: $card-ink;
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.4), 0 0 0 1px rgba(0, 0, 0, 0.08);
    animation: extra-deal 0.25s ease-out;

    // Brand-inspired, two warm and two cold so that the suits are told apart at a glance
    &--mysql { color: #d97400; }
    &--mariadb { color: #7a4a2a; }
    &--postgresql { color: #2c5282; }
    &--sqlite { color: #0b93d6; }
  }

  .extra-corner {
    position: absolute;
    top: 4px;
    left: 5px;
    display: flex;
    flex-direction: column;
    align-items: center;
    font-size: 0.85rem;
    font-weight: 700;
    line-height: 1;

    &--bottom {
      top: auto;
      left: auto;
      right: 5px;
      bottom: 4px;
      transform: rotate(180deg);
    }
  }

  .extra-back {
    position: absolute;
    inset: 5px;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 4px;
    background:
      repeating-linear-gradient(45deg, rgba(255, 255, 255, 0.07) 0 3px, transparent 3px 7px),
      repeating-linear-gradient(-45deg, rgba(255, 255, 255, 0.07) 0 3px, transparent 3px 7px),
      #d9482b;
  }

  .extra-card--flip {
    animation: extra-flip 0.35s ease-out;
  }

  .extra-result {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.3rem;
    height: 4rem;

    .extra-quip {
      font-size: 0.75rem;
      opacity: 0.85;
    }

    .extra-badge {
      display: inline-flex;
      align-items: center;
      height: 1.9rem;
      padding: 0 1.1rem;
      line-height: 1;
      border-radius: 999px;
      font-weight: 700;
      letter-spacing: 0.03em;
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.3);
      animation: extra-pop 0.25s ease-out;
    }
  }

  .extra-result--blackjack {
    background: linear-gradient(#ffd34d, #e0a100);
    color: #3a2a00;
  }

  .extra-result--win {
    background: #2fa463;
    color: #fff;
  }

  .extra-result--lose {
    background: #c94040;
    color: #fff;
  }

  .extra-result--push {
    background: #e9ecef;
    color: $card-ink;
  }
}

@keyframes extra-deal {
  from {
    opacity: 0;
    transform: translateY(-10px) rotate(-4deg);
  }
}

@keyframes extra-pop {
  from {
    opacity: 0;
    transform: scale(0.8);
  }
}

@keyframes extra-flip {
  from {
    transform: perspective(400px) rotateY(90deg);
  }
}

@keyframes extra-pulse {
  50% {
    transform: scale(1.15);
    box-shadow: 0 0 12px #ffd34d;
  }
}

@keyframes extra-fall {
  0% {
    opacity: 0;
    transform: translateY(0) rotate(0);
  }

  10% {
    opacity: 1;
  }

  100% {
    opacity: 0.8;
    transform: translateY(420px) rotate(320deg);
  }
}

:root[data-reduced-motion] #about-extra {
  .extra-card,
  .extra-badge,
  .extra-streak {
    animation: none;
  }
}
</style>
