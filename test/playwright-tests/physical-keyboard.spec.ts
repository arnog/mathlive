import type { MathfieldElement } from '../../src/public/mathfield-element';

import { test, expect } from '@playwright/test';

test('numpad plus and minus trigger the plus-minus shortcut', async ({
  page,
}) => {
  await page.goto('/dist/playwright-test-page/');
  const field = page.locator('#mf-1');
  await field.focus();

  await page.keyboard.press('NumpadAdd');
  await page.keyboard.press('NumpadSubtract');

  await expect(field).toHaveJSProperty('value', String.raw`\pm`);
});

test('Backspace exits an editable operator name (#3128)', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');
  const field = page.locator('#mf-1');
  const original = '\\cos(x)\\operatorname{sin}(x)';
  await field.focus();
  await field.evaluate((mf: MathfieldElement, latex) => {
    mf.value = latex;
    mf.position = 4;
  }, original);
  await page.keyboard.press('ArrowRight');
  await expect(field).toHaveJSProperty('position', 5);
  await page.keyboard.press('Backspace');
  await expect(field).toHaveJSProperty('position', 4);
  await expect(field).toHaveJSProperty('value', original);

  // The preceding character is a smart fence. Deleting its right
  // delimiter leaves an invisible delimiter until the next edit.
  await page.keyboard.press('Backspace');
  await expect(field).toHaveJSProperty(
    'value',
    '\\cos(x.\\operatorname{sin}(x)'
  );
  await field.evaluate((mf: MathfieldElement) => mf.executeCommand('undo'));
  await expect(field).toHaveJSProperty('value', original);
});

test('default space bar', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');

  await page.locator('#mf-1').pressSequentially('1/y +x');

  // check that space bar navigated out of denominator of fraction
  const latex = await page
    .locator('#mf-1')
    .evaluate((mfe: MathfieldElement) => {
      return mfe.value;
    });

  expect(latex).toBe('\\frac{1}{y}+x');
});

test('custom mathModeSpace', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');

  await page.locator('#mf-3').pressSequentially('1/y +x');

  // check that space was inserted
  const latex = await page
    .locator('#mf-3')
    .evaluate((mfe: MathfieldElement) => {
      return mfe.value;
    });

  expect(latex).toBe('\\frac{1}{y\\:+x}');
});

test('tab focus', async ({ page }) => {
  // For this one, need to be careful to not use locator.press or locator.type to prevent
  // playwright from managing focus

  await page.goto('/dist/playwright-test-page/');

  // focus first math field by clicking it then type
  await page.locator('#mf-1').click();
  await page.waitForTimeout(100); // need to pause for focus state to settle
  await page.keyboard.type('a'); // type directly to page so that Playwright doesn't manage focus

  // Tab to next math field and type
  await tab(page);
  await page.keyboard.type('b');

  // make sure second math field is focused
  await expect(page.locator('#mf-2')).toBeFocused();

  // Tab to next math field and type
  await tab(page);
  await page.keyboard.type('c');

  // Tab to next math field and type (this one is readonly, won't change anything)
  await tab(page);
  await page.keyboard.type('d');

  // make sure readonly mathfield has focus
  await expect(page.locator('#mf-4')).toBeFocused();

  // Shift-Tab three times to get back to second math field and type
  // 1/ go back to end of mf#3
  await shiftTab(page);
  // 2/ go to start of mf#3
  await shiftTab(page);
  // 3/ go to mf#2
  await shiftTab(page);
  await page.keyboard.type('e');

  // check contents of all of the math fields
  expect(
    await page.locator('#mf-1').evaluate((e: MathfieldElement) => e.value)
  ).toBe('a');
  expect(
    await page.locator('#mf-2').evaluate((e: MathfieldElement) => e.value)
  ).toBe('be');
  expect(
    await page.locator('#mf-3').evaluate((e: MathfieldElement) => e.value)
  ).toBe('c');
});

test('smartSuperscript', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');

  await page.locator('#mf-1').pressSequentially('y^3+z'); // smartSuperscript=true

  await page.waitForTimeout(100);

  await page.locator('#mf-3').pressSequentially('y^3+z'); // smartSuperscript=false

  // check results
  expect(
    await page.locator('#mf-1').evaluate((e: MathfieldElement) => e.value)
  ).toBe('y^3+z');
  expect(
    await page.locator('#mf-3').evaluate((e: MathfieldElement) => e.value)
  ).toBe('y^{3+z}');
});

test('cannot edit readonly mathfield', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');

  // focus readonly mathfield
  await page.locator('#mf-4').focus();

  // make sure readonly mathfield can receive focus
  await expect(page.locator('#mf-4')).toBeFocused();

  // check initial latex
  expect(
    await page.locator('#mf-4').evaluate((e: MathfieldElement) => e.value)
  ).toBe('x=\\frac{3}{4}');

  // attempt to type into readonly mathfiled
  await page.locator('#mf-4').pressSequentially('abc');

  // check that latex has not changed
  expect(
    await page.locator('#mf-4').evaluate((e: MathfieldElement) => e.value)
  ).toBe('x=\\frac{3}{4}');
});

test('escape to enter/exit latex mode', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');

  // use latex mode for math field with default settings
  await page.locator('#mf-1').press('Escape');
  await page.locator('#mf-1').pressSequentially('\\frac');
  await page.locator('#mf-1').press('Escape');
  // full fraction will be selected, navigate back to numerator
  await page.locator('#mf-1').press('ArrowLeft');
  await page.locator('#mf-1').press('ArrowRight');
  await page.locator('#mf-1').pressSequentially('x');
  await page.locator('#mf-1').press('ArrowDown');
  await page.locator('#mf-1').pressSequentially('y');

  // check latex of result
  expect(
    await page.locator('#mf-1').evaluate((e: MathfieldElement) => e.value)
  ).toBe('\\frac{x}{y}');

  // attempt to use latex mode for math field with latex mode disabled
  // using instructions from: mathfield/guides/customizing/#turning-off-the-latex-mode
  await page.locator('#mf-5').press('Escape');
  await page.locator('#mf-5').pressSequentially('lozenge');
  await page.locator('#mf-5').press('Escape');

  // check latex of result
  expect(
    await page.locator('#mf-5').evaluate((e: MathfieldElement) => e.value)
  ).toBe('lozenge');
});

