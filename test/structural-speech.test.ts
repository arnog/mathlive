import { convertLatexToSpeakableText } from '../src/public/mathlive-ssr';

test.each([
  ['underbrace', 'under brace'],
])(
  'local %s projection retains the body and distinct shape name',
  (command, name) => {
    const spoken = convertLatexToSpeakableText('\\' + command + '{17+23}_{k}');
    expect(spoken).toContain(name);
    expect(spoken).toContain('17');
    expect(spoken).toContain('23');
    expect(spoken).toContain('plus');
    expect(spoken).toContain('K');
    expect(spoken).toContain('lower label');
  }
);
test('native alignedat narration retains ordered rows, meaningful empties and comments without checking truth', () => {
  const spoken = convertLatexToSpeakableText(
    '\\begin{alignedat}{2}17&=23&&\\text{Keep}\\\\41&=59&&\\text{Other}\\end{alignedat}'
  );
  expect(spoken).toContain('begin aligned array');
  expect(spoken).toContain('end aligned array');
  for (const value of ['17', '23', '41', '59', 'Keep', 'Other'])
    expect(spoken).toContain(value);
  expect(spoken.indexOf('17')).toBeLessThan(spoken.indexOf('41'));
  expect(spoken).toContain('row 2');
  expect(spoken).toContain('column 3: blank');
  expect(spoken).not.toMatch(/(?:incorrect|correct|proved)/);
});
test('nested matrix and case bodies retain their own structural boundaries', () => {
  const matrix = convertLatexToSpeakableText(
    '\\begin{alignedat}{1}A&=\\begin{pmatrix}7&8\\\\9&10\\end{pmatrix}\\end{alignedat}'
  );
  expect(matrix).toContain('begin aligned array');
  expect(matrix).toContain('begin parenthesis matrix');
  for (const value of ['7', '8', '9', '10']) expect(matrix).toContain(value);
  expect(matrix.indexOf('end parenthesis matrix')).toBeLessThan(
    matrix.indexOf('end aligned array')
  );
  const cases = convertLatexToSpeakableText(
    '\\begin{cases}x=17\\\\y=23\\end{cases}'
  );
  expect(cases).toContain('begin cases');
  expect(cases).toContain('17');
  expect(cases).toContain('23');
});

test('other native array layouts stay generically structural rather than silently empty', () => {
  const spoken = convertLatexToSpeakableText(
    '\\begin{gathered}17\\\\23\\end{gathered}'
  );
  expect(spoken).toContain('begin array');
  expect(spoken).toContain('17');
  expect(spoken).toContain('23');
  expect(spoken).not.toContain('aligned array');
});
test('overbrace limits are described as upper labels, not powers', () => {
  const spoken = convertLatexToSpeakableText('\\overbrace{17+23}^{k}');
  expect(spoken).toContain('over brace');
  expect(spoken).toContain('upper label');
  expect(spoken).toContain('17');
  expect(spoken).not.toContain('to the');
});
