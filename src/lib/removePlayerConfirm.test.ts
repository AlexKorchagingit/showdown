import { describe, expect, it } from 'vitest';
import { removeTournamentPlayerConfirm } from './removePlayerConfirm';

describe('remove tournament player confirmation', () => {
  it('names the player and the tournament and warns about cashier rows', () => {
    const copy = removeTournamentPlayerConfirm(' Atlas ', 'FREEROLL');
    expect(copy).toContain('Удалить Atlas из турнира «FREEROLL»?');
    expect(copy).toContain('Все его входы, ребаи, аддоны, билеты и долги');
    expect(copy).toContain('Удаление выполнится только после подтверждения.');
  });

  it('still asks when the nickname or title is blank', () => {
    expect(removeTournamentPlayerConfirm('  ', '')).toContain('этого игрока');
    expect(removeTournamentPlayerConfirm('  ', '')).toContain('этот турнир');
  });
});
