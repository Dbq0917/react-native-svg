import type { NumberProp } from './types';
import { createExtractCache } from './cache';

const spaceReg = /\s+/;
const commaReg = /,/g;

const lengthListCache = createExtractCache<string, readonly NumberProp[]>();

export default function extractLengthList(
  lengthList?: readonly NumberProp[] | NumberProp
): readonly NumberProp[] {
  if (Array.isArray(lengthList)) {
    return lengthList as NumberProp[];
  } else if (typeof lengthList === 'number') {
    return [lengthList];
  } else if (typeof lengthList === 'string') {
    const cachedLengthList = lengthListCache.get(lengthList);
    if (cachedLengthList !== undefined) {
      return cachedLengthList.slice();
    }
    const parsed = lengthList.trim().replace(commaReg, ' ').split(spaceReg);
    lengthListCache.set(lengthList, parsed.slice());
    return parsed;
  } else {
    return [];
  }
}
