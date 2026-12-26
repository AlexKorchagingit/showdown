export const EVENT_FORMATS = ['regular', 'knockout', 'freeroll', 'team', 'boss', 'final', 'mystery'] as const;

export type EventFormat = (typeof EVENT_FORMATS)[number];

export const EVENT_FORMAT_LABEL: Record<EventFormat, string> = {
  regular: 'Обычный',
  knockout: 'Нокаут',
  freeroll: 'Freeroll',
  team: 'Team Battle',
  boss: 'BOSS',
  final: 'Финал',
  mystery: 'Mystery',
};

export function isEventFormat(value: unknown): value is EventFormat {
  return (
    value === 'regular' ||
    value === 'knockout' ||
    value === 'freeroll' ||
    value === 'team' ||
    value === 'boss' ||
    value === 'final' ||
    value === 'mystery'
  );
}

/**
 * The live database still rejects event_format = 'final' until the migration runs.
 * This bullet is a normal feature string the server already accepts.
 */
export const FINAL_FORMAT_FEATURE = '[[final]]';

export function hasFinalFormatFeature(features: readonly string[] | null | undefined): boolean {
  return Boolean(features?.includes(FINAL_FORMAT_FEATURE));
}

export function withFinalFormatFeature(features: readonly string[]): string[] {
  return hasFinalFormatFeature(features) ? [...features] : [...features, FINAL_FORMAT_FEATURE];
}

export function withoutFinalFormatFeature(features: readonly string[]): string[] {
  return features.filter((line) => line !== FINAL_FORMAT_FEATURE);
}

export type FormatSource = {
  eventFormat?: string | null;
  isBounty?: boolean;
  title?: string;
  blindStructure?: string;
  features?: readonly string[] | null;
};

/** Saved choice wins. Older nights are read from the bounty flag and the title. */
export function eventFormatOf(tournament: FormatSource | null | undefined): EventFormat {
  if (!tournament) return 'regular';
  if (
    isEventFormat(tournament.eventFormat) &&
    tournament.eventFormat !== 'regular' &&
    tournament.eventFormat !== 'final'
  ) {
    return tournament.eventFormat;
  }
  if (hasFinalFormatFeature(tournament.features) || tournament.eventFormat === 'final') return 'final';
  if (isEventFormat(tournament.eventFormat)) return tournament.eventFormat;
  const text = `${tournament.title ?? ''} ${tournament.blindStructure ?? ''}`;
  if (/team battle/i.test(text)) return 'team';
  if (/boss/i.test(text)) return 'boss';
  if (/final\s+of/i.test(text)) return 'final';
  if (tournament.isBounty === true) return 'knockout';
  if (/freeroll/i.test(text)) return 'freeroll';
  if (/bounty/i.test(text)) return 'knockout';
  return 'regular';
}

/** Monthly final: random seats on three tables of nine. */
export function isFinalFormat(tournament: FormatSource | null | undefined): boolean {
  return eventFormatOf(tournament) === 'final';
}

/** Boss nights can still pay knockouts when the bounty flag / title says so. */
export function formatUsesBounty(tournament: FormatSource | null | undefined): boolean {
  if (!tournament) return false;
  const format = eventFormatOf(tournament);
  if (format === 'knockout') return true;
  if (format === 'boss') {
    return (
      tournament.isBounty === true ||
      /bounty/i.test(`${tournament.title ?? ''} ${tournament.blindStructure ?? ''}`)
    );
  }
  return false;
}

export function isFreerollEvent(tournament: FormatSource | null | undefined): boolean {
  return eventFormatOf(tournament) === 'freeroll';
}

export function isKnockoutFormat(tournament: FormatSource | null | undefined): boolean {
  return eventFormatOf(tournament) === 'knockout';
}

export function isMysteryFormat(tournament: FormatSource | null | undefined): boolean {
  return eventFormatOf(tournament) === 'mystery';
}
