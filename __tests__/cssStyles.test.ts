import { parse } from '../src/xml';
import { inlineStyles } from '../src/css/css';
import type { XmlAST } from '../src/ReactNativeSVG';

type ElementRecord = {
  tag: string;
  className?: string;
  style: Record<string, string>;
  props: Record<string, unknown>;
};

function collectStyled(xml: string): ElementRecord[] {
  const records: ElementRecord[] = [];
  parse(xml, (root) => {
    inlineStyles(root);
    const walk = (node: XmlAST) => {
      const inlineStyle =
        node.style ??
        (typeof node.props.style === 'object'
          ? (node.props.style as Record<string, string>)
          : undefined);
      records.push({
        tag: node.tag,
        className:
          typeof node.props.class === 'string' ? node.props.class : undefined,
        style: inlineStyle ? { ...inlineStyle } : {},
        props: { ...node.props },
      });
      for (const child of node.children) {
        if (typeof child === 'object') {
          walk(child);
        }
      }
    };
    walk(root);
    return root;
  });
  return records;
}

function buildIconSet(nodeCount: number, ruleCount: number): string {
  const perGroup = Math.max(1, Math.floor((nodeCount - ruleCount) / ruleCount));
  let css = '<style type="text/css">';
  for (let i = 0; i < ruleCount; i += 1) {
    css += `.icon-${i} path { fill: rgb(${(i * 13) % 256}, ${(i * 29) % 256}, ${
      (i * 47) % 256
    }); }\n`;
  }
  css += '</style>';
  let body = '';
  for (let i = 0; i < ruleCount; i += 1) {
    body += `<g class="icon-${i}">`;
    for (let k = 0; k < perGroup; k += 1) {
      body += `<path d="M${k} 0h8v8h-8z"/>`;
    }
    body += '</g>';
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${css}${body}</svg>`;
}

describe('CSS variables', () => {
  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  test('variables declared in an earlier style block are visible to a later block', () => {
    const xml = `<svg xmlns="http://www.w3.org/2000/svg">
      <style type="text/css">:root { --brand-color: #1a73e8; }</style>
      <style type="text/css">.brand-icon path { fill: var(--brand-color); }</style>
      <g class="brand-icon"><path d="M0 0h10v10z"/></g>
    </svg>`;
    const records = collectStyled(xml);
    const path = records.find((record) => record.tag === 'path');
    expect(path?.style.fill).toBe('#1a73e8');
  });

  test('variables declared after their reference still resolve', () => {
    const xml = `<svg xmlns="http://www.w3.org/2000/svg">
      <style type="text/css">
        .brand-icon path { fill: var(--brand-color); }
        :root { --brand-color: #ff8800; }
      </style>
      <g class="brand-icon"><path d="M0 0h10v10z"/></g>
    </svg>`;
    const records = collectStyled(xml);
    const path = records.find((record) => record.tag === 'path');
    expect(path?.style.fill).toBe('#ff8800');
  });

  test('merges variables across blocks and resolves chains and fallbacks', () => {
    const xml = `<svg xmlns="http://www.w3.org/2000/svg">
      <style>:root { --brand-a: #111111; --brand-b: var(--brand-a); }</style>
      <style>.x path { fill: var(--brand-b); stroke: var(--missing, #222222); }</style>
      <g class="x"><path d="M0 0h10v10z"/></g>
    </svg>`;
    const records = collectStyled(xml);
    const path = records.find((record) => record.tag === 'path');
    expect(path?.style.fill).toBe('#111111');
    expect(path?.style.stroke).toBe('#222222');
  });

  test('resolves var() in presentation attributes using the shared map', () => {
    const xml = `<svg xmlns="http://www.w3.org/2000/svg">
      <style>:root { --brand: #00aa77; }</style>
      <path fill="var(--brand)" stroke="var(--brand)"/>
    </svg>`;
    const records = collectStyled(xml);
    const path = records.find((record) => record.tag === 'path');
    expect(path?.props.fill).toBe('#00aa77');
    expect(path?.props.stroke).toBe('#00aa77');
  });

  test('cyclic variable definitions do not throw', () => {
    const xml = `<svg xmlns="http://www.w3.org/2000/svg">
      <style>
        :root { --a: var(--b); --b: var(--a); }
        .x { fill: var(--a); }
      </style>
      <rect class="x" width="10" height="10"/>
    </svg>`;
    expect(() => collectStyled(xml)).not.toThrow();
  });
});

describe('inline style data URIs and malformed declarations', () => {
  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  test('base64 data URI in an inline style does not crash and keeps sibling declarations', () => {
    const dataUri =
      'url(data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==)';
    const xml = `<svg xmlns="http://www.w3.org/2000/svg">
      <rect style="color: red; background: ${dataUri}; fill: green" width="10" height="10"/>
    </svg>`;
    let records: ElementRecord[] = [];
    expect(() => {
      records = collectStyled(xml);
    }).not.toThrow();
    const rect = records.find((record) => record.tag === 'rect');
    expect(rect?.style.fill).toBe('green');
    expect(rect?.style.color).toBe('red');
    expect(rect?.style.background).toContain('data:image/png;base64,');
  });

  test('unencoded SVG data URI in an inline style is tolerated', () => {
    const xml = `<svg xmlns="http://www.w3.org/2000/svg">
      <rect style="fill: red; background-image: url(data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg'><rect width='10' height='10'/></svg>); stroke: blue" width="10" height="10"/>
    </svg>`;
    expect(() => collectStyled(xml)).not.toThrow();
    const records = collectStyled(xml);
    const rect = records.find((record) => record.tag === 'rect');
    expect(rect?.style.fill).toBe('red');
    expect(rect?.style.stroke).toBe('blue');
    expect(rect?.style.backgroundImage).toContain('data:image/svg+xml;utf8,');
  });

  test('a data URI inline style alongside matching CSS rules still applies the rule', () => {
    const xml = `<svg xmlns="http://www.w3.org/2000/svg">
      <style>.duri { stroke: #123456; stroke-width: 3; }</style>
      <rect class="duri" style="background: url(data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==); fill: orange" width="10" height="10"/>
    </svg>`;
    const records = collectStyled(xml);
    const rect = records.find((record) => record.tag === 'rect');
    expect(rect?.style.stroke).toBe('#123456');
    expect(rect?.style.strokeWidth).toBe('3');
    expect(rect?.style.fill).toBe('orange');
  });

  test('a declaration chunk without a colon is skipped instead of throwing', () => {
    const xml = `<svg xmlns="http://www.w3.org/2000/svg">
      <rect style="base64blobwithoutcolon; fill: teal" width="10" height="10"/>
    </svg>`;
    const records = collectStyled(xml);
    const rect = records.find((record) => record.tag === 'rect');
    expect(rect?.style.fill).toBe('teal');
  });
});

describe('selector matching completeness at scale', () => {
  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  test('all 19500 icon paths are hit by the 500 group rules', () => {
    const xml = buildIconSet(20000, 500);
    const records = collectStyled(xml);
    const paths = records.filter((record) => record.tag === 'path');
    const styled = paths.filter(
      (record) => typeof record.style.fill === 'string'
    );
    expect(paths.length).toBe(19500);
    expect(styled.length).toBe(19500);
    const first = paths[0];
    expect(first.style.fill).toMatch(/^rgb\(\d+, \d+, \d+\)$/);
  });

  test('the classic css fixture keeps its cascade results', () => {
    const xml = `<?xml version="1.0" standalone="no"?>
<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 1000 500">
  <defs>
    <style type="text/css">
      rect { stroke: blue; fill: yellow; }
      .redbox { fill: red; }
      g .class-1, g .class-2 { stroke-width: 16; }
      .class-2.transparent { fill-opacity: 0.3; }
    </style>
  </defs>
  <g>
    <rect class="redbox class-1" x="100" y="0" width="1000" height="200" />
  </g>
  <g>
    <rect class="redbox class-2 transparent" x="100" y="350" width="750" height="200" />
  </g>
</svg>`;
    const records = collectStyled(xml);
    const rects = records.filter((record) => record.tag === 'rect');
    expect(rects).toHaveLength(2);
    expect(rects[0].style).toMatchObject({
      fill: 'red',
      stroke: 'blue',
      strokeWidth: '16',
    });
    expect(rects[1].style).toMatchObject({
      fill: 'red',
      stroke: 'blue',
      strokeWidth: '16',
      fillOpacity: '0.3',
    });
  });
});
