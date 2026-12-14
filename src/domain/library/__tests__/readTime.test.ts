import { splitDuration } from '../readTime';

describe('@req HIS-05 splitDuration', () => {
  it('splits into whole hours and minutes, under a minute flagged', () => {
    expect(splitDuration(0)).toEqual({ under: true, hours: 0, minutes: 0 });
    expect(splitDuration(59_999)).toEqual({ under: true, hours: 0, minutes: 0 });
    expect(splitDuration(60_000)).toEqual({ under: false, hours: 0, minutes: 1 });
    expect(splitDuration(3 * 3_600_000 + 5 * 60_000 + 30_000)).toEqual({ under: false, hours: 3, minutes: 5 });
    expect(splitDuration(-5)).toEqual({ under: true, hours: 0, minutes: 0 });
  });
});
