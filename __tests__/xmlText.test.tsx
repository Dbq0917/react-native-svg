import * as React from 'react';
import renderer from 'react-test-renderer';
import { parse, SvgXml } from '../src/xml';
import { decodeXmlEntities } from '../src/lib/xmlEntities';
import TextElement from '../src/elements/Text';
import TSpanElement from '../src/elements/TSpan';
import type { XmlAST } from '../src/xml';

const SVG_OPEN = '<svg xmlns="http://www.w3.org/2000/svg">';
const SVG_CLOSE = '</svg>';

function textSvg(body: string, attrs = ''): string {
  return `${SVG_OPEN}<text${attrs}>${body}</text>${SVG_CLOSE}`;
}

function collectTextNodes(xml: string): string[] {
  const texts: string[] = [];
  parse(xml, (root) => {
    const walk = (node: XmlAST) => {
      node.children.forEach((child) => {
        if (typeof child === 'string') {
          texts.push(child);
        } else {
          walk(child);
        }
      });
    };
    walk(root);
    return root;
  });
  return texts;
}

function collectNodes(xml: string): XmlAST[] {
  const nodes: XmlAST[] = [];
  parse(xml, (root) => {
    const walk = (node: XmlAST) => {
      nodes.push(node);
      node.children.forEach((child) => {
        if (typeof child !== 'string') {
          walk(child);
        }
      });
    };
    walk(root);
    return root;
  });
  return nodes;
}

function renderSvgXml(xml: string): renderer.ReactTestRenderer {
  let tree: renderer.ReactTestRenderer | undefined;
  renderer.act(() => {
    tree = renderer.create(<SvgXml xml={xml} />);
  });
  if (!tree) {
    throw new Error('SvgXml failed to render');
  }
  return tree;
}

function unmountTree(tree: renderer.ReactTestRenderer): void {
  renderer.act(() => {
    tree.unmount();
  });
}

describe('decodeXmlEntities: XML entity layer', () => {
  test('decodes the five predefined XML entities exactly once', () => {
    expect(decodeXmlEntities('&amp;')).toBe('&');
    expect(decodeXmlEntities('&lt;')).toBe('<');
    expect(decodeXmlEntities('&gt;')).toBe('>');
    expect(decodeXmlEntities('&quot;')).toBe('"');
    expect(decodeXmlEntities('&apos;')).toBe("'");
    expect(decodeXmlEntities('R&amp;D')).toBe('R&D');
    expect(decodeXmlEntities('a &lt;b&gt; &amp; c')).toBe('a <b> & c');
  });

  test('decodes decimal and hexadecimal numeric character references', () => {
    expect(decodeXmlEntities('&#233;')).toBe('é');
    expect(decodeXmlEntities('&#65292;')).toBe('，');
    expect(decodeXmlEntities('&#xff0c;')).toBe('，');
    expect(decodeXmlEntities('&#x4e2d;&#x6587;')).toBe('中文');
    expect(decodeXmlEntities('&#128512;')).toBe('😀');
    expect(decodeXmlEntities('&#x1F600;')).toBe('😀');
  });

  test('keeps unrecognized or malformed entity writing verbatim', () => {
    expect(decodeXmlEntities('&nbsp;')).toBe('&nbsp;');
    expect(decodeXmlEntities('&mdash;')).toBe('&mdash;');
    expect(decodeXmlEntities('&notARealEntity;')).toBe('&notARealEntity;');
    expect(decodeXmlEntities('&amp')).toBe('&amp');
    expect(decodeXmlEntities('&#233')).toBe('&#233');
    expect(decodeXmlEntities('&#xZZ;')).toBe('&#xZZ;');
    expect(decodeXmlEntities('&#xD800;')).toBe('&#xD800;');
    expect(decodeXmlEntities('&#xFFFE;')).toBe('&#xFFFE;');
    expect(decodeXmlEntities('&#x110000;')).toBe('&#x110000;');
    expect(decodeXmlEntities('R&D')).toBe('R&D');
    expect(decodeXmlEntities('a & b')).toBe('a & b');
    expect(decodeXmlEntities('&')).toBe('&');
  });

  test('single pass never re-decodes entities produced by the replacement', () => {
    expect(decodeXmlEntities('&amp;lt;')).toBe('&lt;');
    expect(decodeXmlEntities('&amp;amp;')).toBe('&amp;');
    expect(decodeXmlEntities('R&amp;amp;D')).toBe('R&amp;D');
  });

  test('returns entity-free input by reference without scanning', () => {
    const plain = 'plain Chinese text with no ampersand 中文标点，。';
    expect(decodeXmlEntities(plain)).toBe(plain);
  });
});

