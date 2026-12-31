'use client';

import type { Map as LeafletMap, Marker } from 'leaflet';
import { useEffect, useRef } from 'react';

const TILES = process.env.NEXT_PUBLIC_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

export interface Pin {
  id: number;
  lat: number;
  lng: number;
  /** Short enough not to cover the neighbours. */
  label: string;
  title: string;
  href: string;
}

const badge = (text: string) => {
  const el = document.createElement('span');
  el.className =
    'absolute -translate-x-1/2 -translate-y-full rounded-md bg-ink px-2 py-1 text-[13px] font-semibold whitespace-nowrap text-white shadow-md';
  el.textContent = text; // never innerHTML: names come from venue owners
  return el;
};

/** Search results on a map, or a single point to place when `onPick` is given. */
export default function VenueMap({
  center,
  pins = [],
  onPick,
  className = 'h-80',
}: {
  center: { lat: number; lng: number };
  pins?: Pin[];
  onPick?: (point: { lat: number; lng: number }) => void;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const pick = useRef(onPick);
  useEffect(() => {
    pick.current = onPick;
  });
  const picking = !!onPick;
  const pinKey = JSON.stringify(pins);

  useEffect(() => {
    let map: LeafletMap | undefined;
    let gone = false;
    void import('leaflet').then(({ default: L }) => {
      if (gone || !box.current) return;
      map = L.map(box.current, { scrollWheelZoom: false }).setView([center.lat, center.lng], 13);
      L.tileLayer(TILES, {
        maxZoom: 19,
        attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(map);
      const icon = (text: string) => L.divIcon({ html: badge(text), className: '', iconSize: [0, 0] });

      if (picking) {
        const marker: Marker = L.marker([center.lat, center.lng], { draggable: true, icon: icon('●') }).addTo(map);
        const report = () => {
          const { lat, lng } = marker.getLatLng();
          pick.current?.({ lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) });
        };
        marker.on('dragend', report);
        map.on('click', (e) => {
          marker.setLatLng(e.latlng);
          report();
        });
      } else {
        for (const p of JSON.parse(pinKey) as Pin[]) {
          L.marker([p.lat, p.lng], { icon: icon(p.label), title: p.title, keyboard: true })
            .addTo(map)
            .on('click', () => window.location.assign(p.href))
            .on('keydown', ({ originalEvent }) => {
              if (originalEvent.key === 'Enter') window.location.assign(p.href);
            });
        }
        const points = (JSON.parse(pinKey) as Pin[]).map((p) => [p.lat, p.lng] as [number, number]);
        if (points.length > 0) map.fitBounds(points, { paddingTopLeft: [60, 60], paddingBottomRight: [60, 30], maxZoom: 14 });
      }
    });
    return () => {
      gone = true;
      map?.remove();
    };
    // While a point is being placed the marker leads, so a new center must not rebuild the map.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picking, pinKey, picking ? null : center.lat, picking ? null : center.lng]);

  return <div ref={box} className={`z-0 overflow-hidden rounded-card border border-line ${className}`} />;
}
