import { describe, expect, it } from 'vitest';
import { parseWinterOn } from './winterTheme';

describe('winter theme', () => {
  it('reads only an explicit on flag', () => {
    expect(parseWinterOn({ on: true })).toBe(true);
    expect(parseWinterOn({ on: false })).toBe(false);
    expect(parseWinterOn({ on: 'true' })).toBe(false);
    expect(parseWinterOn(null)).toBe(false);
    expect(parseWinterOn({})).toBe(false);
  });
});
