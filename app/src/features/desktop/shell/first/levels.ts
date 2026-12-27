// How well somebody plays, in words: on the first visit, where nothing is known of it, and on the page about them.
import type { LevelName } from '@/api/types';

export const LEVEL_NAME: Readonly<Record<LevelName, string>> = { new: 'New to chess', beginner: 'Beginner', club: 'Club level', strong: 'Strong player', master: 'Master' };

/** The levels to choose from, with who is meant. The numbers are rapid ratings on Chess.com (docs/api.md). */
export const LEVELS: readonly { readonly level: LevelName; readonly says: string }[] = [
  { level: 'new', says: 'You are learning how the pieces move' },
  { level: 'beginner', says: 'You know the rules, up to a rating of 1000' },
  { level: 'club', says: 'You play regularly, 1000 to 1600' },
  { level: 'strong', says: 'You play in a club or in tournaments, 1600 to 2200' },
  { level: 'master', says: 'You have a title, or play like it' },
];
