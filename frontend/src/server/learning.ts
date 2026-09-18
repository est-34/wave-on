import { DB, Row, stamp } from "./db";
import { ApiError, allowed, labels, threshold, minimum, halfLife } from "./config";
const scope = "user_id=? AND gesture_key=? AND context_scope=?";
const day = 86400000;
const round = (n: number) => Number(n.toFixed(3));

function rank(rows: Row[], key: string, weight: (row: Row) => number) {
  const scores = new Map<string, number>();
  for (const row of rows) scores.set(row[key], (scores.get(row[key]) ?? 0) + weight(row));
  return [...scores].sort((a, b) => b[1] - a[1]);
}

async function demote(db: DB, args: string[], keep: string) {
  await db.all(
    `UPDATE gesture_patterns SET status='CANDIDATE',auto_execute=false,updated_at=? WHERE ${scope} AND status='ACTIVE' AND id<>?`,
    stamp(),
    ...args,
    keep,
  );
}

export async function teach(db: DB, { user_id, observation_id, action_type, target, parameters = {} }: Row) {
  const o = await db.one(
    "SELECT o.*,c.activity FROM gesture_observations o JOIN contexts c ON c.id=o.context_id WHERE o.id=? AND o.user_id=?",
    observation_id,
    user_id,
  );
  if (!o) throw new ApiError("Observation not found for this user");
  if (await db.one("SELECT id FROM actions WHERE observation_id=?", observation_id))
    throw new ApiError("This observation already has a linked action");
  if (!allowed(o.activity, action_type) || ["open_palm:none", "circle:clockwise"].includes(o.gesture_key))
    throw new ApiError("action_type is not allowed for this context");
  const now = Date.now(),
    time = stamp(now);
  const action = await db.save("actions", {
    user_id,
    observation_id,
    action_type,
    target,
    parameters,
    executed_at: time,
  });
  const args = [user_id, o.gesture_key, o.activity];
  const rows = await db.all(
    `SELECT a.*,o.gesture_embedding,o.motion_type,o.direction FROM actions a
    JOIN gesture_observations o ON o.id=a.observation_id JOIN contexts c ON c.id=o.context_id
    WHERE a.user_id=? AND o.gesture_key=? AND c.activity=? AND a.executed_by='USER'
    AND a.executed_at BETWEEN ? AND ? ORDER BY a.executed_at DESC,a.id DESC LIMIT 20`,
    ...args,
    stamp(now - 30 * day),
    time,
  );
  const [[intent, score], second] = rank(
    rows,
    "action_type",
    (r) => 0.5 ** (Math.max(0, now - Date.parse(r.executed_at)) / day / halfLife),
  );
  const unique = !second || score - second[1] > 1e-6 * Math.max(1, score);
  const winners = rows.filter((r) => r.action_type === intent),
    count = winners.length;
  const latest = winners[0],
    vectors = winners
      .map((r) => r.gesture_embedding as number[])
      .filter((v) => v.length === latest.gesture_embedding.length);
  const confidence = round(
    Math.min(0.99, ((0.35 + 0.1 * Math.min(count, 5) + (0.22 * count) / rows.length) * score) / count),
  );
  const rejected = await db.one(
    `SELECT responded_at FROM agent_suggestions WHERE gesture_pattern_id IN
    (SELECT id FROM gesture_patterns WHERE ${scope}) AND suggested_intent=? AND status='REJECTED' ORDER BY responded_at DESC LIMIT 1`,
    ...args,
    intent,
  );
  const cleared =
    !rejected ||
    winners.filter((r) => Date.parse(r.executed_at) > Date.parse(rejected.responded_at)).length >= threshold;
  const old = await db.one(`SELECT * FROM gesture_patterns WHERE ${scope} AND intent=?`, ...args, intent);
  const pattern = await db.save(
    "gesture_patterns",
    {
      user_id,
      gesture_key: o.gesture_key,
      context_scope: o.activity,
      intent,
      confidence,
      observation_count: count,
      motion_type: latest.motion_type,
      direction: latest.direction,
      target: rank(winners, "target", () => 1)[0][0],
      gesture_embedding: vectors[0].map((_, i) =>
        Number((vectors.reduce((sum, v) => sum + v[i], 0) / vectors.length).toFixed(6)),
      ),
      status: unique && old?.status === "ACTIVE" ? "ACTIVE" : cleared ? "CANDIDATE" : "REJECTED",
      auto_execute: unique && !!old?.auto_execute,
      updated_at: time,
      ...(old ? {} : { created_at: time }),
    },
    old?.id,
  );
  await demote(db, args, pattern.id);
  const eligible = unique && count >= threshold && cleared && pattern.status !== "ACTIVE";
  const pending = await db.all(
    `SELECT id,gesture_pattern_id FROM agent_suggestions WHERE status='PENDING' AND gesture_pattern_id IN (SELECT id FROM gesture_patterns WHERE ${scope})`,
    ...args,
  );
  let keep;
  for (const item of pending) {
    if (eligible && !keep && item.gesture_pattern_id === pattern.id) keep = item.id;
    else await db.all("DELETE FROM agent_suggestions WHERE id=?", item.id);
  }
  const suggestion = eligible
    ? await db.save(
        "agent_suggestions",
        {
          user_id,
          gesture_pattern_id: pattern.id,
          suggested_intent: intent,
          confidence,
          reason: `${o.activity} 상황에서 최근 30일 내 최대 20건의 조작 중 유사한 동작 후 '${labels[intent]}' 행동이 ${count}회 관찰되었습니다.`,
          ...(!keep && { created_at: time }),
        },
        keep,
      )
    : null;
  return {
    action,
    pattern,
    suggestion,
    progress_current: Math.min(count, threshold),
    progress_required: threshold,
  };
}

