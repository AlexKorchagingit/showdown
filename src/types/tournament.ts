export interface Participant {
  id: string;
  /** Real `users.id` when the seat is bound to a club account; null for guests. */
  userId?: string | null;
  nickname: string;
  rating: number;
  /** Finishing place (1 = winner). Set when tournament results are entered. */
  place?: number;
  /** Knockouts scored in a bounty event; awarded as extra rating on close. */
  knockouts?: number;
  /** Rubies granted once when the tournament is closed. */
  rubiesAwarded?: number;
  /** Admin note from tournament cashier, shown in a closed lobby. */
  comment?: string;
  /**
   * True once an admin ticks «пришёл» in the lobby.
   * Missing / false = signed up, not in the cashier yet.
   */
  arrived?: boolean;
  /** Head-shot from the joined `users.equipped_avatar` column. */
  equippedAvatar?: string;
  /**
   * TEAM BATTLE partner seat identity (`users.id` or `guest-…`).
   * Mutual A↔B pairs only; omitted / empty means the player is solo.
   */
  teamPartnerId?: string;
  /**
   * Arrived on time: this seat's starting stack on the timer is 50% larger.
   * Chips stay in the average even after the player busts.
   */
  stackBoost?: boolean;
  /** Boss format: randomly marked seat (about one per nine arrivals). */
  isBoss?: boolean;
  /**
   * Team 1–6 on the one-off FREEROLL TEAM BATTLE of 13 Oct 2026.
   * Other tournaments leave this empty.
   */
  squadNo?: number;
  /** Informational points an admin types for that one-off. They are not rating. */
  squadPoints?: number;
  /** Server seat version. A stale edit does not overwrite a newer one. */
  rosterRevision?: number;
  /** When this seat was created. Signup order for the lobby waitlist. */
  joinedAt?: string;
  /**
   * Random table box 1–27 on final-format nights (3 tables × 9).
   * Assigned on the server when an admin marks the player arrived.
   */
  drawBox?: number;
}

export interface TournamentStaffMember {
  role: string;
  name: string;
  hours: number;
  minutes: number;
}

export interface TournamentDealer {
  name: string;
  hours: number;
  minutes: number;
  /** ISO timestamp of when this hours row was logged / last changed. */
  loggedAt?: string;
  /** Admin note for this dealer row. */
  comment?: string;
}

export const DEFAULT_STAFF_ROLES = ['Админ', 'Дилер 1', 'Дилер 2', 'Дилер 3'] as const;

export function createEmptyStaff(): TournamentStaffMember[] {
  return DEFAULT_STAFF_ROLES.map((role) => ({
    role,
    name: '',
    hours: 0,
    minutes: 0,
  }));
}

/** Global field size for every tournament (list, lobby, mocks, create form). */
export const DEFAULT_TOTAL_SEATS = 27;

export interface Tournament {
  id: string;
  title: string;
  imageUrl: string;
  address: string;
  startDate: string;
  startTime: string;
  totalSeats: number;
  guarantee: number;
  /**
   * Planner base for the overlay screen. Empty means the live guarantee is the base.
   * Saving it does not rewrite points of a closed tournament.
   */
  overlayBase?: number;
  /** Points added for each player above the series average. Rebuy is half, addon a quarter. */
  overlayPerHead?: number;
  /** Clock the cards actually started, `HH:MM`. Empty until the cashier fills it. */
  playedStart?: string;
  /** Clock the tournament finished or is aimed at, `HH:MM`. */
  playedEnd?: string;
  /** Finish forecasts written about every two hours, oldest first. */
  finishForecasts?: { at: string; end: string }[];
  about: string;
  features: string[];
  /** Occupied seats. Empty until this event's roster is opened, unless a screen asked for every roster. */
  participants: Participant[];
  /** True after this event's seats were loaded, including an empty field. */
  rosterLoaded?: boolean;
  /** Seat count from the list snapshot, used before the roster is loaded. */
  occupiedCount?: number;
  arrivedCount?: number;
  /** Optional finishing table; statistic finalists also read displayed team place. */
  results?: Participant[];
  lateRegUntil: string;
  /** Catalog name of the blind ladder (display / fallback lookup). */
  blindStructure: string;
  /** Catalog id of the blind ladder. The Poker Timer binds through this, not the event title. */
  blindStructureId?: string;
  stackSize: number;
  levelDuration: string;
  /** Past / finished only when an admin has closed the tournament. */
  isClosed: boolean;
  /** Knockout / bounty format: extra rating for knockouts on close. */
  isBounty?: boolean;
  /** Admin choice: regular, knockout, freeroll, team, boss or final. Older nights leave this empty. */
  eventFormat?: 'regular' | 'knockout' | 'freeroll' | 'team' | 'boss' | 'final' | 'mystery';
  /** Hidden by an admin: players do not see it in the Tournaments tab. */
  hidden?: boolean;
  /** True after finishing places / rating awards have been submitted. */
  resultsEntered?: boolean;
  /** True after ruby payouts were written to player balances (once per event). */
  rubiesDistributed?: boolean;
  /** Admin-only note filled when closing the tournament. */
  adminSecretComment?: string;
  /** Dealers / admin hours logged at close. */
  staff?: TournamentStaffMember[];
  /** Dealers who worked the event (shown in a closed lobby). */
  dealers?: TournamentDealer[];
}
