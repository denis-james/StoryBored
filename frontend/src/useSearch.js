import { useEffect, useState } from 'react';
import { api } from './api.js';

export function useSearch(query, mediaType, retry = 0) {
  const [state, setState] = useState({ results: [], status: 'idle', error: '' });
  const trimmed = query.trim();
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    if (trimmed.length < 2) {
      setState({ results: [], status: 'idle', error: '' });
      return () => {
        active = false;
        controller.abort();
      };
    }
    setState({ results: [], status: 'loading', error: '' });
    const timer = setTimeout(async () => {
      try {
        const data = await api(
          `/search?${new URLSearchParams({ query: trimmed, media_type: mediaType })}`,
          { signal: controller.signal },
        );
        if (active) setState({ results: data.results, status: 'ready', error: '' });
      } catch (error) {
        if (active && error.name !== 'AbortError')
          setState({ results: [], status: 'error', error: error.message });
      }
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [trimmed, mediaType, retry]);
  return state;
}
