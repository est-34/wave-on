import { createORPCClient } from "@orpc/client";
import { oc, type ContractRouterClient, type } from "@orpc/contract";
import { OpenAPILink } from "@orpc/openapi-client/fetch";

type Activity = keyof typeof contextDefinitions;
type Execution = { id: string; status: string; error_message?: string | null };
type Inference = { matched: boolean; intent: string | null; confidence: number; reason: string; execution: Execution | null };
type Observation = { observation: { id: string }; inference: Inference };
type Pattern = {
  id: string; gesture_key: string; intent: string; context_scope: Activity;
  confidence: number; observation_count: number; negative_feedback_count: number;
};
type Suggestion = { id: string; confidence: number; gesture_pattern_id: string; suggested_intent: string; reason: string };
type Dashboard = {
  counts: Record<string, number>;
  context: { space: string } | null;
  threshold: number;
  memories: Pattern[];
  candidates: Pattern[];
  suggestions: Suggestion[];
  events: { time: string; title: string; detail: string; type: string; status?: string | null }[];
  execution_audit: (Execution & {
    gesture_key: string; intent: string; context_scope: string; confidence: number;
    executed_at: string; motion_type: string; direction: string; execution_mode: string; feedback_type: string | null;
  })[];
};
type Bootstrap = {
  intent_labels: Record<string, string>; auto_execution_threshold: number;
  os_actions_enabled: boolean; demo_mode: boolean;
};
type Sample = { x: number; y: number; t: number };
type MotionField = ReturnType<typeof analyzeMotionField>;
type Frame = Uint8ClampedArray | Float32Array;

const API = "/api/v1";
const USER_ID = "demo-user";

const contextDefinitions = {
  presentation: {
    title: "발표",
    app: "PowerPoint",
    appIcon: "P",
    meta: "회의실 / 노트북",
    space: "meeting_room",
    actions: [
      { intent: "NEXT_SLIDE", target: "powerpoint" },
      { intent: "PREVIOUS_SLIDE", target: "powerpoint" },
      { intent: "START_PRESENTATION", target: "powerpoint" },
    ],
  },
  music: {
    title: "음악",
    app: "Spotify",
    appIcon: "S",
    meta: "책상 / 노트북",
    space: "desk",
    actions: [
      { intent: "NEXT_TRACK", target: "media_player" },
      { intent: "PREVIOUS_TRACK", target: "media_player" },
      { intent: "TOGGLE_PLAYBACK", target: "media_player" },
    ],
  },
};

const gestureSymbols: Record<string, string> = {
  "swipe:right": "→",
  "swipe:left": "←",
  "open_palm:none": "▢",
  "circle:clockwise": "○",
};

// Reserved hands-free confirm gestures (backend: services/confirmation.py) -
// they answer a pending suggestion or recent execution instead of being
// taught as a new gesture, so they skip the usual "what did you do next" step.
const CONFIRM_GESTURES = new Set(["open_palm:none", "circle:clockwise"]);

let currentContext: Activity = "presentation";
let lastObservation: Observation["observation"] | null = null;
let lastGestureLabel: string | null = null;
let lastGestureSymbol: string | null = null;
let lastExecution: Execution | null = null;
let dashboardState: Dashboard | null = null;
let dashboardRequest: Promise<void> | null = null;
let suggestionSignature: string | null = null;
let lastGestureButton: HTMLButtonElement | null = null;
let cameraStream: MediaStream | null = null;
let cameraSession = 0;
let cameraContext: CanvasRenderingContext2D | null = null;
let cameraPreviousFrame: Uint8ClampedArray | null = null;
let cameraAnimationFrame: number | null = null;
let cameraLastSampleAt = 0;
let cameraMotionStartAt: number | null = null;
let cameraMotionDistance = 0;
let cameraDirectionHistory: string[] = [];
let cameraLastDetectionAt = 0;
let cameraSubmitting = false;
let inputBusy = false;
let cameraDeviceId = "";
let cameraBackgroundFrame: Float32Array | null = null;
let cameraPalmStableCount = 0;
let cameraPalmActive = false;
let cameraCircleSamples: Sample[] = [];
// Filled from /demo/bootstrap so the labels have one source of truth.
let intentLabels: Record<string, string> = {};
let autoExecutionThreshold = 0.6;
let osActionsEnabled = false;
let demoModeEnabled = true;

const CAMERA_SAMPLE_WIDTH = 160;
const CAMERA_SAMPLE_HEIGHT = 90;
const CAMERA_SAMPLE_INTERVAL_MS = 90;
const CAMERA_STABLE_SAMPLES = 3;
const CAMERA_COOLDOWN_MS = 1200;
// A slow exponential-average "background" plate lets us tell a large object
// that just entered frame (a raised palm) apart from ordinary frame noise -
// the same idea as the Python client's cv2 MOG2 subtractor, done per-pixel.
const CAMERA_BACKGROUND_ALPHA = 0.05;
const CAMERA_MOTION_THRESHOLD = 20;
const CAMERA_BACKGROUND_THRESHOLD = 26;
const CAMERA_PALM_COVERAGE_RATIO = 0.35;
const CAMERA_PALM_STILL_RATIO = 0.05;
const CAMERA_PALM_RESET_RATIO = 0.15;
const CAMERA_PALM_STABLE_SAMPLES = 5;
const CAMERA_CIRCLE_MIN_RATIO = 0.015;
const CAMERA_CIRCLE_MAX_RATIO = 0.4;
const CAMERA_CIRCLE_WINDOW_MS = 2600;
const CAMERA_CIRCLE_GAP_MS = 350;
const CAMERA_CIRCLE_MIN_RADIUS = 6;
const CAMERA_CIRCLE_MIN_ROTATION = Math.PI * 1.6;
const CAMERA_GESTURE_LABELS: Record<string, string> = {
  "swipe:right": "오른쪽 손짓",
  "swipe:left": "왼쪽 손짓",
  "open_palm:none": "손바닥 펼치기",
  "circle:clockwise": "원형 움직임",
};

type Controls = {
  actionOverlay: HTMLDialogElement; tutorialOverlay: HTMLDialogElement;
  cameraVideo: HTMLVideoElement; cameraDeviceSelect: HTMLSelectElement; modifiedIntent: HTMLSelectElement; tutorialHideToday: HTMLInputElement;
} & Record<"startCameraButton" | "stopCameraButton" | "resetButton" | "retryDashboard", HTMLButtonElement>;

function byId<K extends keyof Controls>(id: K): Controls[K];
function byId(id: string): HTMLElement;
function byId(id: string) {
  return document.getElementById(id)!;
}
const all = <T extends HTMLElement = HTMLButtonElement>(selector: string, root: ParentNode = document) => root.querySelectorAll<T>(selector);
const htmlText = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const intentLabel = (intent: string | null) => intent ? intentLabels[intent] || intent : "";

