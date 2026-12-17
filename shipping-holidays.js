// Cabinet Office calendar, including substitute holidays and other statutory holidays.
const publicHolidays = new Set([
  "2026-01-01", "2026-01-12", "2026-02-11", "2026-02-23", "2026-03-20",
  "2026-04-29", "2026-05-03", "2026-05-04", "2026-05-05", "2026-05-06",
  "2026-07-20", "2026-08-11", "2026-09-21", "2026-09-22", "2026-09-23",
  "2026-10-12", "2026-11-03", "2026-11-23",
  "2027-01-01", "2027-01-11", "2027-02-11", "2027-02-23", "2027-03-21",
  "2027-03-22", "2027-04-29", "2027-05-03", "2027-05-04", "2027-05-05",
  "2027-07-19", "2027-08-11", "2027-09-20", "2027-09-23", "2027-10-11",
  "2027-11-03", "2027-11-23"
]);

export function isShippingClosedDay(date) {
  const weekday = new Date(date + "T00:00:00Z").getUTCDay();
  return weekday === 0 || weekday === 6 || publicHolidays.has(date);
}

export function nextShippingBusinessDay(date) {
  let next = date;
  while (isShippingClosedDay(next)) {
    next = new Date(Date.parse(next + "T00:00:00Z") + 86400000).toISOString().slice(0, 10);
  }
  return next;
}
