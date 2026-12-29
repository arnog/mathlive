import { defaultColorMap } from '../src/core/color';

describe('defaultColorMap xcolor mixes', () => {
  test('honors a decimal mix percentage', () => {
    expect(defaultColorMap('red!20')).toBe('#f7d1ce');
    expect(defaultColorMap('red!20.5')).toBe('#f7cfcd');
    expect(defaultColorMap('red!20.5!black')).not.toBe(
      defaultColorMap('red!20!black')
    );
  });

  test('rejects a mix percentage that is not a number', () => {
    expect(defaultColorMap('red!abc')).toBeUndefined();
    expect(defaultColorMap('red!')).toBeUndefined();
    expect(defaultColorMap('red!20!black!abc')).toBeUndefined();
  });
});
