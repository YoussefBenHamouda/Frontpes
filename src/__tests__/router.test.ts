import { describe, expect, it } from 'vitest';
import { buildHash, parseHash } from '@/lib/router';
import { DEFAULT_SECTION, isSectionAllowed } from '@/app/navigation';

describe('parseHash', () => {
  it('parses valid deep links', () => {
    expect(parseHash('#/incidents/INC-2041')).toEqual({ section: 'incidents', param: 'INC-2041' });
    expect(parseHash('#/grid/house_08')).toEqual({ section: 'grid', param: 'house_08' });
    expect(parseHash('#/home')).toEqual({ section: 'home', param: null });
  });

  it('treats an empty hash as an empty route', () => {
    expect(parseHash('')).toEqual({ section: '', param: null });
  });

  it('does not throw on a malformed escape and yields an empty route', () => {
    expect(() => parseHash('#/%E0%A4%A')).not.toThrow();
    const route = parseHash('#/%E0%A4%A');
    expect(route).toEqual({ section: '', param: null });
    // The app then falls back to the role default.
    expect(isSectionAllowed('supervisor', route.section)).toBe(false);
    expect(DEFAULT_SECTION.supervisor).toBe('grid');
  });

  it('keeps the section when only the param is malformed', () => {
    expect(parseHash('#/incidents/%E0%A4%A')).toEqual({ section: 'incidents', param: null });
  });

  it('round-trips through buildHash', () => {
    expect(parseHash(buildHash('grid', 'house 08'))).toEqual({ section: 'grid', param: 'house 08' });
  });
});

describe('role permissions', () => {
  it('only the admin keeps Test & Simulation', () => {
    expect(isSectionAllowed('admin', 'simulation')).toBe(true);
    expect(isSectionAllowed('supervisor', 'simulation')).toBe(false);
    expect(isSectionAllowed('client', 'simulation')).toBe(false);
  });
});
