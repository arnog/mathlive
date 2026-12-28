import { test, expect, type Page } from '@playwright/test';
import type { MathfieldElement } from '../../src/public/mathfield-element';

const aligned = (body: string, pairs = 2) =>
  '\\begin{alignedat}{' + pairs + '}' + body + '\\end{alignedat}';
const matrix = String.raw`\begin{pmatrix}1&2\\3&4\end{pmatrix}`;

async function field(page: Page, latex: string, position = -1) {
  await page.goto('/dist/playwright-test-page/');
  const mf = page.locator('#mf-1');
  await mf.evaluate(
    (f: MathfieldElement, [latex, position]: [string, number]) => {
      f.value = latex;
      f.position = position < 0 ? f.lastOffset + 1 + position : position;
      f.focus();
    },
    [latex, position] as [string, number]
  );
  await expect(mf.getByRole('textbox')).toBeFocused();
  return mf;
}

async function keys(page: Page, ...sequence: string[]) {
  for (const key of sequence) await page.keyboard.press(key);
}

test('Tab at a trailing empty text zone stays in the field with row keys off', async ({
  page,
}) => {
  const errors: Error[] = [];
  page.on('pageerror', (e) => errors.push(e));
  const f = await field(page, String.raw`x\qquad\text{}`);
  await f.evaluate(
    (m: MathfieldElement) => (m.experimentalRowContinuation = false)
  );
  await keys(page, 'ArrowLeft', 'Tab');
  expect(errors).toEqual([]);
  await expect(f.getByRole('textbox')).toBeFocused();
});

for (const tab of [false, true])
  test(
    'remember the latest written relation, Tab = ' + tab,
    async ({ page }) => {
      const f = await field(page, 'x=1\\iff y<4');
      await keys(
        page,
        'Enter',
        'x',
        'Tab',
        '3',
        'Enter',
        'x',
        ...(tab ? ['Tab'] : []),
        '>',
        '4',
        'Enter',
        'x',
        'Tab'
      );
      expect(await f.evaluate((m: MathfieldElement) => m.value)).toContain(
        '>\\end{alignedat}'
      );
    }
  );

for (const body of [
  '&=',
  'x=&=1',
  'x&==1&&\\qquad\\text{Note}',
  'x&=3-&&\\qquad\\text{Note}',
])
  test('no continuation for ' + body, async ({ page }) => {
    const f = await field(
      page,
      aligned(body, body.includes('Note') ? 2 : 1),
      -2
    );
    const before = await f.evaluate((m: MathfieldElement) => m.value);
    await page.keyboard.press('Enter');
    expect(await f.evaluate((m: MathfieldElement) => m.value)).toBe(before);
  });

test('continue after an imported complete predicate in the left cell', async ({
  page,
}) => {
  const f = await field(
    page,
    aligned(String.raw`x=1&\iff&y<4&\\&\iff&z<3&`),
    -2
  );
  await keys(page, 'End', 'Enter');
  expect(
    (await f.evaluate((m: MathfieldElement) => m.value)).match(/\\iff/g)
  ).toHaveLength(3);
});

test('split and rejoin a distributed initial operand after import', async ({
  page,
}) => {
  const f = await field(
    page,
    aligned(String.raw`x&=1&&\iff y<4\\&&&\iff z<3`),
    7
  );
  await page.keyboard.press('Enter');
  const split = await f.evaluate(
    (m: MathfieldElement) => [m.value, m.position] as const
  );
  expect(split[0]).toContain('\\begin{gathered}');
  await field(page, split[0], split[1]);
  await page.keyboard.press('Backspace');
  expect(await f.evaluate((m: MathfieldElement) => m.value)).toBe(
    aligned(String.raw`x & =1 &  & \iff y<4\\  &  &  & \iff z<3`)
  );
});

test('public prefix cancellation refuses imported equations', async ({
  page,
}) => {
  const input = aligned(String.raw`x&=1\\y&=2`, 1);
  const f = await field(page, input, 6);
  expect(
    await f.evaluate((m: MathfieldElement) =>
      m.executeCommand('backspaceAlignedRow')
    )
  ).toBe(false);
  expect(await f.evaluate((m: MathfieldElement) => m.value)).toBe(input);
});

for (const [key, pos] of [
  ['Backspace', 6],
  ['Delete', 5],
] as const)
  test(
    key + ' keeps independent imported equations separate',
    async ({ page }) => {
      const input = aligned(String.raw`x&=1\\2&=2`, 1);
      const f = await field(page, input, pos);
      await keys(page, key);
      expect(await f.evaluate((m: MathfieldElement) => m.value)).toBe(input);
    }
  );

