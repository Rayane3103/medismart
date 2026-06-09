import { ACTIONS } from "./actions.js";

export const STEPS = ["upload", "scan", "selection", "conflicts", "confirm", "progress", "summary"];

export const initialState = {
  step: "upload",
  sessionId: "",
  scanReport: null,
  selected: [],
  conflicts: null,
  resolutions: {},
  jobId: null,
  status: null,
  summary: null,
};

function selectable(categories = []) {
  return categories.filter(c => c.status !== "Non supporte" && c.status !== "Non supportÃ©");
}

export function wizardReducer(state, action) {
  switch (action.type) {
    case ACTIONS.RESET:
      return initialState;
    case ACTIONS.SET_STEP:
      return { ...state, step: action.step };
    case ACTIONS.SCAN_OK: {
      const categories = action.scanReport.categories || [];
      const selected = categories.filter(c => c.status === "Supporte" || c.status === "SupportÃ©").map(c => c.name);
      return { ...state, step: "scan", sessionId: action.sessionId, scanReport: action.scanReport, selected };
    }
    case ACTIONS.TOGGLE: {
      const cat = (state.scanReport?.categories || []).find(c => c.name === action.name);
      if (!cat || cat.status === "Non supporte" || cat.status === "Non supportÃ©") return state;
      const exists = state.selected.includes(action.name);
      return { ...state, selected: exists ? state.selected.filter(x => x !== action.name) : [...state.selected, action.name] };
    }
    case ACTIONS.SELECT_ALL:
      return { ...state, selected: selectable(state.scanReport?.categories).map(c => c.name) };
    case ACTIONS.CLEAR_ALL:
      return { ...state, selected: [] };
    case ACTIONS.CONFLICTS_OK:
      return { ...state, step: (action.conflicts.sample || []).length ? "conflicts" : "confirm", conflicts: action.conflicts };
    case ACTIONS.START_OK:
      return { ...state, step: "progress", jobId: action.jobId };
    case ACTIONS.STATUS_OK:
      return {
        ...state,
        status: {
          ...(state.status || {}),
          ...(action.status || {}),
          per_category: Object.keys(action.status?.per_category || {}).length
            ? action.status.per_category
            : (state.status?.per_category || {}),
        },
      };
    case ACTIONS.SUMMARY_OK:
      return { ...state, step: "summary", summary: action.summary };
    default:
      return state;
  }
}
