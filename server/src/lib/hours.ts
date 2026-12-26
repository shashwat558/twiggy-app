function toMinutes(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

export function istMinutesNow(now: Date = new Date()) {
  const ist = new Date(now.getTime() + 330 * 60_000);
  return ist.getUTCHours() * 60 + ist.getUTCMinutes();
}

export function withinHours(openHours: string, minutesNow: number) {
  const [start, end] = openHours.split("-").map(toMinutes);
  if (start === end) return true;
  if (start < end) return minutesNow >= start && minutesNow < end;
  return minutesNow >= start || minutesNow < end;
}

export function isRestaurantOpen(
  r: { isOpen: boolean; openHours: string },
  opts: { enforceHours: boolean; now?: Date },
) {
  if (!r.isOpen) return { open: false, reason: "Restaurant is closed today" };
  if (opts.enforceHours && !withinHours(r.openHours, istMinutesNow(opts.now))) {
    return { open: false, reason: `Restaurant is outside opening hours (${r.openHours} IST)` };
  }
  return { open: true as const, reason: null };
}