test('backslash to enter, enter to exit latex mode', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');

  // use latex mode for math field with default settings
  await page.locator('#mf-1').pressSequentially('\\frac');
  await page.locator('#mf-1').press('Enter');
  await page.locator('#mf-1').pressSequentially('x');
  await page.locator('#mf-1').press('ArrowDown');
  await page.locator('#mf-1').pressSequentially('y');

  // check latex of result
  expect(
    await page.locator('#mf-1').evaluate((e: MathfieldElement) => e.value)
  ).toBe('\\frac{x}{y}');

  // attempt to use latex mode for math field with latex mode disabled
  // using instructions from: mathfield/guides/customizing/#turning-off-the-latex-mode
  await page.locator('#mf-5').pressSequentially('\\lozenge');
  await page.locator('#mf-5').press('Enter');

  // check latex of result
  expect(
    await page.locator('#mf-5').evaluate((e: MathfieldElement) => e.value)
  ).toBe('\\backslash lozenge');
});

test('focus moved away right after focusing a mathfield is kept', async ({
  page,
}) => {
  await page.goto('/dist/playwright-test-page/');

  // A mathfield focuses its keyboard sink after a short delay. If the focus
  // moves to another element before that delay ends, the mathfield must not
  // take the focus back.
  await page.evaluate(() => {
    (document.getElementById('mf-1') as MathfieldElement).focus();
    document.getElementById('ta-2')!.focus();
  });
  await page.waitForTimeout(200);

  expect(await page.evaluate(() => document.activeElement?.id)).toBe('ta-2');
  expect(
    await page.locator('#mf-1').evaluate((e: MathfieldElement) => e.hasFocus())
  ).toBe(false);
});

test('Select all/type to replace selection', async ({ page, browserName }) => {
  const modifierKey = /Mac|iPod|iPhone|iPad/.test(
    await page.evaluate(() => navigator.platform)
  )
    ? 'Meta'
    : 'Control';

  let selectAllCommand = `${modifierKey}+a`;
  if (modifierKey === 'Meta' && browserName === 'chromium') {
    // Cmd-a not working with Chromium on Mac, need to use Control-A
    // Cmd-a works correctly on Chrome and Edge on Mac
    selectAllCommand = 'Control+a';
  }

  await page.goto('/dist/playwright-test-page/');

  // add some content to the first math field
  await page.locator('#mf-1').pressSequentially('x+y=20');

  await page.locator('#mf-1').press(selectAllCommand);

  // check the contents of the selection
  let selectionLatex = await page
    .locator('#mf-1')
    .evaluate((mfe: MathfieldElement) => {
      return mfe.getValue(mfe.selection, 'latex');
    });
  expect(selectionLatex).toBe('x+y=20');

  // type to replace selection
  await page.locator('#mf-1').pressSequentially('30=r+t');

  // make sure math field contents were replaced
  expect(
    await page.locator('#mf-1').evaluate((mfe: MathfieldElement) => mfe.value)
  ).toBe('30=r+t');

  // select rhs
  await page.locator('#mf-1').press('Shift+ArrowLeft');
  await page.locator('#mf-1').press('Shift+ArrowLeft');
  await page.locator('#mf-1').press('Shift+ArrowLeft');

  selectionLatex = await page
    .locator('#mf-1')
    .evaluate((mfe: MathfieldElement) => {
      return mfe.getValue(mfe.selection, 'latex');
    });
  expect(selectionLatex).toBe('r+t');

  // type to replace rhs only
  await page.locator('#mf-1').pressSequentially('z+y');
  expect(
    await page.locator('#mf-1').evaluate((mfe: MathfieldElement) => mfe.value)
  ).toBe('30=z+y');
});

test('readonly selectable', async ({ page, browserName }) => {
  const modifierKey = /Mac|iPod|iPhone|iPad/.test(
    await page.evaluate(() => navigator.platform)
  )
    ? 'Meta'
    : 'Control';

  let selectAllCommand = `${modifierKey}+a`;
  if (modifierKey === 'Meta' && browserName === 'chromium') {
    // Cmd-a not working with Chromium on Mac, need to use Control-A
    // Cmd-a works correctly on Chrome and Edge on Mac
    selectAllCommand = 'Control+a';
  }

  await page.goto('/dist/playwright-test-page/');

  await page.locator('#mf-4').press(selectAllCommand);

  // check contents of selection
  const selectionLatex = await page
    .locator('#mf-4')
    .evaluate((mfe: MathfieldElement) => {
      return mfe.getValue(mfe.selection, 'latex');
    });
  expect(selectionLatex).toBe('x=\\frac{3}{4}');
});

test('test up/down arrow fraction navigation', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');

  // use latex mode for math field with default settings
  await page.locator('#mf-1').pressSequentially('x/y');
  await page.locator('#mf-1').press('ArrowUp');
  await page.locator('#mf-1').pressSequentially('+1');
  await page.locator('#mf-1').press('ArrowDown');
  await page.locator('#mf-1').pressSequentially('+2');

  // check latex of result
  expect(
    await page.locator('#mf-1').evaluate((e: MathfieldElement) => e.value)
  ).toBe('\\frac{x+1}{y+2}');
});

test('test inline shortcuts', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');

  // use latex mode for math field with default settings
  await page.locator('#mf-1').pressSequentially('+-grad*alpha+tanx-20>=40');

  // check latex of result
  expect(
    await page.locator('#mf-1').evaluate((e: MathfieldElement) => e.value)
  ).toBe(String.raw`\pm\nabla\cdot\alpha+\tan x-20\ge40`);
});

