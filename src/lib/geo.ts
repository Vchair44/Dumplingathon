// Location helpers: pin from the phone's GPS + readable address from
// OpenStreetMap Nominatim (free, no key). Address lookup is best effort.

import { useState } from 'react';
import { debugLog } from './debug';

export interface Pin { lat: number; lng: number; address: string | null; placeName: string | null }

export async function reverseGeocode(lat: number, lng: number): Promise<{ name: string | null; address: string | null }> {
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&addressdetails=1&lat=${lat}&lon=${lng}`;
  const r = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error(`geocoder ${r.status}`);
  const d = await r.json();
  const a = d.address ?? {};
  const street = [a.house_number, a.road].filter(Boolean).join(' ');
  const city = a.city ?? a.town ?? a.village ?? a.suburb ?? '';
  const isPlace = ['amenity', 'shop', 'tourism', 'leisure'].includes(d.category) && d.name;
  return { name: isPlace ? d.name : null, address: [street, city].filter(Boolean).join(', ') || d.display_name || null };
}

export const mapsLink = (lat: number, lng: number) => `https://maps.google.com/?q=${lat},${lng}`;

/** "📍 Use my location" state machine shared by the Log form and bingo squares. */
export function usePinDrop() {
  const [pin, setPin] = useState<Pin | null>(null);
  const [status, setStatus] = useState('');

  const drop = (onPinned?: (p: Pin) => void) => {
    if (!navigator.geolocation) { setStatus('Location not available on this device'); return; }
    setStatus('Locating…');
    navigator.geolocation.getCurrentPosition(
      async (p) => {
        const base: Pin = { lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6), address: null, placeName: null };
        const acc = Math.round(p.coords.accuracy);
        setPin(base);
        setStatus(`📍 Pinned (±${acc} m). Looking up the address…`);
        debugLog('geo.ok', { ...base, accuracy: p.coords.accuracy });
        try {
          const g = await reverseGeocode(base.lat, base.lng);
          const full = { ...base, address: g.address, placeName: g.name };
          debugLog('geo.reverse', g);
          setPin(full);
          setStatus(`📍 ${g.name ? `${g.name}, ` : ''}${g.address ?? `${base.lat}, ${base.lng}`} (±${acc} m)`);
          onPinned?.(full);
        } catch (e) {
          debugLog('geo.reverse_error', { message: (e as Error).message });
          setStatus(`📍 Pinned at ${base.lat}, ${base.lng} (±${acc} m). Couldn't look up the address.`);
          onPinned?.(base);
        }
      },
      (e) => { setStatus(`Couldn't get location: ${e.message}`); debugLog('geo.error', { code: e.code, message: e.message }); },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };
  const clear = () => { setPin(null); setStatus(''); };
  return { pin, status, drop, clear, setPin };
}
