import { describe, expect, it } from 'vitest';

import {
   Card,
   dealerPlay,
   handValue,
   isBlackjack,
   newDeck,
   nextStreak,
   outcome,
   pickQuip,
   QUIPS,
   Rank,
   streakTitle,
   Suit
} from '../../../src/renderer/libs/aboutExtra';

const c = (rank: Rank, suit: Suit = 'mysql'): Card => ({ rank, suit });

describe('about extra', () => {
   it('builds a full shuffled deck', () => {
      const deck = newDeck();
      expect(deck).toHaveLength(52);
      expect(new Set(deck.map(card => card.rank + card.suit)).size).toBe(52);
      expect(newDeck(() => 0)).toEqual(newDeck(() => 0));
   });

   it('counts aces as 1 or 11', () => {
      expect(handValue([c('A'), c('A')])).toBe(12);
      expect(handValue([c('A'), c('K'), c('A')])).toBe(12);
      expect(handValue([c('A'), c('K')])).toBe(21);
      expect(handValue([c('K'), c('Q'), c('5')])).toBe(25);
      expect(handValue([c('A'), c('9'), c('A'), c('5')])).toBe(16);
   });

   it('detects a natural', () => {
      expect(isBlackjack([c('A'), c('K')])).toBe(true);
      expect(isBlackjack([c('7'), c('7'), c('7')])).toBe(false);
   });

   it('dealer draws to 17', () => {
      expect(handValue(dealerPlay([c('10'), c('6')], [c('5'), c('9')]))).toBe(25);
      expect(dealerPlay([c('10'), c('7')], [c('2')])).toHaveLength(2);
   });

   it('decides the outcome', () => {
      expect(outcome([c('K'), c('Q'), c('5')], [c('2'), c('3')])).toBe('lose');
      expect(outcome([c('A'), c('K')], [c('A'), c('Q')])).toBe('push');
      expect(outcome([c('A'), c('K')], [c('10'), c('9')])).toBe('blackjack');
      expect(outcome([c('10'), c('9')], [c('A'), c('J')])).toBe('lose');
      expect(outcome([c('10'), c('9')], [c('K'), c('Q'), c('5')])).toBe('win');
      expect(outcome([c('10'), c('8')], [c('10'), c('8')])).toBe('push');
      expect(outcome([c('10'), c('7')], [c('10'), c('8')])).toBe('lose');
      expect(outcome([c('7'), c('7'), c('7')], [c('A'), c('K')])).toBe('lose');
      expect(outcome([c('7'), c('7'), c('7')], [c('K'), c('6'), c('9')])).toBe('win');
   });

   it('dealer stands on soft 17', () => {
      expect(dealerPlay([c('A'), c('6')], [c('5')])).toHaveLength(2);
   });

   it('updates the streak', () => {
      expect(nextStreak(3, 'win', false)).toBe(4);
      expect(nextStreak(3, 'blackjack', false)).toBe(4);
      expect(nextStreak(3, 'win', true)).toBe(5);
      expect(nextStreak(3, 'lose', true)).toBe(0);
      expect(nextStreak(3, 'push', false)).toBe(3);
   });

   it('names long streaks', () => {
      expect(streakTitle(4)).toBeNull();
      expect(streakTitle(5)).toBe('DBA of the night');
      expect(streakTitle(9)).toBe('DBA of the night');
      expect(streakTitle(10)).toBe('Root access granted');
   });

   it('picks a dealer line for every outcome', () => {
      expect(pickQuip('lose', () => 0)).toBe(QUIPS.lose[0]);
      expect(pickQuip('push', () => 0.999)).toBe(QUIPS.push[QUIPS.push.length - 1]);
      for (const list of Object.values(QUIPS)) expect(list.length).toBeGreaterThan(1);
   });
});