test('underscore subscript', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');

  // use latex mode for math field with default settings
  await page.locator('#mf-1').pressSequentially('x_y -y_s'); // space to exit subscript
  await page.locator('#mf-1').press('ArrowRight'); // right arrow to exit subscript
  await page.locator('#mf-1').pressSequentially('+z_rt +20'); // double char subscript

  // check latex of result
  expect(
    await page.locator('#mf-1').evaluate((e: MathfieldElement) => e.value)
  ).toBe(String.raw`x_{y}-y_{s}+z_{rt}+20`);
});

test('subscript and superscript', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');

  // use latex mode for math field with default settings
  await page
    .locator('#mf-1')
    .pressSequentially('x_y ^h +y_rr ^a +z_1 ^aa + s_11 ^bb +30+x^h _s -40');

  // check latex of result
  expect(
    await page.locator('#mf-1').evaluate((e: MathfieldElement) => e.value)
  ).toBe(String.raw`x_{y}^{h}+y_{rr}^{a}+z_1^{aa}+s_{11}^{bb}+30+x_{s}^{h}-40`);
});

test('nested paranthesis', async ({ page }) => {
  // test both typing right parenthesis and using auto right paranthesis
  await page.goto('/dist/playwright-test-page/');

  // use latex mode for math field with default settings
  await page.locator('#mf-1').pressSequentially('(((x+y)-r -1');
  await page.locator('#mf-1').press('ArrowRight');
  await page.locator('#mf-1').pressSequentially('+30');

  // check latex of result
  expect(
    await page.locator('#mf-1').evaluate((e: MathfieldElement) => e.value)
  ).toBe(String.raw`\left(\left(\left(x+y\right)-r\right)-1\right)+30`);
});

test('sqrt inline shortcut (#1975)', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');

  // use latex mode for math field with default settings
  await page.locator('#mf-1').pressSequentially('sqrt22');
  await page.locator('#mf-1').press('ArrowRight');
  await page.locator('#mf-1').pressSequentially('=x');

  // check latex of result
  expect(
    await page.locator('#mf-1').evaluate((e: MathfieldElement) => e.value)
  ).toBe(String.raw`\sqrt{22}=x`);
});

test('inline shortcut after long expression (#1978)', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');

  const startingLatex = String.raw`x=\frac{-b\pm\sqrt{b^2-4ac}}{2a}`;

  await page
    .locator('#mf-1')
    .evaluate(
      (e: MathfieldElement, latex: string) => (e.value = latex),
      startingLatex
    );

  // use latex mode for math field with default settings
  await page.locator('#mf-1').pressSequentially('+alpha');

  // check latex of result
  expect(
    await page.locator('#mf-1').evaluate((e: MathfieldElement) => e.value)
  ).toBe(String.raw`x=\frac{-b\pm\sqrt{b^2-4ac}}{2a}+\alpha`);
});

test('inline shortcut after inserting a fraction (#2899)', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');

  await page.locator('#mf-1').pressSequentially('sin');
  await page.locator('#mf-1').press('/');
  await page.locator('#mf-1').press('c');
  await page.locator('#mf-1').press('o');
  await page.locator('#mf-1').press('s');

  expect(
    await page.locator('#mf-1').evaluate((e: MathfieldElement) => e.value)
  ).toBe(String.raw`\sin\frac{\cos}{\placeholder{}}`);
});

test('keyboard select than divide (#1981)', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');

  // use latex mode for math field with default settings
  await page.locator('#mf-1').pressSequentially('x+y');
  await page.locator('#mf-1').press('Shift+ArrowLeft');
  await page.locator('#mf-1').press('Shift+ArrowLeft');
  await page.locator('#mf-1').press('Shift+ArrowLeft');
  await page.locator('#mf-1').pressSequentially('/2');

  // check latex of result
  expect(
    await page.locator('#mf-1').evaluate((e: MathfieldElement) => e.value)
  ).toBe(String.raw`\frac{x+y}{2}`);
});

test('slash on selected subscript (#2521)', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');

  await page.locator('#mf-1').pressSequentially('d_0');
  await page.locator('#mf-1').press('Shift+ArrowLeft');
  await page.locator('#mf-1').press('Shift+ArrowLeft');
  await page.locator('#mf-1').press('Shift+ArrowLeft');
  await page.locator('#mf-1').press('/');

  const latex = await page
    .locator('#mf-1')
    .evaluate((e: MathfieldElement) => e.value);

  expect(latex).toBe(String.raw`\frac{d_0}{\placeholder{}}`);
});

test('text mode serialization (#1978)', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');

  // use latex mode for math field with default settings
  await page.locator('#mf-1').pressSequentially('x+y');
  await page.locator('#mf-1').press(`Shift+'`);
  await page.locator('#mf-1').pressSequentially(' Comment ');
  await page.locator('#mf-1').press(`Shift+'`);
  await page.locator('#mf-1').pressSequentially('z-s');

  // check latex of result
  expect(
    await page.locator('#mf-1').evaluate((e: MathfieldElement) => e.value)
  ).toBe(String.raw`x+y\text{ Comment }z-s`);
});

test('cross-origin iframe with physical keyboard', async ({
  page,
  context,
}) => {
  await page.goto('/dist/playwright-test-page/iframe_test.html');

  const frame = page.frame('mathlive-iframe-cross-origin');

  expect(frame).toBeTruthy();

  if (frame) {
    // type with physical keyboard
    await frame.locator('#mf-1').pressSequentially('x/20+z');

    // check resulting latex
    let latex = await frame
      .locator('#mf-1')
      .evaluate((mfe: MathfieldElement) => mfe.value);
    expect(latex).toBe(String.raw`\frac{x}{20+z}`);
  }
});

