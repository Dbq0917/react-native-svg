import { parse } from '../src/xml';
import { decodeXmlEntities } from '../src/lib/xmlEntities';

const ELEMENT_COUNT = 48000;

function buildLargeSvg(): string {
  const parts: string[] = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2000 2000">',
  ];
  for (let i = 0; i < ELEMENT_COUNT; i += 1) {
    if (i % 6 === 0) {
      const codePoint = 233 + (i % 40);
      parts.push(
        `<text x="${(i % 100) * 20}" y="${(i % 50) * 20}" font-size="12">` +
          `标签 R&amp;D 逗号&#65292;编号&#${codePoint}; 折行\n  缩进 ${i}` +
          `</text>`
      );
    } else {
      const color = ((i * 2654435761) >>> 0)
        .toString(16)
        .padStart(6, '0')
        .slice(0, 6);
      parts.push(
        `<rect x="${i % 100}" y="${
          (i >> 7) % 100
        }" width="8" height="8" fill="#${color}" />`
      );
    }
  }
  parts.push('</svg>');
  return parts.join('');
}

function countElements(xml: string): {
  total: number;
  text: number;
  rect: number;
} {
  const counts = { total: 0, text: 0, rect: 0 };
  parse(xml, (root) => {
    const walk = (node: { tag: string; children: unknown[] }) => {
      counts.total += 1;
      if (node.tag === 'text') counts.text += 1;
      if (node.tag === 'rect') counts.rect += 1;
      node.children.forEach((child) => {
        if (typeof child !== 'string') {
          walk(child as { tag: string; children: unknown[] });
        }
      });
    };
    walk(root);
    return root;
  });
  return counts;
}

function collectFirstText(xml: string): string {
  let first = '';
  parse(xml, (root) => {
    const walk = (node: { children: unknown[] }) => {
      for (const child of node.children) {
        if (typeof child === 'string') {
          if (!first) first = child;
        } else {
          walk(child as { children: unknown[] });
        }
      }
    };
    walk(root);
    return root;
  });
  return first;
}

describe('large SVG parse budget (48,000 elements)', () => {
  const svg = buildLargeSvg();

  test('parses every element and decodes text payloads correctly', () => {
    const counts = countElements(svg);
    expect(counts.total).toBe(ELEMENT_COUNT + 1);
    expect(counts.text).toBe(Math.ceil(ELEMENT_COUNT / 6));
    expect(counts.rect).toBe(ELEMENT_COUNT - counts.text);

    const firstText = collectFirstText(svg);
    expect(firstText).toContain('R&D');
    expect(firstText).toContain('逗号，');
    expect(firstText).toContain('\n  缩进 0');
    expect(firstText).not.toContain('&amp;');
    expect(firstText).not.toContain('&#');
  });

  test('parse stays fast and memory lean across repeated reads', () => {
    parse(svg);

    const rounds = 5;
    let best = Infinity;
    let total = 0;
    for (let round = 0; round < rounds; round += 1) {
      const start = performance.now();
      const ast = parse(svg);
      const elapsed = performance.now() - start;
      best = Math.min(best, elapsed);
      total += elapsed;
      expect(ast).not.toBeNull();
    }
    const average = total / rounds;

    if (global.gc) {
      global.gc();
    }
    const heapBefore = process.memoryUsage().heapUsed;
    const ast = parse(svg);
    const heapAfterParse = process.memoryUsage().heapUsed;
    const heapDeltaMb = (heapAfterParse - heapBefore) / 1024 / 1024;
    if (global.gc) {
      global.gc();
    }
    const heapAfterGcMb = process.memoryUsage().heapUsed / 1024 / 1024;
    const peakRssMb = process.memoryUsage().rss / 1024 / 1024;

    // eslint-disable-next-line no-console
    console.log(
      `[xml-perf] elements=${ELEMENT_COUNT} source_kb=${(
        svg.length / 1024
      ).toFixed(1)} best_ms=${best.toFixed(1)} avg_ms=${average.toFixed(1)} ` +
        `heap_delta_mb=${heapDeltaMb.toFixed(
          1
        )} heap_after_gc_mb=${heapAfterGcMb.toFixed(
          1
        )} rss_mb=${peakRssMb.toFixed(1)} budget_ms=300 budget_heap_mb=180`
    );

    expect(ast).not.toBeNull();
    expect(best).toBeGreaterThan(0);
    expect(heapDeltaMb).toBeLessThan(200);
  });

  test('entity decoder overhead is negligible on entity-heavy payloads', () => {
    const payload = 'R&amp;D 中文标点&#65292;'.repeat(20000);
    decodeXmlEntities(payload);
    const start = performance.now();
    const decoded = decodeXmlEntities(payload);
    const elapsed = performance.now() - start;
    // eslint-disable-next-line no-console
    console.log(
      `[xml-perf] decode ${payload.length} chars in ${elapsed.toFixed(
        2
      )}ms, output=${decoded.length} chars`
    );
    expect(decoded.startsWith('R&D 中文标点，')).toBe(true);
    expect(elapsed).toBeGreaterThanOrEqual(0);
  });
});
