// Explicit IANA-zone conversion. A datetime-local input is a wall-clock value,
// not an instant, and must never be parsed using the operator's device zone.
export const DEFAULT_ZONE = "Asia/Karachi";
const formatters = new Map<string, Intl.DateTimeFormat>();
function partsAt(epoch: number, zone: string): number[] {
  let formatter = formatters.get(zone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-GB", {
      timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
    });
    formatters.set(zone, formatter);
  }
  const p = Object.fromEntries(formatter.formatToParts(epoch).map(x => [x.type, x.value]));
  return [p.year, p.month, p.day, p.hour, p.minute, p.second].map(Number);
}
const utc = (p: number[]) => Date.UTC(p[0], p[1] - 1, p[2], p[3], p[4], p[5] || 0);
export function toZoneInput(iso: string, zone: string): string {
  const [y,m,d,h,min] = partsAt(Date.parse(iso), zone);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${y}-${pad(m)}-${pad(d)}T${pad(h)}:${pad(min)}`;
}
export function wallTimeToISO(value: string, zone: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) throw new Error("Enter a valid complete date and time.");
  const p = match.slice(1).map(Number);
  if (p[0] < 1970 || p[0] > 9998) throw new Error("Choose a year from 1970 to 9998.");
  const guess = utc(p);
  // Collect neighboring zone offsets. Round-trip each candidate to catch
  // daylight-saving skipped and repeated wall times instead of guessing.
  const offsets = new Set<number>();
  for (let h = -36; h <= 36; h += 6) {
    const sample = guess + h * 3600000;
    offsets.add(utc(partsAt(sample, zone)) - sample);
  }
  const candidates = [...offsets].map(offset => guess - offset).filter(t => {
    return toZoneInput(new Date(t).toISOString(), zone) === value;
  });
  if (candidates.length === 0) throw new Error("This local date/time does not exist in the selected time zone (check daylight saving time).");
  if (candidates.length > 1) throw new Error("This local time occurs twice during a daylight-saving change. Choose an unambiguous time.");
  return new Date(candidates[0]).toISOString();
}
export function formatInZone(iso: string, zone: string): string {
  try {
    return new Intl.DateTimeFormat("en-GB", {timeZone: zone, year:"numeric",month:"short",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23",timeZoneName:"short"}).format(new Date(iso));
  } catch {
    return iso + " (UTC instant)";
  }
}
export function zoneOptions(): string[] {
  let values: string[] = [];
  try {
    const intl = Intl as typeof Intl & { supportedValuesOf?: (key: "timeZone") => string[] };
    values = intl.supportedValuesOf?.("timeZone") ?? [];
  } catch { /* Older browsers use the common time zones below. */ }
  return [...new Set([DEFAULT_ZONE,"UTC","Asia/Dubai","Asia/Kolkata","Asia/Riyadh","Europe/London","Europe/Paris","America/New_York","America/Los_Angeles","Australia/Sydney",...values])];
}
