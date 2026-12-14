export type Suit = 'mysql' | 'mariadb' | 'postgresql' | 'sqlite';
export type Rank = 'A' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | 'J' | 'Q' | 'K';
export interface Card { rank: Rank; suit: Suit }
export type Outcome = 'blackjack' | 'win' | 'lose' | 'push';

export const SUITS: Suit[] = ['mysql', 'mariadb', 'postgresql', 'sqlite'];
export const RANKS: Rank[] = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

export const newDeck = (random: () => number = Math.random): Card[] => {
   const deck = SUITS.flatMap(suit => RANKS.map(rank => ({ rank, suit })));
   for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
   }
   return deck;
};

export const handValue = (cards: Card[]): number => {
   let total = 0;
   let aces = 0;
   for (const { rank } of cards) {
      if (rank === 'A') {
         aces++;
         total += 11;
      }
      else total += ['J', 'Q', 'K'].includes(rank) ? 10 : Number(rank);
   }
   while (total > 21 && aces--) total -= 10;
   return total;
};

export const isBlackjack = (cards: Card[]): boolean => cards.length === 2 && handValue(cards) === 21;

/** Draws from `deck` (mutated) while the hand is under 17 */
export const dealerPlay = (hand: Card[], deck: Card[]): Card[] => {
   const result = [...hand];
   while (handValue(result) < 17 && deck.length) result.push(deck.pop());
   return result;
};

export const outcome = (player: Card[], dealer: Card[]): Outcome => {
   const p = handValue(player);
   const d = handValue(dealer);
   if (p > 21) return 'lose';
   if (isBlackjack(player)) return isBlackjack(dealer) ? 'push' : 'blackjack';
   if (isBlackjack(dealer) || (d <= 21 && d > p)) return 'lose';
   return d === p ? 'push' : 'win';
};

/** A doubled hand counts twice; a push leaves the streak as it is */
export const nextStreak = (streak: number, result: Outcome, doubled: boolean): number => {
   if (result === 'lose') return 0;
   if (result === 'push') return streak;
   return streak + (doubled ? 2 : 1);
};

export const streakTitle = (streak: number): string | null => {
   if (streak >= 10) return 'Root access granted';
   if (streak >= 5) return 'DBA of the night';
   return null;
};

export const QUIPS: Record<Outcome, string[]> = {
   blackjack: ['SELECT * FROM jackpot', 'Primary key to success', 'COMMIT; and walk away'],
   win: ['Transaction committed', 'Query OK, 1 row affected', 'Index hit!', 'All constraints satisfied'],
   lose: ['Transaction rolled back', 'ERROR 1213: Deadlock found, you lose', 'Foreign key constraint fails', 'Connection reset by dealer'],
   push: ['Lock wait timeout exceeded', 'NULL = NULL? Nobody knows', '0 rows affected']
};

export const pickQuip = (result: Outcome, random: () => number = Math.random): string => {
   const list = QUIPS[result];
   return list[Math.floor(random() * list.length)];
};
