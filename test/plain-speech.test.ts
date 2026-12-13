import { convertLatexToSpeakableText } from '../src/public/mathlive-ssr';

test('the documented server-side speech converter needs no browser class or window', () => {
  expect(typeof window).toBe('undefined');
  expect(globalThis.MathfieldElement).toBeUndefined();
  const result = convertLatexToSpeakableText('x+1');
  expect(result).not.toMatch(/<[^>]*>/);
  expect(result.trim()).toBe("'X' plus 1");
  expect(globalThis.MathfieldElement).toBeUndefined();
});
test('plain fraction speech has no generated pause or emphasis tags', () => {
  const result = convertLatexToSpeakableText('\\frac{x+1}{y+2}');
  expect(result).not.toMatch(/<(?:mark|break|emphasis|say-as)\b/);
  expect(result).toMatch(/fraction/i);
  expect(result).toMatch(/plus/);
});
test.each(['A <mark/> &amp; Ω', '<break/> &lt; &gt;'])(
  'plain literal text retains %s exactly',
  (text) => {
    const source = '\\text{' + text.replace(/&/g, '\\&') + '}';
    expect(convertLatexToSpeakableText(source).trim()).toBe(text);
  }
);

test('plain atomic powers retain their spoken mathematical form', () => {
  expect(convertLatexToSpeakableText('x^2')).toContain('squared');
});
