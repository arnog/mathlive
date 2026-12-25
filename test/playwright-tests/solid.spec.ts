import { test, expect } from '@playwright/test';
import { build } from 'esbuild';

// The Solid component has to work with both major versions of Solid.
const VERSIONS = { 'Solid 1': 'solid-js', 'Solid 2': 'solid-js-2' };

async function bundle(solid: string): Promise<string> {
  const result = await build({
    stdin: {
      contents: `
        import * as Solid from 'solid-js';
        import { Mathfield } from './src/public/solid-mathlive.ts';
        window.Solid = Solid;
        window.Mathfield = Mathfield;`,
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    format: 'iife',
    conditions: ['browser'],
    alias: { 'solid-js': solid },
    plugins: [
      {
        // The test page has already loaded the library
        name: 'mathlive-is-loaded',
        setup(b) {
          b.onResolve({ filter: /^mathlive$/ }, () => ({
            path: 'mathlive',
            namespace: 'loaded',
          }));
          b.onLoad({ filter: /.*/, namespace: 'loaded' }, () => ({
            contents: '',
          }));
        },
      },
    ],
  });
  return result.outputFiles[0].text;
}

for (const [name, solid] of Object.entries(VERSIONS)) {
  test.describe(name, () => {
    let errors: string[];

    test.beforeEach(async ({ page }) => {
      errors = [];
      page.on('pageerror', (err) => errors.push(err.message));
      await page.goto('/dist/playwright-test-page/');
      await page.waitForSelector('math-field', { timeout: 5000 });
      await page.addScriptTag({ content: await bundle(solid) });

      // Same shape as the output of the Solid compiler: props are getters.
      await page.evaluate(() => {
        const w = window as any;
        const [value, setValue] = w.Solid.createSignal('x+1');
        const [readOnly, setReadOnly] = w.Solid.createSignal(undefined);
        const [label, setLabel] = w.Solid.createSignal('first');
        const [shortcuts, setShortcuts] = w.Solid.createSignal({
          zz: '\\alpha',
        });
        w.log = [];
        Object.assign(w, {
          value,
          setValue,
          setReadOnly,
          setLabel,
          setShortcuts,
        });
        w.Solid.createRoot((dispose) => {
          w.dispose = dispose;
          document.body.append(
            w.Mathfield({
              'id': 'solid',
              'class': 'one two',
              'smartFence': false,
              'ref': (el) => (w.mf = el),
              'onInput': (ev) => {
                w.log.push('input');
                setValue(ev.currentTarget.value);
              },
              'onMoveOut': (ev) => w.log.push(ev.detail.direction),
              get 'value'() {
                return value();
              },
              get 'readOnly'() {
                return readOnly();
              },
              get 'aria-label'() {
                return label();
              },
              get 'inlineShortcuts'() {
                return shortcuts();
              },
            })
          );
        });
      });
      await page.waitForFunction(() => (window as any).mf.shadowRoot);
    });

    test.afterEach(() => {
      expect(errors).toEqual([]);
    });

    test('sets properties, attributes and the ref', async ({ page }) => {
      const mf = page.locator('#solid');
      await expect(mf).toHaveClass('one two');
      await expect(mf).toHaveAttribute('aria-label', 'first');
      expect(
        await page.evaluate(() => {
          const { mf } = window as any;
          return [mf.id, mf.value, mf.smartFence, mf.readOnly];
        })
      ).toEqual(['solid', 'x+1', false, false]);
    });

    test('follows the signals without reporting a change', async ({ page }) => {
      await page.evaluate(() => {
        const w = window as any;
        w.setValue('\\frac{1}{2}');
        w.setReadOnly(true);
        w.setLabel('second');
      });
      const state = () =>
        page.evaluate(() => {
          const { mf, log } = window as any;
          return [mf.value, mf.readOnly, mf.getAttribute('aria-label'), log];
        });
      await expect.poll(state).toEqual(['\\frac{1}{2}', true, 'second', []]);

      // Back to the original setting
      await page.evaluate(() => (window as any).setReadOnly(undefined));
      await expect.poll(async () => (await state())[1]).toBe(false);
    });

    test('typing updates the signal and keeps the caret in place', async ({
      page,
    }) => {
      const mf = page.locator('#solid');
      await mf.focus();
      await page.evaluate(() => ((window as any).mf.position = 1));
      await mf.pressSequentially('ab');
      await expect
        .poll(() => page.evaluate(() => (window as any).value()))
        .toBe('xab+1');
      expect(await page.evaluate(() => (window as any).mf.position)).toBe(3);
    });

    test('another prop changing does not reset the content', async ({
      page,
    }) => {
      await page.evaluate(() => {
        const w = window as any;
        w.mf.setValue('typed', { silenceNotifications: true });
        w.setLabel('third');
      });
      await expect(page.locator('#solid')).toHaveAttribute(
        'aria-label',
        'third'
      );
      expect(await page.evaluate(() => (window as any).mf.value)).toBe('typed');
    });

    test('applies the options that need a mounted element', async ({
      page,
    }) => {
      const mf = page.locator('#solid');
      await mf.focus();
      await page.evaluate(() => (window as any).setValue(''));
      await expect
        .poll(() => page.evaluate(() => (window as any).mf.value))
        .toBe('');
      await mf.pressSequentially('zz');
      await expect
        .poll(() => page.evaluate(() => (window as any).value()))
        .toBe('\\alpha');

      await page.evaluate(() => {
        const w = window as any;
        w.setShortcuts({ zz: '\\beta' });
        w.setValue('');
        // Moving the element in the document mounts it again
        document.body.prepend(w.mf);
      });
      await expect
        .poll(() => page.evaluate(() => (window as any).mf.inlineShortcuts))
        .toEqual({ zz: '\\beta' });
    });

    test('reports events with a hyphenated name', async ({ page }) => {
      const mf = page.locator('#solid');
      await mf.focus();
      await page.evaluate(() => {
        const { mf } = window as any;
        mf.position = mf.lastOffset;
      });
      await mf.press('ArrowRight');
      await expect
        .poll(() => page.evaluate(() => (window as any).log))
        .toContain('forward');
    });

    test('stops following the signals once disposed', async ({ page }) => {
      const value = await page.evaluate(async () => {
        const w = window as any;
        w.dispose();
        w.mf.remove();
        w.setValue('y');
        await new Promise((r) => setTimeout(r, 50));
        return w.mf.value;
      });
      expect(value).toBe('x+1');
    });
  });
}
