import type { ColorValue } from 'react-native';
import { processColor } from 'react-native';
import { convertPercentageColor } from '../utils/convertPercentageColor';
import { createExtractCache } from './cache';

const urlIdPattern = /^url\(#(.+)\)$/;

const currentColorBrush = { type: 2 };
const contextFillBrush = { type: 3 };
const contextStrokeBrush = { type: 4 };

type Brush = {
  type: number;
  payload?: unknown;
  brushRef?: string;
};

const brushCache = createExtractCache<string, Brush | null>();
const colorCache = createExtractCache<string, number>();

function cloneBrush(brush: Brush | null): Brush | null {
  return brush ? { ...brush } : null;
}

function cacheBrushResult(cacheKey: string | null, brush: Brush | null) {
  if (cacheKey !== null) {
    brushCache.set(cacheKey, cloneBrush(brush));
  }
  return brush;
}

function getCacheKey(color: ColorValue): string | null {
  const colorType = typeof color;
  return colorType === 'string' || colorType === 'number'
    ? `${colorType}:${String(color)}`
    : null;
}

export function processColorCached(color: ColorValue) {
  if (typeof color !== 'string') {
    return processColor(color);
  }
  const cachedColor = colorCache.get(color);
  if (cachedColor !== undefined) {
    return cachedColor;
  }
  const processedColor = processColor(color);
  if (typeof processedColor === 'number') {
    colorCache.set(color, processedColor);
  }
  return processedColor;
}

export default function extractBrush(color: ColorValue): Brush | null {
  const cacheKey = getCacheKey(color);
  if (cacheKey !== null) {
    const cachedBrush = brushCache.get(cacheKey);
    if (cachedBrush !== undefined) {
      return cloneBrush(cachedBrush);
    }
  }

  if (color === 'none') {
    return cacheBrushResult(cacheKey, null);
  }

  if (color === 'currentColor') {
    return cacheBrushResult(cacheKey, { ...currentColorBrush });
  }

  if (color === 'context-fill') {
    return cacheBrushResult(cacheKey, { ...contextFillBrush });
  }

  if (color === 'context-stroke') {
    return cacheBrushResult(cacheKey, { ...contextStrokeBrush });
  }

  const brush = typeof color === 'string' && color.match(urlIdPattern);
  if (brush) {
    return cacheBrushResult(cacheKey, { type: 1, brushRef: brush[1] });
  }

  // Convert percentage RGB/RGBA color to standard RGB/RGBA color
  const colorToProcess = convertPercentageColor(color);
  const processedColor = processColorCached(colorToProcess);
  if (typeof processedColor === 'number') {
    return cacheBrushResult(cacheKey, { type: 0, payload: processedColor });
  }

  if (typeof processedColor === 'object' && processedColor !== null) {
    // if we got an object, it should be `PlatformColor` or `DynamicColorIOS`,
    // so we pass it as an object with `0` value as first item, which is interpreted
    // on the native side as color to be managed by `RCTConvert`.
    return { type: 0, payload: processedColor };
  }

  console.warn(`"${String(color)}" is not a valid color or brush`);
  return null;
}
