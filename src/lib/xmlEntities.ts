const PREDEFINED_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

const ENTITY_PATTERN =
  /&(?:#x([0-9a-fA-F]+)|#([0-9]+)|([A-Za-z][A-Za-z0-9]*));/g;

function isXmlCodePoint(codePoint: number): boolean {
  return (
    codePoint === 0x09 ||
    codePoint === 0x0a ||
    codePoint === 0x0d ||
    (codePoint >= 0x20 && codePoint <= 0xd7ff) ||
    (codePoint >= 0xe000 && codePoint <= 0xfffd) ||
    (codePoint >= 0x10000 && codePoint <= 0x10ffff)
  );
}

function decodeNumericReference(
  digits: string,
  radix: 10 | 16,
  raw: string
): string {
  const codePoint = Number.parseInt(digits, radix);
  if (!Number.isFinite(codePoint) || !isXmlCodePoint(codePoint)) {
    return raw;
  }
  return String.fromCodePoint(codePoint);
}

export function decodeXmlEntities(value: string): string {
  if (value.indexOf('&') === -1) {
    return value;
  }

  return value.replace(
    ENTITY_PATTERN,
    (
      match: string,
      hexDigits?: string,
      decimalDigits?: string,
      entityName?: string
    ): string => {
      if (hexDigits !== undefined) {
        return decodeNumericReference(hexDigits, 16, match);
      }
      if (decimalDigits !== undefined) {
        return decodeNumericReference(decimalDigits, 10, match);
      }
      if (entityName !== undefined) {
        const resolved = PREDEFINED_ENTITIES[entityName];
        return resolved === undefined ? match : resolved;
      }
      return match;
    }
  );
}