test('keyboard shortcuts with placeholders (#2291, #2293, #2294)', async ({
  page,
}) => {
  await page.goto('/dist/playwright-test-page/');

  // use latex mode for math field with default settings
  await page.locator('#mf-1').pressSequentially('/f*g');
  await page.locator('#mf-1').press('ArrowRight');
  await page.locator('#mf-1').press('a');
  await page.locator('#mf-1').press('ArrowRight');
  await page.locator('#mf-1').pressSequentially('*x');

  // check latex of result
  expect(
    await page.locator('#mf-1').evaluate((e: MathfieldElement) => e.value)
  ).toBe(String.raw`\frac{f\cdot g}{a}\cdot x`);
});

test('keyboard cut and paste', async ({ page, browserName }) => {
  test.skip(
    browserName === 'webkit' && Boolean(process.env.CI),
    'Keyboard paste does not work when headless on Linux (works when run with gui on Linux or headless/gui on MacOs)'
  );

  // Use process.platform (the real OS) rather than navigator.platform,
  // which Playwright's bundled Chromium and Firefox both report as 'Win32'
  // even on macOS.
  const modifierKey = process.platform === 'darwin' ? 'Meta' : 'Control';

  // On macOS, Cmd+A doesn't trigger select-all in Playwright's bundled
  // Chromium. Use Ctrl+A instead; it works in Playwright on Mac and is the
  // standard select-all on other platforms. Cmd+A works correctly in real
  // Chrome/Edge on Mac and in Playwright's bundled Firefox.
  const selectAllCommand =
    modifierKey === 'Meta' && browserName === 'chromium'
      ? 'Control+a'
      : `${modifierKey}+a`;

  await page.goto('/dist/playwright-test-page/');

  await page.locator('#mf-1').pressSequentially('30=r+t');

  // check initial contents
  expect(
    await page.locator('#mf-1').evaluate((mfe: MathfieldElement) => mfe.value)
  ).toBe('30=r+t');

  // select all and cut
  await page.locator('#mf-1').press(selectAllCommand);
  await page.locator('#mf-1').press(`${modifierKey}+x`);

  // should be empty after cut
  expect(
    await page.locator('#mf-1').evaluate((mfe: MathfieldElement) => mfe.value)
  ).toBe('');

  // paste contents back
  await page.locator('#mf-1').press(`${modifierKey}+v`);

  // initial contents should now be there
  expect(
    await page
      .locator('#mf-1')
      .evaluate((mfe: MathfieldElement) => mfe.value.trim())
  ).toBe('30=r+t');
});

test('mathbb with superscript (issue #2867)', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');

  // Type \mathbb{R}^0 using physical keyboard
  await page.locator('#mf-1').pressSequentially('\\mathbb{R}^0');
  await page.locator('#mf-1').press('Enter');

  // Get the serialized LaTeX value
  const latex = await page
    .locator('#mf-1')
    .evaluate((mfe: MathfieldElement) => {
      return mfe.value;
    });

  // Should serialize as \mathbb{R}^0, not \mathbb{R^0}
  expect(latex).toBe('\\mathbb{R}^0');
});

test('backspace on empty displaylines (issue #2739)', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');

  // Type "a", press Cmd+Enter (or Ctrl+Enter), type "b"
  await page.locator('#mf-1').pressSequentially('a');
  await page
    .locator('#mf-1')
    .press(process.platform === 'darwin' ? 'Meta+Enter' : 'Control+Enter');
  await page.locator('#mf-1').pressSequentially('b');

  // Select all and delete
  await page
    .locator('#mf-1')
    .press(process.platform === 'darwin' ? 'Meta+a' : 'Control+a');
  await page.locator('#mf-1').press('Backspace');

  // Press Backspace again on empty displaylines - this should not throw an error
  await page.locator('#mf-1').press('Backspace');

  // The field should either be empty or just have the displaylines structure
  // The important thing is that no error was thrown during the backspace operations
  const latex = await page
    .locator('#mf-1')
    .evaluate((mfe: MathfieldElement) => {
      return mfe.value;
    });

  // Accept either empty string, empty displaylines, or displaylines with just whitespace
  expect(['', '\\displaylines{}', '\\displaylines{\\\\ }']).toContain(latex);
});

test('delete range with sqrt - all content (issue #2686)', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');

  // Test deleting a range that includes all sqrt content
  const result = await page
    .locator('#mf-1')
    .evaluate((mfe: MathfieldElement) => {
      mfe.value = '\\sqrt{abc}+x';
      // Select all content inside sqrt by setting selection programmatically
      // The selection should be from the first atom inside sqrt to the last
      mfe.selection = { ranges: [[1, 4]] }; // Select "abc" inside the sqrt
      // Delete the selection
      mfe.executeCommand('deleteBackward');
      return mfe.value;
    });

  // When all content of sqrt is deleted, the sqrt should be removed
  expect(result).toBe('+x');
});

test('delete range with empty sqrt after deletion (issue #2686)', async ({
  page,
}) => {
  await page.goto('/dist/playwright-test-page/');

  // Test that when all content in sqrt is deleted, the sqrt is removed
  const result = await page
    .locator('#mf-1')
    .evaluate((mfe: MathfieldElement) => {
      mfe.value = '\\sqrt{a}+b';
      // Select just "a" from inside the sqrt - this should leave sqrt empty
      mfe.selection = { ranges: [[1, 2]] };
      mfe.executeCommand('deleteBackward');
      return mfe.value;
    });

  // After deleting "a", sqrt should be removed (empty), leaving just "+b"
  expect(result).toBe('+b');
});

test('delete range crossing sqrt boundary - hoist remaining content (issue #2686)', async ({
  page,
}) => {
  await page.goto('/dist/playwright-test-page/');

  // Test the scenario: 1√23 -> select "1" and "2" -> delete -> should get "3"
  const result = await page
    .locator('#mf-1')
    .evaluate((mfe: MathfieldElement) => {
      mfe.value = '1\\sqrt{23}';
      // Debug: let's see the positions
      // Position 0: before "1"
      // Position 1: after "1"
      // Position 2: inside sqrt, before "2"
      // Position 3: inside sqrt, between "2" and "3"
      // Position 4: inside sqrt, after "3"
      mfe.selection = { ranges: [[0, 3]] }; // Select "1" and "2"
      mfe.executeCommand('deleteBackward');
      return mfe.value;
    });

  // After deleting "1" and "2", should hoist the "3" that remains in sqrt
  expect(result).toBe('3');
});

