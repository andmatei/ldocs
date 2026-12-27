import { describe, expect, it } from 'vitest';
import { shouldNotifyTabUpdate } from '../../src/extension/tab-filter.js';

describe('MV3 tab update filter (C2)', () => {
  it('ignores background tab updates and accepts only active tab URL or load completion', () => {
    expect(shouldNotifyTabUpdate({ active: false, windowId: 1 }, { status: 'complete' })).toBe(
      false,
    );
    expect(
      shouldNotifyTabUpdate({ active: false, windowId: 1 }, { url: 'https://gmail.com' }),
    ).toBe(false);
    expect(shouldNotifyTabUpdate({ active: true, windowId: 1 }, { title: 'Typing…' })).toBe(false);
    expect(
      shouldNotifyTabUpdate(
        { active: true, windowId: 1 },
        { url: 'https://docs.google.com/document/d/abc/edit' },
      ),
    ).toBe(true);
    expect(shouldNotifyTabUpdate({ active: true, windowId: 1 }, { status: 'complete' })).toBe(true);
  });
});
