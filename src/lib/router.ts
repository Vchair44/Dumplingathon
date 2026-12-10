import { useEffect, useState } from 'react';

// Hash routing (#log, #board, #bingo, #admin): works on Vercel with no rewrite config.
export type Route = 'log' | 'board' | 'bingo' | 'admin';

function parse(): Route {
  const h = window.location.hash.replace(/^#\/?/, '');
  return h === 'board' || h === 'bingo' || h === 'admin' ? h : 'log';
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