async function change(db: DB, p: Row, intent: string) {
  if (!intent || !allowed(p.context_scope, intent))
    throw new ApiError("Intent is not allowed for this context");
  if (
    await db.one(
      `SELECT id FROM gesture_patterns WHERE ${scope} AND intent=? AND id<>?`,
      p.user_id,
      p.gesture_key,
      p.context_scope,
      intent,
      p.id,
    )
  )
    throw new ApiError("A gesture memory with this intent already exists");
  return intent;
}

export async function respond(db: DB, id: string, { decision, modified_intent }: Row) {
  const s = await db.one("SELECT * FROM agent_suggestions WHERE id=?", id);
  if (!s) throw new ApiError("Suggestion not found", 404);
  if (s.status !== "PENDING") throw new ApiError("Only pending suggestions can be answered");
  const p = await db.required("SELECT * FROM gesture_patterns WHERE id=?", s.gesture_pattern_id);
  const modified = decision === "MODIFIED" ? await change(db, p, modified_intent) : null;
  const accept = decision !== "REJECTED";
  if (accept) await demote(db, [p.user_id, p.gesture_key, p.context_scope], p.id);
  const suggestion = await db.save(
    "agent_suggestions",
    { status: decision, modified_intent: modified, responded_at: stamp() },
    id,
  );
  const pattern = await db.save(
    "gesture_patterns",
    {
      status: accept ? "ACTIVE" : "REJECTED",
      auto_execute: accept,
      intent: modified ?? p.intent,
      confidence: accept ? Math.max(minimum, p.confidence) : Math.max(0, round(p.confidence - 0.2)),
      updated_at: stamp(),
    },
    p.id,
  );
  return { suggestion, pattern };
}

const deltas: Record<string, number> = {
  CORRECT: 0.03,
  WRONG_ACTION: -0.15,
  IGNORE: -0.05,
  ACCIDENTAL_GESTURE: 0,
};
export async function feedback(db: DB, id: string, { user_id, feedback_type, corrected_intent = null }: Row) {
  const e = await db.one("SELECT * FROM executions WHERE id=?", id);
  if (!e) throw new ApiError("Execution not found", 404);
  if (e.user_id !== user_id) throw new ApiError("Execution not found for this user");
  if (await db.one("SELECT id FROM feedback WHERE execution_id=?", id))
    throw new ApiError("Feedback already recorded for this execution");
  const p = await db.required("SELECT * FROM gesture_patterns WHERE id=?", e.gesture_pattern_id);
  const intent =
    feedback_type === "WRONG_ACTION" && corrected_intent ? await change(db, p, corrected_intent) : p.intent;
  const confidence = round(Math.max(0, Math.min(0.99, p.confidence + deltas[feedback_type])));
  const feedback = await db.save("feedback", {
    user_id,
    feedback_type,
    corrected_intent,
    execution_id: id,
    gesture_pattern_id: p.id,
    created_at: stamp(),
  });
  const pattern = await db.save(
    "gesture_patterns",
    {
      confidence,
      intent,
      updated_at: stamp(),
      positive_feedback_count: p.positive_feedback_count + Number(feedback_type === "CORRECT"),
      negative_feedback_count: p.negative_feedback_count + Number(deltas[feedback_type] < 0),
      ...(confidence < minimum && { auto_execute: false, status: "CANDIDATE" }),
    },
    p.id,
  );
  return { feedback, pattern };
}
