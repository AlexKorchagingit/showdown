/** Named confirmation so a stray tap cannot drop a player from a tournament. */
export function removeTournamentPlayerConfirm(nickname: string, tournamentTitle: string): string {
  const name = nickname.trim() || 'этого игрока';
  const title = tournamentTitle.trim() || 'этот турнир';
  return (
    `Удалить ${name} из турнира «${title}»?\n\n` +
    'Игрок пропадёт из списка. Все его входы, ребаи, аддоны, билеты и долги по этому турниру будут удалены из кассы.\n\n' +
    'Удаление выполнится только после подтверждения.'
  );
}