test('typing characters in placeholder (issue #2572)', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');

  // Test: Typing in placeholder should replace it and not cause characters to disappear
  await page.locator('#mf-1').evaluate((mfe: MathfieldElement) => {
    mfe.value = '\\placeholder{}';
    // Select the placeholder (position 0 to 1)
    mfe.selection = { ranges: [[0, 1]] };
  });

  // Type characters - they should replace the placeholder and be inserted correctly
  await page.locator('#mf-1').pressSequentially('x+y');

  const latex = await page
    .locator('#mf-1')
    .evaluate((mfe: MathfieldElement) => mfe.value);

  // Should produce the typed content, not lose characters
  expect(latex).toBe('x+y');
});

test('nested subscripts - issue #2146', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');

  // Test scenario 1: a_b_ should create a subscript of b
  const field = page.locator('#mf-1');
  await field.press('a');
  await field.press('Shift+Minus');
  await field.press('b');
  await field.press('Shift+Minus');
  await field.press('c');

  let latex = await page
    .locator('#mf-1')
    .evaluate((e: MathfieldElement) => e.value);

  // Should be a_{b_{c}}, not a_{b}c or other variations
  expect(latex).toBe(String.raw`a_{b_{c}}`);

  // Clear for next test
  await page.locator('#mf-1').evaluate((e: MathfieldElement) => {
    e.value = '';
  });

  // Test scenario 2: a^b_ should create a subscript of b, not a
  await field.press('a');
  await field.press('Shift+Digit6'); // caret
  await field.press('b');
  await field.press('Shift+Minus');
  await field.press('c');

  latex = await page
    .locator('#mf-1')
    .evaluate((e: MathfieldElement) => e.value);

  // Should be a^{b_{c}}, not a_{c}^{b} or other variations
  expect(latex).toBe(String.raw`a^{b_{c}}`);
});

test('issue #2733: inline shortcut buffer should flush when field becomes empty', async ({
  page,
}) => {
  await page.goto('/dist/playwright-test-page/');

  // Type 'xxxx' which triggers the 'xx' -> '\times' shortcut
  await page.locator('#mf-1').pressSequentially('xxxx');

  // Delete twice with Backspace to make field empty
  await page.locator('#mf-1').press('Backspace');
  await page.locator('#mf-1').press('Backspace');

  // Type 'x' once more
  await page.locator('#mf-1').press('x');

  // Get the latex value
  const latex = await page
    .locator('#mf-1')
    .evaluate((mfe: MathfieldElement) => {
      return mfe.value;
    });

  // Should be just 'x', not 'x\times'
  expect(latex).toBe('x');
});

test('issue #3151: a shortcut deleted with backspace does not come back', async ({
  page,
}) => {
  await page.goto('/dist/playwright-test-page/');

  // Type '2>=' which triggers the '>=' -> '\ge' shortcut
  await page.locator('#mf-1').pressSequentially('2>=');

  // Delete the '\ge', leaving the field not empty
  await page.locator('#mf-1').press('Backspace');

  // Type '=' once more
  await page.locator('#mf-1').press('=');

  const latex = await page
    .locator('#mf-1')
    .evaluate((mfe: MathfieldElement) => mfe.value);

  // Should be '2=', not '2\ge'
  expect(latex).toBe('2=');
});

for (const command of ['underline', 'overline', 'sqrt', 'boxed', 'hat', 'vec']) {
  for (const acceptWith of ['Enter', 'Space', 'suggestion']) {
    test(`edits the empty command body of \\${command} after ${acceptWith}`, async ({
      page,
    }) => {
      await page.goto('/dist/playwright-test-page/');
      const field = page.locator('#mf-1');
      await field.click();
      await expect
        .poll(() => field.evaluate((mf) => !!mf.shadowRoot?.activeElement))
        .toBe(true);

      const latex = `\\${command}`;
      await page.keyboard.type(latex);
      if (acceptWith === 'suggestion') {
        await page
          .locator('#mathlive-suggestion-popover li')
          .filter({ has: page.getByText(latex, { exact: true }) })
          .click();
      } else {
        await page.keyboard.press(acceptWith);
      }
      await page.keyboard.type('x');

      await expect
        .poll(() =>
          field.evaluate((mf: MathfieldElement) =>
            mf.getValue('latex-expanded')
          )
        )
        .toBe(`${latex}{x}`);
    });
  }
}

test('backspace should not trap caret in empty latex group', async ({
  page,
}) => {
  await page.goto('/dist/playwright-test-page/');

  await page.locator('#mf-1').pressSequentially('a\\');
  await page.locator('#mf-1').press('Backspace');
  await page.locator('#mf-1').press('Backspace');

  const latex = await page
    .locator('#mf-1')
    .evaluate((mfe: MathfieldElement) => mfe.value);

  expect(latex).toBe('');
});

test('no phantom caret after inserting left paren', async ({ page }) => {
  // Regression: getStyleRuns was pushing "first" atoms twice into the same run,
  // causing duplicate ML__caret spans in the rendered output
  await page.goto('/dist/playwright-test-page/');
  const mf = page.locator('#mf-1');

  await mf.pressSequentially('5');
  await mf.pressSequentially(')');
  await mf.press('Home');
  expect(await mf.locator('.ML__caret').count()).toBe(1);

  await mf.pressSequentially('(');
  expect(await mf.locator('.ML__caret').count()).toBe(1);
});

