import { describe, expect, it } from 'vitest';
import { createLoginRetries, type LoginRetries } from './turn-blocks';

const MINUTE = 60_000;

describe('createLoginRetries', () => {
  // Breaks if the wait after a refused retry stops growing, or grows past an
  // hour.
  it.each([
    { retries: 0, waitMs: 0 },
    { retries: 1, waitMs: 5 * MINUTE },
    { retries: 2, waitMs: 10 * MINUTE },
    { retries: 4, waitMs: 40 * MINUTE },
    { retries: 5, waitMs: 60 * MINUTE },
    { retries: 9, waitMs: 60 * MINUTE },
  ])('isDue_AfterRefusedRetries_$retries', ({ retries, waitMs }) => {
    const loginRetries = createLoginRetries();
    loginRetries.refused('s1', 1000);
    for (let retry = 0; retry < retries; retry++) {
      loginRetries.freed('s1');
      loginRetries.turnEnded('s1', 1001);
      loginRetries.refused('s1', 1000);
    }

    expect(loginRetries.isDue('s1', 1000 + waitMs)).toBe(false);
    expect(loginRetries.isDue('s1', 1000 + waitMs + 1)).toBe(true);
  });

  // Breaks if a refusal no login caused lengthens the wait, or drops it.
  it('refused_WithNoLoginBetween_KeepsTheWait', () => {
    const loginRetries = createLoginRetries();
    loginRetries.refused('s1', 1000);
    loginRetries.freed('s1');
    loginRetries.refused('s1', 2000);

    loginRetries.turnEnded('s1', 2001);
    loginRetries.refused('s1', 3000);

    expect(loginRetries.isDue('s1', 3000 + 5 * MINUTE)).toBe(false);
    expect(loginRetries.isDue('s1', 3000 + 5 * MINUTE + 1)).toBe(true);
  });

  it('refused_ReadBackOutOfOrder_KeepsTheWait', () => {
    const loginRetries = createLoginRetries();
    loginRetries.refused('s1', 1000);
    loginRetries.freed('s1');
    loginRetries.refused('s1', 3000);
    loginRetries.refused('s1', 5000);

    loginRetries.refused('s1', 3000);
    loginRetries.turnEnded('s1', 4000);
    loginRetries.turnEnded('s1', 5000);
    loginRetries.refused('s1', 5000);

    expect(loginRetries.isDue('s1', 5001)).toBe(false);
  });

  it.each<{
    by: string;
    at: number;
    isReset: boolean;
    end: (loginRetries: LoginRetries, at: number) => void;
  }>(
    [
      {
        by: 'turnEnded',
        end: (loginRetries: LoginRetries, at: number) => {
          loginRetries.turnEnded('s1', at);
          loginRetries.turnEnded('s1', 3000);
        },
      },
      {
        by: 'compacted',
        end: (loginRetries: LoginRetries, at: number) => {
          loginRetries.compacted('s1', at);
        },
      },
    ].flatMap((source) => [
      { ...source, at: 2000, isReset: false },
      { ...source, at: 2001, isReset: true },
    ]),
  )('$by at $at resets the wait: $isReset', ({ at, isReset, end }) => {
    const loginRetries = createLoginRetries();
    loginRetries.refused('s1', 1000);
    loginRetries.freed('s1');
    loginRetries.refused('s1', 2000);

    end(loginRetries, at);
    loginRetries.refused('s1', 3000);

    expect(loginRetries.isDue('s1', 3001)).toBe(isReset);
  });
});
