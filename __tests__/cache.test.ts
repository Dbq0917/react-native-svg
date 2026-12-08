import { LRUCache, MAX_CACHE_SIZE } from '../src/lib/extract/cache';

test('evicts the least recently used entry', () => {
  const cache = new LRUCache<string, number>(2);
  cache.set('a', 1);
  cache.set('b', 2);
  cache.get('a');
  cache.set('c', 3);

  expect(cache.has('a')).toBe(true);
  expect(cache.has('b')).toBe(false);
  expect(cache.has('c')).toBe(true);
});

test('keeps the cache bounded by the configured limit', () => {
  const cache = new LRUCache<number, number>();
  for (let i = 0; i < MAX_CACHE_SIZE + 1; i++) {
    cache.set(i, i);
  }

  expect(cache.size).toBe(MAX_CACHE_SIZE);
  expect(cache.has(0)).toBe(false);
  expect(cache.has(MAX_CACHE_SIZE)).toBe(true);
});
