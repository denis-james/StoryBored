import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useSearch } from './useSearch.js';

const reply = (results) => ({ ok: true, json: async () => ({ results }) });
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', vi.fn());
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('waits 300ms, trims the query, and uses the current media filter', async () => {
  fetch.mockResolvedValue(reply([{ story_id: 'tmdb:tv:1' }]));
  const { result, rerender } = renderHook(({ query, filter }) => useSearch(query, filter), {
    initialProps: { query: 'D', filter: 'all' },
  });
  await act(() => vi.advanceTimersByTimeAsync(500));
  expect(fetch).not.toHaveBeenCalled();
  rerender({ query: ' Dar ', filter: 'tv' });
  await act(() => vi.advanceTimersByTimeAsync(299));
  expect(fetch).not.toHaveBeenCalled();
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch.mock.calls[0][0]).toBe('/api/search?query=Dar&media_type=tv');
  expect(result.current.results[0].story_id).toBe('tmdb:tv:1');
});

it('aborts and ignores an older response even when fetch ignores cancellation', async () => {
  let oldResolve;
  fetch.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        oldResolve = resolve;
      }),
  );
  fetch.mockResolvedValueOnce(reply([{ title: 'New result' }]));
  const { result, rerender } = renderHook(({ query }) => useSearch(query, 'all'), {
    initialProps: { query: 'Dar' },
  });
  await act(() => vi.advanceTimersByTimeAsync(300));
  const oldSignal = fetch.mock.calls[0][1].signal;
  rerender({ query: 'Dark' });
  expect(oldSignal.aborted).toBe(true);
  await act(() => vi.advanceTimersByTimeAsync(300));
  expect(result.current.results[0].title).toBe('New result');
  await act(async () => oldResolve(reply([{ title: 'Stale result' }])));
  expect(result.current.results[0].title).toBe('New result');
});

it('clears results and cancels pending work on clear and filter changes', async () => {
  fetch.mockResolvedValue(reply([{ title: 'Dark' }]));
  const { result, rerender } = renderHook(({ query, filter }) => useSearch(query, filter), {
    initialProps: { query: 'Dark', filter: 'all' },
  });
  await act(() => vi.advanceTimersByTimeAsync(300));
  rerender({ query: 'Dark', filter: 'movie' });
  expect(result.current.results).toEqual([]);
  rerender({ query: '', filter: 'movie' });
  await act(() => vi.advanceTimersByTimeAsync(500));
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(result.current.status).toBe('idle');
});

it('shows a provider error and supports retry', async () => {
  fetch
    .mockResolvedValueOnce({
      ok: false,
      json: async () => ({ detail: { message: 'TMDB token missing' } }),
    })
    .mockResolvedValueOnce(reply([]));
  const { result, rerender } = renderHook(({ retry }) => useSearch('Dark', 'all', retry), {
    initialProps: { retry: 0 },
  });
  await act(() => vi.advanceTimersByTimeAsync(300));
  expect(result.current.error).toBe('TMDB token missing');
  rerender({ retry: 1 });
  await act(() => vi.advanceTimersByTimeAsync(300));
  expect(result.current.status).toBe('ready');
  expect(result.current.error).toBe('');
});
