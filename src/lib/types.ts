export interface LeaderRow {
  player_id: string;
  nickname: string;
  total_dumplings: number;
  unique_dumplings: number;
  visits: number;
  last_counted_at: string | null;
}

export interface EntryRow {
  id: string;
  name: string;
  count: number;
  final_rating: number;
  photo_path: string | null;
  notes: string | null;
  extras: Record<string, unknown>;
  excluded: boolean;
  created_at: string;
}

export interface VisitRow {
  id: string;
  player_id: string;
  nickname: string;
  restaurant_name: string;
  location_text: string | null;
  lat: number | null;
  lng: number | null;
  notes: string | null;
  photo_path: string | null;
  excluded: boolean;
  created_at: string;
  dumpling_entries: EntryRow[];
}

export const VISIT_SELECT =
  'id, player_id, nickname, restaurant_name, location_text, lat, lng, notes, photo_path, excluded, created_at, ' +
  'dumpling_entries(id, name, count, final_rating, photo_path, notes, extras, excluded, created_at)';