const contract = {
  observe: oc.route({ method: "POST", path: "/observations" })
    .input(type<ReturnType<typeof observationPayload>>()).output(type<Observation>()),
  teach: oc.route({ method: "POST", path: "/teachings" })
    .input(type<{ user_id: string; observation_id: string; action_type: string; target: string; parameters: object }>())
    .output(type<{ progress_current: number; progress_required: number; suggestion: { status: string } | null }>()),
  respond: oc.route({ method: "POST", path: "/suggestions/{suggestion_id}/responses" })
    .input(type<{ suggestion_id: string; decision: string; modified_intent?: string }>()),
  feedback: oc.route({ method: "POST", path: "/executions/{execution_id}/feedback" })
    .input(type<{ execution_id: string; user_id: string; feedback_type: string }>()),
  dashboard: oc.route({ method: "GET", path: "/dashboard" })
    .input(type<{ user_id: string }>()).output(type<Dashboard>()),
  reset: oc.route({ method: "POST", path: "/demo/reset" }).input(type<void>()),
  bootstrap: oc.route({ method: "POST", path: "/demo/bootstrap" }).input(type<void>()).output(type<Bootstrap>()),
  privacy: oc.route({ method: "GET", path: "/demo/privacy" }).input(type<void>())
    .output(type<{ raw_video_stored: boolean; face_recognition_used: boolean; cloud_video_uploaded: boolean;
      processing_mode: string; note: string }>()),
};

const api: ContractRouterClient<typeof contract> = createORPCClient(new OpenAPILink(contract, {
  url: () => new URL(API, location.origin),
  customErrorResponseBodyDecoder(body, { status }) {
    const detail = (body as { detail?: unknown } | null)?.detail;
    throw new Error(typeof detail === "string" ? detail : `HTTP ${status}`);
  },
}));

// Disable the given controls while `task` runs. A control the task marked with
// its own data-state (e.g. "error") keeps it.
async function withBusy(controls: Iterable<HTMLButtonElement>, task: () => Promise<void>) {
  const buttons = [...controls];
  buttons.forEach((button) => {
    button.disabled = true;
    button.dataset.state = "loading";
    button.setAttribute("aria-busy", "true");
  });
  try {
    return await task();
  } finally {
    buttons.forEach((button) => {
      button.disabled = false;
      button.removeAttribute("aria-busy");
      if (button.dataset.state === "loading") button.removeAttribute("data-state");
    });
  }
}

async function withInputBusy(task: () => Promise<void>) {
  if (inputBusy) return;
  inputBusy = true;
  try {
    return await withBusy(all(".gesture-button, .action-button, .segment, [data-decision], [data-feedback], #repeatGesture, #resetButton"), task);
  } finally {
    inputBusy = false;
    byId("resetButton").disabled = !demoModeEnabled;
  }
}

function revealTaskStep(id: string) {
  if (byId("workspace-task").hidden) return;
  byId(id).scrollIntoView?.({ block: "nearest", behavior: "auto" });
  byId(id).focus?.({ preventScroll: true });
}

let toastTimer: number | undefined;
function showToast(message: string) {
  const toast = byId("toast");
  toast.textContent = message;
  toast.classList.add("visible");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove("visible"), 2400);
}

function setAgentState(kind: string, title: string, description: string) {
  const orb = byId("agentOrb");
  orb.classList.remove("listening", "success");
  if (kind) orb.classList.add(kind);
  byId("agentStatus").textContent = kind === "listening"
    ? "제스처 관찰 중"
    : kind === "success" ? "처리 완료" : "입력 대기";
  byId("stageTitle").textContent = title;
  byId("stageDescription").textContent = description;
}

function renderContext() {
  const definition = contextDefinitions[currentContext];
  byId("contextTitle").textContent = definition.title;
  byId("taskContext").textContent = `현재 활동 · ${definition.title}`;
  byId("activeApp").textContent = definition.app;
  byId("appIcon").textContent = definition.appIcon;
  byId("contextMeta").textContent = definition.meta;
  all(".segment").forEach((button) => {
    const isActive = button.dataset.context === currentContext;
    button.classList.toggle("active", isActive);
    button.setAttribute("aria-pressed", String(isActive));
  });
  renderActionButtons();
  renderInterpretations(dashboardState?.memories || []);
}

function renderActionButtons() {
  const host = byId("actionButtons");
  if (!lastObservation) {
    host.innerHTML = "";
    return;
  }
  host.innerHTML = contextDefinitions[currentContext].actions
    .map((action) => `<button class="action-button" type="button" data-intent="${action.intent}" data-target="${action.target}">${intentLabel(action.intent)}</button>`)
    .join("");
  all(".action-button", host).forEach((button) => {
    button.addEventListener("click", () => teachAction(button.dataset.intent!, button.dataset.target!));
  });
}

async function processObservation(result: Observation, motion: string, direction: string, label: string, symbol: string) {
  lastGestureLabel = label;
  lastGestureSymbol = symbol;
  lastObservation = result.observation;
  byId("repeatGesture").hidden = true;

  if (CONFIRM_GESTURES.has(`${motion}:${direction}`)) {
    setAgentState(
      result.inference.matched ? "success" : "",
      result.inference.matched ? "확인했어요" : "확인 몸짓",
      result.inference.reason,
    );
    showToast(result.inference.reason);
    lastObservation = null;
    byId("teachingCard").hidden = true;
    renderActionButtons();
    if (result.inference.matched) {
      closeActionOverlay();
      lastExecution = null;
    }
    await refreshDashboard();
    return;
  }

  if (result.inference.matched) {
    lastExecution = result.inference.execution;
    const failed = result.inference.execution?.status === "FAILED";
    setAgentState(
      failed ? "" : "success",
      failed ? `${intentLabel(result.inference.intent)} 실행 실패` : intentLabel(result.inference.intent),
      failed ? executionError(result.inference.execution) : result.inference.reason,
    );
    showActionOverlay(result.inference);
    lastObservation = null;
    renderActionButtons();
    byId("teachingCard").hidden = true;
  } else {
    setAgentState(
      "",
      "다음 행동을 알려주세요",
      "몸짓 직후 실제로 하려던 행동을 선택하면 반복 패턴을 학습합니다.",
    );
    updateTeachingCard(`${lastGestureLabel} 관찰 완료`, "이 몸짓 직후 사용자가 한 행동을 선택해 주세요.");
    renderActionButtons();
    revealTaskStep("teachingCard");
  }
  await refreshDashboard();
}

function observationPayload(motion: string, direction: string, durationMs: number, speed?: number, amplitude?: number) {
  const context = contextDefinitions[currentContext];
  return {
    user_id: USER_ID,
    context: {
      active_app: context.app,
      activity: currentContext,
      space: context.space,
      device: "laptop",
    },
    gesture: {
      motion_type: motion,
      direction,
      duration_ms: durationMs,
      ...(speed === undefined ? {} : { speed, amplitude }),
    },
    attempt_inference: true,
  };
}

async function observeGesture(button: HTMLButtonElement) {
  if (inputBusy || cameraSubmitting) return;
  const motion = button.dataset.motion!;
  const direction = button.dataset.direction!;
  lastGestureButton = button;
  all(".gesture-button").forEach((item) => item.classList.remove("active"));
  button.classList.add("active");
  setAgentState("listening", "동작을 관찰하고 있어요", "모션 특징과 현재 상황만 분석합니다. 원본 프레임은 저장하지 않습니다.");

  await withInputBusy(async () => {
    try {
      const result = await api.observe(observationPayload(motion, direction, 430));
      await processObservation(result, motion, direction, button.dataset.label!, gestureSymbols[`${motion}:${direction}`] || "?");
    } catch (error) {
      showToast(`관찰 실패: ${(error instanceof Error ? error.message : String(error))}`);
      button.dataset.state = "error";
      setAgentState("", "다시 시도해 주세요", "API 연결 상태와 서버 로그를 확인해 주세요.");
    }
  });
}

