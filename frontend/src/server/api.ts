import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { ORPCError, os, type } from "@orpc/server";
import Ajv from "ajv";
import spec from "../../public/openapi.json";
import { DB, Row, transaction, stamp, ensureDemo, demoId } from "./db";
import { ApiError, demo, labels, threshold, minimum, os as osActionsEnabled } from "./config";
import { observe } from "./observe";
import { teach, respond, feedback } from "./learning";
import { dashboard } from "./dashboard";

const ajv = new Ajv({ strictSchema: false, ownProperties: true });
const routes = Object.entries(spec.paths)
  .filter(([path]) => path.startsWith("/api/v1/"))
  .flatMap(([path, methods]) =>
    Object.entries(methods).map(([method, operation]: [string, Row]) => {
      const schema = operation.requestBody?.content["application/json"].schema;
      return {
        method: method.toUpperCase() as "GET" | "POST",
        path: path as `/api/v1/${string}`,
        pattern: new RegExp("^" + path.replace(/\{\w+\}/g, "([^/]+)") + "$"),
        validate: schema ? ajv.compile({ components: spec.components, ...schema }) : null,
        status: operation.responses["201"] ? 201 : 200,
      };
    }),
  );

async function bootstrap(db: DB, reset: boolean) {
  if (reset && !demo) throw new ApiError("Demo reset is disabled outside demo mode.", 403);
  const deleted_counts: Record<string, number> = {};
  if (reset) {
    for (const table of [
      "contexts",
      "gesture_observations",
      "actions",
      "gesture_patterns",
      "agent_suggestions",
      "executions",
      "feedback",
    ]) {
      deleted_counts[table] = Number(
        (await db.required(`SELECT count(*) AS n FROM ${table} WHERE user_id=?`, demoId)).n,
      );
    }
    await db.all("DELETE FROM users WHERE id=?", demoId);
  }
  await ensureDemo(db);
  const user = await db.one("SELECT * FROM users WHERE id=?", demoId);
  return {
    user,
    intent_labels: labels,
    suggestion_threshold: threshold,
    auto_execution_threshold: minimum,
    os_actions_enabled: osActionsEnabled,
    demo_mode: demo,
    ...(reset && { deleted_counts }),
  };
}

