import { useSyncExternalStore } from 'react';

export interface HoverStore {
  get: () => string | null;
  set: (id: string | null) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createHoverStore(): HoverStore {
  let current: string | null = null;
  const listeners = new Set<() => void>();

  return {
    get: () => current,
    set: (id: string | null) => {
      if (id === current) return;
      current = id;
      for (const listener of listeners) listener();
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export function useHoverId(store: HoverStore): string | null {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}

export interface VerticalScrollStore {
  get: () => number;
  set: (scrollTop: number) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createVerticalScrollStore(): VerticalScrollStore {
  let current = 0;
  let rafId: number | null = null;
  let pending = 0;
  const listeners = new Set<() => void>();

  const flush = () => {
    rafId = null;
    if (pending === current) return;
    current = pending;
    for (const listener of listeners) listener();
  };

  return {
    get: () => current,
    set: (scrollTop: number) => {
      pending = scrollTop;
      if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
        if (rafId === null) {
          rafId = window.requestAnimationFrame(flush);
        }
      } else {
        flush();
      }
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export function useVerticalScrollTop(store: VerticalScrollStore): number {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}

export interface HorizontalScrollStore {
  get: () => number;
  set: (scrollLeft: number) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createHorizontalScrollStore(): HorizontalScrollStore {
  let current = 0;
  const listeners = new Set<() => void>();

  return {
    get: () => current,
    set: (scrollLeft: number) => {
      if (scrollLeft === current) return;
      current = scrollLeft;
      for (const listener of listeners) listener();
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export function useHorizontalScrollLeft(store: HorizontalScrollStore): number {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}