function luminance(frame: Frame, offset: number) {
  return (frame[offset] * 0.2126) + (frame[offset + 1] * 0.7152) + (frame[offset + 2] * 0.0722);
}

function detectHorizontalMotion(previous: Frame | null, current: Frame, width: number, height: number) {
  if (!previous || !current || previous.length !== current.length) return null;
  const searchRadius = 6;
  const sampleStep = 2;
  let samples = 0;
  let movingSamples = 0;
  let horizontalGain = 0;
  let verticalGain = 0;
  let weightedDisplacement = 0;

  for (let y = searchRadius; y < height - searchRadius; y += sampleStep) {
    for (let x = searchRadius; x < width - searchRadius; x += sampleStep) {
      const offset = ((y * width) + x) * 4;
      const currentValue = luminance(current, offset);
      const stationaryError = Math.abs(currentValue - luminance(previous, offset));
      samples += 1;
      if (stationaryError < 24) continue;

      let bestHorizontalError = stationaryError;
      let bestHorizontalShift = 0;
      let bestVerticalError = stationaryError;
      for (let shift = -searchRadius; shift <= searchRadius; shift += 1) {
        const horizontalOffset = ((y * width) + (x - shift)) * 4;
        const verticalOffset = (((y - shift) * width) + x) * 4;
        const horizontalError = Math.abs(currentValue - luminance(previous, horizontalOffset));
        const verticalError = Math.abs(currentValue - luminance(previous, verticalOffset));
        if (horizontalError < bestHorizontalError) {
          bestHorizontalError = horizontalError;
          bestHorizontalShift = shift;
        }
        if (verticalError < bestVerticalError) bestVerticalError = verticalError;
      }

      const horizontalImprovement = stationaryError - bestHorizontalError;
      const verticalImprovement = stationaryError - bestVerticalError;
      if (Math.abs(bestHorizontalShift) < 1 || horizontalImprovement < 12) continue;
      movingSamples += 1;
      horizontalGain += horizontalImprovement;
      verticalGain += Math.max(0, verticalImprovement);
      weightedDisplacement += bestHorizontalShift * horizontalImprovement;
    }
  }

  if (!samples || !horizontalGain || movingSamples / samples < 0.004 || horizontalGain <= verticalGain * 1.1) return null;
  const displacement = weightedDisplacement / horizontalGain;
  if (Math.abs(displacement) < 1) return null;
  return { direction: displacement > 0 ? "right" : "left", displacement, ratio: movingSamples / samples };
}

function clampFeature(value: number) {
  return Math.min(10, Number(value.toFixed(3)));
}

// Coarser than detectHorizontalMotion: just "how much changed, and where" -
// enough to notice a large still object (open palm) or a moving blob's path
// (circle) without the swipe detector's directional block matching.
function analyzeMotionField(previous: Frame | null, current: Frame, width: number, height: number, threshold: number) {
  if (!previous || !current || previous.length !== current.length) return null;
  let count = 0;
  let sumX = 0;
  let sumY = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = ((y * width) + x) * 4;
      const diff = Math.abs(luminance(current, offset) - luminance(previous, offset));
      if (diff < threshold) continue;
      count += 1;
      sumX += x;
      sumY += y;
    }
  }
  const total = width * height;
  if (!count) return { ratio: 0, centroidX: null, centroidY: null };
  return { ratio: count / total, centroidX: sumX / count, centroidY: sumY / count };
}

function updateCameraBackground(frame: Frame) {
  if (!cameraBackgroundFrame) {
    cameraBackgroundFrame = Float32Array.from(frame);
    return;
  }
  for (let i = 0; i < frame.length; i += 1) {
    cameraBackgroundFrame[i] += (frame[i] - cameraBackgroundFrame[i]) * CAMERA_BACKGROUND_ALPHA;
  }
}

// A palm filling the frame shows up as (a) a big departure from the learned
// background and (b) very little further change once it is held still.
function trackOpenPalm(background: MotionField, field: MotionField, timestamp: number) {
  if (!background) return null;
  const filling = background.ratio >= CAMERA_PALM_COVERAGE_RATIO;
  const still = !field || field.ratio <= CAMERA_PALM_STILL_RATIO;
  cameraPalmStableCount = filling && still ? cameraPalmStableCount + 1 : 0;
  if (background.ratio < CAMERA_PALM_RESET_RATIO) cameraPalmActive = false;
  if (cameraPalmActive || cameraPalmStableCount < CAMERA_PALM_STABLE_SAMPLES) return null;
  cameraPalmActive = true;
  return { coverage: background.ratio };
}

// Sums the signed angle a moving blob's centroid sweeps around its own
// trajectory's centre; a full loop (either sense) means "circle".
function computeCircleRotation(samples: Sample[]) {
  if (samples.length < 4) return { rotation: 0, radius: 0 };
  let cx = 0;
  let cy = 0;
  samples.forEach((sample) => {
    cx += sample.x;
    cy += sample.y;
  });
  cx /= samples.length;
  cy /= samples.length;
  let rotation = 0;
  let radiusSum = 0;
  let previousAngle: number | null = null;
  samples.forEach((sample) => {
    const dx = sample.x - cx;
    const dy = sample.y - cy;
    radiusSum += Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);
    if (previousAngle !== null) {
      let delta = angle - previousAngle;
      if (delta > Math.PI) delta -= Math.PI * 2;
      if (delta < -Math.PI) delta += Math.PI * 2;
      rotation += delta;
    }
    previousAngle = angle;
  });
  return { rotation, radius: radiusSum / samples.length };
}

function trackCircleMotion(field: MotionField, timestamp: number) {
  const inBand = field && field.ratio >= CAMERA_CIRCLE_MIN_RATIO && field.ratio <= CAMERA_CIRCLE_MAX_RATIO;
  if (!inBand || field.centroidX === null || field.centroidY === null) {
    if (cameraCircleSamples.length && timestamp - cameraCircleSamples.at(-1)!.t > CAMERA_CIRCLE_GAP_MS) cameraCircleSamples = [];
    return null;
  }
  cameraCircleSamples.push({ x: field.centroidX, y: field.centroidY, t: timestamp });
  const cutoff = timestamp - CAMERA_CIRCLE_WINDOW_MS;
  cameraCircleSamples = cameraCircleSamples.filter((sample) => sample.t >= cutoff);
  const { rotation, radius } = computeCircleRotation(cameraCircleSamples);
  if (radius < CAMERA_CIRCLE_MIN_RADIUS || Math.abs(rotation) < CAMERA_CIRCLE_MIN_ROTATION) return null;
  return { durationMs: timestamp - cameraCircleSamples[0].t, radius, rotation };
}