describe('parse: source-file escaping is recognized', () => {
  test('R&amp;D in source text renders as a single R&D string', () => {
    const texts = collectTextNodes(textSvg('R&amp;D'));
    expect(texts).toEqual(['R&D']);
  });

  test('bare R&D (already decoded / API-style bytes) stays R&D and is not split', () => {
    const texts = collectTextNodes(textSvg('R&D'));
    expect(texts).toEqual(['R&D']);
  });

  test('escaped and already-decoded R&D converge to the same text', () => {
    const fromFile = collectTextNodes(textSvg('R&amp;D'))[0];
    const fromApi = collectTextNodes(textSvg('R&D'))[0];
    expect(fromFile).toBe('R&D');
    expect(fromApi).toBe(fromFile);
    expect(
      collectNodes(textSvg('R&amp;D')).filter((n) => n.tag === 'text')
    ).toHaveLength(1);
  });

  test('Chinese commas encoded as numeric references match literal commas', () => {
    const literal = collectTextNodes(textSvg('你好，世界'))[0];
    const decimal = collectTextNodes(textSvg('你好&#65292;世界'))[0];
    const hex = collectTextNodes(textSvg('你好&#xff0c;世界'))[0];
    expect(literal).toBe('你好，世界');
    expect(decimal).toBe(literal);
    expect(hex).toBe(literal);
  });

  test('numeric codes such as &#233; are decoded instead of printed as codes', () => {
    expect(collectTextNodes(textSvg('caf&#233;'))[0]).toBe('café');
    expect(collectTextNodes(textSvg('标点&#12290;结尾'))[0]).toBe('标点。结尾');
  });

  test('entities in attribute values are decoded once and numeric values coerce', () => {
    const xml = `${SVG_OPEN}<text data-label="R&amp;D &#65292;" x="&#49;" y="2">x</text>${SVG_CLOSE}`;
    const textNode = collectNodes(xml).find((node) => node.tag === 'text');
    expect(textNode).toBeDefined();
    if (!textNode) {
      throw new Error('text node missing from parsed AST');
    }
    expect(textNode.props.dataLabel).toBe('R&D ，');
    expect(textNode.props.x).toBe(1);
    expect(textNode.props.y).toBe(2);
    expect(collectTextNodes(xml)).toEqual(['x']);
  });

  test('CDATA sections stay literal because CDATA is raw character data', () => {
    const xml = `${SVG_OPEN}<text><![CDATA[R&amp;D &#233;]]></text>${SVG_CLOSE}`;
    expect(collectTextNodes(xml)).toEqual(['R&amp;D &#233;']);
  });
});

describe('parse: folding, indentation and spacing are byte-faithful', () => {
  test('three source lines with leading spaces keep every newline and space', () => {
    const folded = '第一行\n  第二行\n    第三行';
    expect(collectTextNodes(textSvg(folded))).toEqual([folded]);
    const rendered = collectTextNodes(textSvg(folded))[0];
    expect(rendered).toContain('\n  第二行');
    expect(rendered).toContain('\n    第三行');
    expect(rendered.split('\n')).toHaveLength(3);
  });

  test('the designer fixture with Chinese punctuation and folded indentation is exact', () => {
    const source =
      '标签 R&amp;D 与中文标点，\n  第二折行带两个空格\n    第三折行带四个空格。';
    const expected =
      '标签 R&D 与中文标点，\n  第二折行带两个空格\n    第三折行带四个空格。';
    expect(collectTextNodes(textSvg(source))).toEqual([expected]);
  });

  test('tabs and repeated spaces inside text are preserved', () => {
    const spaced = 'a\tb   c';
    expect(collectTextNodes(textSvg(spaced))).toEqual([spaced]);
  });

  test('formatting whitespace between elements is still ignored', () => {
    const xml = `${SVG_OPEN}\n  <rect x="0" y="0" width="1" height="1" />\n  <text>ok</text>\n${SVG_CLOSE}`;
    const texts = collectTextNodes(xml);
    expect(texts).toEqual(['ok']);
  });

  test('entity decoding never rewrites surrounding whitespace', () => {
    const source = 'R&amp;D\n  中文&#65292;';
    expect(collectTextNodes(textSvg(source))).toEqual(['R&D\n  中文，']);
  });
});

