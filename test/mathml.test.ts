import { convertLatexToMathMl } from '../src/formats/conversion';

test.each(['\\ne', '\\neq'])(
  '%s exports a literal inequality sign',
  (command) => {
    expect(convertLatexToMathMl(`a${command} b`)).toBe(
      '<mrow><mi>a</mi><mo>≠</mo><mi>b</mi></mrow>'
    );
  }
);
