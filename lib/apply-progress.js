/**
 * Apply / 还原 / 卸载的内存进度。
 * 给轻量 GET /dsh-purge/progress 与 /dsh-purge/status 轮询用，不落盘，也不进 gatherState。
 */
export const FLOW_STAGES = Object.freeze({
  apply: Object.freeze(["home", "locate", "override", "patch", "shim", "flash", "seed", "done"]),
  revert: Object.freeze(["locate", "revert", "shim", "done"]),
  uninstall: Object.freeze(["locate", "revert", "shim", "flash", "cleanup", "done"]),
});

const STAGE_RANGES = Object.freeze({
  apply: Object.freeze({
    home: [0, 5],
    locate: [5, 35],
    override: [35, 40],
    patch: [40, 82],
    shim: [82, 88],
    flash: [88, 94],
    seed: [94, 98],
    done: [100, 100],
  }),
  revert: Object.freeze({
    locate: [0, 15],
    revert: [15, 78],
    shim: [78, 95],
    done: [100, 100],
  }),
  uninstall: Object.freeze({
    locate: [0, 10],
    revert: [10, 45],
    shim: [45, 60],
    flash: [60, 72],
    cleanup: [72, 95],
    done: [100, 100],
  }),
});

export function computeProgressPercent(state) {
  if (!state) return 0;
  const stage = String(state.stage || "idle");
  if (stage === "idle") return 0;
  const failed = Boolean(state.error);
  if (stage === "done" && !failed) return 100;
  const kind = STAGE_RANGES[state.kind] ? state.kind : "apply";
  const table = STAGE_RANGES[kind];
  const range = table[stage];
  if (!range) {
    const steps = FLOW_STAGES[kind] || FLOW_STAGES.apply;
    const idx = steps.indexOf(stage);
    if (idx < 0) return 0;
    const pct = Math.round((idx / Math.max(1, steps.length - 1)) * 100);
    return failed ? Math.min(99, pct) : pct;
  }
  const [lo, hi] = range;
  const total = Number(state.total) || 0;
  const done = Number(state.done) || 0;
  let pct = lo;
  if (total > 0 && done >= 0) {
    const frac = Math.min(1, Math.max(0, done / total));
    pct = Math.round(lo + (hi - lo) * frac);
  }
  if (failed) return Math.min(99, Math.max(0, pct));
  return Math.min(100, Math.max(0, pct));
}

const IDLE = Object.freeze({
  active: false,
  kind: "apply",
  stage: "idle",
  detail: "",
  done: 0,
  applied: 0,
  total: 0,
  percent: 0,
  error: "",
  startedAt: 0,
  updatedAt: 0,
});

let current = { ...IDLE };

export function getApplyProgress() {
  return { ...current, percent: computeProgressPercent(current) };
}

export function beginJob(kind = "apply", stage = "home") {
  const now = Date.now();
  current = {
    active: true,
    kind,
    stage,
    detail: "",
    done: 0,
    applied: 0,
    total: 0,
    percent: 0,
    error: "",
    startedAt: now,
    updatedAt: now,
  };
  current.percent = computeProgressPercent(current);
  return getApplyProgress();
}

export function beginApply(stage = "home") {
  return beginJob("apply", stage);
}

export function setApplyProgress(patch = {}) {
  const stageChanged = patch.stage !== undefined && patch.stage !== current.stage;
  const next = {
    ...current,
    ...(stageChanged ? { done: 0, total: 0, detail: "" } : {}),
    ...patch,
    active: patch.active == null ? true : Boolean(patch.active),
    updatedAt: Date.now(),
  };
  next.percent = computeProgressPercent(next);
  current = next;
  return getApplyProgress();
}

export function endApply(patch = {}) {
  const stageChanged = patch.stage !== undefined && patch.stage !== current.stage;
  const next = {
    ...current,
    ...(stageChanged ? { done: 0, total: 0, detail: "" } : {}),
    ...patch,
    active: false,
    updatedAt: Date.now(),
  };
  next.percent = computeProgressPercent(next);
  current = next;
  return getApplyProgress();
}

export function resetApplyProgress() {
  current = { ...IDLE, updatedAt: Date.now() };
  return getApplyProgress();
}
