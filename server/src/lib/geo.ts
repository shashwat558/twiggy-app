export const ROAD_FACTOR = 1.3;
export const RIDER_KMPH = 30;
export const DISPATCH_MINUTES = 3;

export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

export function travelMinutes(from: { lat: number; lng: number }, to: { lat: number; lng: number }) {
  const km = haversineKm(from, to) * ROAD_FACTOR;
  return Math.ceil((km / RIDER_KMPH) * 60) + DISPATCH_MINUTES;
}

export function roadKm(from: { lat: number; lng: number }, to: { lat: number; lng: number }) {
  return Math.round(haversineKm(from, to) * ROAD_FACTOR * 10) / 10;
}
