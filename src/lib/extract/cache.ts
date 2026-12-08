export const MAX_CACHE_SIZE = 1000;

type CacheNode<K, V> = {
  key: K;
  value: V;
  previous: CacheNode<K, V> | null;
  next: CacheNode<K, V> | null;
};

/**
 * Small LRU cache backed by a Map and an intrusive doubly linked list.
 *
 * Hits only adjust list pointers instead of deleting and re-inserting the Map
 * entry, which matters when the same color/transform/dash is read hundreds of
 * times per frame.
 */
export class LRUCache<K, V> {
  private readonly entries = new Map<K, CacheNode<K, V>>();
  private mostRecent: CacheNode<K, V> | null = null;
  private leastRecent: CacheNode<K, V> | null = null;
  private readonly maxSize: number;

  constructor(maxSize = MAX_CACHE_SIZE) {
    this.maxSize = maxSize;
  }

  has(key: K) {
    return this.entries.has(key);
  }

  get(key: K): V | undefined {
    const node = this.entries.get(key);
    if (!node) {
      return undefined;
    }
    this.touch(node);
    return node.value;
  }

  set(key: K, value: V) {
    const existing = this.entries.get(key);
    if (existing) {
      existing.value = value;
      this.touch(existing);
      return;
    }
    const node: CacheNode<K, V> = {
      key,
      value,
      previous: null,
      next: this.mostRecent,
    };
    if (this.mostRecent) {
      this.mostRecent.previous = node;
    }
    this.mostRecent = node;
    if (!this.leastRecent) {
      this.leastRecent = node;
    }
    this.entries.set(key, node);
    if (this.entries.size > this.maxSize) {
      const oldest = this.leastRecent;
      if (oldest) {
        this.remove(oldest);
        this.entries.delete(oldest.key);
      }
    }
  }

  clear() {
    this.entries.clear();
    this.mostRecent = null;
    this.leastRecent = null;
  }

  get size() {
    return this.entries.size;
  }

  private touch(node: CacheNode<K, V>) {
    if (node === this.mostRecent) {
      return;
    }
    this.remove(node);
    node.previous = null;
    node.next = this.mostRecent;
    if (this.mostRecent) {
      this.mostRecent.previous = node;
    }
    this.mostRecent = node;
  }

  private remove(node: CacheNode<K, V>) {
    if (node.previous) {
      node.previous.next = node.next;
    } else {
      this.mostRecent = node.next;
    }
    if (node.next) {
      node.next.previous = node.previous;
    } else {
      this.leastRecent = node.previous;
    }
  }
}

const extractCaches: LRUCache<unknown, unknown>[] = [];

export function createExtractCache<K, V>(maxSize = MAX_CACHE_SIZE) {
  const cache = new LRUCache<K, V>(maxSize);
  extractCaches.push(cache as LRUCache<unknown, unknown>);
  return cache;
}

export function clearExtractCaches() {
  for (const cache of extractCaches) {
    cache.clear();
  }
}
