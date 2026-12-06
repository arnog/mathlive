import { test, expect } from '@playwright/test';

const MATHML_NAMESPACE = 'http://www.w3.org/1998/Math/MathML';

test.beforeEach(async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');
  await page.waitForSelector('math-field', { timeout: 5000 });
});

// The hidden copy of the expression for assistive technologies must be a
// MathML tree. The HTML parser only creates MathML elements for the
// descendants of a `<math>` element: without this root element, `<mfrac>`
// is an unknown HTML element.
for (const tag of ['math-span', 'math-div']) {
  test(`<${tag}> has a hidden MathML tree with a <math> root`, async ({
    page,
  }) => {
    const result = await page.evaluate(async (tag) => {
      const element = document.createElement(tag);
      const rendered = new Promise((resolve) =>
        element.addEventListener('render', resolve, { once: true })
      );
      element.textContent = '\\frac{a}{b}';
      document.body.prepend(element);
      await rendered;

      const root = element.shadowRoot!;
      const describe = () => ({
        mathCount: root.querySelectorAll('math').length,
        mathNamespace: root.querySelector('math')?.namespaceURI,
        mfracNamespace: root.querySelector('mfrac')?.namespaceURI,
        mfracParentIsInMath: Boolean(root.querySelector('math mfrac')),
      });
      const first = describe();

      // A second render must replace the MathML tree, not add a new one
      (element as any).render();
      return { first, second: describe() };
    }, tag);

    const expected = {
      mathCount: 1,
      mathNamespace: MATHML_NAMESPACE,
      mfracNamespace: MATHML_NAMESPACE,
      mfracParentIsInMath: true,
    };
    expect(result.first).toEqual(expected);
    expect(result.second).toEqual(expected);
  });
}

for (const tag of ['math-span', 'math-div']) {
  test(`<${tag}> keeps its aria-label in sync with its content`, async ({
    page,
  }) => {
    const result = await page.evaluate(async (tag) => {
      const rendered = (element: Element) =>
        new Promise((r) =>
          element.addEventListener('render', r, { once: true })
        );
      const make = async (latex: string, label?: string) => {
        const element = document.createElement(tag);
        if (label) element.setAttribute('aria-label', label);
        const done = rendered(element);
        element.textContent = latex;
        document.body.prepend(element);
        await done;
        return element;
      };
      const label = (e: Element) => e.getAttribute('aria-label');

      const expected = label(await make('\\frac{1}{2}'));

      const a = await make('x^2');
      const initial = label(a);
      let done = rendered(a);
      a.textContent = '\\frac{1}{2}';
      await done;
      const afterText = label(a);

      const b = await make('x^2');
      done = rendered(b);
      b.textContent = '\\frac{1}{2}';
      b.setAttribute('mode', 'displaystyle');
      await done;
      await new Promise((r) => setTimeout(r));
      const afterBoth = label(b);

      const custom = await make('x^2', 'mine');
      done = rendered(custom);
      custom.textContent = '\\frac{1}{2}';
      await done;

      // Setting the label to the generated text still makes it the author's
      const pinned = await make('x^2');
      const pinnedLabel = label(pinned);
      pinned.setAttribute('aria-label', pinnedLabel!);
      done = rendered(pinned);
      pinned.textContent = '\\frac{1}{2}';
      await done;

      a.textContent = '';
      await new Promise((r) => setTimeout(r));
      const afterEmpty = label(a);

      return {
        expected,
        initial,
        afterText,
        afterBoth,
        afterEmpty,
        custom: label(custom),
        pinnedLabel,
        pinned: label(pinned),
      };
    }, tag);
    expect(result.initial).not.toBe(result.expected);
    expect(result.afterText).toBe(result.expected);
    expect(result.afterBoth).toBe(result.expected);
    expect(result.custom).toBe('mine');
    expect(result.pinned).toBe(result.pinnedLabel);
    expect(result.afterEmpty).toBeNull();
  });
}