test('fraction after parenthesized expression', async ({ page }) => {
  // Regression test: inserting fraction after parenthesized expression
  // Steps: type 5, add ), Home, add (, End, press /
  await page.goto('/dist/playwright-test-page/');

  const mf = page.locator('#mf-1');

  await mf.pressSequentially('5');
  await mf.pressSequentially(')');
  await mf.press('Home');
  await mf.pressSequentially('(');
  await mf.press('End');
  await mf.pressSequentially('/');

  const latex = await mf.evaluate((mfe: MathfieldElement) => {
    return mfe.value;
  });

  expect(latex).toBeTruthy();
});

test('fraction after parenthesized expression then ctrl+a delete retype', async ({
  page,
}) => {
  // Regression test for issue #2974: after building a fraction via the
  // keyboard sequence 5 ) Home ( End /, then Ctrl+A/Delete, typing should
  // still work (no orphaned parent references in the model)
  await page.goto('/dist/playwright-test-page/');
  const mf = page.locator('#mf-1');

  // Build the fraction through the problematic keyboard sequence
  await mf.pressSequentially('5');
  await mf.pressSequentially(')');
  await mf.press('Home');
  await mf.pressSequentially('(');
  await mf.press('End');
  await mf.pressSequentially('/');

  // Verify the fraction was created
  let latex = await mf.evaluate((mfe: MathfieldElement) => mfe.value);
  expect(latex).toBe('\\frac{\\left(5\\right)}{\\placeholder{}}');

  // Select all and delete
  await mf.focus();
  await mf.press('Control+a');

  const hasSelection = await mf.evaluate((mfe: MathfieldElement) => {
    const model = (mfe as any)._mathfield.model;
    return model.anchor !== model.position;
  });

  if (!hasSelection) return; // Ctrl+A not supported in this browser

  await mf.press('Delete');

  latex = await mf.evaluate((mfe: MathfieldElement) => mfe.value);
  expect(latex).toBe('');

  // Field should still accept input
  await mf.pressSequentially('42');
  latex = await mf.evaluate((mfe: MathfieldElement) => mfe.value);
  expect(latex).toBe('42');
});

test('fraction after parenthesized expression then more input', async ({
  page,
}) => {
  // Core regression test for issue #2974: fraction insertion should work
  await page.goto('/dist/playwright-test-page/');

  const mf = page.locator('#mf-1');

  // Create the fraction after parentheses (the problematic case from #2974)
  await mf.pressSequentially('5');
  await mf.pressSequentially(')');
  await mf.press('Home');
  await mf.pressSequentially('(');
  await mf.press('End');
  await mf.pressSequentially('/');

  // Verify the fraction was created correctly (not empty)
  let latex = await mf.evaluate((mfe: MathfieldElement) => mfe.value);
  expect(latex).toBe('\\frac{\\left(5\\right)}{\\placeholder{}}');

  // Verify field is still responsive by typing more content
  // Move to the end and type more
  await mf.press('End');
  await mf.pressSequentially('+1');
  latex = await mf.evaluate((mfe: MathfieldElement) => mfe.value);
  expect(latex).toBe('\\frac{\\left(5\\right)}{\\placeholder{}}+1');
});

test('fraction after complex parenthesized expression', async ({ page }) => {
  // Regression test: ensure field remains editable after fraction insertion
  await page.goto('/dist/playwright-test-page/');

  const mf = page.locator('#mf-1');

  await mf.pressSequentially('3');
  await mf.pressSequentially('+');
  await mf.pressSequentially('4');
  await mf.pressSequentially(')');
  await mf.press('Home');
  await mf.pressSequentially('(');
  await mf.press('End');
  await mf.pressSequentially('/');

  const latexAfterFraction = await mf.evaluate((mfe: MathfieldElement) => {
    return mfe.value;
  });

  expect(latexAfterFraction).toBeTruthy();

  // Verify we can continue editing
  await mf.pressSequentially('2');

  const final = await mf.evaluate((mfe: MathfieldElement) => {
    return mfe.value;
  });

  expect(final).toBeTruthy();
  // The field should still be responsive and editable (the '2' may go into a placeholder)
  expect(final).not.toBe('');
});

test('select and wrap in parens then delete should not empty field (#2974)', async ({
  page,
}) => {
  // Regression: typing 1, selecting it, typing ( to wrap in parens,
  // then pressing Delete should not make the mathfield empty/uninteractable
  await page.goto('/dist/playwright-test-page/');
  const mf = page.locator('#mf-1');

  // Type 1
  await mf.pressSequentially('1');

  // Select the 1 with Shift+Left
  await mf.press('Shift+ArrowLeft');

  // Type ( to wrap selection in parentheses
  await mf.pressSequentially('(');

  // Verify the parenthesized expression was created
  let latex = await mf.evaluate((mfe: MathfieldElement) => mfe.value);
  expect(latex).toBe('\\left(1\\right)');

  // Press Delete - this should delete the selected content, not break the field
  await mf.press('Delete');

  latex = await mf.evaluate((mfe: MathfieldElement) => mfe.value);
  expect(latex).toBe('');

  // Field should still accept input
  await mf.pressSequentially('2');
  const finalLatex = await mf.evaluate((mfe: MathfieldElement) => mfe.value);
  expect(finalLatex).toBe('2');
});

async function tab(page) {
  await page.keyboard.press('Tab');
  // Wait some time for focus to change
  await page.waitForTimeout(500);
}

async function shiftTab(page) {
  await page.keyboard.press('Shift+Tab');
  // Wait some time for focus to change
  await page.waitForTimeout(500);
}

