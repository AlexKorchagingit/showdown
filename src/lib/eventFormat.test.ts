import { describe, expect, it } from 'vitest';
import { eventFormatOf, isFreerollEvent } from './eventFormat';

describe('event format', () => {
  it('keeps an explicit choice even when the title says something else', () => {
    expect(eventFormatOf({ title: 'FREEROLL TEAM BATTLE', eventFormat: 'regular' })).toBe('regular');
    expect(eventFormatOf({ title: 'FRIDAY', eventFormat: 'team' })).toBe('team');
    expect(isFreerollEvent({ title: 'DEEPSTACK', eventFormat: 'freeroll' })).toBe(true);
  });

  it('reads older nights from the title and the bounty flag', () => {
    expect(eventFormatOf({ title: 'FREEROLL TEAM BATTLE' })).toBe('team');
    expect(eventFormatOf({ title: 'FREEROLL' })).toBe('freeroll');
    expect(eventFormatOf({ title: 'CHILL OUT', isBounty: true })).toBe('knockout');
    expect(eventFormatOf({ title: 'BOUNTY HUNTER' })).toBe('knockout');
    expect(eventFormatOf({ title: 'BOSS NIGHT' })).toBe('boss');
    expect(eventFormatOf({ title: 'BOSS BOUNTY' })).toBe('boss');
    expect(eventFormatOf({ title: 'FINAL OF NOVEMBER' })).toBe('final');
    expect(eventFormatOf({ title: 'FINAL OF OCTOBER' })).toBe('final');
    expect(eventFormatOf({ title: 'DEEPSTACK' })).toBe('regular');
  });

  it('keeps an explicit final choice', () => {
    expect(eventFormatOf({ title: 'DEEPSTACK', eventFormat: 'final' })).toBe('final');
  });

  it('keeps an explicit Mystery choice and does not treat it as knockout bounty', () => {
    expect(eventFormatOf({ title: 'BOUNTY HUNTER', eventFormat: 'mystery' })).toBe('mystery');
    expect(eventFormatOf({ title: 'MYSTERY', isBounty: true })).toBe('knockout');
  });

  it('treats the saved final mark as the final format without a database enum', () => {
    expect(eventFormatOf({
      title: 'FINAL OF NOVEMBER',
      eventFormat: 'regular',
    })).toBe('regular');
    expect(eventFormatOf({
      title: 'FINAL OF NOVEMBER',
      eventFormat: 'regular',
      features: ['[[final]]'],
    })).toBe('final');
    expect(eventFormatOf({
      title: 'FRIDAY',
      eventFormat: 'boss',
      features: ['[[final]]'],
    })).toBe('boss');
  });
});
