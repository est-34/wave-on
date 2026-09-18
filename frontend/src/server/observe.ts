import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { DB, Row, root, stamp } from "./db";
import { ApiError, labels, minimum, os, windowSeconds } from "./config";
import { feedback, respond } from "./learning";
import { windows } from "./catalog.json";

function device(args: unknown[]) {
  if (process.env.VERCEL) return null;
  const python =
    process.env.SO_PYTHON ||
    resolve(root, "backend/.venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
  const result = spawnSync(
    /*turbopackIgnore: true*/ python,
    ["-m", "silent_orchestra.services.action_executor"],
    {
      cwd: root,
      input: JSON.stringify(args),
      encoding: "utf8",
      timeout: 8000,
    },
  );
  return result.status === 0 ? JSON.parse(result.stdout) : null;
}

const directions: Record<string, number[]> = {
  right: [1, 0],
  left: [-1, 0],
  up: [0, 1],
  down: [0, -1],
  clockwise: [0.7, 0.7],
  counterclockwise: [-0.7, 0.7],
  none: [0, 0],
};
const motions: Record<string, number[]> = {
  swipe: [1, 0, 0],
  open_palm: [0, 1, 0],
  pinch: [0, 0, 1],
  circle: [0.7, 0.7, 0],
  hold: [0.2, 0.4, 0.4],
};
const canonical = (s: string) => s.trim().toLowerCase().replace(/[ -]/g, "_");
function pair(n: number) {
  const angle = (Math.min(n, 1) * Math.PI) / 2;
  return [Math.cos(angle), Math.sin(angle)];
}
function encode(
  motion: string,
  direction: string,
  duration: number,
  speed: number | null,
  amplitude: number | null,
) {
  const v = [
    ...(Object.hasOwn(directions, direction) ? directions[direction] : [0, 0]),
    ...(Object.hasOwn(motions, motion) ? motions[motion] : [0.33, 0.33, 0.33]),
  ];
  if (speed === null || amplitude === null) v.push(Math.min(duration / 2000, 1));
  else v.push(...pair(duration / 2000), ...pair(speed / 2), ...pair(amplitude));
  const norm = Math.hypot(...v) || 1;
  return v.map((x) => Number((x / norm).toFixed(6)));
}
function cosine(a: number[], b: number[]) {
  if (a.length !== b.length) return 0;
  const x = Math.hypot(...a),
    y = Math.hypot(...b);
  return a.reduce((sum, n, i) => sum + (n / x) * (b[i] / y), 0) || 0;
}

async function confirm(db: DB, user_id: string, activity: string, positive: boolean) {
  const s = await db.one(
    `SELECT s.id FROM agent_suggestions s JOIN gesture_patterns p ON p.id=s.gesture_pattern_id
 WHERE s.user_id=? AND p.context_scope=? AND s.status='PENDING' ORDER BY s.created_at DESC LIMIT 1`,
    user_id,
    activity,
  );
  if (s) {
    const { pattern } = await respond(db, s.id, { decision: positive ? "ACCEPTED" : "REJECTED" });
    return {
      matched: positive,
      intent: positive ? pattern.intent : null,
      reason: `확인 몸짓으로 '${labels[pattern.intent]}' 제안을 ${positive ? "기억하기로 승인" : "거절"}했습니다.`,
    };
  }
  const e = await db.one(
    `SELECT e.* FROM executions e JOIN gesture_patterns p ON p.id=e.gesture_pattern_id LEFT JOIN feedback f ON f.execution_id=e.id
 WHERE e.user_id=? AND p.context_scope=? AND f.id IS NULL AND e.executed_at>=? ORDER BY e.executed_at DESC LIMIT 1`,
    user_id,
    activity,
    stamp(Date.now() - windowSeconds * 1000),
  );
  if (!e) return { reason: "확인할 대기 중인 제안이나 최근 실행이 없습니다." };
  await feedback(db, e.id, { user_id, feedback_type: positive ? "CORRECT" : "WRONG_ACTION" });
  return {
    matched: positive,
    reason: `확인 몸짓으로 방금 실행한 '${labels[e.intent]}'에 ${positive ? "맞다는" : "틀렸다는"} 피드백을 남겼습니다.`,
  };
}

async function infer(db: DB, o: Row, activity: string) {
  const accidental = await db.all(
    `SELECT o.gesture_embedding FROM gesture_observations o JOIN executions e ON e.observation_id=o.id
 JOIN feedback f ON f.execution_id=e.id JOIN contexts c ON c.id=o.context_id WHERE f.user_id=? AND c.activity=? AND f.feedback_type='ACCIDENTAL_GESTURE' AND f.created_at>=?`,
    o.user_id,
    activity,
    stamp(Date.now() - 300000),
  );
  if (accidental.some((r) => cosine(o.gesture_embedding, r.gesture_embedding) >= 0.95))
    return { reason: "최근 우발적 동작으로 표시한 유사 모션은 5분간 실행하지 않습니다." };
  const memories = await db.all(
    "SELECT * FROM gesture_patterns WHERE user_id=? AND context_scope=? AND status='ACTIVE' AND auto_execute=true",
    o.user_id,
    activity,
  );
  if (!memories.length) return { reason: "현재 상황에서 활성화된 개인 제스처 기억이 없습니다." };
  const scored = memories
    .map((p) => {
      const similarity = cosine(o.gesture_embedding, p.gesture_embedding);
      const confidence = Number(
        (p.confidence * ((p.gesture_key === o.gesture_key ? 0.2 : 0) + 0.8 * similarity)).toFixed(3),
      );
      return { p, confidence, similarity };
    })
    .filter((s) => s.similarity >= 0.85)
    .sort((a, b) => b.confidence - a.confidence);
  if (!scored.length)
    return { reason: "모션 특징이 승인된 기억과 충분히 유사하지 않아 실행하지 않았습니다." };
  const { p, confidence, similarity } = scored[0],
    { intent, target } = p;
  if (scored.some((s) => s.p.intent !== intent && confidence - s.confidence < 0.08))
    return { confidence, reason: "서로 다른 의도의 점수가 비슷하여 실행하지 않았습니다." };
  if (confidence < minimum)
    return {
      intent,
      target,
      confidence,
      reason: `자동 실행 기준 ${minimum.toFixed(2)}보다 확신도가 낮아 실행하지 않았습니다.`,
    };
  const magnitude = /^(VOLUME_UP|VOLUME_DOWN|ZOOM_IN|ZOOM_OUT)$/.test(intent)
    ? 1 + Math.min(4, Math.floor(o.amplitude ?? 0))
    : 1;
  const [execution_mode, status, error_message] = os
    ? (device([intent, target, magnitude]) ?? ["OS", "FAILED", "OS 연결 실패"])
    : ["DRY_RUN", "SIMULATED", null];
  const execution = await db.save("executions", {
    user_id: o.user_id,
    gesture_pattern_id: p.id,
    observation_id: o.id,
    intent,
    target,
    confidence,
    parameters: { magnitude },
    execution_mode,
    status,
    error_message,
    executed_at: stamp(),
  });
  return {
    matched: true,
    intent,
    target,
    confidence,
    execution,
    reason: `${activity} 맥락의 개인 기억과 ${Math.round(similarity * 100)}% 유사하여 '${labels[intent]}'${magnitude > 1 ? ` (${magnitude}단계)` : ""} 의도로 해석했습니다.`,
  };
}

export async function observe(db: DB, { user_id, context: c, gesture: g, attempt_inference = true }: Row) {
  const { motion_type, direction = "none", duration_ms = 430, speed = null, amplitude = null, embedding } = g;
  if ((speed === null) !== (amplitude === null) || (speed !== null && embedding != null))
    throw new ApiError("Provide paired measurements or an embedding", 422);
  const app: string = c.active_app ?? (c.activity ? "manual" : device([]));
  let activity = c.activity;
  if (!activity) {
    const match = (names: string[]) => names.some((name) => app?.toLowerCase().includes(name));
    const slides = match(windows.powerpoint),
      music = match(windows.media_player);
    if (slides === music) throw new ApiError("Active application is unavailable, unsupported or ambiguous");
    activity = slides ? "presentation" : "music";
  }
  const context = await db.save("contexts", {
    user_id,
    activity,
    active_app: app.slice(0, 100),
    space: c.space ?? "unspecified",
    device: c.device ?? "laptop",
    captured_at: stamp(),
  });
  const motion = canonical(motion_type),
    dir = canonical(direction || "none"),
    gesture_key = motion + ":" + dir;
  const observation = await db.save("gesture_observations", {
    user_id,
    context_id: context.id,
    motion_type,
    direction,
    duration_ms,
    speed,
    amplitude,
    gesture_key,
    gesture_embedding: embedding ?? encode(motion, dir, duration_ms, speed, amplitude),
    detected_at: stamp(),
  });
  let result: Row = { reason: "추론을 요청하지 않았습니다." };
  if (["open_palm:none", "circle:clockwise"].includes(gesture_key))
    result = await confirm(db, user_id, activity, gesture_key === "open_palm:none");
  else if (attempt_inference) result = await infer(db, observation, activity);
  return {
    context,
    observation,
    inference: { matched: false, execution: null, intent: null, target: null, confidence: 0, ...result },
  };
}