for (const {
  input,
  start = 0,
  end,
  template,
  expected,
  reloaded = expected,
  selectedOnly = false,
} of [
  {
    input: '1+(a,[b,c))',
    start: 2,
    end: 11,
    template: String.raw`\frac{#@}{2}`,
    expected: String.raw`1+\frac{(a,[b,c))}{2}`,
  },
  {
    input: '(a,b]',
    end: 5,
    template: String.raw`\frac{#@}{2}`,
    expected: String.raw`\frac{(a,b]}{2}`,
  },
  {
    input: 'red^3',
    end: 3,
    template: String.raw`\textcolor{#0}{x}^2`,
    expected: String.raw`{\textcolor{red}{x}^2}^3`,
    reloaded: '{x^2}^3',
  },
  { input: '2^3', end: 1, template: '#@^2', expected: '{2^2}^3' },
  { input: 'a_2', end: 1, template: '#@_3', expected: '{a_3}_2' },
  { input: '2^3', end: 1, template: 'a+#@^2', expected: 'a+{2^2}^3' },
  {
    input: 'a_2',
    end: 1,
    template: '#@^3',
    expected: 'a_2^3',
  },
  {
    input: '12^3',
    end: 2,
    template: 'a+z^2',
    expected: 'a+{z^2}^3',
    selectedOnly: true,
  },
  { input: '12^3', end: 2, template: '#@+#@^2', expected: '12+{12^2}^3' },
  { input: '12^3', end: 2, template: '#@^2', expected: '{12^2}^3' },
  { input: '(x+1)^2', end: 5, template: '#@^2', expected: '{(x+1)^2}^2' },
  { input: '12^3', end: 2, template: 'a+#@^2', expected: 'a+{12^2}^3' },
  { input: '(x+1)^2', end: 5, template: 'a+#@^2', expected: 'a+{(x+1)^2}^2' },
  { input: '12_3', end: 2, template: '#@_2', expected: '{12_2}_3' },
  { input: '12^3', end: 2, template: '(#@)^2', expected: '{(12)^2}^3' },
  { input: '(a,b]^3', end: 5, template: '#@^2', expected: '{(a,b]^2}^3' },
  { input: '12^3', end: 2, template: '#0^2', expected: '{12^2}^3' },
  { input: '1.2^3', end: 3, template: '#@^2', expected: '{1.2^2}^3' },
  {
    input: '(x+(y+1))^2',
    end: 9,
    template: '#@^2',
    expected: '{(x+(y+1))^2}^2',
  },
  {
    input: '12_3',
    end: 2,
    template: '#@^2',
    expected: '12_3^2',
  },
]) {
  for (const implicit of selectedOnly || template.includes('#0')
    ? [false]
    : [false, true]) {
    test(`insertion preserves the complete ${implicit ? 'implicit' : 'selected'} base: ${input}, ${template} (#3099)`, async ({
      page,
    }) => {
      await page.goto('/dist/playwright-test-page/');
      const result = await page.locator('#mf-1').evaluate(
        (mfe: MathfieldElement, { input, start, end, template, implicit }) => {
          mfe.value = input;
          mfe.focus();
          mfe.selection = { ranges: [[implicit ? end : start, end]] };
          mfe.executeCommand(['insert', template]);
          const latex = mfe.getValue();
          mfe.executeCommand('undo');
          const undone = mfe.getValue();
          mfe.executeCommand('redo');
          const redone = mfe.getValue();
          mfe.value = '';
          mfe.value = latex;
          return {
            latex,
            undone,
            redone,
            reloaded: mfe.getValue('latex-unstyled'),
          };
        },
        { input, start, end, template, implicit }
      );
      expect(result).toEqual({
        latex: expected,
        undone: input,
        redone: expected,
        reloaded,
      });
    });
  }
}

test('lower bound is navigated before upper bound (#2966)', async ({
  page,
}) => {
  await page.goto('/dist/playwright-test-page/');

  for (const [template, expected] of [
    [String.raw`\int_{#?}^{#?}`, String.raw`\int_0^1`],
    [String.raw`\sum_{#?}^{#?}`, String.raw`\sum_0^1`],
  ]) {
    await page.locator('#mf-1').evaluate((mfe: MathfieldElement, t) => {
      mfe.value = '';
      mfe.focus();
      mfe.executeCommand(['insert', t]);
    }, template);

    // The lower bound placeholder is selected after the insertion
    await page.locator('#mf-1').pressSequentially('0');
    // Tab moves to the upper bound placeholder
    await page.keyboard.press('Tab');
    await page.locator('#mf-1').pressSequentially('1');

    expect(
      await page.locator('#mf-1').evaluate((e: MathfieldElement) => e.value)
    ).toBe(expected);
  }
});

test('arrow keys visit the subscript before the superscript (#2966)', async ({
  page,
}) => {
  await page.goto('/dist/playwright-test-page/');

  await page.locator('#mf-1').evaluate((mfe: MathfieldElement) => {
    mfe.value = 'x_{a}^{b}';
  });
  await page.locator('#mf-1').focus();
  await page.locator('#mf-1').evaluate((mfe: MathfieldElement) => {
    mfe.position = 0;
  });

  // Move after `x`, then into the subscript, after `a`
  await page.locator('#mf-1').press('ArrowRight');
  await page.locator('#mf-1').press('ArrowRight');
  await page.locator('#mf-1').press('ArrowRight');
  await page.locator('#mf-1').pressSequentially('1');
  // Move into the superscript, after `b`
  await page.locator('#mf-1').press('ArrowRight');
  await page.locator('#mf-1').press('ArrowRight');
  await page.locator('#mf-1').pressSequentially('2');

  expect(
    await page.locator('#mf-1').evaluate((e: MathfieldElement) => e.value)
  ).toBe(String.raw`x_{a1}^{b2}`);
});

test('backspace in the last limit of an operator, then on the operator (#2933)', async ({
  page,
}) => {
  await page.goto('/dist/playwright-test-page/');
  const mf = page.locator('#mf-1');

  for (const [latex, position, expected] of [
    [
      String.raw`12\lim_{x}56`,
      4,
      [String.raw`12\lim_{}56`, String.raw`12\lim56`, '1256', '156'],
    ],
    [
      String.raw`12\sum^{b}56`,
      4,
      [String.raw`12\sum^{}56`, String.raw`12\sum56`, '1256', '156'],
    ],
    [
      String.raw`\frac{\int_{a}}{2}`,
      3,
      [String.raw`\frac{\int_{}}{2}`, String.raw`\frac{\int}{2}`],
    ],
  ] as [string, number, string[]][]) {
    await mf.focus();
    await mf.evaluate(
      (mfe: MathfieldElement, [latex, position]) => {
        mfe.value = latex as string;
        mfe.position = position as number;
      },
      [latex, position]
    );

    for (const value of expected) {
      await mf.press('Backspace');
      expect(await mf.evaluate((mfe: MathfieldElement) => mfe.value)).toBe(
        value
      );
    }
  }
});

