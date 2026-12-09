import { hasTouchableProperty } from '../src/web/utils/hasProperty';

const noop = () => ({});

describe('web hasTouchableProperty', () => {
  test('is false without touchable props', () => {
    expect(hasTouchableProperty({})).toBe(false);
    expect(hasTouchableProperty({ accessible: true })).toBe(false);
  });

  test('is true for press callbacks', () => {
    expect(hasTouchableProperty({ onPress: noop })).toBe(true);
    expect(hasTouchableProperty({ onPressIn: noop })).toBe(true);
    expect(hasTouchableProperty({ onPressOut: noop })).toBe(true);
    expect(hasTouchableProperty({ onLongPress: noop })).toBe(true);
  });

  test('is true for delay-only elements, matching native', () => {
    expect(hasTouchableProperty({ delayLongPress: 200 })).toBe(true);
    expect(hasTouchableProperty({ delayPressIn: 100 })).toBe(true);
    expect(hasTouchableProperty({ delayPressOut: 100 })).toBe(true);
  });

  test('is true when disabled is set, matching native', () => {
    expect(hasTouchableProperty({ disabled: true })).toBe(true);
    expect(hasTouchableProperty({ disabled: false })).toBe(true);
  });
});
