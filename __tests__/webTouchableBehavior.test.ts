import { Circle } from '../src/elements.web';

/* eslint-disable @typescript-eslint/no-explicit-any */
type WebHandlers = {
  touchableHandleStartShouldSetResponder: (e: any) => boolean;
  touchableHandleResponderGrant: (e: any) => void;
};
/* eslint-enable @typescript-eslint/no-explicit-any */

const createLongPressEvent = () => {
  const target = {
    measure: (callback: (...args: number[]) => void) =>
      callback(0, 0, 100, 100, 0, 0), // eslint-disable-line n/no-callback-literal
  };
  const touch = {
    identifier: 1,
    pageX: 50,
    pageY: 50,
    locationX: 50,
    locationY: 50,
  };
  const event = {
    persist: jest.fn(),
    currentTarget: target,
    nativeEvent: {
      ...touch,
      target,
      touches: [touch],
      changedTouches: [touch],
      timestamp: 100,
    },
  };
  return { event };
};

describe('web WebShape touch wiring', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('a delayLongPress-only web element runs the shared long-press machine', () => {
    const onLongPress = jest.fn();
    const circle = new Circle({ delayLongPress: 200, onLongPress });
    const handlers = circle as unknown as WebHandlers;
    const { event } = createLongPressEvent();

    expect(
      Object.prototype.hasOwnProperty.call(
        circle,
        'touchableHandleResponderGrant'
      )
    ).toBe(true);
    expect(handlers.touchableHandleStartShouldSetResponder(event)).toBe(true);

    handlers.touchableHandleResponderGrant(event);
    jest.advanceTimersByTime(200);
    expect(onLongPress).toHaveBeenCalledTimes(1);
  });

  test('a plain web element keeps shared prototype methods without instance binding', () => {
    const circle = new Circle({ fill: 'red' });
    expect(
      Object.prototype.hasOwnProperty.call(
        circle,
        'touchableHandleResponderGrant'
      )
    ).toBe(false);
    expect(typeof circle.touchableHandleResponderGrant).toBe('function');
  });
});
