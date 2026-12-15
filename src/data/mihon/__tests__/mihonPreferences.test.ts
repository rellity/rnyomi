import { mihonPreferences } from '../mihonPreferences';

describe('@req MHN-07 extension settings mapping', () => {
  it('maps switches, lists, multi-select lists and text fields, and skips the rest', () => {
    const { defs, values } = mihonPreferences([
      { type: 'switch', key: 's', title: '', value: 'yes' },
      { type: 'list', key: 'l', title: 'List', summary: '', value: 2, options: [{ value: '2', label: '' }] },
      { type: 'multi', key: 'm', title: 'Multi', value: 'not a list', options: [] },
      { type: 'text', key: 't', title: 'Text', value: null },
      { type: 'category', key: 'c', title: 'Header', value: null },
      { type: 'switch', key: '', title: 'No key', value: true },
    ]);
    expect(defs).toEqual([
      { type: 'switch', key: 's', title: 's', default: false },
      { type: 'list', key: 'l', title: 'List', options: [{ value: '2', label: '2' }], default: '2' },
      { type: 'multi', key: 'm', title: 'Multi', options: [], default: [] },
      { type: 'text', key: 't', title: 'Text', default: '' },
    ]);
    expect(values).toEqual({ s: false, l: '2', m: [], t: '' });
  });
});
