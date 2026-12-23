import { convertLatexToSpeakableText } from '../src/public/mathlive-ssr';

function equalSpeech(latex: string, speech: string) {
  test(latex, () => {
    expect(convertLatexToSpeakableText(latex).trim()).toBe(speech);
  });
}

describe('SPEAKABLE TEXT', () => {
  beforeAll(() => {
    // The speech options are read from the `MathfieldElement` class, which
    // is not available outside of the browser
    (globalThis as any).MathfieldElement = {
      textToSpeechRules: 'mathlive',
      textToSpeechMarkup: '',
    };
  });
  afterAll(() => {
    delete (globalThis as any).MathfieldElement;
  });

  equalSpeech('\\vec{x}', "vector 'X'");

  // Issue #3183
  equalSpeech('\\overline{AB}', "line over 'capital A' 'capital B'");
  equalSpeech('\\underline{x}', "line under 'X'");
  equalSpeech(
    '\\overrightarrow{AB}',
    "right arrow over 'capital A' 'capital B'"
  );
  equalSpeech('\\overleftarrow{AB}', "left arrow over 'capital A' 'capital B'");
  equalSpeech(
    '\\overleftrightarrow{AB}',
    "left right arrow over 'capital A' 'capital B'"
  );
  equalSpeech('\\overrightarrow{v}^2', "right arrow over 'V' squared");
});
