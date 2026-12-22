export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const R = 6371; // Earth radius in km
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

/**
 * Estimates delivery travel minutes for Indian urban traffic:
 * 2.5 minutes per km + 3 minutes pickup/handoff buffer (capped cleanly for outliers).
 */
export function estimateTravelMinutes(distanceKm: number): number {
  const raw = Math.ceil(distanceKm * 2.5 + 3);
  return Math.max(4, Math.min(raw, 45));
}

export function estimateDeliveryEtaMinutes(
  prepMinutes: number,
  restaurantLat: number,
  restaurantLng: number,
  userLat: number,
  userLng: number,
): { distance_km: number; travel_minutes: number; prep_minutes: number; eta_minutes: number } {
  const distance_km = haversineKm(restaurantLat, restaurantLng, userLat, userLng);
  const travel_minutes = estimateTravelMinutes(distance_km);
  return {
    distance_km,
    travel_minutes,
    prep_minutes: prepMinutes,
    eta_minutes: prepMinutes + travel_minutes,
  };
}