function setCameraStatus(message: string, state = "idle") {
  byId("cameraStatus").textContent = message;
  byId("cameraPreview").dataset.state = state;
  byId("cameraMode").textContent = state === "active" ? "카메라 켜짐" : state === "error" ? "카메라 오류" : "카메라 꺼짐";
  byId("cameraLive").hidden = state !== "active";
}

async function populateCameraDevices(activeDeviceId?: string) {
  const select = byId("cameraDeviceSelect");
  const devices = (await navigator.mediaDevices.enumerateDevices()).filter((device) => device.kind === "videoinput");
  select.replaceChildren(...devices.map((device, index) =>
    new Option(device.label || `카메라 ${index + 1}`, device.deviceId)
  ));
  select.disabled = !devices.length;
  const matchingDevice = devices.some((device) => device.deviceId === activeDeviceId);
  if (activeDeviceId && matchingDevice) select.value = activeDeviceId;
  cameraDeviceId = select.value || "";
}

function resetCameraMotion() {
  cameraPreviousFrame = null;
  cameraMotionStartAt = null;
  cameraMotionDistance = 0;
  cameraDirectionHistory = [];
  cameraPalmStableCount = 0;
  cameraCircleSamples = [];
}

async function submitCameraGesture(motion: string, direction: string, durationMs: number, speed?: number, amplitude?: number) {
  if (cameraSubmitting || inputBusy || lastObservation) return;
  cameraSubmitting = true;
  try {
    await withInputBusy(async () => {
      lastGestureButton = null;
      const result = await api.observe(observationPayload(motion, direction, durationMs, speed, amplitude));
      const label = CAMERA_GESTURE_LABELS[`${motion}:${direction}`] || `${motion} 손짓`;
      await processObservation(result, motion, direction, label, gestureSymbols[`${motion}:${direction}`] || "?");
    });
  } catch (error) {
    showToast(`카메라 관찰 실패: ${(error instanceof Error ? error.message : String(error))}`);
    setAgentState("", "다시 시도해 주세요", "서버 연결 상태를 확인해 주세요.");
  } finally {
    cameraSubmitting = false;
  }
}

function processCameraFrame(timestamp: number) {
  if (!cameraStream || !cameraContext) return;
  cameraAnimationFrame = window.requestAnimationFrame(processCameraFrame);
  const video = byId("cameraVideo");
  if (video.readyState < 2 || timestamp - cameraLastSampleAt < CAMERA_SAMPLE_INTERVAL_MS) return;
  cameraLastSampleAt = timestamp;
  cameraContext.save();
  cameraContext.translate(CAMERA_SAMPLE_WIDTH, 0);
  cameraContext.scale(-1, 1);
  cameraContext.drawImage(video, 0, 0, CAMERA_SAMPLE_WIDTH, CAMERA_SAMPLE_HEIGHT);
  cameraContext.restore();
  const frame = cameraContext.getImageData(0, 0, CAMERA_SAMPLE_WIDTH, CAMERA_SAMPLE_HEIGHT).data;

  const motion = detectHorizontalMotion(cameraPreviousFrame, frame, CAMERA_SAMPLE_WIDTH, CAMERA_SAMPLE_HEIGHT);
  const field = analyzeMotionField(cameraPreviousFrame, frame, CAMERA_SAMPLE_WIDTH, CAMERA_SAMPLE_HEIGHT, CAMERA_MOTION_THRESHOLD);
  const background = analyzeMotionField(cameraBackgroundFrame, frame, CAMERA_SAMPLE_WIDTH, CAMERA_SAMPLE_HEIGHT, CAMERA_BACKGROUND_THRESHOLD);
  updateCameraBackground(frame);
  cameraPreviousFrame = new Uint8ClampedArray(frame);

  const ready = timestamp - cameraLastDetectionAt >= CAMERA_COOLDOWN_MS;
  const palm = ready ? trackOpenPalm(background, field, timestamp) : null;
  const circle = ready && !palm ? trackCircleMotion(field, timestamp) : null;

  if (!motion) {
    cameraDirectionHistory = [];
    cameraMotionStartAt = null;
    cameraMotionDistance = 0;
  } else {
    if (cameraDirectionHistory.at(-1) !== motion.direction) {
      cameraDirectionHistory = [];
      cameraMotionStartAt = timestamp;
      cameraMotionDistance = 0;
    }
    cameraDirectionHistory.push(motion.direction);
    cameraDirectionHistory = cameraDirectionHistory.slice(-CAMERA_STABLE_SAMPLES);
    cameraMotionDistance += Math.abs(motion.displacement);
    setCameraStatus(`${motion.direction === "right" ? "오른쪽" : "왼쪽"} 손짓을 분석 중입니다.`, "active");
  }

  if (palm) {
    cameraLastDetectionAt = timestamp;
    setCameraStatus("손바닥 펼치기를 인식했습니다. 제안 승인 또는 실행 피드백을 처리합니다.", "active");
    resetCameraMotion();
    submitCameraGesture("open_palm", "none", CAMERA_PALM_STABLE_SAMPLES * CAMERA_SAMPLE_INTERVAL_MS);
    return;
  }

  if (circle) {
    // Radius and angular speed are genuine per-person shape signals (how big
    // and how fast someone draws the loop), unlike open_palm's plain hold -
    // so, like swipe, encode them instead of sending bare motion_type/direction.
    const circleDurationMs = Math.max(1, Math.round(circle.durationMs));
    const circleAmplitude = clampFeature(circle.radius / CAMERA_SAMPLE_WIDTH);
    const circleSpeed = clampFeature(Math.abs(circle.rotation) / (circleDurationMs / 1000));
    cameraLastDetectionAt = timestamp;
    setCameraStatus("원형 움직임을 인식했습니다. 제안 거절 또는 실행 피드백을 처리합니다.", "active");
    resetCameraMotion();
    submitCameraGesture("circle", "clockwise", circleDurationMs, circleSpeed, circleAmplitude);
    return;
  }

  if (!ready || cameraDirectionHistory.length < CAMERA_STABLE_SAMPLES) return;
  const durationMs = Math.max(1, Math.round(timestamp - cameraMotionStartAt!));
  const speed = clampFeature(cameraMotionDistance / CAMERA_SAMPLE_WIDTH / (durationMs / 1000));
  const amplitude = clampFeature(cameraMotionDistance / CAMERA_SAMPLE_WIDTH);
  const direction = cameraDirectionHistory[0];
  cameraLastDetectionAt = timestamp;
  setCameraStatus(`${direction === "right" ? "오른쪽" : "왼쪽"} 손짓을 관찰했습니다. 다음 행동을 선택해 주세요.`, "active");
  resetCameraMotion();
  submitCameraGesture("swipe", direction, durationMs, speed, amplitude);
}

