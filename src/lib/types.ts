export interface LeaderRow {
  player_id: string;
  nickname: string;
  total_dumplings: number;
  unique_dumplings: number;
  visits: number;
  last_counted_at: string | null;
  score: number;            // 010: scored dumplings, max 3 per restaurant (ranks use this)
}

export interface EntryRow {
  id: string;
  name: string;
  count: number;
  final_rating: number;
  photo_path: string | null;
  photo_blur: boolean;
  notes: string | null;
  extras: Record<string, unknown>;
  excluded: boolean;
  replaced: boolean;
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
  photo_blur: boolean;
  excluded: boolean;
  created_at: string;
  edited_at: string | null;
  extras: Record<string, unknown>;
  dumpling_entries: EntryRow[];
}

export const VISIT_SELECT =
  'id, player_id, nickname, restaurant_name, location_text, lat, lng, notes, photo_path, photo_blur, extras, excluded, created_at, edited_at, ' +
  'dumpling_entries(id, name, count, final_rating, photo_path, photo_blur, notes, extras, excluded, replaced, created_at)';
