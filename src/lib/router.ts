import { useEffect, useState } from 'react';

// Hash routing (#log, #board, #admin): works on Vercel with no rewrite config.
export type Route = 'log' | 'board' | 'admin';

function parse(): Route {
  const h = window.location.hash.replace(/^#\/?/, '');
  return h === 'board' || h === 'admin' ? h : 'log';
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(parse);
  useEffect(() => {
    const on = () => setRoute(parse());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}
