import '../core/math-environment';

import { Atom } from '../core/atom-class';

import '../latex-commands/definitions';

import { toMathML } from './atom-to-math-ml';
import { Box, coalesce, makeStruts } from '../core/box';
import { Context } from '../core/context';
import {
  parseLatex,
  validateLatex as validateLatexInternal,
} from '../core/parser';
import { atomToSpeakableText } from './atom-to-speakable-text';

import { atomToAsciiMath } from './atom-to-ascii-math';
import { parseMathString } from './parse-math-string';

import type { LatexSyntaxError, ParseMode } from '../public/core-types';

import '../core/modes';
import { getDefaultContext } from '../core/context-utils';
import { applyInterBoxSpacing } from '../core/inter-box-spacing';
import { LayoutOptions } from '../public/options';
import { ContextInterface } from 'core/types';
import {
  getMacroDefinition,
  normalizeMacroDictionary,
} from '../latex-commands/definitions';

// Internal rendering helpers for the editor and static components.
export function convertLatexToMarkup(
  text: string,
  options?: Partial<LayoutOptions>
): string {
  const from: ContextInterface = {
    ...getDefaultContext(),
    renderPlaceholder: () => new Box(0xa0, { maxFontSize: 1.0 }),
  };
  if (options?.letterShapeStyle && options?.letterShapeStyle !== 'auto')
    from.letterShapeStyle = options.letterShapeStyle;

  if (options?.macros) {
    const macros = normalizeMacroDictionary(options?.macros);
    from.getMacro = (token) => getMacroDefinition(token, macros);
  }
  if (options?.registers)
    from.registers = { ...from.registers, ...options.registers };

  const defaultMode = options?.defaultMode ?? 'math';
  let parseMode: ParseMode = 'math';
  let mathstyle: 'displaystyle' | 'textstyle' = 'displaystyle';
  if (defaultMode === 'inline-math') mathstyle = 'textstyle';
  else if (defaultMode === 'math') mathstyle = 'displaystyle';
  else if (defaultMode === 'text') {
    mathstyle = 'textstyle';
    parseMode = 'text';
  }
  const effectiveContext = new Context({ from });

  //
  // 1. Parse the formula and return a tree of atoms, e.g. 'genfrac'.
  //
  const root = new Atom({
    type: 'root',
    mode: parseMode,
    body: parseLatex(text, { context: effectiveContext, parseMode, mathstyle }),
  });

  //
  // 2. Transform the math atoms into elementary boxes
  // for example from genfrac to VBox.
  //
  const box = root.render(effectiveContext);

  if (!box) return '';

  //
  // 3. Simplify by coalescing adjacent boxes
  //    for example, from <span>1</span><span>2</span>
  //    to <span>12</span>
  //
  coalesce(applyInterBoxSpacing(box, effectiveContext));

  //
  // 4. Wrap the expression with struts
  //
  const struts = makeStruts(box, { classes: 'ML__latex' });

  //
  // 5. Generate markup
  //

  return struts.toMarkup();
}

/**
 * Check if a string of LaTeX is valid and return an array of syntax errors.
 *
 * @param options.macros Custom macro definitions to recognize during validation.
 * @category Conversion
 */
export function validateLatex(
  s: string,
  options?: Pick<LayoutOptions, 'macros'>
): LatexSyntaxError[] {
  const context = { ...getDefaultContext() };
  if (options?.macros) {
    const macros = normalizeMacroDictionary(options.macros);
    context.getMacro = (token) => getMacroDefinition(token, macros);
  }
  return validateLatexInternal(s, { context });
}

/**
 * Convert a LaTeX string to a string of MathML markup.
 *
 * @param latex A string of valid LaTeX. It does not have to start
 * with a mode token such as a `$$` or `\(`.
 *
 * @param options.generateID If true, add an `"extid"` attribute
 * to the MathML nodes with a value matching the `atomID`. This can be used
 * to map items on the screen with their MathML representation or vice-versa.
 *
 * @category Conversion
 */

export function convertLatexToMathMl(
  latex: string,
  options: { generateID?: boolean } = {}
): string {
  return toMathML(
    parseLatex(latex, {
      parseMode: 'math',
      args: () => '', // Prevent #0 arguments to be replaced with placeholder (default behavior)
      mathstyle: 'displaystyle',
    }),
    options
  );
}

/**
 * Convert a LaTeX string to a textual representation ready to be spoken
 *
 * @param latex A string of valid LaTeX. It does not have to start
 * with a mode token such as a `$$` or `\(`.
 *
 * @return The spoken representation of the input LaTeX.
 * @example
 * console.log(convertLatexToSpeakableText('\\frac{1}{2}'));
 * // 'half'
 * @category Conversion
 * @keywords convert, latex, speech, speakable, text, speakable text
 */
export function convertLatexToSpeakableText(latex: string): string {
  const atoms = parseLatex(latex, {
    parseMode: 'math',
    mathstyle: 'displaystyle',
  });

  return atomToSpeakableText(atoms);
}

/** Convert a LaTeX string to a string of AsciiMath.
 *
 * ```js
 * convertLatexToAsciiMath("\\frac{1}{2}");
 * // -> "1/2"
 * ```
 * @category Conversion
 */
export function convertLatexToAsciiMath(
  latex: string,
  parseMode: ParseMode = 'math'
): string {
  return atomToAsciiMath(
    new Atom({
      type: 'root',
      body: parseLatex(latex, { parseMode }),
    })
  );
}

/**
 * Convert an AsciiMath string to a LaTeX string.
 *
 * ```js
 * convertAsciiMathToLatex("1/2");
 * // -> "\\frac{1}{2}"
 * ```
 * @category Conversion
 */
export function convertAsciiMathToLatex(ascii: string): string {
  return parseMathString(ascii, { format: 'ascii-math' })[1];
}
