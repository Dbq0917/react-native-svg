import { extract } from '../src/lib/extract/extractProps';
import type { NumberProp } from '../src/lib/extract/types';

const props = {
  fill: '#123456',
  stroke: '#654321',
  strokeWidth: 2,
  strokeDasharray: '4, 2',
  transform: 'translate(12, 24) rotate(30)',
  opacity: 0.8,
};

const otherProps = {
  fill: '#abcdef',
  stroke: '#fedcba',
  strokeDasharray: '1 3',
  transform: 'scale(2)',
};

type MutableExtractedProps = {
  matrix: number[];
  fill: { payload: number };
  strokeDasharray: NumberProp[];
};

test('repeated extraction returns identical native props', () => {
  const first = extract({}, props);
  const second = extract({}, props);
  const afterOtherElement = extract({}, otherProps);
  const third = extract({}, props);

  expect(second).toEqual(first);
  expect(afterOtherElement).not.toEqual(first);
  expect(third).toEqual(first);
});

test('cached native props are not mutated by previous callers', () => {
  const expected = extract({}, props);
  const first = extract({}, props) as unknown as MutableExtractedProps;

  first.matrix[0] = -1;
  first.fill.payload = -1;
  first.strokeDasharray[0] = -1;

  const afterMutation = extract({}, props);
  expect(afterMutation).toEqual(expected);
});
