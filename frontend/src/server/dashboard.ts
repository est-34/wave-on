import { DB, Row } from "./db";
import { threshold } from "./config";

export async function dashboard(db: DB, user: string) {
  const recent = (table: string, order: string) =>
    db.all(`SELECT * FROM ${table} WHERE user_id=? ORDER BY ${order} DESC LIMIT 8`, user);
  const count = async (table: string) =>
    Number((await db.required(`SELECT count(*) AS n FROM ${table} WHERE user_id=?`, user)).n);
  const context = await db.one(
    "SELECT * FROM contexts WHERE user_id=? ORDER BY captured_at DESC LIMIT 1",
    user,
  );
  const patterns = await db.all(
    "SELECT * FROM gesture_patterns WHERE user_id=? ORDER BY updated_at DESC",
    user,
  );
  const memories = patterns.filter((p) => p.status === "ACTIVE"),
    candidates = patterns.filter((p) => p.status === "CANDIDATE");
  const suggestions = await db.all(
    "SELECT * FROM agent_suggestions WHERE user_id=? AND status='PENDING' ORDER BY created_at DESC",
    user,
  );
  const counts = {
    observations: await count("gesture_observations"),
    learned_memories: memories.length,
    pending_suggestions: suggestions.length,
    feedback: await count("feedback"),
  };
  const execution_audit = await db.all(
    `SELECT e.id,e.executed_at,p.gesture_key,p.motion_type,p.direction,p.context_scope,e.intent,e.target,e.confidence,
 e.execution_mode,e.status,e.error_message,f.feedback_type FROM executions e JOIN gesture_patterns p ON p.id=e.gesture_pattern_id
 LEFT JOIN feedback f ON f.execution_id=e.id WHERE e.user_id=? ORDER BY e.executed_at DESC LIMIT 10`,
    user,
  );
  const events: Row[] = [];
  for (const o of await recent("gesture_observations", "detected_at"))
    events.push({
      time: o.detected_at,
      type: "observation",
      title: o.motion_type + " / " + o.direction,
      detail: "원본 프레임은 저장하지 않고 특징 벡터만 기록",
      status: null,
    });
  for (const a of await recent("actions", "executed_at"))
    events.push({
      time: a.executed_at,
      type: "action",
      title: a.action_type,
      detail: "사용자 후속 행동 / " + a.target,
      status: null,
    });
  for (const e of execution_audit.slice(0, 8))
    events.push({
      time: e.executed_at,
      type: "execution",
      title: e.intent,
      detail: e.error_message || `Agent ${e.status} / confidence ${Math.round(e.confidence * 100)}%`,
      status: e.status,
    });
  events.sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
  return {
    context,
    counts,
    memories,
    candidates,
    suggestions,
    execution_audit,
    events: events.slice(0, 12),
    threshold,
  };
}
