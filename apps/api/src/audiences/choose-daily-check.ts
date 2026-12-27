const minuteMs = 60_000;
const dayMinutes = 1440;

export function chooseDailyCheck(at: Date, random: () => number = Math.random) {
  const dailyMinute = Math.floor(random() * dayMinutes);
  const nextCheckAt = new Date(at);
  nextCheckAt.setUTCHours(0, dailyMinute, 0, 0);
  if (nextCheckAt <= at) {
    nextCheckAt.setTime(nextCheckAt.getTime() + dayMinutes * minuteMs);
  }
  return { dailyMinute, nextCheckAt };
}