async function startCamera(restart = false) {
  if (cameraStream && !restart) return;
  const startButton = byId("startCameraButton");
  const stopButton = byId("stopCameraButton");
  if (cameraStream) stopCamera(false);
  const session = ++cameraSession;
  try {
    startButton.disabled = true;
    setCameraStatus("카메라 권한을 요청하는 중입니다.");
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        ...(cameraDeviceId ? { deviceId: { exact: cameraDeviceId } } : { facingMode: "user" }),
        width: { ideal: 640 },
        height: { ideal: 480 },
      },
    });
    // Permission can resolve after the page closes or the device changes.
    if (session !== cameraSession) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    cameraStream = stream;
    const video = byId("cameraVideo");
    video.srcObject = stream;
    await video.play();
    if (session !== cameraSession) return;
    const activeDeviceId = stream.getVideoTracks()[0]?.getSettings().deviceId;
    await populateCameraDevices(activeDeviceId);
    if (session !== cameraSession) return;
    const cameraCanvas = document.createElement("canvas");
    cameraCanvas.width = CAMERA_SAMPLE_WIDTH;
    cameraCanvas.height = CAMERA_SAMPLE_HEIGHT;
    cameraContext = cameraCanvas.getContext("2d", { willReadFrequently: true });
    if (!cameraContext) throw new Error("카메라 분석 화면을 만들 수 없습니다.");
    resetCameraMotion();
    cameraBackgroundFrame = null;
    cameraPalmActive = false;
    cameraLastSampleAt = 0;
    cameraLastDetectionAt = 0;
    setCameraStatus("카메라가 이 브라우저에서만 동작 중입니다. 좌우 손짓, 손바닥 펼치기, 원형 움직임을 인식합니다.", "active");
    stopButton.disabled = false;
    cameraAnimationFrame = window.requestAnimationFrame(processCameraFrame);
  } catch (error) {
    if (session !== cameraSession) return;
    stopCamera();
    setCameraStatus(`카메라를 시작하지 못했습니다: ${(error instanceof Error ? error.message : String(error)) || "권한 또는 장치를 확인해 주세요."}`, "error");
  } finally {
    if (session === cameraSession) startButton.disabled = Boolean(cameraStream);
  }
}

function releaseCamera() {
  cameraSession++;
  if (cameraAnimationFrame !== null) window.cancelAnimationFrame(cameraAnimationFrame);
  cameraAnimationFrame = null;
  cameraStream?.getTracks().forEach((track) => track.stop());
  cameraStream = null;
  cameraContext = null;
  resetCameraMotion();
  cameraBackgroundFrame = null;
  cameraPalmActive = false;
}

function stopCamera(updateStatus = true) {
  releaseCamera();
  byId("cameraVideo").srcObject = null;
  byId("startCameraButton").disabled = false;
  byId("stopCameraButton").disabled = true;
  if (updateStatus) setCameraStatus("카메라가 중지됐습니다. 원본 영상은 저장하거나 전송하지 않았습니다.");
}

async function changeCameraDevice() {
  cameraDeviceId = byId("cameraDeviceSelect").value;
  await startCamera(true);
}

function updateTeachingCard(title: string, description: string) {
  byId("teachingCard").hidden = false;
  byId("teachingTitle").textContent = title;
  byId("teachingDescription").textContent = description;
}

async function teachAction(intent: string, target: string) {
  if (!lastObservation || inputBusy) return;
  await withInputBusy(async () => {
    try {
      const result = await api.teach({
        user_id: USER_ID,
        observation_id: lastObservation!.id,
        action_type: intent,
        target,
        parameters: {},
      });
      const label = intentLabel(intent);
      updateTeachingCard(
        `학습 진행 ${result.progress_current}/${result.progress_required}`,
        `${lastGestureLabel} → ${label} 연결성을 관찰했습니다.`,
      );
      setAgentState(
        "",
        `패턴을 학습하고 있어요 / ${result.progress_current}/${result.progress_required}`,
        "같은 상황에서 행동이 반복되면 먼저 제안하고, 승인 후에만 자동 실행합니다.",
      );
      if (result.suggestion?.status === "PENDING") {
        showToast("새로운 패턴을 발견했습니다. 기억 여부를 확인해 주세요.");
      }
      lastObservation = null;
      renderActionButtons();
      await refreshDashboard();
      byId("repeatGesture").hidden = result.suggestion?.status === "PENDING" || !lastGestureButton;
      byId("repeatGesture").textContent = `${lastGestureLabel} 다시 입력`;
      byId("teachingCard").hidden = result.suggestion?.status === "PENDING";
      revealTaskStep(result.suggestion?.status === "PENDING" ? "suggestionPanel" : "teachingCard");
    } catch (error) {
      showToast(`학습 실패: ${(error instanceof Error ? error.message : String(error))}`);
    }
  });
}

async function respondSuggestion(id: string, decision: string, modifiedIntent: string | null = null) {
  if (inputBusy || cameraSubmitting) return;
  await withInputBusy(async () => {
    try {
      await api.respond({
        suggestion_id: id,
        decision,
        ...(modifiedIntent ? { modified_intent: modifiedIntent } : {}),
      });
      if (decision === "ACCEPTED" || decision === "MODIFIED") {
        setAgentState(
          "success",
          "새로운 몸짓 언어를 기억했어요",
          osActionsEnabled ? "같은 활동에서 승인한 몸짓을 다시 입력해 실행을 확인하세요." : "같은 활동에서 승인한 몸짓을 다시 입력하세요. 시뮬레이션으로 결과를 확인합니다.",
        );
      } else {
        setAgentState("", "다른 행동으로 다시 학습할 수 있어요", "좌우 손짓을 선택하고 연결할 행동을 다시 알려주세요.");
      }
      lastObservation = null;
      byId("repeatGesture").hidden = true;
      byId("teachingCard").hidden = true;
      renderActionButtons();
      await refreshDashboard();
      revealTaskStep("gestureGrid");
    } catch (error) {
      showToast(`제안 처리 실패: ${(error instanceof Error ? error.message : String(error))}`);
    }
  });
}

const executionError = (execution: Execution | null) => execution?.error_message
  || "동작을 전달하지 못했습니다. 대상 앱과 실행 권한을 확인해 주세요.";

function showActionOverlay(inference: Inference) {
  const overlay = byId("actionOverlay");
  const failed = inference.execution?.status === "FAILED";
  overlay.dataset.status = failed ? "failed" : "success";
  byId("overlayGesture").textContent = failed ? "!" : (lastGestureSymbol || "?");
  byId("overlayAction").textContent = failed
    ? `${intentLabel(inference.intent)} 실행 실패`
    : intentLabel(inference.intent);
  byId("overlayConfidence").textContent =
    `${contextDefinitions[currentContext].title} / ${Math.round(inference.confidence * 100)}%`
    + (failed ? ` / ${executionError(inference.execution)}` : inference.execution?.status === "SIMULATED" ? " / 시뮬레이션 · 실제 앱은 조작하지 않았습니다" : " / 실행 완료");
  // ponytail: no auto-close timer - the feedback buttons live in here, and a
  // presenter narrating the execution needs longer than any timeout we'd pick.
  // Esc and a backdrop click already dismiss it.
  if (!overlay.open) overlay.showModal();
}

function closeActionOverlay() {
  const overlay = byId("actionOverlay");
  if (overlay.open) overlay.close();
}

const TUTORIAL_HIDE_KEY = "so_tutorial_hidden_until";
let tutorialSlideCount = 0;
let tutorialSlideIndex = 0;

function todayKey() {
  return new Date().toLocaleDateString("en-CA");
}

