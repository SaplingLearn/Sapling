/** "1 card", "3 cards"; `many` for an irregular plural ("2 quizzes").
 *  The one copy: the calendar, flashcards and study guides each had their own. */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
