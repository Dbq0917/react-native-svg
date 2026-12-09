import renderer from 'react-test-renderer';
import Svg, { Rect } from '../src';
import RectClass from '../src/elements/Rect';
import { withoutXY } from '../src/lib/extract/extractProps';

/*
 * Performance harness for a screen made of thousands of small SVG
 * primitives inside a scrollable list. It simulates the screen scrolling
 * into view (mount), out of view (unmount) and back in (remount), plus a
 * steady-state update frame while the screen is visible.
 *
 * Timings are printed for before/after comparison; assertions only guard
 * correctness so the suite stays stable on shared CI machines.
 */

const ELEMENT_COUNT = 2000;

const renderScreen = (seed: number) => (
  <Svg width="400" height="800">
    {Array.from({ length: ELEMENT_COUNT }, (_, i) => (
      <Rect
        key={i}
        x={(i % 20) * 20}
        y={Math.floor(i / 20) * 8}
        width="18"
        height="6"
        fill={(i + seed) % 2 === 0 ? '#f00' : '#0f0'}
      />
    ))}
  </Svg>
);

const measure = (label: string, fn: () => void) => {
  const start = performance.now();
  fn();
  const ms = performance.now() - start;
  // eslint-disable-next-line no-console
  console.log(`[perf] ${label}: ${ms.toFixed(1)}ms`);
  return ms;
};

const measureBest = (label: string, rounds: number, fn: () => void) => {
  let best = Infinity;
  for (let i = 0; i < rounds; i++) {
    const start = performance.now();
    fn();
    best = Math.min(best, performance.now() - start);
  }
  // eslint-disable-next-line no-console
  console.log(`[perf] ${label}: ${best.toFixed(1)}ms (best of ${rounds})`);
  return best;
};

const measureMemory = (label: string, fn: () => void) => {
  if (global.gc) {
    global.gc();
  }
  const before = process.memoryUsage().heapUsed;
  fn();
  if (global.gc) {
    global.gc();
  }
  const delta = process.memoryUsage().heapUsed - before;
  // eslint-disable-next-line no-console
  console.log(
    `[perf] ${label}: ${(delta / 1024 / 1024).toFixed(2)}MB heap delta`
  );
  return delta;
};

describe('thousands of elements scrolling in and out', () => {
  test('mount, unmount, remount and steady-state update', () => {
    let tree: renderer.ReactTestRenderer | undefined;

    // Warm up JIT and module caches before measuring.
    renderer.act(() => {
      tree = renderer.create(renderScreen(0));
    });
    renderer.act(() => {
      tree!.unmount();
    });

    const mountMs = measureBest(
      `mount ${ELEMENT_COUNT} elements (scroll in)`,
      3,
      () => {
        renderer.act(() => {
          tree = renderer.create(renderScreen(0));
        });
        renderer.act(() => {
          tree!.unmount();
        });
      }
    );

    measureMemory('mount heap', () => {
      renderer.act(() => {
        tree = renderer.create(renderScreen(0));
      });
    });

    expect(tree!.root.findAllByType(Rect)).toHaveLength(ELEMENT_COUNT);

    measureBest('steady-state update frame (prop change)', 5, () => {
      renderer.act(() => {
        tree!.update(renderScreen(1));
      });
      renderer.act(() => {
        tree!.update(renderScreen(0));
      });
    });

    measure('unmount (scroll out)', () => {
      renderer.act(() => {
        tree!.unmount();
      });
    });

    measureBest(`remount ${ELEMENT_COUNT} elements (scroll back in)`, 3, () => {
      renderer.act(() => {
        tree = renderer.create(renderScreen(0));
      });
      renderer.act(() => {
        tree!.unmount();
      });
    });

    renderer.act(() => {
      tree = renderer.create(renderScreen(0));
    });
    expect(tree!.root.findAllByType(Rect)).toHaveLength(ELEMENT_COUNT);
    renderer.act(() => {
      tree!.unmount();
    });

    expect(mountMs).toBeGreaterThan(0);
  });

  test('per-element preparation cost', () => {
    const props = { x: 0, y: 0, width: 10, height: 10, fill: '#f00' };
    const touchableProps = { ...props, onPress: () => undefined };

    let sink: unknown;
    measureBest(`construct ${ELEMENT_COUNT} plain element instances`, 5, () => {
      for (let i = 0; i < ELEMENT_COUNT; i++) {
        sink = new RectClass(props);
      }
    });

    measureBest(
      `construct ${ELEMENT_COUNT} touchable element instances`,
      5,
      () => {
        for (let i = 0; i < ELEMENT_COUNT; i++) {
          sink = new RectClass(touchableProps);
        }
      }
    );

    const instance = new RectClass(props);
    measureBest(`extract props for ${ELEMENT_COUNT} elements`, 5, () => {
      for (let i = 0; i < ELEMENT_COUNT; i++) {
        sink = withoutXY(instance, props);
      }
    });

    expect(sink).not.toBe(undefined);
  });
});