function isTutorialHiddenToday() {
  try {
    return window.localStorage.getItem(TUTORIAL_HIDE_KEY) === todayKey();
  } catch (_) {
    return false;
  }
}

function renderTutorialSlide() {
  all<HTMLElement>(".tutorial-slide").forEach((slide, index) => {
    slide.hidden = index !== tutorialSlideIndex;
  });
  const dots = byId("tutorialDots");
  dots.innerHTML = Array.from({ length: tutorialSlideCount }, (_, index) => (
    `<button class="tutorial-dot${index === tutorialSlideIndex ? " active" : ""}" type="button" data-slide-index="${index}" aria-pressed="${index === tutorialSlideIndex}" aria-label="${index + 1}단계로 이동"></button>`
  )).join("");
  all("[data-slide-index]", dots).forEach((dot) => {
    dot.addEventListener("click", () => {
      tutorialSlideIndex = Number(dot.dataset.slideIndex);
      renderTutorialSlide();
    });
  });
  const isLast = tutorialSlideIndex === tutorialSlideCount - 1;
  byId("tutorialPrev").hidden = tutorialSlideIndex === 0;
  byId("tutorialNext").textContent = isLast ? "시작하기" : "다음";
}

function openTutorial() {
  tutorialSlideIndex = 0;
  byId("tutorialHideToday").checked = false;
  renderTutorialSlide();
  const overlay = byId("tutorialOverlay");
  if (!overlay.open) overlay.showModal();
}

function closeTutorial() {
  const overlay = byId("tutorialOverlay");
  if (overlay.open) overlay.close();
}

async function submitFeedback(type: string) {
  if (!lastExecution || inputBusy || cameraSubmitting) return;
  await withInputBusy(async () => {
    try {
      await api.feedback({
        execution_id: lastExecution!.id,
        user_id: USER_ID,
        feedback_type: type,
      });
      closeActionOverlay();
      lastExecution = null;
      setAgentState("success", "피드백을 반영했어요", "같은 몸짓을 다시 입력하거나, 다른 몸짓과 행동을 연결해 보세요.");
      await refreshDashboard();
    } catch (error) {
      showToast(`피드백 실패: ${(error instanceof Error ? error.message : String(error))}`);
    }
  });
}

function renderSuggestions(suggestions: Suggestion[], candidates: Pattern[]) {
  byId("suggestionPanel").hidden = suggestions.length === 0;
  byId("confirmationControls").hidden = suggestions.length === 0 && !lastExecution;
  const host = byId("suggestionContent");
  const signature = JSON.stringify([suggestions, candidates, intentLabels]);
  if (signature === suggestionSignature) return;
  suggestionSignature = signature;
  if (!suggestions.length) {
    host.dataset.state = "empty";
    host.innerHTML = `<div class="empty-state"><span aria-hidden="true">—</span><p>같은 몸짓과 후속 행동이 3회 반복되면 Agent가 기억을 제안합니다.</p></div>`;
    return;
  }
  host.dataset.state = "pending";
  const suggestion = suggestions[0];
  const confidence = Math.round(suggestion.confidence * 100);
  const pattern = candidates.find((item) => item.id === suggestion.gesture_pattern_id);
  const intents = pattern ? contextDefinitions[pattern.context_scope].actions.map((action) => action.intent)
    : [suggestion.suggested_intent];
  const intentOptions = intents.map((intent) => (
    `<option value="${intent}" ${intent === suggestion.suggested_intent ? "selected" : ""}>${intentLabel(intent)}</option>`
  )).join("");
  host.innerHTML = `
    <div class="suggestion-card">
      <h3>이 몸짓을 “${intentLabel(suggestion.suggested_intent)}”로 기억할까요?</h3>
      <p>${pattern ? `${contextDefinitions[pattern.context_scope]?.title || pattern.context_scope} · ${CAMERA_GESTURE_LABELS[pattern.gesture_key] || "몸짓"} · ` : ""}신뢰도 ${confidence}%</p>
      <p>${suggestion.reason}</p>
      <div class="confidence-bar"><i style="width:${confidence}%"></i></div>
      <label class="suggestion-intent-label" for="modifiedIntent">연결할 행동</label>
      <select class="suggestion-intent-input" id="modifiedIntent">${intentOptions}</select>
      <div class="suggestion-actions">
        <button class="primary-button" type="button" data-decision="ACCEPTED">기억하기</button>
        <button class="secondary-button" type="button" data-decision="MODIFIED">바꿔서 기억하기</button>
        <button class="secondary-button" type="button" data-decision="REJECTED">기억하지 않기</button>
      </div>
    </div>`;
  all("[data-decision]", host).forEach((button) => {
    button.addEventListener("click", () => {
      const decision = button.dataset.decision!;
      if (decision !== "MODIFIED") return respondSuggestion(suggestion.id, decision);
      const modifiedIntent = byId("modifiedIntent").value;
      if (modifiedIntent === suggestion.suggested_intent) {
        showToast("다른 행동을 선택한 뒤 수정하거나, 기억하기를 눌러주세요.");
        return;
      }
      return respondSuggestion(suggestion.id, decision, modifiedIntent);
    });
  });
}

// FR-13 (auto demotion) has no dedicated event log on the backend - a
// CANDIDATE with observation_count already past the suggestion threshold can
// only have gotten there by being ACTIVE first, so we infer "demoted" rather
// than "still forming" from that alone. Best-effort, frontend-only signal.
function inferDemotionReason(candidate: Pattern) {
  return candidate.negative_feedback_count > 0
    ? "부정 피드백 누적으로 신뢰도가 낮아져 대기 상태로 전환된 것으로 추정"
    : "다른 후속 행동과 판단이 엇갈려 대기 상태로 전환된 것으로 추정";
}

function renderMemories(memories: Pattern[], demoted: Pattern[] = []) {
  const host = byId("memoryList");
  byId("memoryCount").textContent = String(memories.length);
  const memoryHtml = memories.map((memory) => {
    const confidence = Math.round(memory.confidence * 100);
    const symbol = gestureSymbols[memory.gesture_key] || "?";
    return `<article class="memory-item">
      <div class="memory-top">
        <span class="memory-symbol">${symbol}</span>
        <div><strong>${intentLabel(memory.intent)}</strong><small>${CAMERA_GESTURE_LABELS[memory.gesture_key] || "몸짓"} / 관찰 ${memory.observation_count}회</small></div>
        <span class="context-chip">${contextDefinitions[memory.context_scope]?.title || memory.context_scope}</span>
      </div>
      <div class="memory-confidence"><span>${confidence}%</span><div class="bar"><i style="width:${confidence}%"></i></div></div>
    </article>`;
  }).join("");
  const demotedHtml = demoted.length ? `
    <div class="memory-demoted-heading">자동 강등 추정 (${demoted.length})</div>
    ${demoted.map((candidate) => {
      const confidence = Math.round(candidate.confidence * 100);
      const symbol = gestureSymbols[candidate.gesture_key] || "?";
      return `<article class="memory-item demoted">
        <div class="memory-top">
          <span class="memory-symbol">${symbol}</span>
          <div><strong>${intentLabel(candidate.intent)}</strong><small>${CAMERA_GESTURE_LABELS[candidate.gesture_key] || "몸짓"} / 관찰 ${candidate.observation_count}회</small></div>
          <span class="context-chip">${contextDefinitions[candidate.context_scope]?.title || candidate.context_scope}</span>
        </div>
        <div class="memory-confidence"><span>${confidence}%</span><div class="bar"><i style="width:${confidence}%"></i></div></div>
        <p class="demoted-reason">${inferDemotionReason(candidate)}</p>
      </article>`;
    }).join("")}` : "";
  host.innerHTML = memoryHtml || demotedHtml
    ? memoryHtml + demotedHtml
    : `<div class="empty-state small"><p>아직 기억된 몸짓이 없습니다. 같은 몸짓과 행동을 3회 연결한 뒤 제안을 승인하세요.</p><a class="secondary-button" href="#workspace-task">제스처 학습 시작</a></div>`;
}

