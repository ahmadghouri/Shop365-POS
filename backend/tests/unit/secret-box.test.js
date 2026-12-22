const { seal, open } = require('../../src/lib/secret-box');

const options = { secret: 'a-secret-that-is-long-enough-for-tests-1234', purpose: 'shop365-key' };

describe('secret box', () => {
  it('opens what it sealed, with a new random result each time', () => {
    const first = seal('s365pos_FakeShop_secret', options);
    const second = seal('s365pos_FakeShop_secret', options);

    expect(first).not.toBe(second);
    expect(first).not.toContain('secret');
    expect(open(first, options)).toBe('s365pos_FakeShop_secret');
    expect(open(second, options)).toBe('s365pos_FakeShop_secret');
  });

  it.each([
    ['another secret', (sealed) => open(sealed, { ...options, secret: `${options.secret}x` })],
    ['another purpose', (sealed) => open(sealed, { ...options, purpose: 'other' })],
    [
      'changed data',
      // The first character of the data part: the last one can hold unused padding bits.
      (sealed) => {
        const parts = sealed.split('.');
        parts[3] = `${parts[3][0] === 'A' ? 'B' : 'A'}${parts[3].slice(1)}`;
        return open(parts.join('.'), options);
      },
    ],
    ['a broken value', () => open('v1.only-two', options)],
    ['an unknown version', (sealed) => open(sealed.replace(/^v1/, 'v2'), options)],
    ['nothing', () => open(null, options)],
  ])('gives null for %s', (_, attempt) => {
    expect(attempt(seal('text', options))).toBeNull();
  });
});
