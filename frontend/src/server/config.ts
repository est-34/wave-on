import "./db";
import catalog from "./catalog.json";
export const labels: Record<string, string> = catalog.labels;
export const allowed = (activity: string, intent: string) =>
  catalog.intents[activity as keyof typeof catalog.intents].includes(intent);
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}
function number(key: string, fallback: number, min: number, max = Infinity) {
  const n = Number(process.env["SO_" + key] ?? fallback);
  if (!Number.isFinite(n) || n < min || n > max) throw Error("Invalid " + key);
  return n;
}
export const threshold = number("SUGGESTION_THRESHOLD", 3, 1);
export const minimum = number("AUTO_EXECUTION_THRESHOLD", 0.6, 0, 1);
export const halfLife = number("RECENCY_HALF_LIFE_DAYS", 10, Number.EPSILON);
export const windowSeconds = number("CONFIRM_FEEDBACK_WINDOW_SECONDS", 60, 0);
export const demo = /^(true|1|yes|on)$/i.test(process.env.SO_DEMO_MODE ?? "true");
export const os =
  !process.env.VERCEL && /^(true|1|yes|on)$/i.test(process.env.SO_ENABLE_OS_ACTIONS ?? "false");