function renderInterpretations(memories: Pattern[]) {
  const host = byId("interpretationList");
  const filtered = memories.filter((memory) => memory.context_scope === currentContext);
  if (!filtered.length) {
    host.innerHTML = `<div class="empty-mini">이 활동에서 학습된 몸짓이 아직 없습니다. <a href="#workspace-task">제스처 학습 시작</a></div>`;
    return;
  }
  host.innerHTML = filtered.map((memory) => `
    <div class="interpretation-item">
      <span class="symbol">${gestureSymbols[memory.gesture_key] || "?"}</span>
      <div><strong>${CAMERA_GESTURE_LABELS[memory.gesture_key] || "몸짓"}</strong><small>→ ${intentLabel(memory.intent)}</small></div>
      <em>${Math.round(memory.confidence * 100)}%</em>
    </div>`).join("");
}

function renderEvents(events: Dashboard["events"]) {
  const host = byId("eventList");
  if (!events.length) {
    host.innerHTML = `<div class="empty-mini">이벤트를 기다리는 중입니다.</div>`;
    return;
  }
  host.innerHTML = events.map((event) => {
    const date = new Date(event.time);
    const time = Number.isNaN(date.getTime()) ? "" : date.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    return `<div class="event-item" data-type="${event.type}" data-status="${event.status || ""}"><span class="event-dot"></span><div><strong>${htmlText(intentLabel(event.title))}</strong><small>${htmlText(event.detail)}</small></div><time>${time}</time></div>`;
  }).join("");
}

const feedbackLabels: Record<string, string> = {
  CORRECT: "맞아요",
  WRONG_ACTION: "아니에요",
  ACCIDENTAL_GESTURE: "의도치 않은 몸짓",
  IGNORE: "무시",
};

function renderExecutionAudit(entries: Dashboard["execution_audit"] = []) {
  const host = byId("auditList");
  if (!entries.length) {
    host.innerHTML = `<div class="empty-mini">자동 실행된 기록이 아직 없습니다.</div>`;
    return;
  }
  host.innerHTML = entries.map((entry) => {
    const date = new Date(entry.executed_at);
    const time = Number.isNaN(date.getTime()) ? "" : date.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    const symbol = gestureSymbols[entry.gesture_key] || "?";
    const confidence = Math.round(entry.confidence * 100);
    const reason = entry.status === "FAILED"
      ? (entry.error_message || "동작을 전달하지 못했습니다.")
      : `${entry.context_scope} · ${entry.motion_type}/${entry.direction} · ${entry.execution_mode}`;
    const feedback = entry.feedback_type
      ? `<span class="audit-feedback" data-feedback="${entry.feedback_type}">${feedbackLabels[entry.feedback_type] || entry.feedback_type}</span>`
      : `<span>피드백 대기</span>`;
    return `<article class="audit-item" data-status="${entry.status}">
      <div class="audit-top">
        <span class="audit-symbol">${symbol}</span>
        <div><strong>${intentLabel(entry.intent)}</strong><small>${htmlText(reason)}</small></div>
        <span class="audit-confidence">${confidence}%</span>
      </div>
      <div class="audit-meta"><span>${time}</span>${feedback}</div>
    </article>`;
  }).join("");
}

async function refreshDashboard() {
  if (dashboardRequest) return dashboardRequest;
  dashboardRequest = loadDashboard();
  try {
    return await dashboardRequest;
  } finally {
    dashboardRequest = null;
  }
}

async function loadDashboard() {
  try {
  const state: Dashboard = await api.dashboard({ user_id: USER_ID });
  dashboardState = state;
  // The in-browser camera stream is authoritative when it's running locally;
  // otherwise fall back to detecting the separate Python webcam client from
  // the space it stamps on observations.
  const fromWebcam = Boolean(cameraStream) || state.context?.space === "camera_demo";
  const modePill = byId("inputModePill");
  modePill.textContent = fromWebcam ? "웹캠 실시간 감지" : "버튼 시뮬레이션";
  modePill.dataset.source = fromWebcam ? "webcam" : "button";
  byId("metricObservations").textContent = String(state.counts.observations);
  byId("metricMemories").textContent = String(state.counts.learned_memories);
  byId("metricPending").textContent = String(state.counts.pending_suggestions);
  renderSuggestions(state.suggestions, state.candidates);
  // Exclude candidates still awaiting their first suggestion decision - only
  // ones that reached the threshold with no pending suggestion can only have
  // gotten there via a prior ACTIVE/rejected state, i.e. an actual demotion.
  const pendingPatternIds = new Set(state.suggestions.map((suggestion) => suggestion.gesture_pattern_id));
  const demoted = state.candidates.filter((candidate) => candidate.observation_count >= state.threshold
    && !pendingPatternIds.has(candidate.id));
  renderMemories(state.memories, demoted);
  renderInterpretations(state.memories);
  renderEvents(state.events);
  renderExecutionAudit(state.execution_audit);
  const candidate = state.candidates.find((item) => item.context_scope === currentContext);
  const learnedCount = state.memories.filter((item) => item.context_scope === currentContext).length;
  byId("learningProgress").textContent = candidate
    ? `${Math.min(candidate.observation_count, state.threshold)}/${state.threshold}`
    : learnedCount ? `기억 ${learnedCount}개` : `0/${state.threshold}`;
  byId("dashboardConnection").hidden = true;
  } catch (error) {
    byId("dashboardConnection").hidden = false;
    throw error;
  }
}

// The webcam client posts to the API directly, so state can change without any
// request from this tab. Poll while the tab is visible and idle.
// ponytail: polling, not SSE - one demo user, one tab, 3s is invisible here.
function startAutoRefresh(signal: AbortSignal) {
  const poll = () => {
    if (document.hidden) return;
    if (byId("actionOverlay").open) return;
    if (document.querySelector("[aria-busy='true']")) return;
    refreshDashboard().catch(() => {});
  };
  const timer = window.setInterval(poll, 3000);
  signal.addEventListener("abort", () => window.clearInterval(timer));
  // Browsers throttle timers in a background tab, so catch up the moment the
  // tab is looked at again rather than waiting out the throttled interval.
  document.addEventListener("visibilitychange", poll, { signal });
}