for (const { name, latex, composing, expected } of [
  {
    name: 'fraction numerator',
    latex: String.raw`\frac{\placeholder{}}{\placeholder{}}`,
    composing: '3',
    expected: String.raw`\frac{3}{\placeholder{}}`,
  },
  {
    name: 'fraction denominator',
    latex: String.raw`\frac{x}{\placeholder{}}`,
    composing: '8',
    expected: String.raw`\frac{x}{8}`,
  },
  {
    name: 'cancelled radical',
    latex: String.raw`\sqrt{\placeholder{}}`,
    composing: '',
    expected: String.raw`\sqrt{\placeholder{}}`,
  },
]) {
  test(`composition preserves the structure for ${name} (#3058)`, async ({
    page,
  }) => {
    await page.goto('/dist/playwright-test-page/');
    const outcome = await page.locator('#mf-1').evaluate(
      (mfe: MathfieldElement, { latex, composing }) => {
        mfe.value = '';
        mfe.focus();
        mfe.insert(latex, { selectionMode: 'placeholder' });
        const sink = mfe.shadowRoot!.querySelector('[part="keyboard-sink"]')!;
        const compose = (type: string, data: string) =>
          sink.dispatchEvent(
            new CompositionEvent(type, { data, bubbles: true })
          );

        compose('compositionstart', '');
        const afterStart = mfe.value;
        compose('compositionupdate', composing || '5');
        compose('compositionend', composing);
        return { afterStart, afterEnd: mfe.value };
      },
      { latex, composing }
    );

    expect(outcome).toEqual({ afterStart: latex, afterEnd: expected });
  });
}

// On the German Mac layout `^` is a dead key: the browser composes it with the
// next key and commits "^2" as one piece of text. MathLive replays composed text
// as keystrokes, so the `^` must not be caught by a keybinding on its way to
// becoming a superscript (#2529, #3066). A composition can only be driven
// through the DevTools protocol, hence Chromium only.
test('German Mac layout: the ^ dead key followed by 2 is a superscript (#2529)', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'needs the DevTools protocol');

  // Playwright Chromium can report Windows even on macOS. MathLive
  // registers only the host platform's layouts when the module loads.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgentData', {
      value: { platform: 'macOS' },
    });
  });
  await page.goto('/dist/playwright-test-page/');
  const cdp = await page.context().newCDPSession(page);
  // Focus after attaching the session, or its first keystrokes miss the field
  await page.locator('#mf-1').focus();
  const press = async (key: string, code: string) => {
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key,
      code,
      text: key,
      unmodifiedText: key,
    });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code });
  };

  // Keys that only the German layout produces, so that MathLive detects it
  await press('x', 'KeyX');
  await press('y', 'KeyZ');
  await press('z', 'KeyY');
  await press('ü', 'BracketLeft');

  // The `^` dead key, then `2`: the OS commits "^2" as composed text
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: 'Dead',
    code: 'IntlBackslash',
    windowsVirtualKeyCode: 229,
  });
  // A dead key must leave the field untouched until composition commits.
  await expect(page.locator('#mf-1')).toHaveJSProperty('value', 'xyzü');
  await cdp.send('Input.imeSetComposition', {
    text: '^',
    selectionStart: 1,
    selectionEnd: 1,
  });
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: 'Dead',
    code: 'IntlBackslash',
  });
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: '2',
    code: 'Digit2',
    windowsVirtualKeyCode: 229,
  });
  await cdp.send('Input.insertText', { text: '^2' });
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: '2',
    code: 'Digit2',
  });

  await expect
    .poll(() =>
      page.locator('#mf-1').evaluate((e: MathfieldElement) => e.value)
    )
    .toBe('xyzü^2');
  expect(
    await page.locator('#mf-1').evaluate((e: MathfieldElement) => e.mode)
  ).toBe('math');
});

test('typing ~ in math mode shows a tilde (#3150)', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');

  await page.locator('#mf-1').pressSequentially('x~y');

  const [latex, shown] = await page
    .locator('#mf-1')
    .evaluate((mfe: MathfieldElement) => [
      mfe.value,
      mfe.shadowRoot!.querySelector('.ML__base')!.textContent,
    ]);

  expect(latex).toBe('x\\~y');
  expect(shown).toBe('x~y');
});

test('Unicode radicals and big operators (issue #3100)', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');
  const mf = page.locator('#mf-1');

  const mathMl = () =>
    mf.evaluate((mfe: MathfieldElement) => mfe.getValue('math-ml'));

  // The characters after a radical are its radicand
  for (const [keys, latex] of [
    ['√12', String.raw`\sqrt{12}`],
    ['∛8', String.raw`\sqrt[3]{8}`],
    ['x/√2', String.raw`\frac{x}{\sqrt2}`],
  ]) {
    await mf.evaluate((mfe: MathfieldElement) => (mfe.value = ''));
    await mf.pressSequentially(keys);
    expect(
      await mf.evaluate((mfe: MathfieldElement) => mfe.value)
    ).toBe(latex);
  }

  // Paste as plain text
  await mf.evaluate((mfe: MathfieldElement) => {
    mfe.value = '';
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', '√12+∑_{k=1}^{n}k');
    mfe
      .shadowRoot!.querySelector('[part=keyboard-sink]')!
      .dispatchEvent(
        new ClipboardEvent('paste', {
          clipboardData,
          bubbles: true,
          composed: true,
        })
      );
  });
  expect(await mathMl()).toContain('<msqrt><mn>12</mn></msqrt>');
  expect(await mathMl()).toContain('<mo>∑</mo>');
});