test('cancel restores the exact comment caret and mode', async ({ page }) => {
  const f = await field(page, 'x=1');
  await keys(page, 'Control+Alt+m', 'a', 'b', 'c', 'ArrowLeft');
  const read = () =>
    f.evaluate((m: MathfieldElement) => [m.position, m.mode, m.value]);
  const before = await read();
  await keys(page, 'Enter', 'Backspace', 'Backspace');
  expect(await read()).toEqual(before);
});

test('operation return follows the most recent column after undo', async ({
  page,
}) => {
  const f = await field(page, matrix, 2);
  await keys(page, 'Control+Alt+m', 'Control+Alt+m');
  await f.evaluate((m: MathfieldElement) => (m.position = 4));
  await keys(page, 'Control+Alt+m', 'a', 'Control+z', 'Control+Alt+m');
  expect(await f.evaluate((m: MathfieldElement) => m.position)).toBe(4);
});

test('explicit Tab binding wins even when it names the default group command', async ({
  page,
}) => {
  const f = await field(page, 'x=1');
  await f.evaluate(
    (m: MathfieldElement) =>
      (m.keybindings = [{ key: '[Tab]', command: 'moveToNextGroup' }])
  );
  await page.keyboard.press('Tab');
  await expect(page.locator('#mf-2')).toBeFocused();
});

