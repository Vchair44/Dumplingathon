import { useCallback, useState } from 'react';
import { useLiveRefresh } from './live';
import { supabase } from './supabase';

/** T1: total counted dumplings eaten by everyone (null while loading). */
export function useSiteTotal(): number | null {
  const [total, setTotal] = useState<number | null>(null);
  const load = useCallback(async () => {
    if (!supabase) return;
    const { data, error } = await supabase.from('site_totals').select('total_dumplings').single();
    if (error) throw new Error(error.message);
    setTotal((data as { total_dumplings: number }).total_dumplings);
  }, []);
  useLiveRefresh(load, 'sitetotal', ['dumpling_entries', 'restaurant_visits']);
  return total;
}
