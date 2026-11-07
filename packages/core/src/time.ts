/**
 * Time-clock rules. Every number is a company setting; the defaults match the
 * rules the NCM shop runs today (20 paid minutes up to 8 hours worked, plus 5
 * minutes for every full hour past 8; unpaid breaks fully deducted; overtime
 * over 40 hours a week; paid leave never counts toward overtime).
 */
export interface BreakRule {
  basePaidMinutes: number;
  baseUpToHours: number;
  extraMinutesPerHour: number;
}

export const DEFAULT_BREAK_RULE: BreakRule = { basePaidMinutes: 20, baseUpToHours: 8, extraMinutesPerHour: 5 };

export function paidBreakAllowance(grossMinutes: number, rule: BreakRule = DEFAULT_BREAK_RULE): number {
  const extraHours = Math.max(0, Math.floor((grossMinutes - rule.baseUpToHours * 60) / 60));
  return rule.basePaidMinutes + extraHours * rule.extraMinutesPerHour;
}

export interface ShiftMinutes {
  /** Clock-in to clock-out. */
  grossMinutes: number;
  paidBreakMinutes: number;
  unpaidBreakMinutes: number;
}

/** Minutes that are paid for a shift. */
export function paidMinutes(s: ShiftMinutes, rule: BreakRule = DEFAULT_BREAK_RULE): number {
  const allowance = paidBreakAllowance(s.grossMinutes, rule);
  const overAllowance = Math.max(0, s.paidBreakMinutes - allowance);
  return Math.max(0, s.grossMinutes - s.unpaidBreakMinutes - overAllowance);
}

export interface WeekSplit {
  regularMinutes: number;
  overtimeMinutes: number;
  leaveMinutes: number;
}

/** Splits a week's worked minutes into regular and overtime. Leave is paid but never overtime. */
export function splitWeek(workedMinutes: number, leaveMinutes: number, overtimeAfterHours = 40): WeekSplit {
  const cap = overtimeAfterHours * 60;
  return {
    regularMinutes: Math.min(workedMinutes, cap),
    overtimeMinutes: Math.max(0, workedMinutes - cap),
    leaveMinutes,
  };
}

/** Haversine distance in feet, for geofenced clock-ins (flagged, never blocked). */
export function distanceFeet(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 20_902_231; // Earth radius in feet
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function isOffSite(point: { lat: number; lng: number }, site: { lat: number; lng: number }, radiusFeet: number): boolean {
  return distanceFeet(point, site) > radiusFeet;
}

/**
 * A punch whose device time and server time are far apart is flagged for
 * review (offline sync is fine; a changed phone clock is not).
 */
export function clockSkewFlag(deviceIso: string, serverIso: string, toleranceMinutes = 10, offlineQueued = false): boolean {
  const diff = Math.abs(Date.parse(serverIso) - Date.parse(deviceIso)) / 60000;
  if (offlineQueued) return Date.parse(deviceIso) > Date.parse(serverIso) + toleranceMinutes * 60000;
  return diff > toleranceMinutes;
}
