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

// Saturday is an intake day, but carriers only collect on non-holiday weekdays.
function isIntakeClosedDay(date) {
  return new Date(date + "T00:00:00Z").getUTCDay() === 0 || publicHolidays.has(date);
}

function followingDate(date) {
  return new Date(Date.parse(date + "T00:00:00Z") + 86400000).toISOString().slice(0, 10);
}

export function internationalShippingWindow(configuredTime, now = Date.now()) {
  const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(configuredTime || "") ? configuredTime : "17:00";
  const japanNow = new Date(now + 9 * 60 * 60 * 1000).toISOString();
  let intakeDate = japanNow.slice(0, 10);
  if (isIntakeClosedDay(intakeDate) || japanNow.slice(11, 16) >= time) intakeDate = followingDate(intakeDate);
  while (isIntakeClosedDay(intakeDate)) intakeDate = followingDate(intakeDate);
  return { time, earliest: nextShippingBusinessDay(followingDate(intakeDate)) };
}

export function domesticShippingWindow(configuredTime, now = Date.now()) {
  const window = internationalShippingWindow(configuredTime, now);
  let earliest = window.earliest;
  while (isShippingClosedDay(earliest) || ![1, 3, 5].includes(new Date(earliest + "T00:00:00Z").getUTCDay())) {
    earliest = followingDate(earliest);
  }
  return { time: window.time, earliest };
}