async function dispatch(
  db: DB,
  path: string,
  id: string,
  body: Row | null,
  q: URLSearchParams,
  headers: Headers,
) {
  switch (path) {
    case "demo/bootstrap":
    case "demo/reset":
      return bootstrap(db, path === "demo/reset");
    case "demo/privacy":
      return {
        raw_video_stored: false,
        face_recognition_used: false,
        cloud_video_uploaded: false,
        motion_features_stored: true,
        processing_mode: "on-device / local-first",
        note: "The optional webcam client keeps frames in memory and never writes them to disk.",
      };
    case "users": {
      if (!body) return db.all("SELECT * FROM users ORDER BY created_at");
      const key = body.id || crypto.randomUUID();
      if (!/^[^/?#\u0000-\u001f]{1,36}$/u.test(key) || [".", ".."].includes(key))
        throw new ApiError("Invalid user id", 422);
      const user = await db.one(
        "INSERT INTO users(id,name,created_at) VALUES(?,?,?) ON CONFLICT(id) DO NOTHING RETURNING *",
        key,
        body.name,
        stamp(),
      );
      if (!user) throw new ApiError("User id already exists", 409);
      headers.set("Location", "/api/v1/users/" + encodeURIComponent(key));
      return user;
    }
    case "suggestions/{suggestion_id}/responses":
    case "suggestions/{suggestion_id}/respond":
      return respond(db, id, body!);
    case "executions/{execution_id}/feedback":
      return feedback(db, id, body!);
  }
  const user = path === "users/{user_id}" ? id : (body?.user_id ?? q.get("user_id"));
  if (user == null) throw new ApiError("user_id is required", 422);
  const record = await db.one("SELECT * FROM users WHERE id=?", user);
  if (!record) throw new ApiError("User not found", 404);
  switch (path) {
    case "users/{user_id}":
      return record;
    case "dashboard":
      return dashboard(db, user);
    case "observations":
    case "observe":
      return observe(db, body!);
    case "teachings":
    case "teach":
      return teach(db, body!);
    case "suggestions": {
      const status = q.get("status")?.toUpperCase();
      return db.all(
        "SELECT * FROM agent_suggestions WHERE user_id=?" +
          (status ? " AND status=?" : "") +
          " ORDER BY created_at DESC",
        user,
        ...(status ? [status] : []),
      );
    }
    case "memories": {
      const rows = await db.all(
        "SELECT * FROM gesture_patterns WHERE user_id=? AND status='ACTIVE' AND confidence>=? ORDER BY updated_at DESC",
        user,
        minimum,
      );
      return rows.filter((r) =>
        ["gesture_key", "context_scope"].every((k) => !q.get(k) || q.get(k) === r[k]),
      );
    }
    default:
      throw new ApiError("Not found", 404);
  }
}

type Input = { params?: Record<string, string>; body?: Row };
const api = os.$context<{ url: URL; headers: Headers; raw: Request }>();
const router = Object.fromEntries(routes.map(({ method, path, validate, status }) => [
  `${method} ${path}`,
  api.route({ method, path, inputStructure: "detailed", successStatus: status })
    .input(type<Input>())
    .handler(async ({ context: { url, headers }, input }) => {
      const body = validate ? input.body ?? null : null;
      if (validate && !validate(body)) {
        throw new ORPCError("UNPROCESSABLE_CONTENT", {
          status: 422,
          data: validate.errors?.map((e) => ({
            loc: ["body", ...e.instancePath.split("/").slice(1)],
            msg: e.message,
            type: e.keyword,
          })),
        });
      }
      const id = Object.values(input.params ?? {})[0] ?? "";
      return transaction((db) =>
        dispatch(db, path.slice("/api/v1/".length), id, body, url.searchParams, headers),
      );
    }),
]));

const handler = new OpenAPIHandler(router, {
  interceptors: [async ({ next, ...options }) => {
    try {
      // The OpenAPI contract accepts JSON only, including for local clients without Content-Type.
      return await next({
        ...options,
        request: { ...options.request, body: () => options.context.raw.json().catch(() => null) },
      });
    } catch (error) {
      if (error instanceof ApiError)
        throw new ORPCError("API_ERROR", { status: error.status, message: error.message });
      if (error instanceof ORPCError) throw error;
      console.error("API failure", error instanceof Error ? error.name : "unknown");
      throw new ORPCError("INTERNAL_SERVER_ERROR", { message: "Internal server error" });
    }
  }],
  customErrorResponseBodyEncoder: (error) => ({ detail: error.data ?? error.message }),
});

export async function handle(request: Request) {
  const headers = new Headers({ "Cache-Control": "no-store", Vary: "Origin" });
  const url = new URL(request.url),
    origin = request.headers.get("origin");
  const allowed = (process.env.SO_ALLOWED_ORIGINS ?? "http://127.0.0.1:8000,http://localhost:8000")
    .split(",")
    .map((s) => s.trim());
  if (origin !== null) {
    if (
      origin &&
      origin !== "null" &&
      !origin.includes(",") &&
      (origin === url.protocol + "//" + request.headers.get("host") || allowed.includes(origin))
    ) {
      headers.set("Access-Control-Allow-Origin", origin);
      headers.set("Access-Control-Allow-Credentials", "true");
      headers.set(
        "Access-Control-Allow-Headers",
        request.headers.get("access-control-request-headers") || "Content-Type",
      );
      headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    } else if (!["GET", "HEAD"].includes(request.method))
      return Response.json({ detail: "Origin not allowed" }, { status: 403, headers });
  }
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  try {
    decodeURI(url.pathname);
    const { response } = await handler.handle(
      request.method === "HEAD" ? new Request(request, { method: "GET" }) : request,
      { context: { url, headers, raw: request } },
    );
    if (!response) {
      const exists = routes.some((r) => r.pattern.test(url.pathname));
      return Response.json({ detail: exists ? "Method not allowed" : "Not found" },
        { status: exists ? 405 : 404, headers });
    }
    headers.forEach((value, key) => response.headers.set(key, value));
    return response;
  } catch (e) {
    if (e instanceof URIError) return Response.json({ detail: "Invalid path" }, { status: 400, headers });
    throw e;
  }
}
