import { normalizeChaseMode, withChaseMode } from './chase-mode.util';

describe('normalizeChaseMode', () => {
  it('keeps auto', () => {
    expect(normalizeChaseMode('auto')).toBe('auto');
  });

  it('defaults missing or unknown values to manual', () => {
    expect(normalizeChaseMode('manual')).toBe('manual');
    expect(normalizeChaseMode(undefined)).toBe('manual');
    expect(normalizeChaseMode('AUTO')).toBe('manual');
    expect(normalizeChaseMode('')).toBe('manual');
  });

  it('writes a safe chase mode onto a client record', () => {
    expect(withChaseMode<{ id: string; chaseMode?: unknown }>({ id: 'c1' }).chaseMode).toBe(
      'manual',
    );
    expect(
      withChaseMode<{ id: string; chaseMode?: unknown }>({ id: 'c1', chaseMode: 'auto' }).chaseMode,
    ).toBe('auto');
  });
});
