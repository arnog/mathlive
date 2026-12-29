import { MathfieldElement, Keybinding, version } from 'mathlive';

console.log(version);
const bindings: Keybinding[] = [];
const mf = new MathfieldElement({});
mf.keybindings = bindings;

// The published declarations must match the component-only browser API.
type StandaloneHelper =
  | 'convertLatexToMarkup'
  | 'convertLatexToMathMl'
  | 'convertLatexToSpeakableText'
  | 'convertLatexToAsciiMath'
  | 'convertAsciiMathToLatex'
  | 'validateLatex';
type AssertNever<T extends never> = T;
type NoStandaloneHelpers = AssertNever<
  Extract<keyof typeof import('mathlive'), StandaloneHelper>
>;