describe('parse: unknown writing must not empty the image', () => {
  test('malformed entities are preserved while sibling elements still parse', () => {
    const xml = `${SVG_OPEN}
      <rect x="0" y="0" width="10" height="10" fill="#f00" />
      <text>bad &unknown; and &#xZZ; and truncated &amp here</text>
      <rect x="1" y="1" width="10" height="10" fill="#0f0" />
    ${SVG_CLOSE}`;
    const nodes = collectNodes(xml);
    expect(nodes.some((node) => node.tag === 'svg')).toBe(true);
    expect(nodes.filter((node) => node.tag === 'rect')).toHaveLength(2);
    expect(nodes.filter((node) => node.tag === 'text')).toHaveLength(1);
    expect(collectTextNodes(xml)[0]).toBe(
      'bad &unknown; and &#xZZ; and truncated &amp here'
    );
  });

  test('a document full of entity edge cases still returns an AST', () => {
    const xml = textSvg(
      '&amp; &lt; &gt; &quot; &apos; &#233; &#x4e2d; &nbsp; &bad; &#99999999; R&D'
    );
    const ast = parse(xml);
    expect(ast).not.toBeNull();
    expect(collectTextNodes(xml)[0]).toBe(
      '& < > " \' é 中 &nbsp; &bad; &#99999999; R&D'
    );
  });
});

describe('SvgXml: decoded strings reach the React/Text pipeline', () => {
  test('renders the decoded label as Text children without entity markers', () => {
    const xml = textSvg('R&amp;D 研发&#65292;');
    const tree = renderSvgXml(xml);

    const textInstances = tree.root.findAllByType(TextElement);
    expect(textInstances).toHaveLength(1);
    expect(textInstances[0].props.children).toEqual(['R&D 研发，']);

    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain('R&D 研发，');

    const textPropsJson = JSON.stringify(textInstances[0].props);
    expect(textPropsJson).toContain('R&D 研发，');
    expect(textPropsJson).not.toContain('&amp;');
    expect(textPropsJson).not.toContain('&#65292;');

    unmountTree(tree);
  });

  test('component output is identical for escaped source and raw API-style string', () => {
    const renderLabel = (xml: string) => {
      const tree = renderSvgXml(xml);
      const label = tree.root.findAllByType(TextElement)[0]?.props.children;
      unmountTree(tree);
      return label;
    };

    expect(renderLabel(textSvg('R&amp;D'))).toEqual(['R&D']);
    expect(renderLabel(textSvg('R&D'))).toEqual(['R&D']);
  });
});

describe('narrative regression: the reported artwork end to end', () => {
  test('file-escaped source and already-decoded API bytes converge exactly', () => {
    const artwork = [
      SVG_OPEN,
      '<text x="0" y="20">标签 R&amp;D</text>',
      '<text x="0" y="60">逗号&#65292;和&#233;</text>',
      '<text x="0" y="100">一句话\n  折成三行\n    缩进保留</text>',
      '<rect x="0" y="0" width="1" height="1" />',
      SVG_CLOSE,
    ].join('');

    const expectedTexts = [
      '标签 R&D',
      '逗号，和é',
      '一句话\n  折成三行\n    缩进保留',
    ];

    expect(collectTextNodes(artwork)).toEqual(expectedTexts);

    const apiStyle = artwork
      .replace(/&amp;/g, '&')
      .replace(/&#65292;/g, '，')
      .replace(/&#233;/g, 'é');

    expect(collectTextNodes(apiStyle)).toEqual(expectedTexts);

    const nodes = collectNodes(artwork);
    expect(nodes.filter((node) => node.tag === 'text')).toHaveLength(3);
    expect(nodes.filter((node) => node.tag === 'rect')).toHaveLength(1);
  });

  test('unknown entity writing never blanks the whole image', () => {
    const xml = `${SVG_OPEN}
      <text>R&amp;D &amp; &unknown; &#xZZ; 中文，</text>
      <rect width="2" height="2" />
    ${SVG_CLOSE}`;

    const ast = parse(xml);
    expect(ast).not.toBeNull();
    expect(
      collectNodes(xml).filter((node) => node.tag === 'rect')
    ).toHaveLength(1);
    expect(collectTextNodes(xml)[0]).toBe('R&D & &unknown; &#xZZ; 中文，');
  });

  test('folded lines and indentation reach TSpan content byte-for-byte', () => {
    const folded = '一句话\n  折成三行\n    缩进保留';
    const tree = renderSvgXml(textSvg(folded));

    const tspans = tree.root.findAllByType(TSpanElement);
    expect(tspans).toHaveLength(1);
    expect(tspans[0].props.children).toBe(folded);

    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain('一句话\\n  折成三行\\n    缩进保留');

    unmountTree(tree);
  });
});