async function resetDemo() {
  const button = byId("resetButton");
  if (inputBusy || cameraSubmitting) return;
  button.textContent = "초기화 중…";
  await withInputBusy(async () => {
    try {
      await api.reset();
      lastObservation = null;
      lastExecution = null;
      byId("repeatGesture").hidden = true;
      closeActionOverlay();
      byId("teachingCard").hidden = true;
      setAgentState(
        "",
        "몸짓을 자연스럽게\n사용해 보세요",
        "별도의 제스처를 외울 필요가 없습니다. AI가 반복되는 행동과 맥락을 관찰합니다.",
      );
      renderActionButtons();
      await refreshDashboard();
    } catch (error) {
      showToast(`초기화 실패: ${(error instanceof Error ? error.message : String(error))}`);
      button.dataset.state = "error";
    }
  });
  button.textContent = "초기화";
}

async function loadPrivacy() {
  try {
    const privacy = await api.privacy();
    const items = byId("privacyChecklist").children;
    const flags = [privacy.raw_video_stored, privacy.face_recognition_used, privacy.cloud_video_uploaded];
    flags.forEach((on, index) => {
      const label = items[index].firstChild;
      const value = items[index].querySelector("strong");
      if (!label?.textContent || !value) return;
      label.textContent = label.textContent.trim() + " ";
      value.textContent = on ? "사용 중" : "안 함";
      value.dataset.on = String(on);
    });
    byId("privacyNote").textContent = `${privacy.processing_mode} — ${privacy.note}`;
  } catch (_) {
    // Keep the static OFF/OFF/OFF defaults baked into the markup.
  }
}

function applyBootstrapConfig(bootstrap: Bootstrap) {
  intentLabels = bootstrap.intent_labels;
  autoExecutionThreshold = bootstrap.auto_execution_threshold;
  osActionsEnabled = bootstrap.os_actions_enabled;
  demoModeEnabled = bootstrap.demo_mode;

  const thresholdPct = Math.round(autoExecutionThreshold * 100);
  byId("memoryPanelDescription").textContent = `승인된 연결만 자동 실행합니다 (신뢰도 ${thresholdPct}% 이상).`;

  const osModeBadge = byId("osModeBadge");
  osModeBadge.textContent = osActionsEnabled ? "실제 키 입력 활성" : "시뮬레이션 모드";
  osModeBadge.dataset.live = String(osActionsEnabled);

  const resetButton = byId("resetButton");
  resetButton.disabled = !demoModeEnabled;
  resetButton.title = demoModeEnabled ? "" : "데모 모드가 아니어서 초기화를 사용할 수 없습니다.";
}

async function loadWorkspace() {
  applyBootstrapConfig(await api.bootstrap());
  renderContext();
  await refreshDashboard();
}

async function init(signal: AbortSignal) {
  try {
    await loadWorkspace();
  } catch (error) {
    showToast(`서버 연결 실패: ${(error instanceof Error ? error.message : String(error))}`);
    byId("dashboardConnection").hidden = false;
  }
  if (signal.aborted) return;
  void loadPrivacy();
  tutorialSlideCount = all<HTMLElement>(".tutorial-slide").length;
  startAutoRefresh(signal);
  function listen<K extends keyof HTMLElementEventMap>(element: HTMLElement, type: K, listener: (event: HTMLElementEventMap[K]) => void) {
    element.addEventListener(type, listener, { signal });
  }
  listen(byId("retryDashboard"), "click", () => withBusy([byId("retryDashboard")], () => loadWorkspace().catch(() => {
    byId("dashboardConnection").hidden = false;
  })));

  all(".segment").forEach((button) => {
    listen(button, "click", () => {
      if (inputBusy || cameraSubmitting || currentContext === button.dataset.context) return;
      if (button.dataset.context !== "presentation" && button.dataset.context !== "music") return;
      currentContext = button.dataset.context;
      byId("repeatGesture").hidden = true;
      all(".gesture-button").forEach((item) => item.classList.remove("active"));
      resetCameraMotion();
      lastObservation = null;
      renderContext();
      refreshDashboard().catch(() => {});
      byId("teachingCard").hidden = true;
      setAgentState(
        "",
        `${contextDefinitions[currentContext].title} 상황을 이해하고 있어요`,
        "같은 몸짓도 현재 앱과 행동에 따라 다른 의도로 해석합니다.",
      );
    });
  });
  all(".gesture-button").forEach((button) => {
    listen(button, "click", () => observeGesture(button));
  });
  listen(byId("startCameraButton"), "click", () => startCamera());
  listen(byId("stopCameraButton"), "click", () => stopCamera());
  listen(byId("cameraDeviceSelect"), "change", () => changeCameraDevice().catch((error) => {
    setCameraStatus(`입력 장치를 바꾸지 못했습니다: ${(error instanceof Error ? error.message : String(error))}`, "error");
  }));
  listen(byId("resetButton"), "click", resetDemo);
  listen(byId("repeatGesture"), "click", () => {
    if (lastGestureButton) observeGesture(lastGestureButton);
  });
  listen(byId("closeActionOverlay"), "click", closeActionOverlay);
  all("[data-feedback]").forEach((button) => {
    listen(button, "click", () => submitFeedback(button.dataset.feedback!));
  });
  listen(byId("actionOverlay"), "click", (event) => {
    const dialog = byId("actionOverlay");
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    const isOutside = event.clientX < rect.left || event.clientX > rect.right
      || event.clientY < rect.top || event.clientY > rect.bottom;
    if (isOutside) closeActionOverlay();
  });
  listen(byId("actionOverlay"), "close", () => {
    lastGestureButton?.focus({ preventScroll: true });
  });

  listen(byId("tutorialButton"), "click", openTutorial);
  listen(byId("tutorialSkip"), "click", closeTutorial);
  listen(byId("tutorialPrev"), "click", () => {
    tutorialSlideIndex = Math.max(0, tutorialSlideIndex - 1);
    renderTutorialSlide();
  });
  listen(byId("tutorialNext"), "click", () => {
    if (tutorialSlideIndex === tutorialSlideCount - 1) return closeTutorial();
    tutorialSlideIndex += 1;
    renderTutorialSlide();
  });
  listen(byId("tutorialOverlay"), "click", (event) => {
    const dialog = byId("tutorialOverlay");
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    const isOutside = event.clientX < rect.left || event.clientX > rect.right
      || event.clientY < rect.top || event.clientY > rect.bottom;
    if (isOutside) closeTutorial();
  });
  // Runs on every close path (button, backdrop click, Esc) so the checkbox
  // is honored even when the native dialog closes itself on Escape.
  listen(byId("tutorialOverlay"), "close", () => {
    if (!byId("tutorialHideToday").checked) return;
    try {
      window.localStorage.setItem(TUTORIAL_HIDE_KEY, todayKey());
    } catch (_) {
      // Storage unavailable (e.g. private browsing) - just skip persisting.
    }
  });
  if (!isTutorialHiddenToday()) openTutorial();
}


export function mountWorkspace() {
  const controller = new AbortController();
  const { signal } = controller;
  window.addEventListener("pagehide", () => stopCamera(), { signal });
  const timer = window.setTimeout(() => void init(signal), 0);
  return () => {
    controller.abort();
    window.clearTimeout(timer);
    window.clearTimeout(toastTimer);
    releaseCamera();
  };
}