test('HTML option and pre-upgrade property both disable continuations', async ({
  page,
}) => {
  await page.route('**/review-init', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><math-field id="a">x=1</math-field><math-field id="b" experimental-row-continuation="off">x=1</math-field><math-field id="c" experimental-row-continuation="bad">x=1</math-field><script>document.getElementById("a").experimentalRowContinuation=false</script><script type="module" src="/dist/mathlive.mjs"></script>`,
    })
  );
  await page.goto('/review-init');
  for (const id of ['a', 'b', 'c']) {
    const f = page.locator('#' + id);
    await f.evaluate((m: MathfieldElement) => {
      m.position = m.lastOffset;
      m.focus();
    });
    await expect(f.getByRole('textbox')).toBeFocused();
    await page.keyboard.press('Enter');
    expect(
      await f.evaluate((m: MathfieldElement) => [
        m.experimentalRowContinuation,
        m.value,
      ])
    ).toEqual([false, 'x=1']);
  }
});

test('Tab restores a centered automatic suggestion', async ({ page }) => {
  const f = await field(page, 'x=1');
  await keys(page, 'Enter', '<', 'Shift+Tab', 'Tab');
  await expect(f.getByRole('textbox')).toBeFocused();
  expect(await f.evaluate((m: MathfieldElement) => m.value)).toContain(
    '<\\end{alignedat}'
  );
});

test('matrix operations use the row baselines of tall blocks through redraw', async ({
  page,
}) => {
  const f = await field(
    page,
    matrix.replace(
      '2',
      String.raw`\begin{pmatrix}a&b\\c&d\\e&k\\m&n\end{pmatrix}`
    ),
    2
  );
  await keys(
    page,
    'Control+Alt+m',
    'f',
    'Shift+Enter',
    'g',
    'Control+Alt+m',
    'Control+End'
  );
  for (const key of ['', 'i', 'f', 'f']) {
    if (key) await page.keyboard.press(key);
    const points = await f.evaluate(async (m: MathfieldElement) => {
      await document.fonts.ready;
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve))
      );
      const walker = document.createTreeWalker(
        m.shadowRoot!.querySelector('.ML__content')!,
        NodeFilter.SHOW_TEXT
      );
      const y: Record<string, number> = {};
      while (walker.nextNode()) {
        const text = walker.currentNode.textContent!;
        if (!['1', '3', 'f', 'g'].includes(text) || text in y) continue;
        const r = new Range();
        r.selectNodeContents(walker.currentNode);
        y[text] = r.getBoundingClientRect().bottom;
      }
      return y;
    });
    expect(
      Math.abs(points['3'] - points['1'] - (points.g - points.f))
    ).toBeLessThan(2);
  }
});

test('disabled continuation leaves ordinary numeric array alignment intact', async ({
  page,
}) => {
  const f = await field(page, '');
  await f.evaluate((m: MathfieldElement) => {
    m.experimentalRowContinuation = false;
    m.value = String.raw`\begin{array}{r}1.3\\1234\end{array}`;
  });
  await expect(f.locator('.ML__mtable')).toBeVisible();
  await expect(f.locator('.ML__decimal')).toHaveCount(0);
});

test('copy rebases interior row rules and cases refuses to discard them', async ({
  page,
}) => {
  const f = await field(
    page,
    String.raw`\begin{array}{l}z=3\\x=1\\\hline y=2\end{array}`,
    6
  );
  await f.evaluate((m: MathfieldElement) => m.executeCommand('selectRow'));
  await keys(page, 'Shift+ArrowDown');
  const [copied, before, after] = await f.evaluate((m: MathfieldElement) => {
    const data = new DataTransfer();
    m.shadowRoot!.activeElement!.dispatchEvent(
      new ClipboardEvent('copy', {
        clipboardData: data,
        bubbles: true,
        composed: true,
        cancelable: true,
      })
    );
    const latex = m.value;
    m.executeCommand('convertToCases');
    return [data.getData('application/x-latex'), latex, m.value];
  });
  expect(copied).toMatch(/x=1\\\\\s*\\hline y=2/);
  expect(copied).not.toContain('z=3');
  expect(after).toBe(before);
});

test('cases preserves explicitly styled descendants', async ({ page }) => {
  const f = await field(
    page,
    String.raw`\begin{gathered}x=1\\y=2\end{gathered}`,
    2
  );
  await f.evaluate((m: MathfieldElement) => {
    m.select();
    m.applyStyle({ color: 'red' });
    m.selection = { ranges: [[1, 2]] };
    m.applyStyle({ color: 'blue' });
    m.position = 2;
    m.executeCommand('selectRow');
  });
  await keys(page, 'Shift+ArrowDown');
  const latex = await f.evaluate((m: MathfieldElement) => {
    m.executeCommand('convertToCases');
    return m.value;
  });
  expect(latex).toContain('\\begin{cases}');
  expect(latex).toContain('\\textcolor{blue}{x}');
});

test('setEnvironment cannot manufacture a fractional pair count', async ({
  page,
}) => {
  const f = await field(
    page,
    String.raw`\begin{gathered}x=1\\y=2\end{gathered}`,
    2
  );
  expect(
    await f.evaluate((m: MathfieldElement) =>
      m.executeCommand(['setEnvironment', 'alignedat'])
    )
  ).toBe(false);
  await keys(page, 'a');
  const value = await f.evaluate((m: MathfieldElement) => m.value);
  expect(value).toContain('\\begin{gathered}xa=1');
  await field(page, value);
  expect(await f.evaluate((m: MathfieldElement) => m.errors)).toEqual([]);
});

test('a host focus transfer during menu rebuild wins', async ({ page }) => {
  const f = await field(page, 'x=1');
  await f.locator('[part=menu-toggle]').click();
  await keys(page, 'ArrowDown');
  await expect(f.locator('li:focus')).toHaveCount(1);
  await f.evaluate((m: MathfieldElement) => {
    const input = document.createElement('input');
    input.id = 'host-input';
    document.body.append(input);
    m.shadowRoot!.activeElement!.addEventListener('blur', () => input.focus(), {
      once: true,
    });
  });
  await keys(page, 'Shift');
  await expect(page.locator('#host-input')).toBeFocused();
});

test('separated explicit systems keep independent lane widths', async ({
  page,
}) => {
  const system = (n: number) =>
    String.raw`\left\{\begin{array}{rrcl}${n}x&+y&=&1\\x&-y&=&2\end{array}\right.`;
  const read = async (n: number) => {
    const f = await field(
      page,
      aligned('&' + system(2) + '\\\\&p=q\\\\&' + system(n), 1)
    );
    const lane = f.locator('.ML__system-lane').first();
    await expect(lane).toBeVisible();
    // Font loading may replace the lane. Resolve and measure it in one frame.
    const width = await f.evaluate(async (host) => {
      await document.fonts.ready;
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      return host
        .shadowRoot!.querySelector('.ML__system-lane')!
        .getBoundingClientRect().width;
    });
    expect(width).toBeGreaterThan(0);
    return width;
  };
  expect(await read(123456)).toBeCloseTo(await read(3), 1);
});

test('macOS word navigation retains physical Ctrl+Alt bindings', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'platform', { value: 'MacIntel' });
    Object.defineProperty(navigator, 'userAgentData', {
      value: { platform: 'macOS' },
    });
  });
  const f = await field(page, 'abc+xyz');
  await f.evaluate(
    (m: MathfieldElement) => (m.experimentalRowContinuation = false)
  );
  await keys(page, 'Control+Alt+b');
  expect(await f.evaluate((m: MathfieldElement) => m.position)).toBe(4);
  await f.evaluate((m: MathfieldElement) => (m.position = 0));
  await keys(page, 'Control+Alt+f');
  expect(await f.evaluate((m: MathfieldElement) => m.position)).toBe(3);
});

for (const separator of ['&', '\\\\'])
  test(
    'structural insert rolls back a failed snapshot and preserves redo ' +
      separator,
    async ({ page }) => {
      const f = await field(page, matrix, 2);
      await keys(page, 'a', 'Control+z');
      const result = await f.evaluate((m: MathfieldElement, s) => {
        const before = [m.value, m.selection, m.mode];
        const internal = (m as any)._mathfield;
        const snapshot = internal.snapshot;
        internal.snapshot = () => {
          throw Error('failed snapshot');
        };
        let message = '';
        try {
          m.insert(s);
        } catch (e) {
          message = (e as Error).message;
        } finally {
          internal.snapshot = snapshot;
        }
        return { message, before, after: [m.value, m.selection, m.mode] };
      }, separator);
      expect(result.message).toBe('failed snapshot');
      expect(result.after).toEqual(result.before);
      await keys(page, 'Control+y');
      expect(await f.evaluate((m: MathfieldElement) => m.value)).toContain(
        '1a'
      );
    }
  );

test('an option change during beforeinput cancels the pending continuation', async ({
  page,
}) => {
  const f = await field(page, 'x=1');
  await f.evaluate((m: MathfieldElement) =>
    m.addEventListener(
      'beforeinput',
      () => (m.experimentalRowContinuation = false),
      { once: true }
    )
  );
  await keys(page, 'Enter');
  expect(await f.evaluate((m: MathfieldElement) => m.value)).toBe('x=1');
});

test('setEnvironment leaves a synchronous host replacement alone', async ({
  page,
}) => {
  const f = await field(page, matrix, 2);
  expect(
    await f.evaluate((m: MathfieldElement) => {
      m.addEventListener(
        'beforeinput',
        () => {
          m.value = 'q';
        },
        { once: true }
      );
      const result = m.executeCommand(['setEnvironment', 'bmatrix']);
      return [result, m.value, m.executeCommand(['setEnvironment', 'bmatrix'])];
    })
  ).toEqual([false, 'q', false]);
});

test('changing matrix delimiters is one undoable edit', async ({ page }) => {
  const f = await field(page, matrix, 2);
  const read = () =>
    f.evaluate((m: MathfieldElement) => m.value.replace(/\s/g, ''));
  expect(
    await f.evaluate((m: MathfieldElement) =>
      m.executeCommand(['setEnvironment', 'bmatrix'])
    )
  ).toBe(true);
  const brackets = matrix.replace(/pmatrix/g, 'bmatrix');
  expect(await read()).toBe(brackets);
  await keys(page, 'Control+z');
  expect(await read()).toBe(matrix);
  await keys(page, 'Control+y');
  expect(await read()).toBe(brackets);
});

for (const [source, boundary] of [
  [aligned(String.raw`x&=1\\y&=\boxed{2}`, 1), 5],
  [String.raw`\begin{gathered}x=1\\2=2\end{gathered}`, 4],
  [aligned(String.raw`x & =1\\ y & =2\iff z=3`, 1), 5],
] as const)
  test(
    'integrity: preserve independent equations in ' + source,
    async ({ page }) => {
      const f = await field(page, source, boundary);
      for (const key of ['Delete', 'Backspace']) {
        const pos = key === 'Delete' ? boundary : boundary + 1;
        await f.evaluate((m: MathfieldElement, p) => (m.position = p), pos);
        await keys(page, key);
        expect(
          await f.evaluate((m: MathfieldElement) => [m.value, m.position])
        ).toEqual([source, pos]);
      }
    }
  );

test('integrity: a vetoed layout join cannot fall through to ordinary joining', async ({
  page,
}) => {
  const source = String.raw`\begin{gathered}x=1\\ \iff y=2\end{gathered}`;
  const f = await field(page, source, 5);
  await f.evaluate((m: MathfieldElement) => {
    m.addEventListener('beforeinput', (e) => {
      m.dataset.events = String(Number(m.dataset.events ?? 0) + 1);
      if (m.dataset.events === '1') e.preventDefault();
    });
  });
  await keys(page, 'Backspace');
  expect(
    await f.evaluate((m: MathfieldElement) => [
      m.dataset.events,
      m.value,
      m.position,
    ])
  ).toEqual(['1', source, 5]);
});

test('integrity: reject incompatible environments before opening a transaction', async ({
  page,
}) => {
  for (const [source, env] of [
    [String.raw`\begin{array}{r|r}1&2\\\hline 3&4\end{array}`, 'bmatrix'],
    [matrix, 'bogus'],
    [matrix, 'gathered'],
    [String.raw`\begin{pmatrix}1&2&3\\4&5&6\end{pmatrix}`, 'split'],
    [matrix, 'equation'],
  ]) {
    const f = await field(page, source, 2);
    expect(
      await f.evaluate((m: MathfieldElement, name) => {
        let events = 0;
        m.addEventListener('beforeinput', () => events++);
        const result = m.executeCommand(['setEnvironment', name]);
        return [result, events, m.value, m.position];
      }, env)
    ).toEqual([false, 0, source, 2]);
  }
});

for (const command of [
  'addColumnAfter',
  'addColumnBefore',
  'removeColumn',
] as const) {
  test(
    'integrity: ' +
      command +
      ' respects host selection changes and has one undo step',
    async ({ page }) => {
      const f = await field(page, matrix, 2);
      const read = () =>
        f.evaluate((m: MathfieldElement) => m.value.replace(/\s/g, ''));
      expect(
        await f.evaluate((m: MathfieldElement, cmd) => {
          m.addEventListener('beforeinput', () => (m.position = 4), {
            once: true,
          });
          return m.executeCommand(cmd);
        }, command)
      ).toBe(false);
      expect(await read()).toBe(matrix);
      await f.evaluate((m: MathfieldElement, cmd) => {
        m.position = 2;
        m.executeCommand(cmd);
      }, command);
      const after = await read();
      expect(after).not.toBe(matrix);
      await keys(page, 'Control+z');
      expect(await read()).toBe(matrix);
      expect(await f.evaluate((m: MathfieldElement) => m.position)).toBe(2);
      await keys(page, 'Control+y');
      expect(await read()).toBe(after);
    }
  );
}

test('integrity: cancel after descending restores the comment and its text caret', async ({
  page,
}) => {
  const f = await field(page, 'x=1\\iff y<4');
  await keys(page, 'Control+Alt+m', 'a', 'b', 'c', 'ArrowLeft');
  const read = () =>
    f.evaluate((m: MathfieldElement) => [m.value, m.position, m.mode]);
  const before = await read();
  await keys(page, 'Enter', 'Tab', 'Backspace', 'Backspace');
  expect(await read()).toEqual(before);
  await keys(page, 'Control+z', 'Control+y', 'd');
  expect((await read())[0]).toContain('\\text{abdc}');
});

test('integrity: tall operations get enough space in both annotation blocks', async ({
  page,
}) => {
  const block =
    matrix.replace('2', 'x').replace('4', 'y') +
    String.raw`\qquad\begin{array}{l}\frac{\frac{1}{2}}{\frac{3}{4}}a\\\frac{\frac{5}{6}}{\frac{7}{8}}b\end{array}`;
  const f = await field(page, block + '\\iff \\left(' + block + '\\right)');
  const boxes = await f.evaluate(async (m: MathfieldElement) => {
    m.style.fontSize = '30px';
    await document.fonts.ready;
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve))
    );
    const bounds = m.getBoundingClientRect();
    return [...m.shadowRoot!.querySelectorAll('.ML__content span')]
      .filter(
        (s) => !s.children.length && /^[13458xyab]$/.test(s.textContent ?? '')
      )
      .map((s) => {
        const r = s.getBoundingClientRect();
        return {
          label: s.textContent,
          x: r.left,
          top: r.top - bounds.top,
          bottom: r.bottom - bounds.top,
          height: bounds.height,
        };
      });
  });
  for (const [cell, label] of [
    ['x', 'a'],
    ['y', 'b'],
  ]) {
    const cells = boxes.filter((box) => box.label === cell);
    const labels = boxes.filter((box) => box.label === label);
    expect(cells).toHaveLength(2);
    expect(labels).toHaveLength(2);
    for (const [i, box] of cells.entries())
      expect(Math.abs(box.bottom - labels[i].bottom)).toBeLessThan(2);
  }
  const starts = boxes.filter((box) => box.label === '5');
  expect(starts).toHaveLength(2);
  for (const start of starts) {
    const previous = boxes.find(
      (box) => box.label === '4' && Math.abs(box.x - start.x) < 1
    );
    expect(previous).toBeDefined();
    expect(start.top).toBeGreaterThanOrEqual(previous!.bottom);
  }
  for (const box of boxes) {
    expect(box.top).toBeGreaterThanOrEqual(0);
    expect(box.bottom).toBeLessThanOrEqual(box.height);
  }
});

test('integrity: disabled row editing leaves systems and separator menus alone', async ({
  page,
}) => {
  const f = await field(page, '', 0);
  const result = await f.evaluate(async (m: MathfieldElement) => {
    m.experimentalRowContinuation = false;
    m.value = String.raw`\begin{cases}2x+y=3\\x+100y=14\end{cases}`;
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve))
    );
    const lanes = m.shadowRoot!.querySelectorAll('.ML__system-lane').length;
    m.value = String.raw`\begin{array}{cc}1&2\\3&4\end{array}`;
    m.position = 2;
    return [
      lanes,
      m.menuItems.filter(
        (i) =>
          'id' in i &&
          i.id?.endsWith('-separator') &&
          typeof i.visible === 'function' &&
          i.visible({ control: false, alt: false, shift: false, meta: false })
      ).length,
    ];
  });
  expect(result).toEqual([0, 0]);
});

test('integrity: column deletion cannot target a replacement or a locked field', async ({
  page,
}) => {
  for (const change of ['replace', 'lock', 'veto']) {
    const f = await field(page, matrix, 2);
    const replacement = matrix.replace('1', '8').replace('4', '9');
    expect(
      await f.evaluate(
        (m: MathfieldElement, args) => {
          m.addEventListener(
            'beforeinput',
            (e) => {
              if (args.change === 'replace') {
                m.value = args.replacement;
                m.position = 4;
              } else if (args.change === 'lock') m.readOnly = true;
              else e.preventDefault();
            },
            { once: true }
          );
          return [m.executeCommand('removeColumn'), m.value];
        },
        { change, replacement }
      )
    ).toEqual([false, change === 'replace' ? replacement : matrix]);
  }
});

test('integrity: invalid command arguments leave the matrix intact without beforeinput', async ({
  page,
}) => {
  const f = await field(page, matrix, 2);
  expect(
    await f.evaluate((m: MathfieldElement) => {
      let events = 0;
      m.addEventListener('beforeinput', () => events++);
      return [
        m.executeCommand('setEnvironment'),
        m.executeCommand(['setEnvironment', null]),
        m.executeCommand(['setEnvironment', 'bmatrix', true]),
        m.executeCommand(['removeColumn', true]),
        m.executeCommand(['addColumnAfter', false]),
        events,
        m.value,
        m.position,
      ];
    })
  ).toEqual([false, false, false, false, false, 0, matrix, 2]);
});

const protectedTemplate = aligned(
  String.raw`\placeholder[a]{x}&=7&b&=3\\m&=4&n&=5`
);

test('scope: an editable answer gives no authority over its surrounding rows or columns', async ({
  page,
}) => {
  for (const source of [
    protectedTemplate,
    matrix.replace('1', '\\placeholder[a]{x}'),
  ]) {
    const f = await field(page, source);
    const before = await f.evaluate((m: MathfieldElement) => {
      m.readOnly = true;
      m.position = m.getPromptRange('a')![1];
      m.focus();
      m.addEventListener('beforeinput', () => (m.dataset.edited = 'yes'));
      return [m.value, m.position];
    });
    await expect(f.getByRole('textbox')).toBeFocused();
    for (const key of [
      'Shift+Delete',
      'Shift+Backspace',
      'Control+Enter',
      'Shift+Alt+Enter',
    ]) {
      await keys(page, key);
      expect(
        await f.evaluate((m: MathfieldElement) => [m.value, m.position])
      ).toEqual(before);
    }
    expect(
      await f.evaluate((m: MathfieldElement) => {
        for (const cmd of [
          'removeColumnPair',
          'clearArrayCell',
          'addColumnPairAfter',
          'removeRow',
          'removeColumn',
        ] as const)
          m.executeCommand(cmd);
        m.executeCommand(['setEnvironment', 'bmatrix']);
        return [m.value, m.position, m.dataset.edited];
      })
    ).toEqual([...before, undefined]);
  }
});

test('scope: a matrix fully inside an editable answer can still change rows', async ({
  page,
}) => {
  const f = await field(page, '\\placeholder[a]{' + matrix + '}');
  const before = await f.evaluate((m: MathfieldElement) => {
    m.readOnly = true;
    m.position = m.getPromptRange('a')![0] + 2;
    m.focus();
    return m.value;
  });
  await expect(f.getByRole('textbox')).toBeFocused();
  await keys(page, 'Shift+Delete');
  expect(
    await f.evaluate((m: MathfieldElement) => m.value.replace(/\s/g, ''))
  ).toContain('\\begin{pmatrix}3&4\\end{pmatrix}');
  await keys(page, 'Control+z');
  expect(await f.evaluate((m: MathfieldElement) => m.value)).toBe(before);
});

test('scope: rejected pair and cell commands leave history and events alone', async ({
  page,
}) => {
  const source = aligned('x&=1&y&=2');
  const f = await field(page, source, 2);
  expect(
    await f.evaluate((m: MathfieldElement) => {
      let events = 0;
      m.addEventListener('beforeinput', () => events++);
      return [
        m.executeCommand(['removeColumnPair', true]),
        m.executeCommand(['clearArrayCell', -1]),
        m.executeCommand(['addColumnPairAfter', false]),
        events,
        m.value,
      ];
    })
  ).toEqual([false, false, false, 0, source]);
});

test('scope: veto and selection change cannot redirect Backspace into a nested derivation', async ({
  page,
}) => {
  const source = String.raw`\begin{gathered}a\\b\\\begin{alignedat}{1}x&=1\\&=2\end{alignedat}\end{gathered}`;
  const f = await field(page, source, 3);
  await f.evaluate((m: MathfieldElement) => {
    m.addEventListener('beforeinput', (event) => {
      m.dataset.events = String(Number(m.dataset.events ?? 0) + 1);
      if (m.dataset.events === '1') {
        m.position = 11;
        event.preventDefault();
      }
    });
  });
  await keys(page, 'Backspace');
  expect(
    await f.evaluate((m: MathfieldElement) => [
      m.value,
      m.position,
      m.dataset.events,
    ])
  ).toEqual([source, 11, '1']);
});

for (const [source, pos] of [
  [aligned(String.raw`x&=1\\(y=2)&`, 1), 5],
  [aligned(String.raw`x&=1\\\left(y=2\right)&`, 1), 5],
  [aligned(String.raw`x&=1\\{y=2}&`, 1), 5],
  [String.raw`\begin{gathered}x=1\\{{y=2}}\end{gathered}`, 4],
] as const)
  test('scope: protect grouped equations in ' + source, async ({ page }) => {
    const f = await field(page, source, pos);
    for (const key of ['Delete', 'Backspace']) {
      const offset = key === 'Delete' ? pos : pos + 1;
      await f.evaluate((m: MathfieldElement, p) => (m.position = p), offset);
      await keys(page, key);
      expect(
        await f.evaluate((m: MathfieldElement) => [m.value, m.position])
      ).toEqual([source, offset]);
    }
  });

for (const policy of [true, 'auto', false] as const)
  test(
    'scope: native row shortcuts keep working on selections with ' + policy,
    async ({ page }) => {
      const source = String.raw`\begin{pmatrix}12&3\\4&5\end{pmatrix}`;
      for (const [key, expected] of [
        ['Control+Enter', String.raw`12&3\\\placeholder{}&\placeholder{}\\4&5`],
        [
          'Alt+Shift+Enter',
          String.raw`\placeholder{}&\placeholder{}\\12&3\\4&5`,
        ],
        ['Shift+Delete', '4&5'],
      ]) {
        const f = await field(page, source);
        await f.evaluate((m: MathfieldElement, opt) => {
          m.experimentalRowContinuation = opt;
          m.selection = { ranges: [[1, 3]] };
        }, policy);
        await keys(page, key);
        const read = () =>
          f.evaluate((m: MathfieldElement) => m.value.replace(/\s/g, ''));
        const after = await read();
        expect(after).toBe('\\begin{pmatrix}' + expected + '\\end{pmatrix}');
        await keys(page, 'Control+z');
        expect(await read()).toBe(source);
        expect(
          await f.evaluate((m: MathfieldElement) => m.selection.ranges)
        ).toEqual([[1, 3]]);
        await keys(page, 'Control+y');
        expect(await read()).toBe(after);
      }
      const f = await field(
        page,
        String.raw`\begin{gathered}x=1\\y=2\end{gathered}`
      );
      await f.evaluate((m: MathfieldElement, opt) => {
        m.experimentalRowContinuation = opt;
        m.selection = { ranges: [[1, 4]] };
      }, policy);
      await keys(page, 'Shift+Delete');
      expect(await f.evaluate((m: MathfieldElement) => m.value)).toBe(
        String.raw`\begin{gathered}y=2\end{gathered}`
      );
    }
  );

test('scope: disabled comments restore math after the last text character', async ({
  page,
}) => {
  const f = await field(page, String.raw`x=1\qquad\text{a}`, 5);
  await f.evaluate((m: MathfieldElement) => {
    m.experimentalRowContinuation = false;
    m.executeCommand(['switchMode', 'text']);
  });
  await keys(page, 'Backspace');
  expect(
    await f.evaluate((m: MathfieldElement) => [m.mode, m.position])
  ).toEqual(['math', 4]);
  await keys(page, 'x');
  expect(await f.evaluate((m: MathfieldElement) => m.value)).toBe(
    String.raw`x=1\qquad x`
  );
});

test('custom tab alias preserves host focus traversal after an equation', async ({
  page,
}) => {
  const f = await field(page, 'x=1');
  await f.evaluate((m: MathfieldElement) => {
    m.keybindings = [{ key: 'tab', command: 'moveToNextGroup' }];
  });
  await keys(page, 'Tab');
  expect(await f.evaluate((m: MathfieldElement) => [m.value, m.mode])).toEqual([
    'x=1',
    'math',
  ]);
  await expect(page.locator('#mf-2')).toBeFocused();
});

test('custom shift+tab alias leaves an automatic continuation intact', async ({
  page,
}) => {
  const f = await field(page, 'x=1');
  await keys(page, 'Enter');
  const before = await f.evaluate((m: MathfieldElement) => {
    m.keybindings = [{ key: 'shift+tab', command: 'moveToPreviousGroup' }];
    return m.value;
  });
  expect(before).toContain('alignedat');
  await keys(page, 'Shift+Tab');
  expect(await f.evaluate((m: MathfieldElement) => m.value)).toBe(before);
});

for (const policy of [true, 'auto'] as const)
  test(
    'logical continuation after a mixed predicate with ' + policy,
    async ({ page }) => {
      const f = await field(
        page,
        String.raw`\forall x\in\mathbb{R}, f(x)=C\iff f`
      );
      await f.evaluate(
        (m: MathfieldElement, v) => (m.experimentalRowContinuation = v),
        policy
      );
      await keys(page, 'Shift+Quote');
      await page.keyboard.type('constante');
      await keys(page, 'Shift+Quote');
      const before = await f.evaluate(
        (m: MathfieldElement) =>
          [m.value, m.position, m.lastOffset, m.mode] as const
      );
      expect(before[1]).toBe(before[2]);
      expect(before[3]).toBe('math');
      await keys(page, 'Enter');
      const read = () => f.evaluate((m: MathfieldElement) => m.value);
      const after = await read();
      expect(after.match(/\\iff/g)).toHaveLength(2);
      expect(after).toContain(String.raw`f\text{constante}`);
      await keys(page, 'Control+z');
      expect(await read()).toBe(before[0]);
      expect(
        await f.evaluate((m: MathfieldElement) => [m.position, m.mode])
      ).toEqual([before[1], 'math']);
      await keys(page, 'Control+Shift+z');
      expect(await read()).toBe(after);
      await f.evaluate((m: MathfieldElement, value) => {
        m.value = value;
        m.position = m.lastOffset;
        m.focus();
      }, before[0]);
      await keys(page, 'Enter');
      expect(await read()).toBe(after);
      await keys(page, 'g', 'Shift+Quote');
      await page.keyboard.type('continua');
      await keys(page, 'Shift+Quote', 'Enter');
      expect((await read()).match(/\\iff/g)).toHaveLength(3);
    }
  );

test('mixed logical steps preserve explicit spacing and respect disabled row keys', async ({
  page,
}) => {
  const source = String.raw`x=1\iff f\,\text{constante}`;
  for (const enabled of [false, true]) {
    const f = await field(page, source);
    const before = await f.evaluate((m: MathfieldElement, enabled) => {
      m.experimentalRowContinuation = enabled;
      m.executeCommand(['switchMode', 'math']);
      return m.value;
    }, enabled);
    await keys(page, 'Enter');
    const after = await f.evaluate((m: MathfieldElement) => m.value);
    if (!enabled) expect(after).toBe(before);
    else {
      expect(after.match(/\\iff/g)).toHaveLength(2);
      expect(after).toContain(String.raw`f\,\text{constante}`);
    }
  }
});

test('cancelling a logical step after text restores math mode and one undo step', async ({
  page,
}) => {
  const f = await field(page, String.raw`x=1\iff f\text{ constante}`);
  const read = () =>
    f.evaluate((m: MathfieldElement) => [m.value, m.selection, m.mode]);
  const before = await read();
  expect(before[2]).toBe('math');
  await keys(page, 'Enter', 'Backspace');
  const empty = await read();
  expect(empty[0]).toContain('alignedat');
  await keys(page, 'Backspace');
  expect(await read()).toEqual(before);
  await keys(page, 'Control+z');
  expect(await read()).toEqual(empty);
  await keys(page, 'Control+y');
  expect(await read()).toEqual(before);
  await keys(page, 'Enter');
  expect((await read())[0]).toContain('alignedat');
});

test('Delete at the end of the last row preserves the rest of the derivation', async ({
  page,
}) => {
  const f = await field(page, '');
  await page.keyboard.type('x=1iffy=2');
  const read = () => f.evaluate((m: MathfieldElement) => m.value);
  await keys(
    page,
    'Control+Home',
    'ArrowRight',
    'ArrowRight',
    'ArrowRight',
    'Enter'
  );
  const split = await read();
  expect(split).toContain('gathered');
  await keys(page, 'End', 'Delete');
  const after = await read();
  expect(after).toBe(split);
  expect(after).toContain('y=2');
});

test('continue a quantified statement in an imported logical step', async ({
  page,
}) => {
  const f = await field(
    page,
    aligned(String.raw`x=1&\iff\forall x\in R,f(x)=C`, 1)
  );
  await keys(page, 'ArrowLeft', 'Enter');
  expect(
    (await f.evaluate((m: MathfieldElement) => m.value)).match(/\\iff/g)
  ).toHaveLength(2);
});

for (const source of [
  String.raw`\begin{gathered}x=1\\y=2\end{gathered}`,
  aligned(String.raw`x&=1\\y&=2`, 1),
])
  test('paste whole rows without nesting ' + source, async ({ page }) => {
    const f = await field(page, source, 2);
    const read = () =>
      f.evaluate((m: MathfieldElement) => m.value.replace(/\s/g, ''));
    await f.evaluate((m: MathfieldElement) => m.executeCommand('selectRow'));
    await keys(page, 'Control+c', 'Control+v');
    expect(await read()).toBe(source);
    await f.evaluate((m: MathfieldElement) => {
      m.position = m.lastOffset - 1;
      m.executeCommand('selectRow');
    });
    await keys(page, 'Control+v');
    const replaced = source.replace('y', 'x').replace('2', '1');
    expect(await read()).toBe(replaced);
    await keys(page, 'Control+z');
    expect(await read()).toBe(source);
    await keys(page, 'Control+y');
    expect(await read()).toBe(replaced);
  });
