import { useEffect, useState } from 'react';

// Player tabs use hash routes (#home, #log, #board, #bingo): no server config needed.
// The admin page lives at the real path /admin (vercel.json rewrites it to index.html).
export type Route = 'home' | 'log' | 'board' | 'bingo' | 'admin';

function parse(): Route {
  if (window.location.pathname.replace(/\/+$/, '') === '/admin') return 'admin';
  const h = window.location.hash.replace(/^#\/?/, '');
  if (h === 'admin') return 'admin'; // old link
  return h === 'log' || h === 'board' || h === 'bingo' ? h : 'home';
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(parse);
  useEffect(() => {
    const on = () => setRoute(parse());
    window.addEventListener('hashchange', on);
    window.addEventListener('popstate', on);
    return () => {
      window.removeEventListener('hashchange', on);
      window.removeEventListener('popstate', on);
    };
  }, []);
  return route;
}
