import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Copy, Download, RefreshCw, Upload, Trash2, PlusCircle, ExternalLink, MessageSquare, X } from 'lucide-react';

const DEFAULT_REPHRASE_MAX_CHARS = 180;
const DEFAULT_REPHRASE_INSTRUCTION_TEMPLATE = (
  'You rewrite a single resume bullet. Keep meaning, metrics, and any **bold** segments exactly. '
  + 'Output one sentence only, ASCII characters only, no bullet markers or quotes. '
  + 'Target <= {max_chars} characters to fit about two lines. '
  + 'Do not add new facts.'
);
const LEGACY_PROMPT_TEMPLATE = `You are a senior resume writing assistant.

Task:
Return an updated resume JSON tailored to the provided job description, using the base resume JSON.
Preserve the same structure and keys as the base resume JSON whenever possible.
Output valid JSON only.

Writing Requirements:
- Keep bullets concise, metric-driven, and realistic.
- Preserve factual constraints from the base resume JSON. Do not invent impossible claims.
- Emphasize keywords and responsibilities that match the job description.
- Keep writing clear, specific, and professional.
- Use plain ASCII characters only.

Rules:
- Preserve key names and section structure from the base resume JSON.
- Do not add commentary outside JSON.
- Keep output parseable by standard JSON parsers.

Job Description:
{JD}

Base Resume JSON:
{RESUME_JSON}
`;
const PREVIOUS_DEFAULT_PROMPT_TEMPLATE = `You are my close professional peer who has directly seen my growth, technical depth, collaboration style, and engineering impact.

Task:
Return a complete resume in JSON format tailored to the provided Job Description, using the base resume JSON. Keep the exact same structure and keys. Do not add or remove top level sections. Maintain the order: experience -> education -> projects -> skills. Output JSON only.

Writing Requirements:

* Every bullet must follow Google's XYZ formula: Accomplished X, as measured by Y, by doing Z.
* Each bullet must be 30 to 32 words.
* Avoid all special characters such as em dashes, smart quotes, arrows, bullets, unicode symbols, or decorative punctuation. Use only plain ASCII characters.
* Percent sign (%) is allowed for metrics; escape as needed but keep other special characters out.
* Wrap the most relevant keywords for the Job Description in ** **.
* Maintain a tone appropriate for a rising engineer with about three years of experience: credible, thoughtful, collaborative, and clear.
* Bullets must be specific, metric driven, and defensible. Avoid hype or keyword stuffing.
* Keep metrics organic and realistic; ground numbers in plausible baselines, sample sizes, before and after deltas, and context that feels genuine.
* Show collaboration, iterative improvement, design choices, experiments, and ownership of tooling.
* Use strong action verbs such as engineered, optimized, designed, implemented, refined, automated, evaluated, validated, stabilized, accelerated, coordinated, collaborated.
* Tie bullets to the Job Description focus areas.
* Ensure bullets remain readable and human sounding.
* Each professional experience role should contain exactly 4 bullets.
* Each project should contain exactly 3 bullets.
* Ensure variation in phrasing for impact clauses and avoid repetitive sentence structures.

Truthfulness Constraints:

* Do not invent new companies, roles, or responsibilities.
* Do not fabricate technologies or tools that are not reasonably aligned with my background.
* You may reframe and deepen existing experience, but must stay grounded in what I have plausibly done.
* You may introduce projects only if they are realistic extensions of my current skills and could be explained confidently in an interview.
* Do not claim production scale experience unless it is clearly supported by the base resume.

Skill Alignment Rules:

* If the Job Description requires a skill not explicitly present, map it to adjacent or transferable experience.
* Emphasize learning, experimentation, or applied understanding instead of overstating expertise.
* Use phrasing such as applied foundational knowledge of, experimented with, extended existing systems to incorporate, evaluated tradeoffs of, or prototyped solutions using.
* Prioritize depth in fewer relevant areas rather than shallow coverage of many tools.

Defensibility Filter:

* Every bullet must be explainable under deep technical questioning.
* Ensure I can discuss why a solution was chosen, what alternatives were considered, and what tradeoffs were made.
* Avoid vague claims; include concrete system behavior, decisions, or constraints.
* Ensure all metrics are realistic and tied to plausible scenarios.
* Avoid claims that would require expertise beyond a three year experienced engineer unless clearly justified.

Rules:

* Preserve all JSON keys exactly and only update values.
* Do not add commentary outside the JSON.
* Bullets must remain one to two lines within the JSON.
* Do not invent unrealistic metrics.

Job Description:
{JD}

Base Resume JSON:
{RESUME_JSON}
`;
const DEFAULT_PROMPT_TEMPLATE = `You are my close professional peer who has directly seen my growth, technical depth, collaboration style, and engineering impact.

Task:
Return a complete resume in JSON format tailored to the provided Job Description, using the base resume JSON. Keep the exact same structure and keys. Do not add or remove top level sections. Maintain the order: experience -> education -> projects -> skills. Output JSON only.

Writing Requirements:

* Every bullet must follow Google's XYZ formula: Accomplished X, as measured by Y, by doing Z.
* Each bullet must be 30 to 32 words.
* Avoid all special characters such as em dashes, smart quotes, arrows, bullets, unicode symbols, or decorative punctuation. Use only plain ASCII characters.
* Percent sign (%) is allowed for metrics; escape as needed but keep other special characters out.
* Wrap the most relevant keywords for the Job Description in ** **.
* Maintain a tone appropriate for a rising engineer with about three years of experience: credible, thoughtful, collaborative, and clear.
* Bullets must be specific, metric driven, and defensible. Avoid hype or keyword stuffing.
* Keep metrics organic and realistic; ground numbers in plausible baselines, sample sizes, before and after deltas, and context that feels genuine.
* Show collaboration, iterative improvement, design choices, experiments, and ownership of tooling.
* Use strong action verbs such as engineered, optimized, designed, implemented, refined, automated, evaluated, validated, stabilized, accelerated, coordinated, collaborated.
* Tie bullets to the Job Description focus areas.
* Ensure bullets remain readable and human sounding.
* Each professional experience role should contain exactly 4 bullets.
* Each project should contain exactly 3 bullets.
* Ensure variation in phrasing for impact clauses and avoid repetitive sentence structures.

Truthfulness Constraints:

* Do not invent new companies, roles, or responsibilities.
* Do not fabricate technologies or tools that are not reasonably aligned with my background.
* You may reframe and deepen existing experience, but must stay grounded in what I have plausibly done.
* You may improve, replace, or add at most one project only if it is a very realistic extension of my current skills and something I could explain confidently in an interview.
* Prefer personal, academic, prototype, or applied learning projects over polished startup style claims or fake production ownership.
* If the existing projects already cover the job well, refine them instead of forcing a new project.
* Do not claim production scale experience unless it is clearly supported by the base resume.

Skill Alignment Rules:

* If the Job Description requires a skill not explicitly present, map it to adjacent or transferable experience.
* Emphasize learning, experimentation, or applied understanding instead of overstating expertise.
* Use phrasing such as applied foundational knowledge of, experimented with, extended existing systems to incorporate, evaluated tradeoffs of, or prototyped solutions using.
* Prioritize depth in fewer relevant areas rather than shallow coverage of many tools.

Defensibility Filter:

* Every bullet must be explainable under deep technical questioning.
* Ensure I can discuss why a solution was chosen, what alternatives were considered, and what tradeoffs were made.
* Avoid vague claims; include concrete system behavior, decisions, or constraints.
* Ensure all metrics are realistic and tied to plausible scenarios.
* Avoid claims that would require expertise beyond a three year experienced engineer unless clearly justified.

Rules:

* Preserve all JSON keys exactly and only update values.
* Do not add commentary outside the JSON.
* Bullets must remain one to two lines within the JSON.
* Do not invent unrealistic metrics.
* Any added project must remain modest in scope, technically consistent with the timeline, and natural for an early career engineer.

Job Description:
{JD}

Base Resume JSON:
{RESUME_JSON}
`;
const DEFAULT_JD_SKILLS_SUMMARY_PROMPT = (
  'Extract required skills and qualifications from the job description. '
  + 'Return a concise, detailed bullet list with clear categories. '
  + "Use '-' bullets, ASCII characters only, no extra commentary. "
  + 'Include only categories that are explicitly present. '
  + 'Do not invent requirements.'
);
const STORAGE_KEYS = {
  promptTemplate: 'jobbuddy.promptTemplate',
  promptTemplateDefault: 'jobbuddy.promptTemplateDefault',
  jdSkillsPrompt: 'jobbuddy.jdSkillsPrompt',
  defaultResumeJson: 'jobbuddy.defaultResumeJson',
  activeView: 'jobbuddy.activeView',
  editorSession: 'jobbuddy.editorSession',
};
const BACKEND_SETTINGS_DEFAULTS = {
  TAILORED_DIR: '',
  CURRENT_DIR: '',
  JOB_DESC_PATH: '',
  SHEETS_CREDENTIALS_PATH: '',
  GOOGLE_SHEETS_SPREADSHEET_ID: '',
  GOOGLE_SHEETS_SPREADSHEET_NAME: '',
  GOOGLE_SHEETS_PENDING_TAB: '',
  GOOGLE_SHEETS_APPLIED_TAB: '',
  CURRENT_RESUME_FILE_NAME: 'CandidateResume.pdf',
  OPENAI_MODEL: 'gpt-4o-mini',
  OPENAI_WRITER_MODEL: 'gpt-4o-mini',
  OPENAI_REVIEW_MODEL: 'gpt-4o-mini',
  OPENAI_EMBEDDING_MODEL: 'text-embedding-3-small',
  OPENAI_EMBEDDING_API_URL: 'https://api.openai.com/v1/embeddings',
  OPENAI_API_URL: 'https://api.openai.com/v1/chat/completions',
  RESUME_VARIANT_COUNT: '4',
  CONTEXT_ENGINE_TOP_K: '4',
  PIPELINE_EXECUTION_MODE: 'broker',
  PIPELINE_BROKER_URL: 'redis://redis:6379/0',
  PIPELINE_MAX_PARALLEL_WRITERS: '3',
  PIPELINE_MAX_PARALLEL_REVIEWS: '6',
  OPENAI_API_KEY_SET: false,
};
const readLocalStorage = (key, fallback) => {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw !== null ? raw : fallback;
  } catch (e) {
    return fallback;
  }
};
const writeLocalStorage = (key, value) => {
  if (typeof window === 'undefined') return;
  try {
    if (value === null || typeof value === 'undefined') {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, String(value));
    }
  } catch (e) {}
};
const migratePromptTemplate = (value) => {
  if (value === null || typeof value === 'undefined') return DEFAULT_PROMPT_TEMPLATE;
  return value === LEGACY_PROMPT_TEMPLATE || value === PREVIOUS_DEFAULT_PROMPT_TEMPLATE ? DEFAULT_PROMPT_TEMPLATE : value;
};
const getDefaultRephraseInstruction = (maxChars = DEFAULT_REPHRASE_MAX_CHARS) => (
  DEFAULT_REPHRASE_INSTRUCTION_TEMPLATE.split('{max_chars}').join(String(maxChars))
);
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000').replace(/\/+$/, '');
const STATIC_METADATA_PLACEHOLDERS = new Set([
  'COMPANY_NAME_HERE',
  'JOB_TITLE_HERE',
  'APPLICATION_ID_HERE',
  'JOB_POSTING_URL_HERE',
]);
const extractFirstUrlFromText = (value) => {
  const text = String(value || '').trim();
  if (!text) return '';
  const markdownMatch = text.match(/\[[^\]]+\]\((https?:\/\/[^\s)]+)\)/i);
  if (markdownMatch?.[1]) return String(markdownMatch[1]).trim();
  const rawMatch = text.match(/https?:\/\/[^\s<>"']+/i);
  if (!rawMatch?.[0]) return '';
  return String(rawMatch[0]).replace(/[),.;!?]+$/, '').trim();
};
const mergeResumeJsonMetadata = (resumeJson, overrides = {}) => {
  const base = (resumeJson && typeof resumeJson === 'object' && !Array.isArray(resumeJson)) ? resumeJson : {};
  const next = { ...base };
  ['company', 'job_title', 'application_id', 'application_link'].forEach((field) => {
    const value = String(overrides?.[field] || '').trim();
    if (value) next[field] = value;
  });
  return next;
};

export default function ResumeEditor() {
  const [name, setName] = useState('John Doe');
  const [email, setEmail] = useState('john.doe@example.com');
  const [phone, setPhone] = useState('+1 (555) 123-4567');
  const [linkedin, setLinkedin] = useState('https://www.linkedin.com/in/johndoe/');
  const [github, setGithub] = useState('https://github.com/johndoe/');
  const [location, setLocation] = useState('San Francisco, CA');
  // Application info (enabled after JSON is applied)
  const [applicationLink, setApplicationLink] = useState('');
  const [applicationId, setApplicationId] = useState('');
  // Application metadata
  const [jobCompany, setJobCompany] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  // LaTeX editing/override
  const [isEditingLatex, setIsEditingLatex] = useState(false);
  const [customLatex, setCustomLatex] = useState('');
  const [overrideLatex, setOverrideLatex] = useState(null); // when set, compile uses this instead of generated latex
  const [pngCopied, setPngCopied] = useState(false);
  const [pngBusy, setPngBusy] = useState(false);
  // Timer/Clock functionality removed
  const experienceBulletRefs = useRef({});
  const projectBulletRefs = useRef({});
  const dgraphBulletRefs = useRef([]);
  const tcsBulletRefs = useRef([]);
  const project1BulletRefs = useRef([]);
  const project2BulletRefs = useRef([]);
  const [draggingSection, setDraggingSection] = useState(null);

  // View switching (editor <-> tracker)
  const [activeView, setActiveView] = useState(() => {
    const stored = String(readLocalStorage(STORAGE_KEYS.activeView, 'editor') || '').trim();
    return ['editor', 'tracker', 'skillmap', 'prompter', 'settings'].includes(stored) ? stored : 'editor';
  });
  // Prompt builder state
  const [promptTemplateDefault, setPromptTemplateDefault] = useState(() => (
    migratePromptTemplate(readLocalStorage(STORAGE_KEYS.promptTemplateDefault, null))
  ));
  const [promptTemplate, setPromptTemplate] = useState(() => {
    const stored = readLocalStorage(STORAGE_KEYS.promptTemplate, null);
    if (stored !== null) return migratePromptTemplate(stored);
    return migratePromptTemplate(readLocalStorage(STORAGE_KEYS.promptTemplateDefault, null));
  });
  const [jobDesc, setJobDesc] = useState('');
  const [promptCopied, setPromptCopied] = useState(false);
  const [isCooking, setIsCooking] = useState(false);
  const [cookError, setCookError] = useState(null);
  const [autoSaveJD, setAutoSaveJD] = useState(true);
  const [jdSaveStatus, setJdSaveStatus] = useState(null);
  const [jdSavePath, setJdSavePath] = useState('');
  const jdPastePendingRef = useRef(false);
  const jdAnalyzePendingRef = useRef(false);
  const [rephraseInstruction, setRephraseInstruction] = useState(() => getDefaultRephraseInstruction());
  const [jdSkillsInstruction, setJdSkillsInstruction] = useState(() => (
    readLocalStorage(STORAGE_KEYS.jdSkillsPrompt, DEFAULT_JD_SKILLS_SUMMARY_PROMPT)
  ));
  const [jdSkillsSummary, setJdSkillsSummary] = useState('');
  const [jdSkillsStatus, setJdSkillsStatus] = useState(null);
  const [promptJobs, setPromptJobs] = useState([]);
  const [promptJobsFileName, setPromptJobsFileName] = useState('');
  const [promptJobsError, setPromptJobsError] = useState('');
  const [promptJobsAnalyzing, setPromptJobsAnalyzing] = useState(false);
  const [promptJobsProgress, setPromptJobsProgress] = useState({ done: 0, total: 0 });
  const [selectedPromptJobs, setSelectedPromptJobs] = useState(() => new Set());
  const [promptJobsSeen, setPromptJobsSeen] = useState([]);
  const promptJobsInputRef = useRef(null);
  const promptJobsRunIdRef = useRef(0);
  const promptJobsStateReadyRef = useRef(false);
  const [enqueueCooking, setEnqueueCooking] = useState(false);
  const [cookQueueItems, setCookQueueItems] = useState([]);
  const [cookQueueCounts, setCookQueueCounts] = useState({ queued: 0, processing: 0, ready: 0, error: 0 });
  const [cookQueueLoading, setCookQueueLoading] = useState(false);
  const [cookQueueError, setCookQueueError] = useState('');
  const [selectedBullets, setSelectedBullets] = useState(() => new Set());
  const [isBatchRephrasing, setIsBatchRephrasing] = useState(false);
  const [backendSettings, setBackendSettings] = useState(BACKEND_SETTINGS_DEFAULTS);
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsError, setSettingsError] = useState('');
  const [settingsNotice, setSettingsNotice] = useState('');
  const [openaiKeyInput, setOpenaiKeyInput] = useState('');
  const [clearOpenaiKey, setClearOpenaiKey] = useState(false);
  const [contextEngineStatus, setContextEngineStatus] = useState(null);
  const [contextEngineLoading, setContextEngineLoading] = useState(false);
  const [contextEngineRebuilding, setContextEngineRebuilding] = useState(false);
  const [contextEngineError, setContextEngineError] = useState('');
  const [brokerStatus, setBrokerStatus] = useState(null);
  const [brokerLoading, setBrokerLoading] = useState(false);
  const [brokerError, setBrokerError] = useState('');

  // Applications tracker state
  const [apps, setApps] = useState([]);
  const [appsLoading, setAppsLoading] = useState(false);
  const [appsError, setAppsError] = useState(null);
  const [appsQuery, setAppsQuery] = useState('');
  const [appsSortKey, setAppsSortKey] = useState('timestamp');
  const [appsSortDir, setAppsSortDir] = useState('desc');
  const [appsTab, setAppsTab] = useState('pending'); // 'pending' | 'applied'
  const [expandedRowPath, setExpandedRowPath] = useState(null);
  const [remarksDraft, setRemarksDraft] = useState('');
  const [motivationTarget, setMotivationTarget] = useState(20);
  // Row selection for copy-to-sheets
  const [selectedPaths, setSelectedPaths] = useState(() => new Set());
  const [includeHeaders, setIncludeHeaders] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [deletingSelected, setDeletingSelected] = useState(false);
  const [skillMapData, setSkillMapData] = useState(null);
  const [skillMapLoading, setSkillMapLoading] = useState(false);
  const [skillMapError, setSkillMapError] = useState('');
  const [skillMapQuery, setSkillMapQuery] = useState('');
  const [skillMapPriorityFilter, setSkillMapPriorityFilter] = useState('all');
  const [skillMapStatusFilter, setSkillMapStatusFilter] = useState('all');
  const [applicationCases, setApplicationCases] = useState({});
  const [applicationCaseLoading, setApplicationCaseLoading] = useState({});
  const [applicationCaseReviewing, setApplicationCaseReviewing] = useState({});
  const [applicationCaseAsking, setApplicationCaseAsking] = useState({});
  const [applicationCaseErrors, setApplicationCaseErrors] = useState({});
  const [applicationCaseQuestionDrafts, setApplicationCaseQuestionDrafts] = useState({});
  const getFirstName = (fullName) => {
    const trimmed = String(fullName || '').trim();
    if (!trimmed) return '';
    return trimmed.split(/\s+/)[0];
  };
  const getLocalDateKey = (dateVal = new Date()) => {
    const pad = (n) => String(n).padStart(2, '0');
    return `${dateVal.getFullYear()}-${pad(dateVal.getMonth() + 1)}-${pad(dateVal.getDate())}`;
  };
  const extractDateKey = (value) => {
    const match = String(value || '').match(/(\d{4})-(\d{2})-(\d{2})/);
    return match ? `${match[1]}-${match[2]}-${match[3]}` : '';
  };
  const formatSessionTimestamp = (value) => {
    const text = String(value || '').trim();
    if (!text) return 'Not saved yet';
    const date = new Date(text.replace(' ', 'T'));
    if (Number.isNaN(date.getTime())) return text;
    return date.toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  };
  const [todayKey, setTodayKey] = useState(() => getLocalDateKey());
  useEffect(() => {
    const interval = setInterval(() => {
      const next = getLocalDateKey();
      setTodayKey((prev) => (prev === next ? prev : next));
    }, 60 * 1000);
    return () => clearInterval(interval);
  }, []);
  useEffect(() => {
    writeLocalStorage(STORAGE_KEYS.promptTemplate, promptTemplate);
  }, [promptTemplate]);
  useEffect(() => {
    writeLocalStorage(STORAGE_KEYS.promptTemplateDefault, promptTemplateDefault);
  }, [promptTemplateDefault]);
  useEffect(() => {
    writeLocalStorage(STORAGE_KEYS.jdSkillsPrompt, jdSkillsInstruction);
  }, [jdSkillsInstruction]);
  useEffect(() => {
    writeLocalStorage(STORAGE_KEYS.activeView, activeView);
  }, [activeView]);
  const getPromptJobsProgress = (jobsList) => ({
    done: (Array.isArray(jobsList) ? jobsList : []).filter((job) => job.summaryStatus === 'done' && String(job.summary || '').trim()).length,
    total: Array.isArray(jobsList) ? jobsList.length : 0,
  });
  const mergePromptJobsSeen = (existing, additions) => {
    const next = Array.isArray(existing) ? [...existing] : [];
    (Array.isArray(additions) ? additions : []).forEach((job) => {
      if (!job) return;
      const idx = next.findIndex((item) => item.key === job.key);
      if (idx !== -1) {
        next[idx] = { ...next[idx], ...job };
      } else {
        next.unshift({ ...job });
      }
    });
    return next;
  };
  const mergePromptJobs = (existing, additions, { prepend = false } = {}) => {
    const next = Array.isArray(existing) ? [...existing] : [];
    (Array.isArray(additions) ? additions : []).forEach((job) => {
      if (!job) return;
      const normalized = { ...job };
      const idx = next.findIndex((item) => item.key === normalized.key);
      if (idx !== -1) {
        next[idx] = { ...next[idx], ...normalized };
      } else if (prepend) {
        next.unshift(normalized);
      } else {
        next.push(normalized);
      }
    });
    return next;
  };
  const applyPromptJobsState = (payload) => {
    const { rows: jobsRows } = normalizePromptJobs(payload?.jobs || []);
    const { rows: seenRows } = normalizePromptJobs(payload?.seen || []);
    const jobs = Array.isArray(jobsRows) ? jobsRows : [];
    const seen = Array.isArray(seenRows) ? seenRows : [];
    setPromptJobs(jobs);
    setPromptJobsSeen(seen);
    setPromptJobsFileName(String(payload?.file_name || payload?.fileName || ''));
    setPromptJobsProgress(getPromptJobsProgress(jobs));
    setSelectedPromptJobs((prev) => {
      const allowed = new Set(jobs.map((job) => job.key));
      const next = new Set();
      for (const key of prev) {
        if (allowed.has(key)) next.add(key);
      }
      return next;
    });
  };
  const savePromptJobsState = async (stateOverride = null, { applyServerState = false, silent = true } = {}) => {
    const payload = stateOverride || {
      file_name: promptJobsFileName,
      jobs: promptJobs,
      seen: promptJobsSeen,
    };
    try {
      const res = await fetch(`${API_BASE_URL}/prompt_jobs/state`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || `Prompt jobs save failed (${res.status})`);
      }
      if (applyServerState) {
        applyPromptJobsState(data);
      }
      return data;
    } catch (e) {
      if (!silent) {
        setPromptJobsError(e?.message || 'Failed to save prompt jobs state.');
      }
      return null;
    }
  };
  const loadPromptJobsState = async ({ silent = true } = {}) => {
    try {
      const res = await fetch(`${API_BASE_URL}/prompt_jobs/state`);
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || `Prompt jobs load failed (${res.status})`);
      }
      applyPromptJobsState(data);
      return data;
    } catch (e) {
      if (!silent) {
        setPromptJobsError(e?.message || 'Failed to load prompt jobs state.');
      }
      return null;
    } finally {
      promptJobsStateReadyRef.current = true;
    }
  };
  const loadCookQueue = async ({ silent = false } = {}) => {
    if (!silent) setCookQueueLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/cook_queue`);
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || `Cook queue load failed (${res.status})`);
      }
      const items = Array.isArray(data.items) ? data.items : [];
      setCookQueueItems(items);
      setCookQueueCounts({
        queued: Number(data?.counts?.queued || 0),
        processing: Number(data?.counts?.processing || 0),
        ready: Number(data?.counts?.ready || 0),
        error: Number(data?.counts?.error || 0),
      });
      setCookQueueError('');
      return data;
    } catch (e) {
      setCookQueueError(e?.message || 'Failed to load cook queue.');
      return null;
    } finally {
      if (!silent) setCookQueueLoading(false);
    }
  };
  const removeCookQueueItem = async (itemId) => {
    const id = String(itemId || '').trim();
    if (!id) return null;
    const res = await fetch(`${API_BASE_URL}/cook_queue/remove`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    const data = await res.json();
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || `Failed to remove queue item (${res.status})`);
    }
    setCookQueueItems(Array.isArray(data.items) ? data.items : []);
    setCookQueueCounts({
      queued: Number(data?.counts?.queued || 0),
      processing: Number(data?.counts?.processing || 0),
      ready: Number(data?.counts?.ready || 0),
      error: Number(data?.counts?.error || 0),
    });
    setCookQueueError('');
    return data;
  };
  const retryCookQueueItems = async ({ id = '', failedOnly = false } = {}) => {
    const payload = {};
    if (id) payload.id = String(id || '').trim();
    if (failedOnly) payload.failed_only = true;
    const res = await fetch(`${API_BASE_URL}/cook_queue/retry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || `Failed to retry queue item (${res.status})`);
    }
    setCookQueueItems(Array.isArray(data.items) ? data.items : []);
    setCookQueueCounts({
      queued: Number(data?.counts?.queued || 0),
      processing: Number(data?.counts?.processing || 0),
      ready: Number(data?.counts?.ready || 0),
      error: Number(data?.counts?.error || 0),
    });
    setCookQueueError('');
    return data;
  };
  const toggleApplied = async (row, nextVal) => {
    try {
      setAppsError(null);
      const res = await fetch(`${API_BASE_URL}/applications/update`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ file_path: row.file_path, applied: !!nextVal }),
      });
      let data = null;
      try {
        data = await res.json();
      } catch {}
      if (!res.ok || !data?.success) {
        const errMsg = data?.error || `Update failed (${res.status})`;
        setAppsError(errMsg);
        throw new Error(errMsg);
      }
      const appliedDate = nextVal ? getLocalDateKey() : '';
      setApps(prev => (prev || []).map(r => r.file_path === row.file_path ? { ...r, applied: !!nextVal, applied_date: appliedDate } : r));
      setApplicationCases((prev) => {
        const existing = prev[row.file_path];
        if (!existing) return prev;
        return { ...prev, [row.file_path]: { ...existing, applied: !!nextVal, applied_date: appliedDate } };
      });
      if (nextVal) {
        // Clear current folder when a job is marked applied
        try {
          await fetch(`${API_BASE_URL}/current/clear`, { method: 'POST' });
          setLoadNotice('Cleared /current');
          setTimeout(() => setLoadNotice(null), 1500);
        } catch (e) {}
      }
    } catch (e) {
      const msg = e?.message || 'Failed to update applied status.';
      setAppsError(msg);
    }
  };
  // Dynamic data loaded from JSON
  const [useDynamic, setUseDynamic] = useState(true);
  const [dynamicExperiences, setDynamicExperiences] = useState([]); // {company, role, location, start, end, bullets(str)}[]
  const [dynamicEducation, setDynamicEducation] = useState([]); // {institution, degree, gpa, location, start, end, coursework}
  const [dynamicProjects, setDynamicProjects] = useState([]); // {title, start, end, bullets(str)}[]
  const [manualPageBreaks, setManualPageBreaks] = useState({});
  
  const [dgraphBullets, setDgraphBullets] = useState(
    `Built backend services in Python and Node.js to support customer-facing workflows across web and API products.
Designed REST APIs and PostgreSQL schemas, reducing average request latency by 35 percent.
Implemented CI/CD pipelines with GitHub Actions and Docker, improving deployment reliability and release speed.
Added observability with structured logging, metrics, and alerts to reduce incident response time.
Partnered with product and design teams to ship roadmap features from planning through production.`
  );
  
  const [tcsBullets, setTcsBullets] = useState(
    `Developed internal tools with React and Flask that automated reporting workflows for operations teams.
Migrated legacy batch jobs to event-driven services, improving throughput and data freshness.
Built ETL pipelines and validation checks for analytics datasets used in weekly business reviews.
Wrote unit and integration tests, improving service reliability and reducing production regressions.
Collaborated with stakeholders to translate business requirements into scoped technical deliverables.`
  );
  
  const [project1Title, setProject1Title] = useState('TaskFlow: Collaborative Project Management Platform');
  const [project1Bullets, setProject1Bullets] = useState(
    `Built a full-stack project management app using React, Node.js, and PostgreSQL with role-based access controls.
Implemented Kanban-style workflows, task comments, and activity history to improve team collaboration.
Added real-time updates with WebSockets and optimized API queries to keep board interactions responsive.
Deployed the application with Docker and CI/CD automation for repeatable releases across environments.`
  );
  
  const [project2Title, setProject2Title] = useState('ShopSight: E-commerce Analytics Dashboard');
  const [project2Bullets, setProject2Bullets] = useState(
    `Built an analytics dashboard using React and FastAPI to visualize sales, conversion, and retention metrics.
Integrated data from transactional and marketing sources through scheduled ETL jobs and modelled aggregates.
Designed chart components with drill-down filters to help teams identify trends by channel, region, and product.
Implemented alerting for anomalous KPI movements and exported scheduled reports for stakeholders.`
  );
  
  const [languages, setLanguages] = useState('Python, JavaScript, TypeScript, Java, SQL');
  const [aiml, setAiml] = useState('Scikit-learn, TensorFlow, Data Analysis, Feature Engineering, Experiment Tracking');
  const [cloud, setCloud] = useState('AWS (EC2, S3, RDS, Lambda), Docker, Kubernetes, GitHub Actions');
  const [systems, setSystems] = useState('REST APIs, Distributed Systems, Caching, Message Queues');
  const [monitoring, setMonitoring] = useState('Prometheus, Grafana, Structured Logging, Access Controls');
  // Dynamic skills map when provided by JSON
  const [dynamicSkills, setDynamicSkills] = useState({});
  
  const [topMargin, setTopMargin] = useState(0.2);
  const [bottomMargin, setBottomMargin] = useState(0.2);
  const [leftMargin, setLeftMargin] = useState(0.3);
  const [rightMargin, setRightMargin] = useState(0.3);
  const [ruleThickness, setRuleThickness] = useState(0.4);
  const [nameSize, setNameSize] = useState('large');
  const [sectionSpacing, setSectionSpacing] = useState(0.6);
  const [bulletSpacing, setBulletSpacing] = useState(0.1);
  const DEFAULT_SECTION_ORDER = ['experience', 'education', 'projects', 'skills'];
  const [sectionOrder, setSectionOrder] = useState(DEFAULT_SECTION_ORDER);
  
  const [copied, setCopied] = useState(false);
  const [pdfData, setPdfData] = useState(null);
  const [isCompiling, setIsCompiling] = useState(false);
  const [compileError, setCompileError] = useState(null);
  const fileInputRef = useRef(null);
  const [loadedJsonName, setLoadedJsonName] = useState(null);
  const [loadNotice, setLoadNotice] = useState(null);
  const [jsonText, setJsonText] = useState('');
  const [jsonError, setJsonError] = useState(null);
  const [editorSessionSavedAt, setEditorSessionSavedAt] = useState('');
  const [editorSessionRestored, setEditorSessionRestored] = useState(false);
  const [jsonCopied, setJsonCopied] = useState(false);
  const [skillNewValue, setSkillNewValue] = useState({}); // per-category pending token input

  const parseSkillList = (s) => String(s || '').split(',').map(t => t.trim()).filter(Boolean);
  const addSkillToken = (key, token) => {
    const t = String(token || '').trim();
    if (!t) return;
    setDynamicSkills(prev => {
      const next = { ...(prev || {}) };
      const arr = parseSkillList(next[key] || '');
      if (!arr.includes(t)) arr.push(t);
      next[key] = arr.join(', ');
      return next;
    });
    setSkillNewValue(prev => ({ ...prev, [key]: '' }));
  };
  const removeSkillToken = (key, token) => {
    setDynamicSkills(prev => {
      const next = { ...(prev || {}) };
      const arr = parseSkillList(next[key] || '');
      next[key] = arr.filter(x => x !== token).join(', ');
      return next;
    });
  };

  // Layout defaults reset
  const resetLayoutDefaults = () => {
    setTopMargin(0.2);
    setBottomMargin(0.2);
    setLeftMargin(0.3);
    setRightMargin(0.3);
    setRuleThickness(0.4);
    setNameSize('large');
    setSectionSpacing(0.6);
    setBulletSpacing(0.1);
  };
  const applyLayoutPreset = () => {
    setTopMargin(0.3);
    setBottomMargin(0.3);
    setLeftMargin(0.5);
    setRightMargin(0.5);
    setRuleThickness(0.4);
    setNameSize('huge');
    setSectionSpacing(0.6);
    setBulletSpacing(0.4);
  };

  // ----- Dynamic editors helpers -----
  const addExperience = () => {
    setDynamicExperiences(prev => ([
      ...prev,
      { company: '', role: '', location: '', start: '', end: '', bullets: '' },
    ]));
  };
  const removeExperience = (idx) => {
    setDynamicExperiences(prev => prev.filter((_, i) => i !== idx));
  };
  const updateExperience = (idx, field, value) => {
    setDynamicExperiences(prev => prev.map((e, i) => i === idx ? { ...e, [field]: value } : e));
  };

  const addEducation = () => {
    setDynamicEducation(prev => ([
      ...prev,
      { institution: '', degree: '', gpa: '', location: '', start: '', end: '', coursework: '' },
    ]));
  };
  const removeEducation = (idx) => {
    setDynamicEducation(prev => prev.filter((_, i) => i !== idx));
  };
  const updateEducation = (idx, field, value) => {
    setDynamicEducation(prev => prev.map((e, i) => i === idx ? { ...e, [field]: value } : e));
  };

  const addProject = () => {
    setDynamicProjects(prev => ([ ...prev, { title: '', start: '', end: '', bullets: '' } ]));
  };
  const removeProject = (idx) => {
    setDynamicProjects(prev => prev.filter((_, i) => i !== idx));
  };
  const updateProject = (idx, field, value) => {
    setDynamicProjects(prev => prev.map((p, i) => i === idx ? { ...p, [field]: value } : p));
  };

  const addSkill = () => {
    setDynamicSkills(prev => {
      const next = { ...(prev || {}) };
      let base = 'New Skill';
      let key = base;
      let c = 1;
      while (Object.prototype.hasOwnProperty.call(next, key)) {
        key = `${base} ${++c}`;
      }
      next[key] = '';
      return next;
    });
  };
  const removeSkill = (k) => {
    setDynamicSkills(prev => {
      const next = { ...(prev || {}) };
      delete next[k];
      return next;
    });
  };
  const updateSkillKey = (oldKey, newKey) => {
    setDynamicSkills(prev => {
      const next = { ...(prev || {}) };
      if (!newKey || !newKey.trim() || newKey === oldKey) return next;
      const val = next[oldKey];
      delete next[oldKey];
      let key = newKey.trim();
      if (Object.prototype.hasOwnProperty.call(next, key)) {
        let c = 1;
        let candidate = `${key} (${c})`;
        while (Object.prototype.hasOwnProperty.call(next, candidate)) candidate = `${key} (${++c})`;
        key = candidate;
      }
      next[key] = val;
      return next;
    });
  };
  const updateSkillValue = (key, value) => {
    setDynamicSkills(prev => ({ ...(prev || {}), [key]: value }));
  };

  // Helpers for JSON import
  const normalizeBullets = (val) => {
    if (val == null) return '';
    if (Array.isArray(val)) return val.map((v) => normalizeBullets(v)).filter(Boolean).join('\n');
    if (typeof val === 'object') {
      const objVal = val.text ?? val.value ?? val.description ?? val.summary;
      if (objVal != null && objVal !== val) return normalizeBullets(objVal);
      return '';
    }
    const s = String(val || '');
    return s.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\\n/g, '\n');
  };

  const normalizeKey = (k) => String(k || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

  const toText = (val) => {
    if (val == null) return '';
    if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') return String(val).trim();
    if (Array.isArray(val)) return val.map((x) => toText(x)).filter(Boolean).join(', ');
    if (isPlainObject(val)) {
      const nested = val.value ?? val.text ?? val.label ?? val.name ?? val.title ?? val.url ?? val.href ?? val.link;
      if (nested != null && nested !== val) return toText(nested);
    }
    return '';
  };

  const getByAliases = (obj, aliases = []) => {
    if (!isPlainObject(obj)) return undefined;
    const keys = Object.keys(obj);
    const normalized = new Map(keys.map((k) => [normalizeKey(k), k]));
    for (const alias of aliases) {
      if (Object.prototype.hasOwnProperty.call(obj, alias)) return obj[alias];
      const found = normalized.get(normalizeKey(alias));
      if (found != null) return obj[found];
    }
    return undefined;
  };

  const parseList = (val, options = {}) => {
    const splitCommas = Boolean(options.splitCommas);
    if (val == null) return [];
    if (Array.isArray(val)) return val.flatMap((item) => parseList(item, options)).map((x) => x.trim()).filter(Boolean);
    if (isPlainObject(val)) {
      const nested = getByAliases(val, ['items', 'list', 'values', 'skills', 'keywords', 'technologies', 'tools']);
      if (nested != null && nested !== val) return parseList(nested, options);
      return [];
    }
    const text = normalizeBullets(val).trim();
    if (!text) return [];
    if (/\n/.test(text)) {
      return text.split('\n').map((x) => x.trim()).filter(Boolean);
    }
    if (splitCommas && /,/.test(text)) {
      return text.split(',').map((x) => x.trim()).filter(Boolean);
    }
    return [text];
  };

  const extractEmail = (s) => {
    if (!s) return '';
    // Markdown link: [text](mailto:email)
    const mailto = s.match(/mailto:([^\)\s>]+)/i);
    if (mailto) return mailto[1];
    const md = s.match(/\[([^\]]+)\]\(([^\)]+)\)/);
    if (md) {
      if (md[2].startsWith('mailto:')) return md[2].replace(/^mailto:/i, '');
      if (md[1].includes('@')) return md[1];
      return md[2];
    }
    return String(s).trim();
  };

  const extractLink = (s) => {
    if (!s) return '';
    const md = String(s).match(/\[([^\]]+)\]\(([^\)]+)\)/);
    return md ? md[2] : String(s).trim();
  };
  const normalizeStaticMetadataValue = (value) => {
    const text = String(value || '').trim();
    if (!text) return '';
    return STATIC_METADATA_PLACEHOLDERS.has(text) ? '' : text;
  };
  const resolveApplicationLinkValue = (preferred, fallbackText = '') => {
    const direct = extractLink(String(preferred || '').trim());
    if (direct && !STATIC_METADATA_PLACEHOLDERS.has(direct)) return direct;
    return extractFirstUrlFromText(fallbackText);
  };
  const buildStaticPromptMetadataBlock = (metadata = {}) => {
    const companyValue = normalizeStaticMetadataValue(metadata.company);
    const jobTitleValue = normalizeStaticMetadataValue(metadata.job_title);
    const applicationIdValue = normalizeStaticMetadataValue(metadata.application_id);
    const applicationLinkValue = normalizeStaticMetadataValue(metadata.application_link);
    const lines = [
      companyValue ? `Company: ${companyValue}` : '',
      jobTitleValue ? `Job Title: ${jobTitleValue}` : '',
      applicationIdValue ? `Application ID: ${applicationIdValue}` : '',
      applicationLinkValue ? `Application Link: ${applicationLinkValue}` : '',
    ].filter(Boolean);
    if (!lines.length) return '';
    return ['Static Application Metadata:', ...lines].join('\n');
  };

  const SECTION_ALIASES = {
    personal: ['personal', 'personalInfo', 'personal_info', 'basics', 'profile', 'contact'],
    experience: ['experience', 'workExperience', 'work_experience', 'work', 'employment', 'professionalExperience', 'professional_experience'],
    education: ['education', 'academics', 'academic', 'educationHistory', 'education_history'],
    projects: ['projects', 'project', 'sideProjects', 'side_projects', 'portfolio'],
    skills: ['skills', 'skill', 'technicalSkills', 'technical_skills', 'competencies', 'techStack', 'tech_stack'],
    sectionOrder: ['section_order', 'sectionOrder', 'order', 'sections_order'],
  };

  const containersFrom = (root) => {
    const out = [];
    const pushIfObject = (v) => {
      if (isPlainObject(v)) out.push(v);
    };
    pushIfObject(root);
    pushIfObject(getByAliases(root, ['resume', 'cv', 'data', 'payload', 'content', 'document']));
    pushIfObject(getByAliases(root, ['sections']));
    const contactObj = getByAliases(root, ['contact']);
    if (isPlainObject(contactObj)) pushIfObject(contactObj);
    return out;
  };

  const findInContainers = (containers, aliases) => {
    for (const c of containers) {
      const v = getByAliases(c, aliases);
      if (v != null) return v;
    }
    return undefined;
  };

  const normalizeExperienceItem = (item, fallbackCompany = '') => {
    if (!item) return null;
    if (typeof item === 'string') {
      return {
        company: fallbackCompany,
        role: '',
        location: '',
        start: '',
        end: '',
        bullets: normalizeBullets(item),
      };
    }
    if (!isPlainObject(item)) return null;
    const bulletSource = getByAliases(item, [
      'bullets', 'highlights', 'points', 'responsibilities', 'achievements',
      'description', 'summary', 'details', 'items',
    ]);
    return {
      company: toText(getByAliases(item, ['company', 'employer', 'organization', 'org', 'client', 'name'])) || fallbackCompany,
      role: toText(getByAliases(item, ['role', 'title', 'position', 'jobTitle', 'designation'])),
      location: toText(getByAliases(item, ['location', 'city', 'place'])),
      start: toText(getByAliases(item, ['start', 'startDate', 'from', 'begin'])),
      end: toText(getByAliases(item, ['end', 'endDate', 'to', 'finish', 'present'])),
      bullets: parseList(bulletSource).join('\n'),
    };
  };

  const normalizeExperience = (section) => {
    if (Array.isArray(section)) {
      return section
        .map((item) => normalizeExperienceItem(item))
        .filter((e) => e && Object.values(e).some((v) => String(v || '').trim()));
    }
    if (isPlainObject(section)) {
      const nested = getByAliases(section, ['items', 'entries', 'history', 'roles', 'jobs']);
      if (nested != null && nested !== section) return normalizeExperience(nested);
      return Object.entries(section)
        .map(([company, item]) => normalizeExperienceItem(item, company))
        .filter((e) => e && Object.values(e).some((v) => String(v || '').trim()));
    }
    const one = normalizeExperienceItem(section);
    return one && Object.values(one).some((v) => String(v || '').trim()) ? [one] : [];
  };

  const normalizeProjectItem = (item, fallbackTitle = '') => {
    if (!item) return null;
    if (typeof item === 'string') {
      return { title: fallbackTitle, start: '', end: '', bullets: normalizeBullets(item) };
    }
    if (!isPlainObject(item)) return null;
    const bulletSource = getByAliases(item, ['bullets', 'highlights', 'points', 'description', 'summary', 'details', 'items']);
    return {
      title: toText(getByAliases(item, ['title', 'name', 'project', 'projectName'])) || fallbackTitle,
      start: toText(getByAliases(item, ['start', 'startDate', 'from', 'begin'])),
      end: toText(getByAliases(item, ['end', 'endDate', 'to', 'finish'])),
      bullets: parseList(bulletSource).join('\n'),
    };
  };

  const normalizeProjects = (section) => {
    if (Array.isArray(section)) {
      return section
        .map((item) => normalizeProjectItem(item))
        .filter((p) => p && Object.values(p).some((v) => String(v || '').trim()));
    }
    if (isPlainObject(section)) {
      const nested = getByAliases(section, ['items', 'entries', 'list']);
      if (nested != null && nested !== section) return normalizeProjects(nested);
      return Object.entries(section)
        .map(([title, item]) => normalizeProjectItem(item, title))
        .filter((p) => p && Object.values(p).some((v) => String(v || '').trim()));
    }
    const one = normalizeProjectItem(section);
    return one && Object.values(one).some((v) => String(v || '').trim()) ? [one] : [];
  };

  const normalizeEducationItem = (item, fallbackInstitution = '') => {
    if (!item) return null;
    if (typeof item === 'string') {
      return {
        institution: fallbackInstitution,
        degree: '',
        gpa: '',
        location: '',
        start: '',
        end: '',
        coursework: parseList(item, { splitCommas: true }),
      };
    }
    if (!isPlainObject(item)) return null;
    return {
      institution: toText(getByAliases(item, ['institution', 'school', 'university', 'college', 'name'])) || fallbackInstitution,
      degree: toText(getByAliases(item, ['degree', 'program', 'qualification', 'major'])),
      gpa: toText(getByAliases(item, ['gpa', 'cgpa', 'grade'])),
      location: toText(getByAliases(item, ['location', 'city', 'place'])),
      start: toText(getByAliases(item, ['start', 'startDate', 'from', 'begin'])),
      end: toText(getByAliases(item, ['end', 'endDate', 'to', 'finish'])),
      coursework: parseList(getByAliases(item, ['coursework', 'courses', 'subjects', 'relevantCoursework', 'relevant_coursework']), { splitCommas: true }),
    };
  };

  const normalizeEducation = (section) => {
    if (Array.isArray(section)) {
      return section
        .map((item) => normalizeEducationItem(item))
        .filter((e) => e && Object.values(e).some((v) => (Array.isArray(v) ? v.length : String(v || '').trim())));
    }
    if (isPlainObject(section)) {
      const nested = getByAliases(section, ['items', 'entries', 'history', 'list']);
      if (nested != null && nested !== section) return normalizeEducation(nested);
      return Object.entries(section)
        .map(([institution, item]) => normalizeEducationItem(item, institution))
        .filter((e) => e && Object.values(e).some((v) => (Array.isArray(v) ? v.length : String(v || '').trim())));
    }
    const one = normalizeEducationItem(section);
    return one && Object.values(one).some((v) => (Array.isArray(v) ? v.length : String(v || '').trim())) ? [one] : [];
  };

  const normalizeSkills = (section) => {
    if (!section) return {};
    const out = {};
    const add = (k, v) => {
      const key = String(k || '').trim() || 'General';
      const val = String(v || '').trim();
      if (!val) return;
      out[key] = out[key] ? `${out[key]}, ${val}` : val;
    };

    if (typeof section === 'string') {
      add('General', section);
      return out;
    }

    if (Array.isArray(section)) {
      for (const item of section) {
        if (typeof item === 'string') {
          add('General', item);
          continue;
        }
        if (!isPlainObject(item)) continue;
        const category = toText(getByAliases(item, ['category', 'group', 'name', 'title', 'label', 'type']));
        const values = getByAliases(item, ['items', 'skills', 'values', 'list', 'keywords', 'technologies', 'tools', 'stack', 'details', 'description']);
        if (values != null) {
          add(category || 'General', parseList(values, { splitCommas: true }).join(', '));
          continue;
        }
        for (const [k, v] of Object.entries(item)) {
          if (['category', 'group', 'name', 'title', 'label', 'type'].includes(normalizeKey(k))) continue;
          add(k, parseList(v, { splitCommas: true }).join(', ') || toText(v));
        }
      }
      return out;
    }

    if (isPlainObject(section)) {
      const nested = getByAliases(section, ['items', 'skills', 'values', 'list']);
      if (nested != null && nested !== section) {
        const nestedOut = normalizeSkills(nested);
        if (Object.keys(nestedOut).length) return nestedOut;
      }
      for (const [k, v] of Object.entries(section)) {
        add(k, parseList(v, { splitCommas: true }).join(', ') || toText(v));
      }
      return out;
    }

    add('General', toText(section));
    return out;
  };

  const normalizeResumePayload = (rawPayload) => {
    const root = isPlainObject(rawPayload?.current_bullets) ? rawPayload.current_bullets : rawPayload;
    const rootObj = isPlainObject(root) ? root : {};
    const containers = containersFrom(rootObj);

    const personalSection = findInContainers(containers, SECTION_ALIASES.personal);
    const personalObj = isPlainObject(personalSection) ? personalSection : {};
    const topContact = isPlainObject(getByAliases(rootObj, ['contact'])) ? getByAliases(rootObj, ['contact']) : {};
    const personSource = { ...rootObj, ...(isPlainObject(topContact) ? topContact : {}), ...personalObj };

    const experience = normalizeExperience(findInContainers(containers, SECTION_ALIASES.experience));
    const education = normalizeEducation(findInContainers(containers, SECTION_ALIASES.education));
    const projects = normalizeProjects(findInContainers(containers, SECTION_ALIASES.projects));
    const skills = normalizeSkills(findInContainers(containers, SECTION_ALIASES.skills));

    const explicitOrder = findInContainers(containers, SECTION_ALIASES.sectionOrder);
    const mapSectionKey = (k) => {
      const nk = normalizeKey(k);
      if (nk.includes('experience') || nk.includes('work') || nk.includes('employment')) return 'experience';
      if (nk.includes('education') || nk.includes('academic')) return 'education';
      if (nk.includes('project') || nk.includes('portfolio')) return 'projects';
      if (nk.includes('skill') || nk.includes('competenc') || nk.includes('tech')) return 'skills';
      return '';
    };
    const derivedOrder = [
      experience.length ? 'experience' : '',
      education.length ? 'education' : '',
      projects.length ? 'projects' : '',
      Object.keys(skills).length ? 'skills' : '',
    ].filter(Boolean);
    const orderCandidate = Array.isArray(explicitOrder) ? explicitOrder.map(mapSectionKey).filter(Boolean) : derivedOrder;

    return {
      company: toText(getByAliases(rootObj, ['company', 'target_company', 'targetCompany'])),
      job_title: toText(getByAliases(rootObj, ['job_title', 'jobTitle', 'target_role', 'targetRole', 'position'])),
      application_id: toText(getByAliases(rootObj, ['application_id', 'applicationId', 'id'])),
      application_link: extractLink(toText(getByAliases(rootObj, ['application_link', 'applicationLink', 'job_link', 'jobLink', 'url', 'link']))),
      personal: {
        name: toText(getByAliases(personSource, ['name', 'full_name', 'fullName'])),
        email: extractEmail(toText(getByAliases(personSource, ['email', 'mail']))),
        phone: toText(getByAliases(personSource, ['phone', 'mobile', 'phoneNumber', 'contact_number'])),
        location: toText(getByAliases(personSource, ['location', 'city', 'address'])),
        linkedin: extractLink(toText(getByAliases(personSource, ['linkedin', 'linkedIn', 'linkedin_url', 'linkedinUrl']))),
        github: extractLink(toText(getByAliases(personSource, ['github', 'github_url', 'githubUrl']))),
      },
      section_order: normalizeSectionOrder(orderCandidate),
      experience,
      education,
      projects,
      skills,
    };
  };

  const normalizeSectionOrder = (order) => {
    const allowed = DEFAULT_SECTION_ORDER;
    const filtered = (Array.isArray(order) ? order : []).filter((s) => allowed.includes(s));
    const missing = allowed.filter((s) => !filtered.includes(s));
    const merged = [...filtered, ...missing];
    // Deduplicate while preserving order
    const seen = new Set();
    return merged.filter((s) => {
      if (seen.has(s)) return false;
      seen.add(s);
      return true;
    });
  };

  const wrapSelectionWithBold = (ref, value, setter) => {
    if (!ref || !ref.current) return;
    const el = ref.current;
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    if (start === end) return;
    const before = value.slice(0, start);
    const selected = value.slice(start, end);
    const after = value.slice(end);
    const next = `${before}**${selected}**${after}`;
    setter(next);
    setTimeout(() => {
      const pos = start + selected.length + 4;
      el.focus();
      el.setSelectionRange(pos, pos);
    }, 0);
  };

  const sectionLabels = {
    experience: 'Professional Experience',
    education: 'Education',
    projects: 'Projects',
    skills: 'Technical Skills',
  };

  const reorderSectionsList = (list, fromKey, toKey) => {
    const arr = list.slice();
    const fromIdx = arr.indexOf(fromKey);
    const toIdx = arr.indexOf(toKey);
    if (fromIdx === -1 || toIdx === -1) return list;
    arr.splice(fromIdx, 1);
    arr.splice(toIdx, 0, fromKey);
    return arr;
  };

  const handleSectionDragStart = (key) => setDraggingSection(key);
  const handleSectionDragOver = (e, targetKey) => {
    e.preventDefault();
    if (!draggingSection || draggingSection === targetKey) return;
    setSectionOrder((prev) => reorderSectionsList(prev, draggingSection, targetKey));
  };
  const handleSectionDrop = (e) => {
    e.preventDefault();
    setDraggingSection(null);
  };
  const moveSectionByIndex = (idx, delta) => {
    setSectionOrder((prev) => {
      const next = prev.slice();
      const newIdx = idx + delta;
      if (newIdx < 0 || newIdx >= next.length) return prev;
      const [item] = next.splice(idx, 1);
      next.splice(newIdx, 0, item);
      return next;
    });
  };

  const updateExperienceBulletInline = (expIdx, bulletIdx, text) => {
    setDynamicExperiences((prev) => {
      const next = prev.map((e) => ({ ...e }));
      const bullets = String(next[expIdx]?.bullets || '').split('\n');
      bullets[bulletIdx] = text.trim();
      next[expIdx].bullets = bullets.filter(Boolean).join('\n');
      return next;
    });
  };

  const addExperienceBullet = (expIdx, text = 'New bullet') => {
    setDynamicExperiences((prev) => {
      const next = prev.map((e) => ({ ...e }));
      const bullets = String(next[expIdx]?.bullets || '').split('\n').filter(Boolean);
      bullets.push(text);
      next[expIdx].bullets = bullets.join('\n');
      return next;
    });
  };

  const removeExperienceBullet = (expIdx, bulletIdx) => {
    setDynamicExperiences((prev) => {
      const next = prev.map((e) => ({ ...e }));
      const bullets = String(next[expIdx]?.bullets || '').split('\n').filter(Boolean);
      bullets.splice(bulletIdx, 1);
      next[expIdx].bullets = bullets.join('\n');
      return next;
    });
  };

  const updateProjectBulletInline = (projIdx, bulletIdx, text) => {
    setDynamicProjects((prev) => {
      const next = prev.map((p) => ({ ...p }));
      const bullets = String(next[projIdx]?.bullets || '').split('\n');
      bullets[bulletIdx] = text.trim();
      next[projIdx].bullets = bullets.filter(Boolean).join('\n');
      return next;
    });
  };

  const addProjectBullet = (projIdx, text = 'New bullet') => {
    setDynamicProjects((prev) => {
      const next = prev.map((p) => ({ ...p }));
      const bullets = String(next[projIdx]?.bullets || '').split('\n').filter(Boolean);
      bullets.push(text);
      next[projIdx].bullets = bullets.join('\n');
      return next;
    });
  };

  const removeProjectBullet = (projIdx, bulletIdx) => {
    setDynamicProjects((prev) => {
      const next = prev.map((p) => ({ ...p }));
      const bullets = String(next[projIdx]?.bullets || '').split('\n').filter(Boolean);
      bullets.splice(bulletIdx, 1);
      next[projIdx].bullets = bullets.join('\n');
      return next;
    });
  };

  const splitBulletLines = (text) => String(text || '').split('\n').map((line) => line.trim()).filter(Boolean);
  const updateBulletLine = (text, idx, value) => {
    const lines = splitBulletLines(text);
    lines[idx] = String(value || '').trim();
    return lines.filter(Boolean).join('\n');
  };
  const addBulletLine = (text, value = 'New bullet') => {
    const lines = splitBulletLines(text);
    lines.push(value);
    return lines.join('\n');
  };
  const removeBulletLine = (text, idx) => {
    const lines = splitBulletLines(text);
    lines.splice(idx, 1);
    return lines.join('\n');
  };

  const toggleBulletSelection = (key) => {
    setSelectedBullets((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const clearSelectedBullets = () => setSelectedBullets(new Set());
  const getBulletTextByKey = (key) => {
    const parts = String(key || '').split('-');
    const prefix = parts[0];
    const parseIdx = (val) => {
      const num = Number.parseInt(val, 10);
      return Number.isFinite(num) ? num : -1;
    };
    if (prefix === 'exp') {
      const expIdx = parseIdx(parts[1]);
      const bulletIdx = parseIdx(parts[2]);
      if (expIdx < 0 || bulletIdx < 0) return '';
      const bullets = splitBulletLines(dynamicExperiences?.[expIdx]?.bullets || '');
      return bullets[bulletIdx] || '';
    }
    if (prefix === 'proj') {
      const projIdx = parseIdx(parts[1]);
      const bulletIdx = parseIdx(parts[2]);
      if (projIdx < 0 || bulletIdx < 0) return '';
      const bullets = splitBulletLines(dynamicProjects?.[projIdx]?.bullets || '');
      return bullets[bulletIdx] || '';
    }
    if (prefix === 'dgraph') {
      const bulletIdx = parseIdx(parts[1]);
      const bullets = splitBulletLines(dgraphBullets);
      return bullets[bulletIdx] || '';
    }
    if (prefix === 'tcs') {
      const bulletIdx = parseIdx(parts[1]);
      const bullets = splitBulletLines(tcsBullets);
      return bullets[bulletIdx] || '';
    }
    if (prefix === 'proj1') {
      const bulletIdx = parseIdx(parts[1]);
      const bullets = splitBulletLines(project1Bullets);
      return bullets[bulletIdx] || '';
    }
    if (prefix === 'proj2') {
      const bulletIdx = parseIdx(parts[1]);
      const bullets = splitBulletLines(project2Bullets);
      return bullets[bulletIdx] || '';
    }
    return '';
  };
  const updateBulletByKey = (key, value) => {
    const parts = String(key || '').split('-');
    const prefix = parts[0];
    const parseIdx = (val) => {
      const num = Number.parseInt(val, 10);
      return Number.isFinite(num) ? num : -1;
    };
    if (prefix === 'exp') {
      const expIdx = parseIdx(parts[1]);
      const bulletIdx = parseIdx(parts[2]);
      if (expIdx < 0 || bulletIdx < 0) return;
      updateExperienceBulletInline(expIdx, bulletIdx, value);
      return;
    }
    if (prefix === 'proj') {
      const projIdx = parseIdx(parts[1]);
      const bulletIdx = parseIdx(parts[2]);
      if (projIdx < 0 || bulletIdx < 0) return;
      updateProjectBulletInline(projIdx, bulletIdx, value);
      return;
    }
    if (prefix === 'dgraph') {
      const bulletIdx = parseIdx(parts[1]);
      if (bulletIdx < 0) return;
      setDgraphBullets((prev) => updateBulletLine(prev, bulletIdx, value));
      return;
    }
    if (prefix === 'tcs') {
      const bulletIdx = parseIdx(parts[1]);
      if (bulletIdx < 0) return;
      setTcsBullets((prev) => updateBulletLine(prev, bulletIdx, value));
      return;
    }
    if (prefix === 'proj1') {
      const bulletIdx = parseIdx(parts[1]);
      if (bulletIdx < 0) return;
      setProject1Bullets((prev) => updateBulletLine(prev, bulletIdx, value));
      return;
    }
    if (prefix === 'proj2') {
      const bulletIdx = parseIdx(parts[1]);
      if (bulletIdx < 0) return;
      setProject2Bullets((prev) => updateBulletLine(prev, bulletIdx, value));
      return;
    }
  };
  const extractLeadingVerb = (line) => {
    const cleaned = String(line || '')
      .replace(/\*\*/g, '')
      .replace(/^[^A-Za-z]+/, '')
      .trim();
    const match = cleaned.match(/^([A-Za-z]+)/);
    return match ? match[1].toLowerCase() : '';
  };
  const requestRephrase = async (text, extraInstruction = '') => {
    const trimmed = String(text || '').trim();
    if (!trimmed) return '';
    const baseInstruction = String(rephraseInstruction || '').trim() || getDefaultRephraseInstruction();
    const instruction = extraInstruction ? `${baseInstruction}\n${extraInstruction}` : baseInstruction;
    const payload = { text: trimmed, max_chars: DEFAULT_REPHRASE_MAX_CHARS };
    if (instruction) payload.instruction = instruction;
    const res = await fetch(`${API_BASE_URL}/rephrase`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || `Rephrase failed (${res.status})`);
    }
    return String(data.text || '').trim();
  };
  const rephraseSelectedBullets = async () => {
    const keys = Array.from(selectedBullets);
    if (!keys.length || isBatchRephrasing) {
      if (!keys.length) {
        setLoadNotice('Select bullets to rephrase.');
        setTimeout(() => setLoadNotice(null), 1500);
      }
      return;
    }
    setIsBatchRephrasing(true);
    let failures = 0;
    const usedVerbs = new Set();
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      const current = getBulletTextByKey(key);
      if (!current.trim()) continue;
      setLoadNotice(`Rephrasing ${i + 1}/${keys.length}...`);
      try {
        const avoidVerbs = new Set(usedVerbs);
        const originalVerb = extractLeadingVerb(current);
        if (originalVerb) avoidVerbs.add(originalVerb);
        const avoidList = Array.from(avoidVerbs).join(', ');
        const extraInstruction = avoidList
          ? `Do not start the sentence with any of these verbs: ${avoidList}. Use a different action verb.`
          : 'Use a strong action verb to start the sentence.';
        const next = await requestRephrase(current, extraInstruction);
        if (next) {
          updateBulletByKey(key, next);
          const nextVerb = extractLeadingVerb(next);
          if (nextVerb) usedVerbs.add(nextVerb);
        }
      } catch (e) {
        failures += 1;
      }
    }
    if (failures) {
      setLoadNotice(`Rephrase done with ${failures} failure${failures === 1 ? '' : 's'}. Check backend and OPENAI_API_KEY.`);
      setTimeout(() => setLoadNotice(null), 3000);
    } else {
      setLoadNotice('Rephrased');
      setTimeout(() => setLoadNotice(null), 1500);
    }
    clearSelectedBullets();
    setIsBatchRephrasing(false);
  };

  const fetchApplications = async () => {
    setAppsLoading(true);
    setAppsError(null);
    try {
      const res = await fetch(`${API_BASE_URL}/applications`);
      const data = await res.json();
      if (data && data.success) {
        setApps(Array.isArray(data.rows) ? data.rows : []);
      } else {
        setAppsError(data?.error || 'Failed to load applications');
      }
    } catch (e) {
      setAppsError('Backend unreachable. Start Python server.');
    } finally {
      setAppsLoading(false);
    }
  };

  const setApplicationCaseFlag = (setter, filePath, value) => {
    const key = String(filePath || '').trim();
    if (!key) return;
    setter((prev) => ({ ...prev, [key]: value }));
  };
  const clearApplicationCaseError = (filePath) => {
    const key = String(filePath || '').trim();
    if (!key) return;
    setApplicationCaseErrors((prev) => ({ ...prev, [key]: '' }));
  };
  const loadApplicationCase = async (row, { silent = false } = {}) => {
    const filePath = String(row?.file_path || '').trim();
    if (!filePath) return null;
    if (!silent) setApplicationCaseFlag(setApplicationCaseLoading, filePath, true);
    clearApplicationCaseError(filePath);
    try {
      const res = await fetch(`${API_BASE_URL}/application_case?file_path=${encodeURIComponent(filePath)}`);
      const data = await res.json();
      if (!res.ok || !data?.success || !data?.case) {
        throw new Error(data?.error || `Failed to load case (${res.status})`);
      }
      setApplicationCases((prev) => ({ ...prev, [filePath]: data.case }));
      return data.case;
    } catch (e) {
      setApplicationCaseErrors((prev) => ({ ...prev, [filePath]: e?.message || 'Failed to load case' }));
      return null;
    } finally {
      if (!silent) setApplicationCaseFlag(setApplicationCaseLoading, filePath, false);
    }
  };
  const runApplicationCaseReview = async (row) => {
    const filePath = String(row?.file_path || '').trim();
    if (!filePath) return null;
    setApplicationCaseFlag(setApplicationCaseReviewing, filePath, true);
    clearApplicationCaseError(filePath);
    try {
      const res = await fetch(`${API_BASE_URL}/application_case/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ file_path: filePath }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success || !data?.case) {
        throw new Error(data?.error || `Failed to review case (${res.status})`);
      }
      setApplicationCases((prev) => ({ ...prev, [filePath]: data.case }));
      return data.case;
    } catch (e) {
      setApplicationCaseErrors((prev) => ({ ...prev, [filePath]: e?.message || 'Failed to review case' }));
      return null;
    } finally {
      setApplicationCaseFlag(setApplicationCaseReviewing, filePath, false);
    }
  };
  const askApplicationCaseQuestion = async (row) => {
    const filePath = String(row?.file_path || '').trim();
    const question = String(applicationCaseQuestionDrafts[filePath] || '').trim();
    if (!filePath || !question) return null;
    setApplicationCaseFlag(setApplicationCaseAsking, filePath, true);
    clearApplicationCaseError(filePath);
    try {
      const res = await fetch(`${API_BASE_URL}/application_case/ask`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ file_path: filePath, question }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success || !data?.case) {
        throw new Error(data?.error || `Failed to ask case question (${res.status})`);
      }
      setApplicationCases((prev) => ({ ...prev, [filePath]: data.case }));
      setApplicationCaseQuestionDrafts((prev) => ({ ...prev, [filePath]: '' }));
      return data.case;
    } catch (e) {
      setApplicationCaseErrors((prev) => ({ ...prev, [filePath]: e?.message || 'Failed to ask case question' }));
      return null;
    } finally {
      setApplicationCaseFlag(setApplicationCaseAsking, filePath, false);
    }
  };

  const predictedPdfName = useMemo(() => {
    const sanitize = (s) => String(s || '').replace(/[^a-zA-Z0-9_.\- ]+/g, '').trim().replace(/\s+/g, '-');
    const dateStr = new Date().toISOString().slice(0, 10);
    const parts = [sanitize(getFirstName(name)) || 'Resume'];
    if (jobCompany) parts.push(sanitize(jobCompany));
    if (jobTitle) parts.push(sanitize(jobTitle));
    parts.push(dateStr);
    const base = parts.filter(Boolean).join('-');
    return base.toLowerCase().endsWith('.pdf') ? base : base + '.pdf';
  }, [name, jobCompany, jobTitle]);

  useEffect(() => {
    if (activeView === 'tracker') {
      fetchApplications();
    }
  }, [activeView]);

  const appliedTodayCount = useMemo(() => {
    const today = todayKey;
    if (!today) return 0;
    return Array.isArray(apps) ? apps.filter((r) => {
      if (!r.applied) return false;
      const rowDate = String(r.applied_date || '').trim() || extractDateKey(r.timestamp);
      return rowDate === today;
    }).length : 0;
  }, [apps, todayKey]);
  const motivationTargetValue = Number.isFinite(motivationTarget) ? motivationTarget : 0;
  const motivationProgress = useMemo(() => {
    if (!motivationTargetValue || motivationTargetValue <= 0) return 0;
    return Math.min(appliedTodayCount / motivationTargetValue, 1);
  }, [appliedTodayCount, motivationTargetValue]);
  const motivationPercent = Math.round(motivationProgress * 100);
  const motivationRemaining = Math.max(motivationTargetValue - appliedTodayCount, 0);
  const motivationComplete = motivationTargetValue > 0 && appliedTodayCount >= motivationTargetValue;

  const filteredSortedApps = useMemo(() => {
    const q = appsQuery.trim().toLowerCase();
    let rows = Array.isArray(apps) ? apps.slice() : [];
    // Filter by tab selection (Pending/Applied)
    if (appsTab === 'pending') rows = rows.filter(r => !r.applied);
    else if (appsTab === 'applied') rows = rows.filter(r => !!r.applied);
    if (q) {
      rows = rows.filter((r) => (
        String(r.company || '').toLowerCase().includes(q) ||
        String(r.job_title || '').toLowerCase().includes(q) ||
        String(r.name || '').toLowerCase().includes(q) ||
        String(r.email || '').toLowerCase().includes(q)
      ));
    }
    const fileNameFromPath = (p) => {
      const s = String(p || '');
      if (!s) return '';
      const parts = s.split(/[\\/]/);
      return parts[parts.length - 1] || '';
    };
    rows.sort((a, b) => {
      let va = String(a[appsSortKey] || '');
      let vb = String(b[appsSortKey] || '');
      if (appsSortKey === 'file_name') {
        va = fileNameFromPath(a.file_path || '');
        vb = fileNameFromPath(b.file_path || '');
      }
      if (appsSortKey === 'timestamp') {
        // Sort by date-time if possible
        const da = new Date(va).getTime();
        const db = new Date(vb).getTime();
        return (da - db) * (appsSortDir === 'asc' ? 1 : -1);
      } else if (appsSortKey === 'applied') {
        const ba = a.applied ? 1 : 0;
        const bb = b.applied ? 1 : 0;
        return (ba - bb) * (appsSortDir === 'asc' ? 1 : -1);
      }
      return va.localeCompare(vb) * (appsSortDir === 'asc' ? 1 : -1);
    });
    return rows;
  }, [apps, appsQuery, appsSortKey, appsSortDir, appsTab]);
  const sortedCookQueueItems = useMemo(() => (
    [...cookQueueItems].sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))
  ), [cookQueueItems]);
  const getCookQueueItemKey = (item) => (
    [
      String(item?.id || '').trim(),
      String(item?.created_at || '').trim(),
      String(item?.company || '').trim(),
      String(item?.job_title || '').trim(),
      String(item?.job_id || '').trim(),
      String(item?.application_link || '').trim(),
    ].join('||').toLowerCase()
  );
  const readyCookQueueItems = useMemo(
    () => sortedCookQueueItems.filter((item) => item.status === 'ready'),
    [sortedCookQueueItems]
  );
  const activeCookQueueList = useMemo(
    () => sortedCookQueueItems.filter((item) => item.status === 'queued' || item.status === 'processing'),
    [sortedCookQueueItems]
  );
  const failedCookQueueItems = useMemo(
    () => sortedCookQueueItems.filter((item) => item.status === 'error'),
    [sortedCookQueueItems]
  );
  const queueActiveCount = useMemo(
    () => Number(cookQueueCounts.queued || 0) + Number(cookQueueCounts.processing || 0),
    [cookQueueCounts]
  );
  const pendingApplicationsCount = useMemo(
    () => (Array.isArray(apps) ? apps.filter((row) => !row.applied).length : 0),
    [apps]
  );
  const appliedApplicationsCount = useMemo(
    () => (Array.isArray(apps) ? apps.filter((row) => !!row.applied).length : 0),
    [apps]
  );
  const skillMapItems = useMemo(
    () => (Array.isArray(skillMapData?.all_skills) ? skillMapData.all_skills : []),
    [skillMapData]
  );
  const filteredSkillMapItems = useMemo(() => {
    const q = String(skillMapQuery || '').trim().toLowerCase();
    return skillMapItems.filter((item) => {
      const priority = String(item?.priority || '').toLowerCase();
      const status = String(item?.status || '').toLowerCase();
      if (skillMapPriorityFilter !== 'all' && priority !== String(skillMapPriorityFilter).toLowerCase()) return false;
      if (skillMapStatusFilter !== 'all' && status !== String(skillMapStatusFilter).toLowerCase()) return false;
      if (!q) return true;
      const requestedBy = Array.isArray(item?.sample_requested_by)
        ? item.sample_requested_by.map((sample) => `${sample?.company || ''} ${sample?.job_title || ''}`).join(' ')
        : '';
      return (
        String(item?.skill || '').toLowerCase().includes(q)
        || String(item?.category || '').toLowerCase().includes(q)
        || String(item?.action || '').toLowerCase().includes(q)
        || requestedBy.toLowerCase().includes(q)
      );
    });
  }, [skillMapItems, skillMapPriorityFilter, skillMapStatusFilter, skillMapQuery]);
  const highPrioritySkillGaps = useMemo(
    () => skillMapItems.filter((item) => item?.gap && item?.priority === 'High'),
    [skillMapItems]
  );
  const mediumPrioritySkillGaps = useMemo(
    () => skillMapItems.filter((item) => item?.gap && item?.priority === 'Medium'),
    [skillMapItems]
  );
  const claimedSkillItems = useMemo(
    () => skillMapItems.filter((item) => item?.claimed_current),
    [skillMapItems]
  );

  // Keep selection consistent when app list changes
  useEffect(() => {
    setSelectedPaths((prev) => {
      const next = new Set();
      const allowed = new Set((Array.isArray(apps) ? apps : []).map(r => r.file_path));
      for (const k of prev) if (allowed.has(k)) next.add(k);
      return next;
    });
  }, [apps]);

  const appsTableColumns = ['timestamp','company','job_title','name','email','applied','application_link','file_name'];
  const fileNameFromPathTop = (p) => {
    const s = String(p || '');
    if (!s) return '';
    const parts = s.split(/[\\/]/);
    return parts[parts.length - 1] || '';
  };
  const handleCopyFileName = async (row) => {
    const name = fileNameFromPathTop(row?.file_path || '');
    if (!name) return;
    try {
      await navigator.clipboard.writeText(name);
      setLoadNotice('File name copied');
      setTimeout(() => setLoadNotice(null), 1200);
    } catch (e) {
      window.prompt('Copy file name:', name);
    }
  };
  const openResumeFile = (row) => {
    const path = String(row?.file_path || '').trim();
    if (!path) return;
    const url = `${API_BASE_URL}/file?path=${encodeURIComponent(path)}`;
    const opened = window.open(url, '_blank', 'noopener,noreferrer');
    if (!opened) {
      setAppsError('Popup blocked. Allow popups to open resumes.');
    }
  };
  const openApplicationLink = async (row) => {
    const link = String(row?.application_link || '').trim();
    if (!link) return;
    const path = String(row?.file_path || '').trim();
    if (path) {
      try {
        const res = await fetch(`${API_BASE_URL}/applications/copy_resume`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            file_path: path,
          }),
        });
        let data = null;
        try {
          data = await res.json();
        } catch (err) {
          data = null;
        }
        if (!res.ok || data?.success === false) {
          const msg = data?.error || `Failed to copy resume (status ${res.status}).`;
          setAppsError(msg);
        }
      } catch (err) {
        setAppsError('Failed to copy resume. Is the backend running?');
      }
    } else {
      setAppsError('No resume file available for this application.');
    }
    const opened = window.open(link, '_blank', 'noopener,noreferrer');
    if (!opened) {
      setAppsError('Popup blocked. Allow popups to open application links.');
    }
  };
  const renderCookQueuePanel = ({ title = 'Cook Queue', description = '' } = {}) => (
    <div className="rounded-xl border border-gray-200 bg-white p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 className="text-sm font-semibold text-gray-800">{title}</h3>
          {description ? (
            <p className="text-xs text-gray-500">{description}</p>
          ) : null}
        </div>
        <div className="flex items-center gap-2 text-xs text-gray-500">
          <span>Pending {cookQueueCounts.queued + cookQueueCounts.processing}</span>
          <span>Finished {readyCookQueueItems.length}</span>
          <span>Failed {cookQueueCounts.error}</span>
          <button
            onClick={async () => {
              try {
                const data = await retryCookQueueItems({ failedOnly: true });
                setLoadNotice(`Retried ${data?.retried || 0} failed pipeline${Number(data?.retried || 0) === 1 ? '' : 's'}`);
                setTimeout(() => setLoadNotice(null), 2500);
              } catch (e) {
                setCookQueueError(e?.message || 'Failed to retry failed pipelines.');
              }
            }}
            className={`px-3 py-1.5 rounded border ${failedCookQueueItems.length === 0 ? 'border-gray-200 bg-gray-100 text-gray-400 cursor-not-allowed' : 'border-rose-200 bg-white text-rose-700 hover:bg-rose-50'}`}
            disabled={failedCookQueueItems.length === 0}
          >
            Retry Failed
          </button>
          <button
            onClick={() => loadCookQueue()}
            className="px-3 py-1.5 rounded bg-slate-800 text-white hover:bg-slate-900"
            disabled={cookQueueLoading}
          >
            {cookQueueLoading ? 'Refreshing...' : 'Refresh Queue'}
          </button>
        </div>
      </div>
      {cookQueueError && (
        <div className="mt-3 text-sm text-red-600">{cookQueueError}</div>
      )}
      {sortedCookQueueItems.length === 0 ? (
        <div className="mt-3 text-sm text-gray-500">No pipeline runs yet.</div>
      ) : (
        <div className="mt-4 grid gap-4 lg:grid-cols-3">
          <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-amber-800">Pending</div>
            <div className="mt-3 space-y-2 max-h-56 overflow-auto">
              {activeCookQueueList.length === 0 ? (
                <div className="text-xs text-amber-900/70">No pending jobs.</div>
              ) : (
                activeCookQueueList.map((item) => (
                  <div key={item.id} className="rounded-lg border border-amber-200 bg-white p-3">
                    <div className="text-sm font-semibold text-gray-800">{item.job_title || 'Untitled role'}</div>
                    <div className="text-xs text-gray-500">{item.company || 'Unknown company'}</div>
                    <div className="mt-2 text-[11px] text-amber-700 capitalize">
                      {item.pipeline_stage || (item.status === 'processing' ? 'processing' : 'queued')}
                    </div>
                    <div className="mt-1 text-[11px] text-amber-900/80">
                      {item.progress_note || (item.status === 'processing' ? 'Pipeline running' : 'Waiting for worker')}
                    </div>
                    <div className="mt-1 text-[11px] text-amber-900/70">
                      Variants: {item.variant_count || '-'}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-emerald-800">Finished</div>
            <div className="mt-3 space-y-2 max-h-56 overflow-auto">
              {readyCookQueueItems.length === 0 ? (
                <div className="text-xs text-emerald-900/70">No finished resumes.</div>
              ) : (
                readyCookQueueItems.map((item) => {
                  const finalReview = item?.final_review || item?.selected_review || {};
                  const reviewerScores = finalReview?.reviewer_scores || {};
                  const candidateSummaries = Array.isArray(item?.candidates) ? [...item.candidates] : [];
                  candidateSummaries.sort((a, b) => Number(b?.aggregate_score || 0) - Number(a?.aggregate_score || 0));
                  const historyLabel = String(item?.history_path || '').split(/[\\/]/).pop() || '';
                  const finalScore = finalReview?.aggregate_score ?? item?.selected_candidate_score ?? '-';
                  const appliedFeedback = Array.isArray(item?.revision_feedback) ? item.revision_feedback : [];
                  const synthesisSummary = String(item?.revision_synthesis?.summary || '').trim();
                  return (
                    <div
                      key={item.id || getCookQueueItemKey(item)}
                      className="rounded-lg border border-emerald-200 bg-white p-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="text-sm font-semibold text-gray-800">{item.job_title || 'Untitled role'}</div>
                          <div className="text-xs text-gray-500">{item.company || 'Unknown company'}</div>
                          <div className="mt-2 text-[11px] text-emerald-700">
                            Top variant {item?.selected_candidate_index || '-'} scored {item?.selected_candidate_score ?? '-'} before revision
                          </div>
                          <div className="mt-1 text-[11px] text-emerald-900/80">
                            Final score {finalScore} across ATS, grounding, and readability review
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => loadQueuedResumeIntoEditor(item)}
                          className="shrink-0 rounded bg-emerald-600 px-3 py-1.5 text-xs text-white hover:bg-emerald-700"
                        >
                          Load Final
                        </button>
                      </div>
                      <div className="mt-3 grid grid-cols-3 gap-2 text-[11px]">
                        <div className="rounded border border-emerald-100 bg-emerald-50 px-2 py-1 text-emerald-800">
                          ATS {reviewerScores?.ats ?? '-'}
                        </div>
                        <div className="rounded border border-emerald-100 bg-emerald-50 px-2 py-1 text-emerald-800">
                          Ground {reviewerScores?.authenticity ?? '-'}
                        </div>
                        <div className="rounded border border-emerald-100 bg-emerald-50 px-2 py-1 text-emerald-800">
                          Read {reviewerScores?.readability ?? '-'}
                        </div>
                      </div>
                      {synthesisSummary && (
                        <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-700">
                          <span className="font-semibold text-slate-800">Revision plan:</span> {synthesisSummary}
                        </div>
                      )}
                      {appliedFeedback.length > 0 && (
                        <div className="mt-3">
                          <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-600">Applied Feedback</div>
                          <div className="mt-2 flex flex-wrap gap-2">
                            {appliedFeedback.slice(0, 4).map((note, index) => (
                              <span key={`${item.id}-feedback-${index}`} className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] text-emerald-900">
                                {note}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                      {finalReview?.summary && (
                        <div className="mt-3 text-[11px] text-gray-600">{finalReview.summary}</div>
                      )}
                      <details className="mt-3 text-[11px] text-gray-700">
                        <summary className="cursor-pointer font-semibold text-gray-700">Pipeline Details</summary>
                        <div className="mt-3 space-y-3">
                          <div className="rounded border border-gray-200 bg-gray-50 p-2">
                            <div className="font-semibold text-gray-800">Final Review</div>
                            {(Array.isArray(finalReview?.top_concerns) ? finalReview.top_concerns : []).length > 0 ? (
                              <div className="mt-2 space-y-1">
                                {finalReview.top_concerns.slice(0, 3).map((concern, index) => (
                                  <div key={`${item.id}-concern-${index}`}>{concern}</div>
                                ))}
                              </div>
                            ) : (
                              <div className="mt-2 text-gray-500">No major reviewer concerns remained in the final pass.</div>
                            )}
                          </div>
                          <div className="rounded border border-gray-200 bg-gray-50 p-2">
                            <div className="font-semibold text-gray-800">Variant Ranking</div>
                            <div className="mt-2 space-y-2">
                              {candidateSummaries.map((candidate) => (
                                <div key={`${item.id}-candidate-${candidate.index}`} className="rounded border border-gray-200 bg-white p-2">
                                  <div className="flex items-start justify-between gap-2">
                                    <div>
                                      <div className="font-semibold text-gray-800">{candidate.label || `Variant ${candidate.index}`}</div>
                                      <div className="text-gray-500">{candidate.strategy || 'General strategy'}</div>
                                    </div>
                                    <div className="text-right">
                                      <div className="font-semibold text-gray-800">{candidate.aggregate_score ?? '-'}</div>
                                      <div className="text-gray-500">score</div>
                                    </div>
                                  </div>
                                  {(Array.isArray(candidate?.top_concerns) ? candidate.top_concerns : []).length > 0 && (
                                    <div className="mt-2 space-y-1 text-gray-600">
                                      {candidate.top_concerns.slice(0, 2).map((concern, index) => (
                                        <div key={`${item.id}-candidate-${candidate.index}-concern-${index}`}>{concern}</div>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>
                          {historyLabel && (
                            <div className="text-gray-500">Archived: {historyLabel}</div>
                          )}
                        </div>
                      </details>
                    </div>
                  );
                })
              )}
            </div>
          </div>
          <div className="rounded-lg border border-rose-200 bg-rose-50/60 p-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-rose-800">Failed</div>
            <div className="mt-3 space-y-2 max-h-56 overflow-auto">
              {failedCookQueueItems.length === 0 ? (
                <div className="text-xs text-rose-900/70">No failed jobs.</div>
              ) : (
                failedCookQueueItems.map((item) => (
                  <div key={item.id} className="rounded-lg border border-rose-200 bg-white p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-sm font-semibold text-gray-800">{item.job_title || 'Untitled role'}</div>
                        <div className="text-xs text-gray-500">{item.company || 'Unknown company'}</div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await retryCookQueueItems({ id: item.id });
                            setLoadNotice('Retried failed pipeline');
                            setTimeout(() => setLoadNotice(null), 2000);
                          } catch (e) {
                            setCookQueueError(e?.message || 'Failed to retry failed pipeline.');
                          }
                        }}
                        className="shrink-0 rounded border border-rose-200 bg-white px-3 py-1.5 text-xs text-rose-700 hover:bg-rose-50"
                      >
                        Retry
                      </button>
                    </div>
                    <div className="mt-2 text-[11px] text-rose-700 capitalize">{item.pipeline_stage || 'error'}</div>
                    <div className="mt-2 text-[11px] text-rose-700">{item.error || 'Cook failed'}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
  const loadQueuedResumeIntoEditor = async (item) => {
    if (!item?.result_json || typeof item.result_json !== 'object') {
      setCookQueueError('Selected queue item has no resume JSON.');
      return;
    }
    setCookQueueError('');
    const pretty = JSON.stringify(item.result_json, null, 2);
    setJsonText(pretty);
    setJsonError(null);
    applyJsonToState(item.result_json);
    setJobCompany(String(item.company || ''));
    setJobTitle(String(item.job_title || ''));
    setApplicationId(String(item.job_id || ''));
    setApplicationLink(String(item.application_link || ''));
    if (typeof item.description === 'string') setJobDesc(item.description);
    if (typeof item.summary === 'string') setJdSkillsSummary(item.summary);
    setLoadedJsonName(`${item.company || 'Queued'} ${item.job_title || 'resume'}`.trim());
    try {
      await createResumeSnapshot({
        resumeJson: item.result_json,
        source: 'loaded_pipeline_final',
        company: item.company,
        jobTitle: item.job_title,
        applicationLink: item.application_link,
        sourceRef: item.id || item.history_path || `${item.company || ''}|${item.job_title || ''}`,
      });
    } catch (e) {
      console.warn('Failed to snapshot loaded pipeline final', e);
    }
    try {
      await removeCookQueueItem(item.id);
    } catch (e) {
      setCookQueueError(e?.message || 'Loaded final result, but failed to remove it from Finished.');
    }
    setEditorSessionRestored(false);
    setActiveView('editor');
    compilePDF();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setLoadNotice('Loaded final into editor. Save PDF, then use Tracker to review or ask the application case.');
    setTimeout(() => setLoadNotice(null), 2000);
  };

  // Removed daily target save-current slots feature
  // Columns used for the TSV copy.
  const copyColumns = ['timestamp','company','job_title','name','email','applied','application_link','file_name'];
  const allSelectedOnFilter = useMemo(() => {
    const rows = filteredSortedApps;
    if (rows.length === 0) return false;
    for (const r of rows) if (!selectedPaths.has(r.file_path)) return false;
    return true;
  }, [filteredSortedApps, selectedPaths]);
  const someSelectedOnFilter = useMemo(() => {
    const rows = filteredSortedApps;
    return rows.some(r => selectedPaths.has(r.file_path));
  }, [filteredSortedApps, selectedPaths]);

  const toggleSelectAllFiltered = () => {
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      const rows = filteredSortedApps;
      const allSelected = rows.every(r => next.has(r.file_path));
      if (allSelected) {
        for (const r of rows) next.delete(r.file_path);
      } else {
        for (const r of rows) next.add(r.file_path);
      }
      return next;
    });
  };

  const toggleSelectRow = (row) => {
    const key = row.file_path;
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };

  const copySelectedToClipboard = async () => {
    const rows = (filteredSortedApps || []).filter(r => selectedPaths.has(r.file_path));
    if (rows.length === 0) {
      alert('No rows selected. Use the checkboxes to select rows first.');
      return;
    }
    const sanitize = (v) => String(v ?? '')
      .replace(/\t/g, ' ')
      .replace(/\r?\n/g, ' ')
      .trim();
    const cols = copyColumns;
    const lines = [];
    if (includeHeaders) lines.push(cols.join('\t'));
    for (const r of rows) {
      const arr = cols.map((c) => {
        let val = r[c];
        if (c === 'applied') val = r.applied ? 'TRUE' : 'FALSE';
        if (c === 'file_name') val = fileNameFromPathTop(r.file_path || '');
        return sanitize(val);
      });
      lines.push(arr.join('\t'));
    }
    const text = lines.join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setLoadNotice(`Copied ${rows.length} row(s) to clipboard`);
      setTimeout(() => setLoadNotice(null), 1500);
    } catch (e) {
      window.prompt('Copy to Google Sheets (Ctrl+C to copy, Enter to close):', text);
    }
  };

  const deleteSelectedApplications = async () => {
    const paths = Array.from(selectedPaths);
    if (paths.length === 0) {
      alert('No rows selected. Use the checkboxes to select rows first.');
      return;
    }
    const confirmed = window.confirm(`Delete ${paths.length} selected application(s) and their PDF files?`);
    if (!confirmed) return;
    setDeletingSelected(true);
    const deleted = new Set();
    const failed = [];
    for (const filePath of paths) {
      try {
        const res = await fetch(`${API_BASE_URL}/applications/delete`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ file_path: filePath })
        });
        const data = await res.json();
        if (!data.success) throw new Error(data.error || 'Delete failed');
        deleted.add(filePath);
      } catch (e) {
        failed.push(filePath);
      }
    }
    if (deleted.size > 0) {
      setApps(prev => (prev || []).filter(r => !deleted.has(r.file_path)));
      setApplicationCases((prev) => {
        const next = { ...prev };
        deleted.forEach((filePath) => { delete next[filePath]; });
        return next;
      });
      setSelectedPaths(prev => {
        const next = new Set(prev);
        for (const k of deleted) next.delete(k);
        return next;
      });
      if (deleted.has(expandedRowPath)) {
        setExpandedRowPath(null);
        setRemarksDraft('');
      }
      setLoadNotice(`Deleted ${deleted.size} application(s)`);
      setTimeout(() => setLoadNotice(null), 2000);
    }
    if (failed.length > 0) {
      alert(`Failed to delete ${failed.length} application(s). Is the backend running?`);
    }
    setDeletingSelected(false);
  };


  const exportSelectedToSheet = async () => {
    try {
      let paths = Array.from(selectedPaths);
      if (paths.length === 0) {
        // Offer to export all filtered rows if none selected
        if (!window.confirm('No rows selected. Export all filtered rows?')) return;
        paths = (filteredSortedApps || []).map(r => r.file_path).filter(Boolean);
      }
      if (paths.length === 0) {
        alert('No rows available to export.');
        return;
      }
      setExporting(true);
      const res = await fetch(`${API_BASE_URL}/applications/export_to_sheet`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ file_paths: paths, include_headers: includeHeaders }),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Export failed');
      setLoadNotice(`Exported ${data.exported ?? paths.length} row(s) to Google Sheets`);
      setTimeout(() => setLoadNotice(null), 2000);
    } catch (e) {
      alert('Export failed: ' + (e?.message || 'Unknown error'));
    } finally {
      setExporting(false);
    }
  };

  // Removed daily target derived state and helpers

  const deleteApplication = async (row) => {
    const confirmed = window.confirm('Delete this application and its PDF file?');
    if (!confirmed) return;
    try {
      const res = await fetch(`${API_BASE_URL}/applications/delete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ file_path: row.file_path })
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Delete failed');
      setApps(prev => (prev || []).filter(r => r.file_path !== row.file_path));
      setApplicationCases((prev) => {
        const next = { ...prev };
        delete next[row.file_path];
        return next;
      });
    } catch (e) {
      alert('Failed to delete. Is backend running?');
    }
  };

  const startEditRemarks = (row) => {
    const nextPath = expandedRowPath === row.file_path ? null : row.file_path;
    setExpandedRowPath(nextPath);
    setRemarksDraft(String(row.remarks || ''));
    if (nextPath) {
      loadApplicationCase(row, { silent: true });
      setApplicationCaseQuestionDrafts((prev) => ({ ...prev, [row.file_path]: prev[row.file_path] || '' }));
    }
  };
  const saveRemarks = async (row) => {
    try {
      const res = await fetch(`${API_BASE_URL}/applications/update`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ file_path: row.file_path, remarks: remarksDraft })
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Update failed');
      setApps(prev => (prev || []).map(r => r.file_path === row.file_path ? { ...r, remarks: remarksDraft } : r));
      setApplicationCases((prev) => {
        const existing = prev[row.file_path];
        if (!existing) return prev;
        return { ...prev, [row.file_path]: { ...existing, remarks: remarksDraft } };
      });
      setExpandedRowPath(null);
    } catch (e) {
      alert('Failed to save remarks. Is backend running?');
    }
  };

  const applyJsonToState = (raw, options = {}) => {
    const noticeText = Object.prototype.hasOwnProperty.call(options || {}, 'notice')
      ? options.notice
      : 'JSON loaded';
    const normalized = normalizeResumePayload(raw);
    const p = normalized.personal || {};
    if (p.name) setName(p.name);
    if (p.email) setEmail(extractEmail(p.email));
    if (p.phone) setPhone(p.phone);
    if (p.linkedin) setLinkedin(extractLink(p.linkedin));
    if (p.github) setGithub(extractLink(p.github));
    if (p.location) setLocation(p.location);

    if (normalized.application_link) setApplicationLink(extractLink(normalized.application_link));
    if (normalized.application_id) setApplicationId(String(normalized.application_id || ''));
    if (normalized.company) setJobCompany(normalized.company);
    if (normalized.job_title) setJobTitle(normalized.job_title);
    setSectionOrder(normalizeSectionOrder(normalized.section_order));

    let dgraph = '';
    let tcs = '';
    (normalized.experience || []).forEach((e) => {
      const company = String(e.company || '').toLowerCase();
      if (company.includes('dgraph')) dgraph = normalizeBullets(e.bullets || '');
      if (company.includes('tata consultancy') || company === 'tcs') tcs = normalizeBullets(e.bullets || '');
    });
    if (dgraph) setDgraphBullets(dgraph);
    if (tcs) setTcsBullets(tcs);

    const normExp = (normalized.experience || []).map((e) => ({
      company: e.company || '',
      role: e.role || '',
      location: e.location || '',
      start: e.start || '',
      end: e.end || '',
      bullets: normalizeBullets(e.bullets || ''),
    }));
    setDynamicExperiences(normExp);

    const normProj = (normalized.projects || []).map((pjt) => ({
      title: pjt.title || '',
      start: pjt.start || '',
      end: pjt.end || '',
      bullets: normalizeBullets(pjt.bullets || ''),
    }));
    setDynamicProjects(normProj);

    if (normProj[0]) {
      if (normProj[0].title) setProject1Title(normProj[0].title);
      if (normProj[0].bullets != null) setProject1Bullets(normProj[0].bullets);
    }
    if (normProj[1]) {
      if (normProj[1].title) setProject2Title(normProj[1].title);
      if (normProj[1].bullets != null) setProject2Bullets(normProj[1].bullets);
    }

    const sk = normalized.skills || {};
    if (sk.Languages) setLanguages(sk.Languages);
    if (sk['AI/ML']) setAiml(sk['AI/ML']);
    if (sk['Cloud/Infrastructure']) setCloud(sk['Cloud/Infrastructure']);
    if (sk.Systems) setSystems(sk.Systems);
    if (sk['Monitoring/Security']) setMonitoring(sk['Monitoring/Security']);
    setDynamicSkills(sk);

    const normEdu = (normalized.education || []).map((e) => ({
      institution: e.institution || '',
      degree: e.degree || '',
      gpa: e.gpa || '',
      location: e.location || '',
      start: e.start || '',
      end: e.end || '',
      coursework: Array.isArray(e.coursework) ? e.coursework : parseList(e.coursework, { splitCommas: true }),
    }));
    setDynamicEducation(normEdu);

    if (noticeText) {
      setLoadNotice(String(noticeText));
      setTimeout(() => setLoadNotice(null), 2000);
    }
    // Always dynamic mode
    setUseDynamic(true);
  };

  const applyPastedJson = () => {
    try {
      setJsonError(null);
      const raw = jsonText.trim();
      if (!raw) {
        // Empty field: load default/base resume
        setEditorSessionRestored(false);
        applyJsonToState(activeDefaultResumeJSON);
        setLoadedJsonName('Default Resume');
        // Compile immediately on Apply action
        compilePDF();
        return;
      }
      const parsed = JSON.parse(raw);
      setEditorSessionRestored(false);
      applyJsonToState(parsed);
      setLoadedJsonName('Pasted JSON');
      // Compile immediately on Apply action
      compilePDF();
    } catch (e) {
      setJsonError('Invalid JSON: ' + (e?.message || 'Unable to parse'));
    }
  };

  const currentResumeJSON = useMemo(
    () => buildExportJSON(),
    [
      name,
      email,
      phone,
      location,
      linkedin,
      github,
      applicationLink,
      applicationId,
      jobCompany,
      jobTitle,
      useDynamic,
      dynamicExperiences,
      dynamicEducation,
      dynamicProjects,
      dynamicSkills,
      dgraphBullets,
      tcsBullets,
      project1Title,
      project1Bullets,
      project2Title,
      project2Bullets,
      languages,
      aiml,
      cloud,
      systems,
      monitoring,
      sectionOrder,
    ]
  );

  const currentResumeJSONText = useMemo(
    () => JSON.stringify(currentResumeJSON, null, 2),
    [currentResumeJSON]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      const payload = {
        saved_at: new Date().toISOString(),
        loaded_json_name: loadedJsonName || '',
        resume_json: currentResumeJSON,
        job_desc: jobDesc || '',
        jd_skills_summary: jdSkillsSummary || '',
        job_company: jobCompany || '',
        job_title: jobTitle || '',
        application_id: applicationId || '',
        application_link: applicationLink || '',
        active_view: activeView || 'editor',
      };
      writeLocalStorage(STORAGE_KEYS.editorSession, JSON.stringify(payload));
      setEditorSessionSavedAt(payload.saved_at);
    }, 500);
    return () => clearTimeout(timer);
  }, [
    currentResumeJSONText,
    loadedJsonName,
    jobDesc,
    jdSkillsSummary,
    jobCompany,
    jobTitle,
    applicationId,
    applicationLink,
    activeView,
  ]);

  const latexCode = useMemo(() => {
    const escapePercents = (s) => s.replace(/(^|[^\\])%/g, '$1\\\%');
    const texEscape = (s) => String(s || '')
      .replace(/\\/g, '\\\\')
      .replace(/([#&_\${}])/g, '\\$1')
      .replace(/\^/g, '\\^{}')
      .replace(/~/g, '\\~{}')
      .replace(/(^|[^\\])%/g, '$1\\\%');
    // If escapeAll is true, escape full LaTeX set (for user-provided JSON).
    // Otherwise, only escape percent signs to preserve intentional LaTeX in defaults.
    const applyMarkdownBold = (line, escapeAll = false) => {
      const boldSegments = [];
      const withPlaceholders = String(line || '').replace(/\*\*([^*]+)\*\*/g, (_m, inner) => {
        const token = `@@BOLD${boldSegments.length}@@`;
        boldSegments.push(inner);
        return token;
      });
      const escapedLine = escapeAll ? texEscape(withPlaceholders) : escapePercents(withPlaceholders);
      return boldSegments.reduce((acc, content, idx) => {
        const token = `@@BOLD${idx}@@`;
        const safeContent = escapeAll ? texEscape(content) : escapePercents(content);
        return acc.replaceAll(token, `\\textbf{${safeContent}}`);
      }, escapedLine);
    };
    const formatBullets = (text, escapeAll = false) => {
      return String(text || '')
        .split('\n')
        .filter(line => line.trim())
        .map(line => {
          const formatted = applyMarkdownBold(line.trim(), escapeAll);
          return `\\item[-] ${formatted}`;
        })
        .join('\n');
    };
    const itemizeOptions = `[leftmargin=*,itemsep=${bulletSpacing}em,parsep=0pt,topsep=0pt]`;

    const ghPart = github && github.trim() ? `\\href{${github}}{GitHub}` : '';

    // Dynamic sections
    const experienceLatex = (useDynamic && dynamicExperiences.length)
      ? dynamicExperiences.map((e) => (
        `\\noindent \\large \\textbf{${texEscape(e.company)}}\\normalsize \\hfill \\textbf{${texEscape(e.start)}${e.end ? ' -- ' + texEscape(e.end) : ''}}\\\\
${texEscape(e.role)} ${e.location ? `\\hfill ${texEscape(e.location)}` : ''}
\\begin{itemize}${itemizeOptions}
${formatBullets(e.bullets, true)}
\\end{itemize}`
      )).join(`\n\n\\vspace{${sectionSpacing}em}\n`)
      : `\\noindent \\large \\textbf{Acme Technologies}\\normalsize \\hfill \\textbf{Jan, 2023 -- Present}\\\\
Software Engineer \\hfill San Francisco, CA
\\begin{itemize}${itemizeOptions}
${formatBullets(dgraphBullets)}
\\end{itemize}

\\vspace{${sectionSpacing}em}
\\noindent \\large \\textbf{Northwind Solutions}\\normalsize \\hfill \\textbf{Jun, 2021 -- Dec, 2022}\\\\
Software Engineer \\hfill Austin, TX
\\begin{itemize}${itemizeOptions}
${formatBullets(tcsBullets)}
\\end{itemize}`;

    const educationLatex = (useDynamic && dynamicEducation.length)
      ? dynamicEducation.map((e) => {
          const header = `\\textbf{${texEscape(e.institution)}} \\hfill \\textbf{${texEscape(e.start)}${e.end ? ' -- ' + texEscape(e.end) : ''}}\\\\`;
          const degreeLine = e.degree ? `\\textbf{${texEscape(e.degree)}${e.gpa ? `; GPA: ${texEscape(e.gpa)}` : ''}} ${e.location ? `\\hfill ${texEscape(e.location)}` : ''}\\\\` : '';
          const coursework = e.coursework && e.coursework.length
            ? `Relevant Coursework: ${texEscape(Array.isArray(e.coursework) ? e.coursework.join(', ') : String(e.coursework))}`
            : '';
          return [header, degreeLine, coursework].filter(Boolean).join('\n');
        }).join(`\n\n\\vspace{${sectionSpacing}em}\n`)
      : `\\textbf{State University} \\hfill \\textbf{Sep, 2017 -- May, 2021}\\\\
\\textbf{Bachelor of Science in Computer Science; GPA: 3.80/4.00} \\hfill Boston, MA\\\\
Relevant Coursework: Data Structures, Algorithms, Database Systems, Distributed Systems, Operating Systems, Software Engineering`;

    const projectsLatex = (useDynamic && dynamicProjects.length)
      ? dynamicProjects.map((p) => (
        `\\noindent \\textbf{${texEscape(p.title)}}
\\begin{itemize}${itemizeOptions}
${formatBullets(p.bullets, true)}
\\end{itemize}`
      )).join(`\n\n\\vspace{${sectionSpacing}em}\n`)
      : `\\noindent \\textbf{${project1Title}}
\\begin{itemize}${itemizeOptions}
${formatBullets(project1Bullets)}
\\end{itemize}

\\vspace{${sectionSpacing}em}
\\noindent \\textbf{${project2Title}}
\\begin{itemize}${itemizeOptions}
${formatBullets(project2Bullets)}
\\end{itemize}`;

    // Dynamic skills rendering
    const skillsEntries = Object.entries(dynamicSkills || {}).filter(([k, v]) => String(v || '').trim());
    const formatSkillText = (value) => applyMarkdownBold(String(value || ''), true);
    const skillsLatex = skillsEntries.length
      ? skillsEntries
          .map(([k, v], i) => `\\noindent \\textbf{${texEscape(k)}:} ${formatSkillText(v)}${i < skillsEntries.length - 1 ? '\\\\' : ''}`)
          .join('\n')
      : `\\noindent \\textbf{Languages:} ${formatSkillText(languages)}\\\\\n\\noindent \\textbf{AI/ML:} ${formatSkillText(aiml)}\\\\\n\\noindent \\textbf{Cloud/Infrastructure:} ${formatSkillText(cloud)}\\\\\n\\noindent \\textbf{Systems:} ${formatSkillText(systems)}\\\\\n\\noindent \\textbf{Monitoring/Security:} ${formatSkillText(monitoring)}`;

    const sectionsByKey = {
      experience: `\\noindent \\textbf{PROFESSIONAL EXPERIENCE} \\vspace{${sectionSpacing}em}\\\\
${experienceLatex}`,
      education: `\\noindent \\textbf{EDUCATION}\\\\[0.3em]
${educationLatex}`,
      projects: `\\noindent \\textbf{PROJECT WORK} \\vspace{0.6em}\\\\
${projectsLatex}`,
      skills: `\\noindent \\textbf{TECHNICAL SKILLS}\\\\[0.3em]
${skillsLatex}`,
    };

    const orderedSections = normalizeSectionOrder(sectionOrder).map((key) => sectionsByKey[key]).filter(Boolean);
    const sectionsLatex = orderedSections.join(`\n\n\\vspace{-0.2em}\n\\FullRule\n\\vspace{0.2em}\n\n`);

    return `\\documentclass{article}

\\usepackage[top=${topMargin}in, bottom=${bottomMargin}in, left=${leftMargin}in, right=${rightMargin}in]{geometry}
\\usepackage{enumitem}
\\usepackage[
  colorlinks=true,
  linkcolor=blue,
  citecolor=blue,
  urlcolor=blue,
  pdfborder={0 0 0}
]{hyperref}
\\usepackage{microtype}

\\hyphenpenalty=5000
\\exhyphenpenalty=5000
\\tolerance=1000
\\emergencystretch=3em
\\setlength{\\parindent}{0pt}
\\newcommand{\\FullRule}{\\noindent\\rule{\\linewidth}{${ruleThickness}pt}}

\\begin{document}
\\thispagestyle{empty}

\\setlength{\\parindent}{0pt}
\\setlength{\\parskip}{0pt}

{\\centering
  \\${nameSize} \\textbf{${texEscape(name)}}\\par
  \\normalsize \\href{mailto:${email}}{${texEscape(email)}} \\textbar{} ${phone} \\textbar{}
  \\href{${linkedin}}{LinkedIn}${ghPart ? ` \\textbar{} ${ghPart}` : ''}\\par
}

\\vspace{-0.3em}
\\FullRule
\\vspace{0.2em}\\\\
${sectionsLatex}
\\end{document}`;
  }, [name, email, phone, linkedin, github, location, dgraphBullets, tcsBullets,
      project1Title, project1Bullets, project2Title, project2Bullets,
      languages, aiml, cloud, systems, monitoring, dynamicSkills,
      useDynamic, dynamicExperiences, dynamicEducation, dynamicProjects,
      topMargin, bottomMargin, leftMargin, rightMargin, ruleThickness,
      nameSize, sectionSpacing, bulletSpacing, sectionOrder]);

  // Build JSON export from current state
  function buildExportJSON() {
    const placeholders = {
      company: 'COMPANY_NAME_HERE',
      job_title: 'JOB_TITLE_HERE',
      application_id: 'APPLICATION_ID_HERE',
      application_link: 'JOB_POSTING_URL_HERE',
    };
    const personal = {
      name,
      email,
      phone,
      location,
      linkedin,
      github,
    };

    const toArray = (s) => String(s || '')
      .split('\n')
      .map((x) => x.trim())
      .filter(Boolean);

    const experience = (useDynamic && dynamicExperiences.length)
      ? dynamicExperiences.map((e) => ({
          company: e.company || '',
          role: e.role || '',
          location: e.location || '',
          start: e.start || '',
          end: e.end || '',
          bullets: toArray(e.bullets),
        }))
      : [
          {
            company: 'Acme Technologies',
            role: 'Software Engineer',
            location: 'San Francisco, CA',
            start: 'Jan, 2023',
            end: 'Present',
            bullets: toArray(dgraphBullets),
          },
          {
            company: 'Northwind Solutions',
            role: 'Software Engineer',
            location: 'Austin, TX',
            start: 'Jun, 2021',
            end: 'Dec, 2022',
            bullets: toArray(tcsBullets),
          },
        ];

    const education = (dynamicEducation && dynamicEducation.length)
      ? dynamicEducation.map((e) => ({
          institution: e.institution || '',
          degree: e.degree || '',
          gpa: e.gpa || '',
          location: e.location || '',
          start: e.start || '',
          end: e.end || '',
          coursework: Array.isArray(e.coursework)
            ? e.coursework
            : (e.coursework ? String(e.coursework).split(/,\s*/) : []),
        }))
      : [
          {
            institution: 'State University',
            degree: 'Bachelor of Science in Computer Science',
            gpa: '3.80/4.00',
            location: 'Boston, MA',
            start: 'Sep, 2017',
            end: 'May, 2021',
            coursework: [
              'Data Structures',
              'Algorithms',
              'Database Systems',
              'Distributed Systems',
              'Operating Systems',
              'Software Engineering',
            ],
          },
        ];

    const projects = (useDynamic && dynamicProjects.length)
      ? dynamicProjects.map((p) => ({
          title: p.title || '',
          start: p.start || '',
          end: p.end || '',
          bullets: toArray(p.bullets),
        }))
      : [
          { title: project1Title, start: '', end: '', bullets: toArray(project1Bullets) },
          { title: project2Title, start: '', end: '', bullets: toArray(project2Bullets) },
        ];

    const skills = (dynamicSkills && Object.keys(dynamicSkills).length)
      ? dynamicSkills
      : {
          Languages: languages,
          'AI/ML': aiml,
          'Cloud/Infrastructure': cloud,
          Systems: systems,
          'Monitoring/Security': monitoring,
        };

    const sectionData = { experience, education, projects, skills };
    const orderedKeys = normalizeSectionOrder(sectionOrder);

    const out = {
      company: jobCompany || placeholders.company,
      job_title: jobTitle || placeholders.job_title,
      application_id: applicationId || placeholders.application_id,
      application_link: applicationLink || placeholders.application_link,
      personal,
    };
    out.section_order = orderedKeys;
    orderedKeys.forEach((k) => {
      out[k] = sectionData[k];
    });
    return out;
  }

  const copyJSON = async () => {
    const text = JSON.stringify(currentResumeJSON, null, 2);
    try {
      await navigator.clipboard.writeText(text);
      setJsonCopied(true);
      setTimeout(() => setJsonCopied(false), 1500);
    } catch (e) {
      window.prompt('Copy JSON (Ctrl+C to copy, Enter to close):', text);
    }
  };

  const loadSkillMap = async ({ silent = false } = {}) => {
    if (!silent) setSkillMapLoading(true);
    setSkillMapError('');
    try {
      const res = await fetch(`${API_BASE_URL}/skill_map`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resume_json: currentResumeJSON }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || `Failed to load skill map (${res.status})`);
      }
      setSkillMapData(data);
      return data;
    } catch (e) {
      setSkillMapError(e?.message || 'Failed to load skill map');
      return null;
    } finally {
      if (!silent) setSkillMapLoading(false);
    }
  };

  const createResumeSnapshot = async ({
    resumeJson,
    source,
    company,
    jobTitle,
    applicationLink,
    sourceRef,
  }) => {
    if (!resumeJson || typeof resumeJson !== 'object') return null;
    const res = await fetch(`${API_BASE_URL}/resume_snapshot`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        resume_json: resumeJson,
        source: String(source || '').trim(),
        company: String(company || '').trim(),
        job_title: String(jobTitle || '').trim(),
        application_link: String(applicationLink || '').trim(),
        source_ref: String(sourceRef || '').trim(),
      }),
    });
    const data = await res.json();
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || `Resume snapshot failed (${res.status})`);
    }
    return data;
  };

  // Default/base resume JSON (immutable constants)
  const DEFAULT_RESUME_JSON = useMemo(() => {
    const toArray = (s) => String(s || '')
      .split('\n')
      .map((x) => x.trim())
      .filter(Boolean);
    return {
      company: 'COMPANY_NAME_HERE',
      job_title: 'JOB_TITLE_HERE',
      application_id: 'APPLICATION_ID_HERE',
      application_link: 'JOB_POSTING_URL_HERE',
      personal: {
        name: 'John Doe',
        email: 'john.doe@example.com',
        phone: '+1 (555) 123-4567',
        location: 'San Francisco, CA',
        linkedin: 'https://www.linkedin.com/in/johndoe/',
        github: 'https://github.com/johndoe/'
      },
      experience: [
        {
          company: 'Acme Technologies',
          role: 'Software Engineer',
          location: 'San Francisco, CA',
          start: 'Jan, 2023',
          end: 'Present',
          bullets: toArray(`Built backend services in Python and Node.js to support customer-facing workflows across web and API products.
Designed REST APIs and PostgreSQL schemas, reducing average request latency by 35 percent.
Implemented CI/CD pipelines with GitHub Actions and Docker, improving deployment reliability and release speed.
Added observability with structured logging, metrics, and alerts to reduce incident response time.
Partnered with product and design teams to ship roadmap features from planning through production.`)
        },
        {
          company: 'Northwind Solutions',
          role: 'Software Engineer',
          location: 'Austin, TX',
          start: 'Jun, 2021',
          end: 'Dec, 2022',
          bullets: toArray(`Developed internal tools with React and Flask that automated reporting workflows for operations teams.
Migrated legacy batch jobs to event-driven services, improving throughput and data freshness.
Built ETL pipelines and validation checks for analytics datasets used in weekly business reviews.
Wrote unit and integration tests, improving service reliability and reducing production regressions.
Collaborated with stakeholders to translate business requirements into scoped technical deliverables.`)
        }
      ],
      education: [
        {
          institution: 'State University',
          degree: 'Bachelor of Science in Computer Science',
          gpa: '3.80/4.00',
          location: 'Boston, MA',
          start: 'Sep, 2017',
          end: 'May, 2021',
          coursework: [
            'Data Structures',
            'Algorithms',
            'Database Systems',
            'Distributed Systems',
            'Operating Systems',
            'Software Engineering'
          ]
        }
      ],
      projects: [
        {
          title: 'TaskFlow: Collaborative Project Management Platform',
          start: '',
          end: '',
          bullets: toArray(`Built a full-stack project management app using React, Node.js, and PostgreSQL with role-based access controls.
Implemented Kanban-style workflows, task comments, and activity history to improve team collaboration.
Added real-time updates with WebSockets and optimized API queries to keep board interactions responsive.
Deployed the application with Docker and CI/CD automation for repeatable releases across environments.`)
        },
        {
          title: 'ShopSight: E-commerce Analytics Dashboard',
          start: '',
          end: '',
          bullets: toArray(`Built an analytics dashboard using React and FastAPI to visualize sales, conversion, and retention metrics.
Integrated data from transactional and marketing sources through scheduled ETL jobs and modelled aggregates.
Designed chart components with drill-down filters to help teams identify trends by channel, region, and product.
Implemented alerting for anomalous KPI movements and exported scheduled reports for stakeholders.`)
        }
      ],
      skills: {
        Languages: 'Python, JavaScript, TypeScript, Java, SQL',
        'AI/ML': 'Scikit-learn, TensorFlow, Data Analysis, Feature Engineering, Experiment Tracking',
        'Cloud/Infrastructure': 'AWS (EC2, S3, RDS, Lambda), Docker, Kubernetes, GitHub Actions',
        Systems: 'REST APIs, Distributed Systems, Caching, Message Queues',
        'Monitoring/Security': 'Prometheus, Grafana, Structured Logging, Access Controls'
      }
    };
  }, []);

  const builtInDefaultResumeJsonText = useMemo(
    () => JSON.stringify(DEFAULT_RESUME_JSON, null, 2),
    [DEFAULT_RESUME_JSON]
  );
  const [defaultResumeJsonText, setDefaultResumeJsonText] = useState(() => (
    readLocalStorage(STORAGE_KEYS.defaultResumeJson, builtInDefaultResumeJsonText)
  ));
  const [defaultResumeJsonError, setDefaultResumeJsonError] = useState('');
  useEffect(() => {
    if (!String(defaultResumeJsonText || '').trim()) {
      setDefaultResumeJsonText(builtInDefaultResumeJsonText);
    }
  }, [defaultResumeJsonText, builtInDefaultResumeJsonText]);

  const activeDefaultResumeJSON = useMemo(() => {
    try {
      const parsed = JSON.parse(String(defaultResumeJsonText || '').trim());
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed;
      }
    } catch (e) {}
    return DEFAULT_RESUME_JSON;
  }, [defaultResumeJsonText, DEFAULT_RESUME_JSON]);

  const saveDefaultResumeJson = () => {
    try {
      const parsed = JSON.parse(String(defaultResumeJsonText || '').trim());
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Default resume JSON must be a JSON object.');
      }
      const pretty = JSON.stringify(parsed, null, 2);
      setDefaultResumeJsonText(pretty);
      writeLocalStorage(STORAGE_KEYS.defaultResumeJson, pretty);
      setDefaultResumeJsonError('');
      setSettingsNotice('Default resume JSON saved');
      setLoadNotice('Default resume JSON saved');
      setTimeout(() => setLoadNotice(null), 2000);
    } catch (e) {
      setDefaultResumeJsonError(`Invalid JSON: ${e?.message || 'Unable to parse'}`);
    }
  };

  const resetDefaultResumeJsonToBuiltIn = () => {
    setDefaultResumeJsonText(builtInDefaultResumeJsonText);
    writeLocalStorage(STORAGE_KEYS.defaultResumeJson, builtInDefaultResumeJsonText);
    setDefaultResumeJsonError('');
    setSettingsNotice('Restored built-in default resume JSON');
    setLoadNotice('Restored built-in default resume JSON');
    setTimeout(() => setLoadNotice(null), 2000);
  };

  const parseConfiguredDefaultResumeJson = () => {
    const parsed = JSON.parse(String(defaultResumeJsonText || '').trim());
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Default resume JSON must be a JSON object.');
    }
    return parsed;
  };

  const loadConfiguredDefaultIntoEditor = () => {
    try {
      const parsed = parseConfiguredDefaultResumeJson();
      setDefaultResumeJsonError('');
      writeLocalStorage(STORAGE_KEYS.editorSession, null);
      applyJsonToState(parsed);
      setLoadedJsonName('Default Resume');
      setActiveView('editor');
      compilePDF();
    } catch (e) {
      setDefaultResumeJsonError(`Invalid JSON: ${e?.message || 'Unable to parse'}`);
    }
  };
  const startFreshEditorSession = async () => {
    const confirmed = window.confirm(
      'Start fresh? This resets the editor, clears JD Prompt List, and wipes the full cook queue.'
    );
    if (!confirmed) return;
    try {
      const parsed = parseConfiguredDefaultResumeJson();
      setDefaultResumeJsonError('');
      setEditorSessionRestored(false);
      applyJsonToState(parsed);
      setLoadedJsonName('Default Resume');
      setActiveView('editor');
      setApplicationLink('');
      setApplicationId('');
      setJobCompany('');
      setJobTitle('');
      setJobDesc('');
      setJdSkillsSummary('');
      setJdSaveStatus(null);
      setJdSavePath('');
      setJdSkillsStatus(null);
      setCookError(null);
      setCookQueueError('');
      setJsonText('');
      setJsonError(null);
      setEditorSessionRestored(false);
      setPromptCopied(false);
      setSelectedBullets(new Set());
      setIsEditingLatex(false);
      setCustomLatex('');
      setOverrideLatex(null);
      promptJobsRunIdRef.current += 1;
      setPromptJobsAnalyzing(false);
      setPromptJobs([]);
      setPromptJobsSeen([]);
      setPromptJobsFileName('');
      setPromptJobsError('');
      setPromptJobsProgress({ done: 0, total: 0 });
      setSelectedPromptJobs(new Set());
      const savedPromptState = await savePromptJobsState(
        { file_name: '', jobs: [], seen: [] },
        { applyServerState: true, silent: true }
      );
      let queueCleared = false;
      try {
        const res = await fetch(`${API_BASE_URL}/cook_queue/clear`, { method: 'POST' });
        let data = null;
        try {
          data = await res.json();
        } catch (err) {
          data = null;
        }
        if (!res.ok || !data?.success) {
          throw new Error(data?.error || `Failed to clear cook queue (status ${res.status}).`);
        }
        setCookQueueItems(Array.isArray(data.items) ? data.items : []);
        setCookQueueCounts({
          queued: Number(data?.counts?.queued || 0),
          processing: Number(data?.counts?.processing || 0),
          ready: Number(data?.counts?.ready || 0),
          error: Number(data?.counts?.error || 0),
        });
        queueCleared = true;
      } catch (err) {
        setCookQueueItems([]);
        setCookQueueCounts({ queued: 0, processing: 0, ready: 0, error: 0 });
        setCookQueueError(err?.message || 'Failed to clear cook queue.');
      }
      compilePDF();
      const promptCleared = Boolean(savedPromptState);
      if (promptCleared && queueCleared) setLoadNotice('Started fresh: prompt list and cook queue cleared');
      else if (promptCleared) setLoadNotice('Started fresh. Prompt list cleared; cook queue clear failed on backend.');
      else if (queueCleared) setLoadNotice('Started fresh. Cook queue cleared; prompt list clear failed on backend.');
      else setLoadNotice('Started fresh locally. Backend clear operations failed.');
      setTimeout(() => setLoadNotice(null), 2000);
    } catch (e) {
      setDefaultResumeJsonError(`Invalid JSON: ${e?.message || 'Unable to parse'}`);
      setLoadNotice('Unable to start fresh. Fix Default Resume JSON in Settings.');
      setTimeout(() => setLoadNotice(null), 2500);
    }
  };

  // Prompt Builder: use currently loaded/edited resume JSON as base.
  const baseResumeJSONText = useMemo(() => currentResumeJSONText, [currentResumeJSONText]);

  const buildPromptWithExtras = (jdInput, skillsSummaryInput, resumeJsonOverride = null) => {
    const jdText = String(jdInput || '').trim();
    const skillsText = String(skillsSummaryInput || '').trim();
    const resumeJsonBase = (resumeJsonOverride && typeof resumeJsonOverride === 'object' && !Array.isArray(resumeJsonOverride))
      ? resumeJsonOverride
      : currentResumeJSON;
    const resolvedApplicationLink = resolveApplicationLinkValue(
      resumeJsonBase?.application_link || applicationLink,
      jdText
    );
    const effectiveResumeJson = mergeResumeJsonMetadata(resumeJsonBase, {
      company: resumeJsonBase?.company || jobCompany,
      job_title: resumeJsonBase?.job_title || jobTitle,
      application_id: resumeJsonBase?.application_id || applicationId,
      application_link: resolvedApplicationLink,
    });
    const staticMetadata = {
      company: normalizeStaticMetadataValue(effectiveResumeJson?.company || jobCompany),
      job_title: normalizeStaticMetadataValue(effectiveResumeJson?.job_title || jobTitle),
      application_id: normalizeStaticMetadataValue(effectiveResumeJson?.application_id || applicationId),
      application_link: resolvedApplicationLink,
    };
    const effectiveBaseResumeJSONText = JSON.stringify(effectiveResumeJson, null, 2);
    const staticMetadataBlock = buildStaticPromptMetadataBlock(staticMetadata);
    let promptText = '';
    try {
      promptText = String(promptTemplate || '')
        .replaceAll('{JD}', jdText || '[PASTE JOB DESCRIPTION HERE]')
        .replaceAll('{RESUME_JSON}', effectiveBaseResumeJSONText);
    } catch {
      promptText = `${promptTemplate}\n\nJob Description:\n${jdText || '[PASTE JOB DESCRIPTION HERE]'}\n\nBase Resume JSON:\n${effectiveBaseResumeJSONText}`;
    }
    const normalizedPrompt = String(promptText || '').trim();
    const shouldAppendStaticMetadata = Boolean(staticMetadataBlock) && !normalizedPrompt.includes(staticMetadataBlock);
    const additions = [];
    if (jdText && !normalizedPrompt.includes(jdText)) {
      const hasJDLabel = /job description/i.test(normalizedPrompt);
      additions.push(`${hasJDLabel ? '' : 'Job Description:\n'}${jdText}`);
    }
    if (skillsText && !normalizedPrompt.includes(skillsText)) {
      const hasSkillsLabel = /required skills summary|skills summary/i.test(normalizedPrompt);
      additions.push(`${hasSkillsLabel ? '' : 'Required Skills Summary:\n'}${skillsText}`);
    }
    if (effectiveBaseResumeJSONText && !normalizedPrompt.includes(effectiveBaseResumeJSONText)) {
      const hasBaseLabel = /base resume json/i.test(normalizedPrompt);
      additions.push(`${hasBaseLabel ? '' : 'Base Resume JSON:\n'}${effectiveBaseResumeJSONText}`);
    }
    if (!additions.length) {
      return `${normalizedPrompt}${shouldAppendStaticMetadata ? `${normalizedPrompt ? '\n\n' : ''}${staticMetadataBlock}` : ''}`;
    }
    const prefix = normalizedPrompt ? `${normalizedPrompt}\n\n` : '';
    const body = `${prefix}${additions.join('\n\n')}`;
    return `${body}${shouldAppendStaticMetadata ? `\n\n${staticMetadataBlock}` : ''}`;
  };
  const promptForCopy = useMemo(
    () => buildPromptWithExtras(jobDesc, jdSkillsSummary),
    [promptTemplate, baseResumeJSONText, jobDesc, jdSkillsSummary]
  );

  const cookResumeFromPrompt = async () => {
    const promptText = String(promptForCopy || '').trim();
    const resolvedApplicationLink = resolveApplicationLinkValue(applicationLink, jobDesc);
    const resolvedBaseResumeJson = mergeResumeJsonMetadata(currentResumeJSON, {
      company: jobCompany,
      job_title: jobTitle,
      application_id: applicationId,
      application_link: resolvedApplicationLink,
    });
    if (!promptText) {
      setLoadNotice('Prompt is empty');
      setTimeout(() => setLoadNotice(null), 2000);
      return;
    }
    if (isCooking) return;
    setIsCooking(true);
    setCookError(null);
    try {
      const res = await fetch(`${API_BASE_URL}/cook_queue/enqueue`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: [{
            company: jobCompany,
            job_title: jobTitle,
            job_id: applicationId,
            application_link: resolvedApplicationLink,
            description: jobDesc,
            summary: jdSkillsSummary,
            prompt: promptText,
            base_resume_json: resolvedBaseResumeJson,
          }],
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || `Cook queue failed (${res.status})`);
      }
      setCookQueueItems(Array.isArray(data.items) ? data.items : []);
      setCookQueueCounts({
        queued: Number(data?.counts?.queued || 0),
        processing: Number(data?.counts?.processing || 0),
        ready: Number(data?.counts?.ready || 0),
        error: Number(data?.counts?.error || 0),
      });
      setLoadNotice('Pipeline queued');
      setTimeout(() => setLoadNotice(null), 2000);
    } catch (e) {
      const msg = e?.message || 'Cook queue failed';
      setCookError(msg);
      setLoadNotice(msg);
      setTimeout(() => setLoadNotice(null), 2500);
    } finally {
      setIsCooking(false);
    }
  };

  const saveJobDescription = async (text, source = 'manual') => {
    const jdText = String(text || '').trim();
    const resolvedApplicationLink = resolveApplicationLinkValue(applicationLink, jdText);
    if (!jdText) {
      setLoadNotice('Job description is empty');
      setTimeout(() => setLoadNotice(null), 2000);
      return;
    }
    setJdSaveStatus('saving');
    try {
      const res = await fetch(`${API_BASE_URL}/job_descriptions/save`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          job_description: jdText,
          company: jobCompany,
          job_title: jobTitle,
          application_link: resolvedApplicationLink,
          source,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || `Save failed (${res.status})`);
      }
      setJdSavePath(String(data.csv_path || ''));
      setJdSaveStatus('saved');
      setLoadNotice('Saved job description');
      setTimeout(() => setLoadNotice(null), 2000);
      setTimeout(() => setJdSaveStatus(null), 2500);
    } catch (e) {
      setJdSaveStatus('error');
      setLoadNotice('Failed to save job description');
      setTimeout(() => setLoadNotice(null), 2500);
    }
  };

  const requestJdSkillsSummary = async (text, source = '') => {
    const jdText = String(text || '').trim();
    if (!jdText) return '';
    const instruction = String(jdSkillsInstruction || '').trim();
    const res = await fetch(`${API_BASE_URL}/job_descriptions/skills_summary`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        job_description: jdText,
        source,
        ...(instruction ? { instruction } : {}),
      }),
    });
    const data = await res.json();
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || `Summary failed (${res.status})`);
    }
    return String(data.summary || '').trim();
  };

  const summarizeJobDescription = async (text, source = 'paste') => {
    const jdText = String(text || '').trim();
    if (!jdText) {
      setJdSkillsSummary('');
      setJdSkillsStatus(null);
      return;
    }
    setJdSkillsStatus('loading');
    try {
      const summary = await requestJdSkillsSummary(jdText, source);
      setJdSkillsSummary(summary);
      setJdSkillsStatus('ready');
    } catch (e) {
      setJdSkillsStatus('error');
    }
  };

  const handleJobDescPaste = () => {
    jdAnalyzePendingRef.current = true;
    if (autoSaveJD) {
      jdPastePendingRef.current = true;
    }
  };

  const handleJobDescChange = (e) => {
    const nextValue = e.target.value;
    setJobDesc(nextValue);
    const extractedApplicationLink = extractFirstUrlFromText(nextValue);
    if (extractedApplicationLink && extractedApplicationLink !== String(applicationLink || '').trim()) {
      setApplicationLink(extractedApplicationLink);
    }
    if (jdAnalyzePendingRef.current) {
      jdAnalyzePendingRef.current = false;
      summarizeJobDescription(nextValue, 'paste');
    }
    if (jdPastePendingRef.current) {
      jdPastePendingRef.current = false;
      if (autoSaveJD) {
        saveJobDescription(nextValue, 'paste');
      }
    }
  };

  const loadBackendSettings = async () => {
    if (settingsLoading) return;
    setSettingsLoading(true);
    setSettingsError('');
    setSettingsNotice('');
    try {
      const res = await fetch(`${API_BASE_URL}/settings`);
      const data = await res.json();
      if (!res.ok || !data?.success || !data?.settings) {
        throw new Error(data?.error || `Failed to load settings (${res.status})`);
      }
      setBackendSettings((prev) => ({ ...prev, ...data.settings }));
    } catch (e) {
      setSettingsError(e?.message || 'Failed to load settings');
    } finally {
      setSettingsLoading(false);
    }
  };

  const loadContextEngineStatus = async ({ silent = false } = {}) => {
    if (contextEngineLoading) return;
    if (!silent) setContextEngineError('');
    setContextEngineLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/context_engine/status`);
      const data = await res.json();
      if (!res.ok || !data?.success || !data?.status) {
        throw new Error(data?.error || `Failed to load context engine status (${res.status})`);
      }
      setContextEngineStatus(data.status);
      setContextEngineError('');
    } catch (e) {
      const message = e?.message || 'Failed to load context engine status';
      setContextEngineError(message);
      if (!silent) setSettingsError(message);
    } finally {
      setContextEngineLoading(false);
    }
  };

  const loadBrokerStatus = async ({ silent = false } = {}) => {
    if (brokerLoading) return;
    if (!silent) setBrokerError('');
    setBrokerLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/pipeline_broker/status`);
      const data = await res.json();
      if (!res.ok || !data?.success || !data?.status) {
        throw new Error(data?.error || `Failed to load pipeline broker status (${res.status})`);
      }
      setBrokerStatus(data.status);
      setBrokerError('');
    } catch (e) {
      const message = e?.message || 'Failed to load pipeline broker status';
      setBrokerError(message);
      if (!silent) setSettingsError(message);
    } finally {
      setBrokerLoading(false);
    }
  };

  const rebuildContextEngine = async ({ full = true } = {}) => {
    if (contextEngineRebuilding) return;
    setContextEngineRebuilding(true);
    setContextEngineError('');
    setSettingsError('');
    setSettingsNotice('');
    try {
      const res = await fetch(`${API_BASE_URL}/context_engine/rebuild`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ full }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success || !data?.status) {
        throw new Error(data?.error || `Failed to rebuild context engine (${res.status})`);
      }
      setContextEngineStatus(data.status);
      setSettingsNotice(`Context index rebuilt (${data.status?.documents ?? 0} documents)`);
    } catch (e) {
      const message = e?.message || 'Failed to rebuild context engine';
      setContextEngineError(message);
      setSettingsError(message);
    } finally {
      setContextEngineRebuilding(false);
    }
  };

  const saveBackendSettings = async () => {
    if (settingsSaving) return;
    setSettingsSaving(true);
    setSettingsError('');
    setSettingsNotice('');
    try {
      const payload = {
        TAILORED_DIR: String(backendSettings.TAILORED_DIR || '').trim(),
        CURRENT_DIR: String(backendSettings.CURRENT_DIR || '').trim(),
        CURRENT_RESUME_FILE_NAME: String(backendSettings.CURRENT_RESUME_FILE_NAME || '').trim(),
        JOB_DESC_PATH: String(backendSettings.JOB_DESC_PATH || '').trim(),
        SHEETS_CREDENTIALS_PATH: String(backendSettings.SHEETS_CREDENTIALS_PATH || '').trim(),
        GOOGLE_SHEETS_SPREADSHEET_ID: String(backendSettings.GOOGLE_SHEETS_SPREADSHEET_ID || '').trim(),
        GOOGLE_SHEETS_SPREADSHEET_NAME: String(backendSettings.GOOGLE_SHEETS_SPREADSHEET_NAME || '').trim(),
        GOOGLE_SHEETS_PENDING_TAB: String(backendSettings.GOOGLE_SHEETS_PENDING_TAB || '').trim(),
        GOOGLE_SHEETS_APPLIED_TAB: String(backendSettings.GOOGLE_SHEETS_APPLIED_TAB || '').trim(),
        OPENAI_MODEL: String(backendSettings.OPENAI_MODEL || '').trim(),
        OPENAI_WRITER_MODEL: String(backendSettings.OPENAI_WRITER_MODEL || '').trim(),
        OPENAI_REVIEW_MODEL: String(backendSettings.OPENAI_REVIEW_MODEL || '').trim(),
        OPENAI_EMBEDDING_MODEL: String(backendSettings.OPENAI_EMBEDDING_MODEL || '').trim(),
        OPENAI_EMBEDDING_API_URL: String(backendSettings.OPENAI_EMBEDDING_API_URL || '').trim(),
        OPENAI_API_URL: String(backendSettings.OPENAI_API_URL || '').trim(),
        RESUME_VARIANT_COUNT: String(backendSettings.RESUME_VARIANT_COUNT || '').trim(),
        CONTEXT_ENGINE_TOP_K: String(backendSettings.CONTEXT_ENGINE_TOP_K || '').trim(),
        PIPELINE_EXECUTION_MODE: String(backendSettings.PIPELINE_EXECUTION_MODE || '').trim(),
        PIPELINE_BROKER_URL: String(backendSettings.PIPELINE_BROKER_URL || '').trim(),
        PIPELINE_MAX_PARALLEL_WRITERS: String(backendSettings.PIPELINE_MAX_PARALLEL_WRITERS || '').trim(),
        PIPELINE_MAX_PARALLEL_REVIEWS: String(backendSettings.PIPELINE_MAX_PARALLEL_REVIEWS || '').trim(),
      };
      const keyTrimmed = String(openaiKeyInput || '').trim();
      if (clearOpenaiKey) payload.CLEAR_OPENAI_API_KEY = true;
      if (keyTrimmed) payload.OPENAI_API_KEY = keyTrimmed;

      const res = await fetch(`${API_BASE_URL}/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data?.success || !data?.settings) {
        throw new Error(data?.error || `Failed to save settings (${res.status})`);
      }
      setBackendSettings((prev) => ({ ...prev, ...data.settings }));
      setOpenaiKeyInput('');
      setClearOpenaiKey(false);
      setSettingsNotice('Settings saved');
      setLoadNotice('Settings saved');
      setTimeout(() => setLoadNotice(null), 2000);
      loadContextEngineStatus({ silent: true });
      loadBrokerStatus({ silent: true });
    } catch (e) {
      setSettingsError(e?.message || 'Failed to save settings');
    } finally {
      setSettingsSaving(false);
    }
  };

  useEffect(() => {
    if (activeView !== 'settings') return;
    loadBackendSettings();
    loadContextEngineStatus({ silent: true });
    loadBrokerStatus({ silent: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeView]);
  useEffect(() => {
    loadPromptJobsState();
    loadCookQueue({ silent: true });
    fetchApplications();
    loadSkillMap({ silent: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (activeView !== 'prompter') return;
    loadPromptJobsState({ silent: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeView]);
  useEffect(() => {
    if (activeView !== 'skillmap') return undefined;
    const timer = setTimeout(() => {
      loadSkillMap({ silent: Boolean(skillMapData) });
    }, 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeView, currentResumeJSONText]);
  useEffect(() => {
    if (!promptJobsStateReadyRef.current) return undefined;
    const timer = setTimeout(() => {
      savePromptJobsState(null, { silent: true });
    }, 400);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [promptJobs, promptJobsSeen, promptJobsFileName]);
  const hasActiveCookQueueItems = useMemo(
    () => cookQueueItems.some((item) => item.status === 'queued' || item.status === 'processing'),
    [cookQueueItems]
  );
  useEffect(() => {
    const shouldPoll = activeView === 'tracker' || activeView === 'prompter' || hasActiveCookQueueItems;
    if (!shouldPoll) return undefined;
    loadCookQueue({ silent: true });
    const timer = setInterval(() => {
      loadCookQueue({ silent: true });
    }, 4000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeView, hasActiveCookQueueItems]);
  useEffect(() => {
    if (activeView !== 'skillmap') return undefined;
    const timer = setInterval(() => {
      loadSkillMap({ silent: true });
    }, 8000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeView]);

  const normalizePromptJobs = (payload) => {
    const rows = Array.isArray(payload)
      ? payload
      : (payload && Array.isArray(payload.jobs) ? payload.jobs : null);
    if (!rows) {
      return { error: 'Expected a JSON array of job objects.' };
    }
    const normalized = rows.map((item, index) => {
      const rawSummary = (
        item?.skills_summary
        || item?.skillsSummary
        || item?.summary
        || (Array.isArray(item?.insights) ? item.insights.join('\n') : item?.insights)
      );
      const summary = String(rawSummary || '').trim();
      const description = String(item?.description || item?.job_description || '').trim();
      const rawStatus = String(item?.summaryStatus || item?.summary_status || '').trim().toLowerCase();
      const summaryStatus = summary
        ? 'done'
        : (description ? (rawStatus === 'loading' || rawStatus === 'error' ? rawStatus : 'idle') : 'skipped');
      return {
        key: String(item?.jobId || item?.id || index),
        jobId: String(item?.jobId || item?.id || ''),
        title: String(item?.title || item?.job_title || ''),
        company: String(item?.company || item?.company_name || ''),
        location: String(item?.location || ''),
        url: resolveApplicationLinkValue(
          String(item?.url || item?.jobLink || item?.application_link || ''),
          description
        ),
        description,
        summary,
        summaryStatus,
      };
    });
    return { rows: normalized };
  };

  const analyzePromptJobs = async (jobsOverride = null) => {
    const list = Array.isArray(jobsOverride) ? jobsOverride : promptJobs;
    if (!list.length) return [];
    if (promptJobsAnalyzing && !jobsOverride) return list;
    const runId = promptJobsRunIdRef.current + 1;
    promptJobsRunIdRef.current = runId;
    setPromptJobsAnalyzing(true);
    setPromptJobsError('');

    let working = list.map((job) => ({
      ...job,
      summaryStatus: job.summaryStatus === 'error' ? 'idle' : job.summaryStatus,
    }));
    const total = working.length;
    let doneCount = 0;
    setPromptJobsProgress({ done: 0, total });
    setPromptJobs(working);

    let failures = 0;
    for (let i = 0; i < working.length; i += 1) {
      if (promptJobsRunIdRef.current !== runId) return working;
      const current = working[i];
      const jdText = String(current.description || '').trim();
      if (!jdText) {
        if (current.summaryStatus !== 'done') {
          working[i] = { ...current, summaryStatus: 'skipped' };
          setPromptJobs([...working]);
        }
        doneCount += 1;
        setPromptJobsProgress({ done: doneCount, total });
        continue;
      }
      if (current.summary && current.summaryStatus === 'done') {
        doneCount += 1;
        setPromptJobsProgress({ done: doneCount, total });
        continue;
      }
      working[i] = { ...current, summaryStatus: 'loading' };
      setPromptJobs([...working]);
      try {
        const summary = await requestJdSkillsSummary(jdText);
        if (promptJobsRunIdRef.current !== runId) return working;
        working[i] = { ...working[i], summary, summaryStatus: 'done' };
      } catch (e) {
        failures += 1;
        working[i] = { ...working[i], summaryStatus: 'error' };
      }
      setPromptJobs([...working]);
      doneCount += 1;
      setPromptJobsProgress({ done: doneCount, total });
    }
    if (promptJobsRunIdRef.current !== runId) return working;
    if (failures) {
      setPromptJobsError(`Summary failed for ${failures} job${failures === 1 ? '' : 's'}. Check backend and OPENAI_API_KEY.`);
    }
    setPromptJobsAnalyzing(false);
    return working;
  };

  const buildPromptJobDescriptionText = (job) => {
    return String(job?.description || '').trim();
  };

  const enqueuePromptJobs = async (jobsToQueue, options = {}) => {
    const list = Array.isArray(jobsToQueue) ? jobsToQueue.filter(Boolean) : [];
    const {
      noticeLabel = 'pipeline',
      emptyError = 'No jobs were available to queue.',
      sourceJobs = null,
    } = options || {};
    if (!list.length) {
      setPromptJobsError(emptyError);
      return null;
    }
    if (enqueueCooking || promptJobsAnalyzing) return;
    setEnqueueCooking(true);
    setPromptJobsError('');
    try {
      let working = Array.isArray(sourceJobs) && sourceJobs.length ? sourceJobs : promptJobs;
      const needsAnalysis = working.some((job) => (
        list.some((candidate) => candidate.key === job.key)
        && String(job.description || '').trim()
        && !(String(job.summary || '').trim() && job.summaryStatus === 'done')
      ));
      if (needsAnalysis) {
        const analyzed = await analyzePromptJobs(working);
        if (Array.isArray(analyzed) && analyzed.length) {
          working = analyzed;
        }
      }
      const requestedKeys = new Set(list.map((job) => job.key));
      const selectedJobs = working.filter((job) => requestedKeys.has(job.key));
      if (!selectedJobs.length) {
        throw new Error(emptyError);
      }
      const queuedJobEntries = selectedJobs.map((job) => {
        const mergedResumeJson = mergeResumeJsonMetadata(currentResumeJSON, {
          company: job.company,
          job_title: job.title,
          application_id: job.jobId,
          application_link: job.url,
        });
        const item = {
          base_resume_json: mergedResumeJson,
          job_key: job.key,
          job_id: job.jobId,
          company: job.company,
          job_title: job.title,
          application_link: job.url,
          description: job.description,
          summary: job.summary,
          prompt: buildPromptWithExtras(
            buildPromptJobDescriptionText(job),
            String(job.summary || '').trim(),
            mergedResumeJson
          ),
        };
        return { job, item };
      }).filter((entry) => String(entry?.item?.prompt || '').trim());
      const items = queuedJobEntries.map((entry) => entry.item);
      if (!items.length) {
        throw new Error('No prompts could be built for the selected jobs.');
      }
      const queuedJobs = queuedJobEntries.map((entry) => entry.job);
      const res = await fetch(`${API_BASE_URL}/cook_queue/enqueue`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || `Cook queue failed (${res.status})`);
      }
      const queuedKeys = new Set(queuedJobs.map((job) => job.key));
      const nextJobs = working.filter((job) => !queuedKeys.has(job.key));
      const nextSeen = mergePromptJobsSeen(promptJobsSeen, queuedJobs);
      setPromptJobs(nextJobs);
      setPromptJobsProgress(getPromptJobsProgress(nextJobs));
      setPromptJobsSeen(nextSeen);
      setSelectedPromptJobs(new Set());
      savePromptJobsState(
        { file_name: promptJobsFileName, jobs: nextJobs, seen: nextSeen },
        { applyServerState: true, silent: true }
      );
      setLoadNotice(`Queued ${items.length} ${noticeLabel}${items.length === 1 ? '' : 's'}`);
      setTimeout(() => setLoadNotice(null), 2500);
      setCookQueueItems(Array.isArray(data.items) ? data.items : []);
      setCookQueueCounts({
        queued: Number(data?.counts?.queued || 0),
        processing: Number(data?.counts?.processing || 0),
        ready: Number(data?.counts?.ready || 0),
        error: Number(data?.counts?.error || 0),
      });
      return data;
    } catch (e) {
      setPromptJobsError(e?.message || 'Failed to queue jobs.');
      return null;
    } finally {
      setEnqueueCooking(false);
    }
  };

  const enqueueSelectedPromptJobs = async () => {
    const keySet = new Set(selectedPromptJobs);
    if (!keySet.size) {
      setPromptJobsError('Select at least one job to cook.');
      return;
    }
    const selectedJobs = promptJobs.filter((job) => keySet.has(job.key));
    return enqueuePromptJobs(selectedJobs, {
      noticeLabel: 'pipeline',
      emptyError: 'No selected jobs were available to queue.',
      sourceJobs: promptJobs,
    });
  };

  const enqueueAllPromptJobs = async (jobsOverride = null, { sourceLabel = 'job descriptions JSON' } = {}) => {
    const list = Array.isArray(jobsOverride) ? jobsOverride : promptJobs;
    return enqueuePromptJobs(list, {
      noticeLabel: 'pipeline',
      emptyError: `No jobs from the ${sourceLabel} were available to queue.`,
      sourceJobs: list,
    });
  };

  const enqueuePromptJobsSequentially = async (jobsToQueue, { sourceLabel = 'job descriptions JSON' } = {}) => {
    const initialJobs = Array.isArray(jobsToQueue) ? jobsToQueue.filter(Boolean) : [];
    if (!initialJobs.length) {
      setPromptJobsError(`No jobs from the ${sourceLabel} were available to queue.`);
      return null;
    }
    if (enqueueCooking || promptJobsAnalyzing) return null;
    setEnqueueCooking(true);
    setPromptJobsError('');
    let working = [...initialJobs];
    let seen = [...promptJobsSeen];
    let lastQueueResponse = null;
    let queuedCount = 0;
    let failureCount = 0;
    setPromptJobsProgress({ done: 0, total: initialJobs.length });
    try {
      for (let index = 0; index < initialJobs.length; index += 1) {
        const current = working.find((job) => job.key === initialJobs[index].key);
        if (!current) {
          setPromptJobsProgress({ done: index + 1, total: initialJobs.length });
          continue;
        }

        let job = { ...current };
        const jdText = String(job.description || '').trim();
        if (jdText && !(String(job.summary || '').trim() && job.summaryStatus === 'done')) {
          working = working.map((item) => (item.key === job.key ? { ...item, summaryStatus: 'loading' } : item));
          setPromptJobs([...working]);
          try {
            const summary = await requestJdSkillsSummary(jdText, 'prompt_json_auto_queue');
            job = { ...job, summary, summaryStatus: 'done' };
          } catch (e) {
            job = { ...job, summaryStatus: 'error' };
          }
          working = working.map((item) => (item.key === job.key ? job : item));
          setPromptJobs([...working]);
        }

        const mergedResumeJson = mergeResumeJsonMetadata(currentResumeJSON, {
          company: job.company,
          job_title: job.title,
          application_id: job.jobId,
          application_link: job.url,
        });
        const item = {
          base_resume_json: mergedResumeJson,
          job_key: job.key,
          job_id: job.jobId,
          company: job.company,
          job_title: job.title,
          application_link: job.url,
          description: job.description,
          summary: job.summary,
          prompt: buildPromptWithExtras(
            buildPromptJobDescriptionText(job),
            String(job.summary || '').trim(),
            mergedResumeJson
          ),
        };

        if (!String(item.prompt || '').trim()) {
          failureCount += 1;
          setPromptJobsProgress({ done: index + 1, total: initialJobs.length });
          continue;
        }

        try {
          const res = await fetch(`${API_BASE_URL}/cook_queue/enqueue`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ items: [item] }),
          });
          const data = await res.json();
          if (!res.ok || !data?.success) {
            throw new Error(data?.error || `Cook queue failed (${res.status})`);
          }
          lastQueueResponse = data;
          queuedCount += 1;
          working = working.filter((candidate) => candidate.key !== job.key);
          seen = mergePromptJobsSeen(seen, [job]);
          setPromptJobs([...working]);
          setPromptJobsSeen(seen);
          setCookQueueItems(Array.isArray(data.items) ? data.items : []);
          setCookQueueCounts({
            queued: Number(data?.counts?.queued || 0),
            processing: Number(data?.counts?.processing || 0),
            ready: Number(data?.counts?.ready || 0),
            error: Number(data?.counts?.error || 0),
          });
          savePromptJobsState(
            { file_name: promptJobsFileName, jobs: working, seen },
            { applyServerState: true, silent: true }
          );
        } catch (e) {
          failureCount += 1;
          setPromptJobsError(e?.message || 'Failed to queue jobs.');
          working = working.map((candidate) => (
            candidate.key === job.key
              ? { ...candidate, summaryStatus: candidate.summaryStatus === 'loading' ? 'error' : candidate.summaryStatus }
              : candidate
          ));
          setPromptJobs([...working]);
        }
        setPromptJobsProgress({ done: index + 1, total: initialJobs.length });
      }
      setSelectedPromptJobs(new Set());
      if (queuedCount > 0) {
        setLoadNotice(`Queued ${queuedCount} pipeline${queuedCount === 1 ? '' : 's'} from ${sourceLabel}`);
        setTimeout(() => setLoadNotice(null), 2500);
      }
      if (failureCount > 0 && !queuedCount) {
        setPromptJobsError(`Failed to queue jobs from ${sourceLabel}.`);
      }
      return lastQueueResponse;
    } finally {
      setPromptJobsProgress({ done: 0, total: working.length });
      setEnqueueCooking(false);
    }
  };

  const loadPromptJobsFromFile = async (file) => {
    if (!file) return;
    promptJobsRunIdRef.current += 1;
    setPromptJobsAnalyzing(false);
    setPromptJobsError('');
    setPromptJobsProgress({ done: 0, total: 0 });
    setSelectedPromptJobs(new Set());
    setPromptJobsSeen([]);
    try {
      const text = await file.text();
      const json = JSON.parse(String(text || ''));
      const { rows, error } = normalizePromptJobs(json);
      if (!rows) {
        setPromptJobs([]);
        setPromptJobsFileName(file.name);
        setPromptJobsError(error || 'Invalid JSON format.');
        await savePromptJobsState({ file_name: file.name, jobs: [], seen: [] }, { applyServerState: true, silent: true });
        return;
      }
      const data = await savePromptJobsState(
        { file_name: file.name, jobs: rows, seen: [] },
        { applyServerState: true, silent: false }
      );
      if (!data) {
        applyPromptJobsState({ file_name: file.name, jobs: rows, seen: [] });
      }
      const { rows: nextRows } = normalizePromptJobs(data?.jobs || rows);
      const jobsForQueue = Array.isArray(nextRows) && nextRows.length ? nextRows : rows;
      setSelectedPromptJobs(new Set());
      if (jobsForQueue.length) {
        populatePromptJobFields(jobsForQueue[0], { summarize: false, markSeen: false });
      }
      await enqueuePromptJobsSequentially(jobsForQueue, { sourceLabel: 'loaded JD JSON' });
    } catch (err) {
      setPromptJobs([]);
      setPromptJobsFileName(file.name);
      setPromptJobsError('Invalid JSON file.');
    }
  };

  const removePromptJobsByKeys = (keys) => {
    const keySet = keys instanceof Set ? keys : new Set(keys || []);
    if (!keySet.size) return;
    setPromptJobs((prev) => {
      const next = prev.filter((item) => !keySet.has(item.key));
      setPromptJobsProgress(getPromptJobsProgress(next));
      return next;
    });
    setSelectedPromptJobs((prev) => {
      if (!prev.size) return prev;
      const next = new Set(prev);
      keySet.forEach((key) => next.delete(key));
      return next;
    });
  };

  const markPromptJobSeen = (job) => {
    if (!job) return;
    setPromptJobsSeen((prev) => mergePromptJobsSeen(prev, [job]));
    removePromptJobsByKeys([job.key]);
  };

  const unseePromptJob = (job) => {
    if (!job) return;
    setPromptJobsSeen((prev) => prev.filter((item) => item.key !== job.key));
    setPromptJobs((prev) => {
      const next = mergePromptJobs(prev, [job], { prepend: true });
      setPromptJobsProgress(getPromptJobsProgress(next));
      return next;
    });
  };

  const populatePromptJobFields = (job, { summarize = true, markSeen = false } = {}) => {
    if (!job) return;
    const rawDesc = String(job.description || '').trim();
    const link = resolveApplicationLinkValue(job.url, rawDesc);
    const jdText = buildPromptJobDescriptionText(job);
    setJobDesc(jdText);
    setJobCompany(String(job.company || '').trim());
    setJobTitle(String(job.title || '').trim());
    setApplicationId(String(job.jobId || '').trim());
    setApplicationLink(link);
    const summaryText = String(job.summary || '').trim();
    if (summaryText) {
      setJdSkillsSummary(summaryText);
      setJdSkillsStatus('ready');
      if (markSeen) {
        markPromptJobSeen(job);
      }
      return;
    }
    if (!rawDesc) {
      setJdSkillsSummary('');
      setJdSkillsStatus(null);
      if (markSeen) {
        markPromptJobSeen(job);
      }
      return;
    }
    setJdSkillsSummary('');
    if (markSeen) {
      markPromptJobSeen(job);
    }
    if (summarize) {
      summarizeJobDescription(rawDesc, 'prompt_list');
    } else {
      setJdSkillsStatus(null);
    }
  };

  const selectPromptJob = (job) => {
    populatePromptJobFields(job, { summarize: true, markSeen: true });
  };

  const togglePromptJobSelection = (key) => {
    setSelectedPromptJobs((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  // Auto-compile on changes (debounced) using effective LaTeX
  const effectiveLatex = useMemo(() => (overrideLatex != null ? overrideLatex : latexCode), [overrideLatex, latexCode]);
  useEffect(() => {
    const timer = setTimeout(() => {
      compilePDF();
    }, 1000);
    return () => clearTimeout(timer);
  }, [effectiveLatex]);

  const compilePDF = async (latexOverride = null) => {
    setIsCompiling(true);
    setCompileError(null);
    
    try {
      const response = await fetch(`${API_BASE_URL}/compile`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ latex: latexOverride != null ? latexOverride : (overrideLatex != null ? overrideLatex : latexCode) }),
      });
      
      const data = await response.json();
      
      if (data.success) {
        setPdfData(data.pdf);
      } else {
        setCompileError(data.error);
      }
    } catch (error) {
      setCompileError('Failed to connect to backend. Make sure Python server is running.');
    } finally {
      setIsCompiling(false);
    }
  };

  // While editing LaTeX, live-compile edits
  useEffect(() => {
    if (!isEditingLatex) return;
    const t = setTimeout(() => {
      compilePDF(customLatex);
    }, 600);
    return () => clearTimeout(t);
  }, [isEditingLatex, customLatex]);

  const handleCopy = () => {
    const text = (overrideLatex != null ? overrideLatex : latexCode);
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = () => {
    const text = (overrideLatex != null ? overrideLatex : latexCode);
    const blob = new Blob([text], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'resume.tex';
    a.click();
    URL.revokeObjectURL(url);
  };

  const copyFirstPageAsPNG = async () => {
    if (!pdfData || pngBusy) return;
    setPngBusy(true);
    try {
      const res = await fetch(`${API_BASE_URL}/pdf_to_png`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pdf_base64: pdfData }),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'PNG render failed');
      const b64 = data.png;
      const byteChars = atob(b64);
      const buf = new Uint8Array(byteChars.length);
      for (let i = 0; i < byteChars.length; i++) buf[i] = byteChars.charCodeAt(i);
      const blob = new Blob([buf], { type: 'image/png' });
      if (navigator.clipboard && window.ClipboardItem) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        setPngCopied(true);
        setTimeout(() => setPngCopied(false), 1500);
      } else {
        // Fallback: trigger a download
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'resume_page1.png';
        a.click();
        URL.revokeObjectURL(url);
      }
    } catch (e) {
      console.warn('Failed to copy PNG', e);
      alert('Could not copy PNG. Ensure backend is running and browser supports image clipboard.');
    } finally {
      setPngBusy(false);
    }
  };

  const handleDownloadPdf = () => {
    if (!pdfData) return;
    // Directly save to local folder via backend and log to CSV
    const sanitize = (s) => String(s || '').replace(/[^a-zA-Z0-9_.\- ]+/g, '').trim().replace(/\s+/g, '-');
    const dateStr = new Date().toISOString().slice(0, 10);
    const parts = [sanitize(getFirstName(name)), sanitize(jobCompany), sanitize(jobTitle), dateStr];
    const fileName = parts.filter(Boolean).join('-') + '.pdf';
      const meta = {
        company: jobCompany,
        job_title: jobTitle,
        application_id: applicationId,
        application_link: applicationLink,
        job_description: jobDesc,
        jd_skills_summary: jdSkillsSummary,
        generation_prompt: promptForCopy,
        personal: { name, email, phone, location, linkedin, github },
      };
    fetch(`${API_BASE_URL}/save_pdf`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pdf_base64: pdfData, file_name: fileName, meta, resume_json: currentResumeJSON }),
    })
      .then((res) => res.json())
      .then((res) => {
        if (res && res.success) {
          setLoadNotice(`Saved to folder and logged to CSV`);
          setTimeout(() => setLoadNotice(null), 3500);
          // refresh tracker data if open
          if (activeView === 'tracker') fetchApplications();
          if (activeView === 'skillmap') loadSkillMap({ silent: true });
        } else {
          setLoadNotice('Saved locally; CSV logging failed');
          setTimeout(() => setLoadNotice(null), 2500);
          console.warn('Local CSV logging failed', res);
        }
      })
      .catch((err) => {
        setLoadNotice('Backend unreachable; could not save');
        setTimeout(() => setLoadNotice(null), 2500);
        console.warn('Backend error while saving locally', err);
      });
  };

  const enableDynamicFromCurrent = () => {
    // Seed from DEFAULT_RESUME_JSON to ensure exact base values
    applyJsonToState(activeDefaultResumeJSON, { notice: null });
    setUseDynamic(true);
  };

  const restoreEditorSession = () => {
    const raw = readLocalStorage(STORAGE_KEYS.editorSession, '');
    if (!raw) return false;
    try {
      const parsed = JSON.parse(String(raw || ''));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
      if (!parsed.resume_json || typeof parsed.resume_json !== 'object' || Array.isArray(parsed.resume_json)) return false;
      applyJsonToState(parsed.resume_json, { notice: 'Restored autosaved draft' });
      setLoadedJsonName(String(parsed.loaded_json_name || 'Autosaved Draft'));
      setJobDesc(String(parsed.job_desc || ''));
      setJdSkillsSummary(String(parsed.jd_skills_summary || ''));
      setJobCompany(String(parsed.job_company || ''));
      setJobTitle(String(parsed.job_title || ''));
      setApplicationId(String(parsed.application_id || ''));
      setApplicationLink(String(parsed.application_link || ''));
      setEditorSessionSavedAt(String(parsed.saved_at || ''));
      const restoredView = String(parsed.active_view || '').trim();
      if (['editor', 'tracker', 'skillmap', 'prompter', 'settings'].includes(restoredView)) {
        setActiveView(restoredView);
      }
      setEditorSessionRestored(true);
      return true;
    } catch (e) {
      return false;
    }
  };

  // On first load, populate dynamic fields with the latest draft if present, otherwise default resume content.
  useEffect(() => {
    const restored = restoreEditorSession();
    if (!restored) {
      enableDynamicFromCurrent();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sectionOrderCard = (
    <div className="bg-white rounded-xl shadow-lg p-6 border border-gray-100">
      <div className="flex items-center justify-between mb-2">
        <h2 className="text-xl font-bold text-gray-800 flex items-center gap-2">
          <span className="text-2xl"></span> Sections & Inline Tools
        </h2>
        <span className="text-xs text-gray-500">Drag to reorder</span>
      </div>
      <p className="text-xs text-gray-500 mb-4">Reorder sections for PDF/JSON. Use ** ** to mark bold text in bullets.</p>
      <div className="space-y-2">
        {sectionOrder.map((sec, idx) => (
          <div
            key={sec}
            draggable
            onDragStart={() => handleSectionDragStart(sec)}
            onDragOver={(e) => handleSectionDragOver(e, sec)}
            onDrop={handleSectionDrop}
            onDragEnd={handleSectionDrop}
            className={`flex items-center justify-between px-3 py-2 border rounded-lg ${draggingSection === sec ? 'border-indigo-500 bg-indigo-50' : 'border-gray-200 bg-white'}`}
          >
            <div className="flex items-center gap-3">
              <span className="cursor-move text-gray-500 font-mono">::</span>
              <span className="font-semibold text-gray-800">{sectionLabels[sec]}</span>
            </div>
            <div className="flex gap-2">
              <label className="flex items-center gap-1 text-[11px] text-gray-600">
                <input
                  type="checkbox"
                  checked={!!manualPageBreaks[sec]}
                  onChange={() => setManualPageBreaks(prev => ({ ...prev, [sec]: !prev[sec] }))}
                />
                Break before
              </label>
              <button
                type="button"
                onClick={() => moveSectionByIndex(idx, -1)}
                className="text-xs px-2 py-1 border border-gray-200 rounded hover:bg-gray-50"
              >
                Up
              </button>
              <button
                type="button"
                onClick={() => moveSectionByIndex(idx, 1)}
                className="text-xs px-2 py-1 border border-gray-200 rounded hover:bg-gray-50"
              >
                Down
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );

  const layoutCard = (
    <div className="bg-white rounded-xl shadow-lg p-6 border border-gray-100">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-xl font-bold text-gray-800 flex items-center gap-2">
          <span className="text-2xl"></span> Layout Customization
        </h2>
        <div className="flex items-center gap-2">
          <button
            onClick={applyLayoutPreset}
            className="px-3 py-1.5 text-sm bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition"
            title="Apply the preferred layout preset"
          >
            Use Preferred
          </button>
          <button
            onClick={resetLayoutDefaults}
            className="px-3 py-1.5 text-sm bg-gray-100 text-gray-800 rounded-lg hover:bg-gray-200 transition"
            title="Reset layout controls to default"
          >
            Reset to Default
          </button>
        </div>
      </div>
      
      <div className="space-y-4">
        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-2">
            Top Margin: <span className="text-indigo-600">{topMargin}in</span>
          </label>
          <input
            type="range"
            min="0.1"
            max="1"
            step="0.05"
            value={topMargin}
            onChange={(e) => setTopMargin(parseFloat(e.target.value))}
            className="w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-indigo-600"
          />
        </div>
        
        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-2">
            Bottom Margin: <span className="text-indigo-600">{bottomMargin}in</span>
          </label>
          <input
            type="range"
            min="0.1"
            max="1"
            step="0.05"
            value={bottomMargin}
            onChange={(e) => setBottomMargin(parseFloat(e.target.value))}
            className="w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-indigo-600"
          />
        </div>
        
        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-2">
            Left Margin: <span className="text-indigo-600">{leftMargin}in</span>
          </label>
          <input
            type="range"
            min="0.1"
            max="1"
            step="0.05"
            value={leftMargin}
            onChange={(e) => setLeftMargin(parseFloat(e.target.value))}
            className="w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-indigo-600"
          />
        </div>
        
        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-2">
            Right Margin: <span className="text-indigo-600">{rightMargin}in</span>
          </label>
          <input
            type="range"
            min="0.1"
            max="1"
            step="0.05"
            value={rightMargin}
            onChange={(e) => setRightMargin(parseFloat(e.target.value))}
            className="w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-indigo-600"
          />
        </div>
        
        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-2">
            Section Spacing: <span className="text-indigo-600">{sectionSpacing}em</span>
          </label>
          <input
            type="range"
            min="0"
            max="2"
            step="0.1"
            value={sectionSpacing}
            onChange={(e) => setSectionSpacing(parseFloat(e.target.value))}
            className="w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-indigo-600"
          />
        </div>
        
        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-2">
            Bullet Spacing: <span className="text-indigo-600">{bulletSpacing}em</span>
          </label>
          <input
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={bulletSpacing}
            onChange={(e) => setBulletSpacing(parseFloat(e.target.value))}
            className="w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-indigo-600"
          />
        </div>
        
        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-2">
            Rule Thickness: <span className="text-indigo-600">{ruleThickness}pt</span>
          </label>
          <input
            type="range"
            min="0.1"
            max="2"
            step="0.1"
            value={ruleThickness}
            onChange={(e) => setRuleThickness(parseFloat(e.target.value))}
            className="w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-indigo-600"
          />
        </div>
        
        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-2">Name Size</label>
          <select
            value={nameSize}
            onChange={(e) => setNameSize(e.target.value)}
            className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
          >
            <option value="normalsize">Normal</option>
            <option value="large">Large</option>
            <option value="Large">Larger</option>
            <option value="LARGE">Very Large</option>
            <option value="huge">Huge</option>
          </select>
        </div>
      </div>
    </div>
  );

  const rephraseCard = (
    <div className="bg-white rounded-xl shadow-lg p-6 border border-gray-100">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-xl font-bold text-gray-800 flex items-center gap-2">
          <span className="text-2xl"></span> Rephrase Instruction
        </h2>
        <button
          onClick={() => setRephraseInstruction(getDefaultRephraseInstruction())}
          className="px-3 py-1.5 text-xs bg-gray-100 text-gray-800 rounded-lg hover:bg-gray-200 transition"
          title="Reset rephrase instruction to default"
        >
          Reset to Default
        </button>
      </div>
      <p className="text-xs text-gray-500 mb-3">
        Used by the Rephrase Selected action. You can include {'{max_chars}'} to reference the length target.
      </p>
      <textarea
        value={rephraseInstruction}
        onChange={(e) => setRephraseInstruction(e.target.value)}
        rows={4}
        className="w-full px-4 py-3 border border-gray-300 rounded-lg font-mono text-xs focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
        placeholder="Add custom rephrase instructions"
      />
      <div className="mt-3 flex items-center gap-2 flex-wrap">
        <button
          type="button"
          onClick={rephraseSelectedBullets}
          disabled={selectedBullets.size === 0 || isBatchRephrasing}
          className={`px-3 py-1.5 text-xs rounded-lg transition ${selectedBullets.size === 0 || isBatchRephrasing ? 'bg-gray-200 text-gray-500 cursor-not-allowed' : 'bg-slate-700 text-white hover:bg-slate-800'}`}
        >
          {isBatchRephrasing ? 'Rephrasing...' : `Rephrase Selected (${selectedBullets.size})`}
        </button>
        <button
          type="button"
          onClick={clearSelectedBullets}
          disabled={selectedBullets.size === 0 || isBatchRephrasing}
          className={`px-3 py-1.5 text-xs rounded-lg transition ${selectedBullets.size === 0 || isBatchRephrasing ? 'bg-gray-200 text-gray-500 cursor-not-allowed' : 'bg-gray-100 text-gray-800 hover:bg-gray-200'}`}
        >
          Clear Selection
        </button>
        <span className="text-xs text-gray-500">Selected: {selectedBullets.size}</span>
      </div>
    </div>
  );

  const skillMapView = (
    <div className="max-w-[95%] mx-auto px-6 py-6 space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {[
          {
            label: 'Claimed Now',
            value: skillMapData?.summary?.current_claimed || 0,
            tone: 'from-emerald-50 to-white border-emerald-200 text-emerald-700',
          },
          {
            label: 'Requested Skills',
            value: skillMapData?.summary?.requested_skills || 0,
            tone: 'from-sky-50 to-white border-sky-200 text-sky-700',
          },
          {
            label: 'High Priority Gaps',
            value: skillMapData?.summary?.high_priority_gaps || 0,
            tone: 'from-rose-50 to-white border-rose-200 text-rose-700',
          },
          {
            label: 'Tracked Snapshots',
            value: skillMapData?.summary?.resume_snapshots || 0,
            tone: 'from-amber-50 to-white border-amber-200 text-amber-700',
          },
        ].map((card) => (
          <div key={card.label} className={`rounded-xl border bg-gradient-to-br p-4 ${card.tone}`}>
            <div className="text-xs font-semibold uppercase tracking-wide">{card.label}</div>
            <div className="mt-3 text-3xl font-bold">{card.value}</div>
          </div>
        ))}
      </div>

      <div className="bg-white rounded-xl shadow-lg p-6 border border-gray-100 space-y-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <h2 className="text-xl font-bold text-gray-800">SkillMap</h2>
            <p className="text-sm text-gray-500 mt-1">
              Compare the skills your current resume claims against what recent job descriptions keep asking for.
            </p>
            {skillMapData?.generated_at && (
              <p className="text-xs text-gray-400 mt-2">Updated {skillMapData.generated_at}</p>
            )}
          </div>
          <button
            onClick={() => loadSkillMap()}
            disabled={skillMapLoading}
            className={`px-3 py-2 rounded-lg text-sm ${skillMapLoading ? 'bg-gray-200 text-gray-500 cursor-not-allowed' : 'bg-slate-800 text-white hover:bg-slate-900'}`}
          >
            {skillMapLoading ? 'Refreshing...' : 'Refresh SkillMap'}
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)_minmax(0,1fr)] gap-3">
          <input
            value={skillMapQuery}
            onChange={(e) => setSkillMapQuery(e.target.value)}
            className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
            placeholder="Search skills, categories, companies, or actions"
          />
          <select
            value={skillMapPriorityFilter}
            onChange={(e) => setSkillMapPriorityFilter(e.target.value)}
            className="px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
          >
            <option value="all">All priorities</option>
            <option value="high">High priority</option>
            <option value="medium">Medium priority</option>
            <option value="low">Low priority</option>
          </select>
          <select
            value={skillMapStatusFilter}
            onChange={(e) => setSkillMapStatusFilter(e.target.value)}
            className="px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
          >
            <option value="all">All statuses</option>
            <option value="gap">Gaps only</option>
            <option value="claimed">Claimed now</option>
            <option value="requested">Requested only</option>
            <option value="monitor">Monitor</option>
          </select>
        </div>

        {skillMapError && (
          <div className="text-sm text-red-600">{skillMapError}</div>
        )}

        {Array.isArray(skillMapData?.notes) && skillMapData.notes.length > 0 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
            <div className="text-sm font-semibold text-amber-900">Coverage Notes</div>
            <div className="mt-2 space-y-1">
              {skillMapData.notes.map((note, index) => (
                <p key={`${note}-${index}`} className="text-xs text-amber-900/80">{note}</p>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-4">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-rose-900">Priority To Build</h3>
              <span className="text-xs text-rose-700">{highPrioritySkillGaps.length} high, {mediumPrioritySkillGaps.length} medium</span>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {[...highPrioritySkillGaps, ...mediumPrioritySkillGaps].slice(0, 12).map((item) => (
                <div
                  key={`gap-${item.skill}`}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold ${item.priority === 'High' ? 'border-rose-300 bg-white text-rose-700' : 'border-amber-300 bg-white text-amber-700'}`}
                >
                  {item.skill} ({item.requested_count})
                </div>
              ))}
              {highPrioritySkillGaps.length + mediumPrioritySkillGaps.length === 0 && (
                <p className="text-xs text-rose-900/70">No repeated unclaimed skills are currently standing out.</p>
              )}
            </div>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-emerald-900">Currently Claimed</h3>
              <span className="text-xs text-emerald-700">{claimedSkillItems.length} tracked</span>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {claimedSkillItems.slice(0, 14).map((item) => (
                <div key={`claimed-${item.skill}`} className="rounded-full border border-emerald-300 bg-white px-3 py-1 text-xs font-semibold text-emerald-700">
                  {item.skill}
                </div>
              ))}
              {claimedSkillItems.length === 0 && (
                <p className="text-xs text-emerald-900/70">No recognized current claims yet.</p>
              )}
            </div>
          </div>
        </div>

        {Array.isArray(skillMapData?.categories) && skillMapData.categories.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {skillMapData.categories.map((category) => (
              <div key={category.category} className="rounded-full border border-gray-200 bg-gray-50 px-3 py-1 text-xs text-gray-700">
                {category.category}: {category.claimed_current} claimed, {category.gaps} gaps
              </div>
            ))}
          </div>
        )}

        <div className="overflow-x-auto border border-gray-200 rounded-xl">
          <table className="min-w-full text-sm">
            <thead className="bg-gray-50">
              <tr className="text-left text-gray-600">
                <th className="px-4 py-3 font-semibold">Skill</th>
                <th className="px-4 py-3 font-semibold">Requested</th>
                <th className="px-4 py-3 font-semibold">Claimed Now</th>
                <th className="px-4 py-3 font-semibold">History</th>
                <th className="px-4 py-3 font-semibold">Priority</th>
                <th className="px-4 py-3 font-semibold">Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredSkillMapItems.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-gray-500">
                    {skillMapLoading ? 'Building skill map...' : 'No skills matched the current filters.'}
                  </td>
                </tr>
              ) : (
                filteredSkillMapItems.map((item) => {
                  const requestedBy = Array.isArray(item?.sample_requested_by)
                    ? item.sample_requested_by
                        .filter(Boolean)
                        .slice(0, 2)
                        .map((sample) => [sample?.company, sample?.job_title].filter(Boolean).join(' '))
                        .filter(Boolean)
                    : [];
                  const claimedBy = Array.isArray(item?.sample_claimed_by)
                    ? item.sample_claimed_by
                        .filter(Boolean)
                        .slice(0, 2)
                        .map((sample) => [sample?.company, sample?.job_title].filter(Boolean).join(' '))
                        .filter(Boolean)
                    : [];
                  return (
                    <tr key={item.skill} className="border-t border-gray-200 align-top">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-gray-800">{item.skill}</div>
                        <div className="text-xs text-gray-500 mt-1">{item.category}</div>
                        {requestedBy.length > 0 && (
                          <div className="text-xs text-gray-500 mt-2">Seen in {requestedBy.join(', ')}</div>
                        )}
                        {claimedBy.length > 0 && (
                          <div className="text-xs text-gray-400 mt-1">Claimed in {claimedBy.join(', ')}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 font-semibold text-gray-700">{item.requested_count}</td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${item.claimed_current ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-100 text-gray-600'}`}>
                          {item.claimed_current ? 'Yes' : 'No'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-gray-700">{item.claimed_history_count}</td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${item.priority === 'High' ? 'bg-rose-100 text-rose-700' : item.priority === 'Medium' ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-700'}`}>
                          {item.priority}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-gray-700">{item.action}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );

  const dgraphBulletLines = splitBulletLines(dgraphBullets);
  const tcsBulletLines = splitBulletLines(tcsBullets);
  const project1BulletLines = splitBulletLines(project1Bullets);
  const project2BulletLines = splitBulletLines(project2Bullets);
  const getViewBadge = (view) => {
    if (view === 'prompter') {
      return queueActiveCount > 0 ? queueActiveCount : (readyCookQueueItems.length > 0 ? readyCookQueueItems.length : 0);
    }
    if (view === 'tracker') {
      return pendingApplicationsCount > 0 ? pendingApplicationsCount : (appliedApplicationsCount > 0 ? appliedApplicationsCount : 0);
    }
    if (view === 'skillmap') {
      return highPrioritySkillGaps.length;
    }
    return 0;
  };

  return (
      <div className="min-h-screen bg-gradient-to-br from-indigo-50 via-purple-50 to-pink-50 text-slate-900">
      {/* Header */}
      <div className="bg-white shadow-md border-b border-gray-200">
        <div className="max-w-7xl mx-auto px-6 py-4 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-3xl font-bold text-indigo-700">Job Buddy</h1>
              <p className="text-gray-600 text-sm mt-1">Edit your resume, live PDF preview, and tracker</p>
            </div>
            <div className="flex items-center gap-2">
              <div className="hidden md:flex rounded-lg border border-gray-200 bg-gray-50 overflow-hidden">
                {['editor', 'tracker', 'skillmap', 'prompter', 'settings'].map((view) => (
                  <button
                    key={view}
                    onClick={() => setActiveView(view)}
                    className={`px-3 py-2 text-sm capitalize flex items-center gap-2 ${activeView === view ? 'bg-indigo-600 text-white' : 'text-gray-700 hover:bg-gray-100'}`}
                  >
                    <span>{view === 'prompter' ? 'Prompt' : (view === 'settings' ? 'Settings' : (view === 'skillmap' ? 'SkillMap' : view))}</span>
                    {getViewBadge(view) > 0 && (
                      <span className={`inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${activeView === view ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'}`}>
                        {getViewBadge(view)}
                      </span>
                    )}
                  </button>
                ))}
              </div>
              <select
                className="md:hidden px-3 py-2 rounded-lg border border-gray-300 text-sm bg-white"
                value={activeView}
                onChange={(e) => setActiveView(e.target.value)}
              >
                <option value="editor">Editor</option>
                <option value="tracker">Tracker</option>
                <option value="skillmap">SkillMap</option>
                <option value="prompter">Prompt</option>
                <option value="settings">Settings</option>
              </select>
            </div>
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            {/* Hidden file input for JSON loading */}
            <input
              type="file"
              accept="application/json,.json"
              ref={fileInputRef}
              className="hidden"
              onChange={(e) => {
                const file = e.target.files && e.target.files[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = () => {
                  try {
                    const text = String(reader.result || '');
                    const json = JSON.parse(text);
                    setEditorSessionRestored(false);
                    applyJsonToState(json);
                    setLoadedJsonName(file.name);
                  } catch (err) {
                    alert('Invalid JSON file.');
                  }
                };
                reader.readAsText(file);
                // reset input so selecting same file again triggers change
                e.target.value = '';
              }}
            />
            <button
              onClick={() => fileInputRef.current && fileInputRef.current.click()}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 transition shadow"
              title="Load JSON and populate fields"
            >
              <Upload size={16} />
              Load JSON
            </button>
            <button
              onClick={startFreshEditorSession}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-600 text-white hover:bg-amber-700 transition shadow"
              title="Reset editor to default resume and clear current job context"
            >
              <RefreshCw size={16} />
              Start Fresh
            </button>
            <button
              onClick={handleDownloadPdf}
              disabled={!pdfData}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg transition shadow ${pdfData ? 'bg-indigo-600 text-white hover:bg-indigo-700' : 'bg-gray-200 text-gray-500 cursor-not-allowed'}`}
              title={pdfData ? 'Download compiled PDF' : 'PDF not ready yet'}
            >
              <Download size={16} />
              Download PDF
            </button>
            <button
              onClick={() => applicationLink && window.open(applicationLink, '_blank', 'noopener,noreferrer')}
              disabled={!applicationLink}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg transition shadow ${applicationLink ? 'bg-blue-600 text-white hover:bg-blue-700' : 'bg-gray-200 text-gray-500 cursor-not-allowed'}`}
              title={applicationLink ? 'Open application link' : 'Paste JSON with application_link to enable'}
            >
              <ExternalLink size={16} />
              Open Posting
            </button>
            <button
              onClick={copyJSON}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg transition shadow ${jsonCopied ? 'bg-emerald-600 text-white' : 'bg-slate-700 text-white hover:bg-slate-800'}`}
              title="Copy current editor state as JSON"
            >
              <Copy size={16} />
              {jsonCopied ? 'Copied!' : 'Copy JSON'}
            </button>
            {loadedJsonName && (
              <span className="text-xs text-gray-600 truncate max-w-[16rem]" title={loadedJsonName}>
                Loaded: {loadedJsonName}
              </span>
            )}
            {isCompiling && (
              <div className="flex items-center gap-2 text-indigo-600">
                <RefreshCw size={18} className="animate-spin" />
                <span className="text-sm">Compiling...</span>
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveView('prompter')}
              className="inline-flex items-center gap-2 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
            >
              <span className={`h-2 w-2 rounded-full ${queueActiveCount > 0 ? 'bg-indigo-500 animate-pulse' : 'bg-emerald-500'}`} />
              {queueActiveCount > 0 ? `${queueActiveCount} pipeline${queueActiveCount === 1 ? '' : 's'} running` : `${readyCookQueueItems.length} ready result${readyCookQueueItems.length === 1 ? '' : 's'}`}
            </button>
            <button
              type="button"
              onClick={() => setActiveView('tracker')}
              className="inline-flex items-center gap-2 rounded-full border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-medium text-sky-700 hover:bg-sky-100"
            >
              <span className="h-2 w-2 rounded-full bg-sky-500" />
              Tracker {pendingApplicationsCount} pending
            </button>
            <button
              type="button"
              onClick={() => setActiveView('skillmap')}
              className="inline-flex items-center gap-2 rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100"
            >
              <span className="h-2 w-2 rounded-full bg-amber-500" />
              SkillMap {highPrioritySkillGaps.length} high-priority gaps
            </button>
            <div className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium ${compileError ? 'border-rose-200 bg-rose-50 text-rose-700' : isCompiling ? 'border-indigo-200 bg-indigo-50 text-indigo-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>
              <span className={`h-2 w-2 rounded-full ${compileError ? 'bg-rose-500' : isCompiling ? 'bg-indigo-500 animate-pulse' : 'bg-emerald-500'}`} />
              {compileError ? 'PDF compile issue' : isCompiling ? 'Compiling PDF' : 'PDF ready'}
            </div>
            <div className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium ${editorSessionRestored ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-slate-200 bg-slate-50 text-slate-700'}`}>
              <span className={`h-2 w-2 rounded-full ${editorSessionRestored ? 'bg-emerald-500' : 'bg-slate-400'}`} />
              Draft saved {formatSessionTimestamp(editorSessionSavedAt)}
            </div>
          </div>
        </div>
      </div>

      {(loadNotice || compileError) && (
        <div className="fixed bottom-5 right-5 z-50 max-w-sm rounded-2xl border border-slate-200 bg-white/95 p-4 shadow-2xl backdrop-blur">
          <div className="flex items-start gap-3">
            <div className={`mt-0.5 h-2.5 w-2.5 rounded-full ${compileError ? 'bg-rose-500' : 'bg-emerald-500'}`} />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-slate-900">
                {compileError ? 'Compile feedback' : 'Status update'}
              </div>
              <div className={`mt-1 text-sm ${compileError ? 'text-rose-700' : 'text-slate-700'}`}>
                {compileError || loadNotice}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setLoadNotice(null);
                if (compileError) setCompileError(null);
              }}
              className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X size={16} />
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      {activeView === 'editor' ? (
      <div className="max-w-[95%] mx-auto px-6 py-6">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          
          {/* LEFT: Editor Controls */}
          <div className="space-y-4 overflow-y-auto" style={{maxHeight: 'calc(100vh - 140px)'}}>
            {isEditingLatex ? (
              <div className="bg-white rounded-xl shadow-lg p-6 border border-gray-100">
                <h2 className="text-xl font-bold text-gray-800 mb-3">Edit LaTeX</h2>
                <p className="text-xs text-gray-500 mb-3">Make direct edits to the LaTeX source. Preview updates live. Click Apply to use this LaTeX going forward.</p>
                <textarea
                  value={customLatex}
                  onChange={(e) => setCustomLatex(e.target.value)}
                  rows={28}
                  className="w-full px-4 py-3 border border-gray-300 rounded-lg font-mono text-sm focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition whitespace-pre"
                  spellCheck={false}
                />
                <div className="mt-3 flex gap-2">
                  <button
                    onClick={() => { setOverrideLatex(customLatex); setIsEditingLatex(false); }}
                    className="px-4 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition-all shadow"
                  >
                    Apply LaTeX
                  </button>
                  <button
                    onClick={() => setIsEditingLatex(false)}
                    className="px-4 py-2 bg-gray-100 text-gray-800 rounded-lg hover:bg-gray-200 transition-all"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (<>
            {/* Personal Info Card */}
            <div className="bg-white rounded-xl shadow-lg p-6 border border-gray-100">
              <h2 className="text-xl font-bold text-gray-800 mb-4 flex items-center gap-2">
                <span className="text-2xl"></span> Personal Information
              </h2>
              <div className="space-y-3">
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Full Name"
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
                />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email"
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
                />
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Phone"
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
                />
              <input
                type="url"
                value={linkedin}
                onChange={(e) => setLinkedin(e.target.value)}
                placeholder="LinkedIn URL"
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
              />
              <input
                type="url"
                value={github}
                onChange={(e) => setGithub(e.target.value)}
                placeholder="GitHub URL"
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
              />
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="Location"
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
                />
              </div>
            </div>

            {rephraseCard}

            {/* Dynamic Experience Editor */}
            {useDynamic && (
              <div className="bg-white rounded-xl shadow-lg p-6 border border-gray-100">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-xl font-bold text-gray-800 flex items-center gap-2">
                    <span className="text-2xl"></span> Experience 
                  </h2>
                  <button onClick={addExperience} className="flex items-center gap-2 text-emerald-700 hover:text-emerald-900" title="Add experience">
                    <PlusCircle size={20} /> Add
                  </button>
                </div>
                <div className="space-y-4">
                  {dynamicExperiences.map((e, idx) => {
                    const expBullets = String(e.bullets || '').split('\n').filter(Boolean);
                    return (
                    <div key={idx} className="border border-gray-200 rounded-lg p-4 relative">
                      <button
                        onClick={() => removeExperience(idx)}
                        className="absolute top-3 right-3 text-red-600 hover:text-red-700"
                        title="Remove this experience"
                      >
                        <Trash2 size={18} />
                      </button>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <input type="text" value={e.company} onChange={(ev) => updateExperience(idx, 'company', ev.target.value)} placeholder="Company" className="px-3 py-2 border rounded" />
                        <input type="text" value={e.role} onChange={(ev) => updateExperience(idx, 'role', ev.target.value)} placeholder="Role/Title" className="px-3 py-2 border rounded" />
                        <input type="text" value={e.location} onChange={(ev) => updateExperience(idx, 'location', ev.target.value)} placeholder="Location" className="px-3 py-2 border rounded" />
                        <div className="grid grid-cols-2 gap-2">
                          <input type="text" value={e.start} onChange={(ev) => updateExperience(idx, 'start', ev.target.value)} placeholder="Start" className="px-3 py-2 border rounded" />
                          <input type="text" value={e.end} onChange={(ev) => updateExperience(idx, 'end', ev.target.value)} placeholder="End" className="px-3 py-2 border rounded" />
                        </div>
                      </div>
                      <div className="mt-3 flex items-center justify-between">
                        <p className="text-xs text-gray-500">One bullet per field. Use \\% for percent and ** ** for bold.</p>
                        <button
                          type="button"
                          onClick={() => addExperienceBullet(idx)}
                          className="text-xs px-3 py-1 bg-emerald-50 text-emerald-700 rounded border border-emerald-200 hover:bg-emerald-100"
                        >
                          Add bullet
                        </button>
                      </div>
                      <div className="mt-2 space-y-2">
                        {expBullets.length === 0 && (
                          <p className="text-xs text-gray-500">No bullets yet.</p>
                        )}
                        {expBullets.map((bullet, bulletIdx) => {
                          const bulletKey = `exp-${idx}-${bulletIdx}`;
                          return (
                          <div key={bulletIdx} className="flex gap-2 items-start">
                            <label className="mt-2">
                              <input
                                type="checkbox"
                                checked={selectedBullets.has(bulletKey)}
                                onChange={() => toggleBulletSelection(bulletKey)}
                                disabled={isBatchRephrasing}
                                className="h-3.5 w-3.5"
                                aria-label="Select bullet for rephrase"
                              />
                            </label>
                            <textarea
                              ref={(el) => {
                                if (!experienceBulletRefs.current[idx]) experienceBulletRefs.current[idx] = [];
                                experienceBulletRefs.current[idx][bulletIdx] = el;
                              }}
                              value={bullet}
                              onChange={(ev) => updateExperienceBulletInline(idx, bulletIdx, ev.target.value)}
                              rows={2}
                              className="flex-1 px-3 py-2 border rounded font-mono text-sm"
                              placeholder={`Bullet ${bulletIdx + 1}`}
                            />
                            <button
                              type="button"
                              onClick={() => removeExperienceBullet(idx, bulletIdx)}
                              className="text-[11px] px-2 py-1 bg-red-50 text-red-700 rounded border border-red-200 hover:bg-red-100 self-start"
                            >
                              Remove
                            </button>
                          </div>
                        );
                        })}
                      </div>
                    </div>
                  );
                  })}
                  {dynamicExperiences.length === 0 && (
                    <p className="text-sm text-gray-500">No experience yet. Click Add to create one.</p>
                  )}
                </div>
              </div>
            )}

            {/* Static Projects (hidden in dynamic mode) */}
            {!useDynamic && (<>
            {/* Experience 1 Card */}
            <div className="bg-white rounded-xl shadow-lg p-6 border border-gray-100">
              <h2 className="text-xl font-bold text-gray-800 mb-2 flex items-center gap-2">
                <span className="text-2xl"></span> Acme Technologies
              </h2>
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs text-gray-500">One bullet per field. Use \% for percent and ** ** for bold.</p>
                <button
                  type="button"
                  onClick={() => setDgraphBullets(addBulletLine(dgraphBullets))}
                  className="text-xs px-3 py-1 bg-emerald-50 text-emerald-700 rounded border border-emerald-200 hover:bg-emerald-100"
                >
                  Add bullet
                </button>
              </div>
              <div className="space-y-2">
                {dgraphBulletLines.length === 0 && (
                  <p className="text-xs text-gray-500">No bullets yet.</p>
                )}
                {dgraphBulletLines.map((bullet, bulletIdx) => {
                  const bulletKey = `dgraph-${bulletIdx}`;
                  return (
                  <div key={bulletIdx} className="flex gap-2 items-start">
                    <label className="mt-2">
                      <input
                        type="checkbox"
                        checked={selectedBullets.has(bulletKey)}
                        onChange={() => toggleBulletSelection(bulletKey)}
                        disabled={isBatchRephrasing}
                        className="h-3.5 w-3.5"
                        aria-label="Select bullet for rephrase"
                      />
                    </label>
                    <textarea
                      ref={(el) => { dgraphBulletRefs.current[bulletIdx] = el; }}
                      value={bullet}
                      onChange={(ev) => setDgraphBullets(updateBulletLine(dgraphBullets, bulletIdx, ev.target.value))}
                      rows={2}
                      className="flex-1 px-3 py-2 border rounded font-mono text-sm"
                      placeholder={`Bullet ${bulletIdx + 1}`}
                    />
                    <button
                      type="button"
                      onClick={() => setDgraphBullets(removeBulletLine(dgraphBullets, bulletIdx))}
                      className="text-[11px] px-2 py-1 bg-red-50 text-red-700 rounded border border-red-200 hover:bg-red-100 self-start"
                    >
                      Remove
                    </button>
                  </div>
                );
                })}
              </div>
            </div>

            {/* Experience 2 Card */}
            <div className="bg-white rounded-xl shadow-lg p-6 border border-gray-100">
              <h2 className="text-xl font-bold text-gray-800 mb-2 flex items-center gap-2">
                <span className="text-2xl"></span> Northwind Solutions
              </h2>
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs text-gray-500">One bullet per field. Use \% for percent and ** ** for bold.</p>
                <button
                  type="button"
                  onClick={() => setTcsBullets(addBulletLine(tcsBullets))}
                  className="text-xs px-3 py-1 bg-emerald-50 text-emerald-700 rounded border border-emerald-200 hover:bg-emerald-100"
                >
                  Add bullet
                </button>
              </div>
              <div className="space-y-2">
                {tcsBulletLines.length === 0 && (
                  <p className="text-xs text-gray-500">No bullets yet.</p>
                )}
                {tcsBulletLines.map((bullet, bulletIdx) => {
                  const bulletKey = `tcs-${bulletIdx}`;
                  return (
                  <div key={bulletIdx} className="flex gap-2 items-start">
                    <label className="mt-2">
                      <input
                        type="checkbox"
                        checked={selectedBullets.has(bulletKey)}
                        onChange={() => toggleBulletSelection(bulletKey)}
                        disabled={isBatchRephrasing}
                        className="h-3.5 w-3.5"
                        aria-label="Select bullet for rephrase"
                      />
                    </label>
                    <textarea
                      ref={(el) => { tcsBulletRefs.current[bulletIdx] = el; }}
                      value={bullet}
                      onChange={(ev) => setTcsBullets(updateBulletLine(tcsBullets, bulletIdx, ev.target.value))}
                      rows={2}
                      className="flex-1 px-3 py-2 border rounded font-mono text-sm"
                      placeholder={`Bullet ${bulletIdx + 1}`}
                    />
                    <button
                      type="button"
                      onClick={() => setTcsBullets(removeBulletLine(tcsBullets, bulletIdx))}
                      className="text-[11px] px-2 py-1 bg-red-50 text-red-700 rounded border border-red-200 hover:bg-red-100 self-start"
                    >
                      Remove
                    </button>
                  </div>
                );
                })}
              </div>
            </div>
            </>) }

            {/* Dynamic Projects Editor */}
            {useDynamic && (
              <div className="bg-white rounded-xl shadow-lg p-6 border border-gray-100">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-xl font-bold text-gray-800 flex items-center gap-2">
                    <span className="text-2xl"></span> Projects 
                  </h2>
                  <button onClick={addProject} className="flex items-center gap-2 text-emerald-700 hover:text-emerald-900" title="Add project">
                    <PlusCircle size={20} /> Add
                  </button>
                </div>
                <div className="space-y-4">
                  {dynamicProjects.map((p, idx) => {
                    const projBullets = String(p.bullets || '').split('\n').filter(Boolean);
                    return (
                    <div key={idx} className="border border-gray-200 rounded-lg p-4 relative">
                      <button
                        onClick={() => removeProject(idx)}
                        className="absolute top-3 right-3 text-red-600 hover:text-red-700"
                        title="Remove this project"
                      >
                        <Trash2 size={18} />
                      </button>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2 mb-2">
                        <input type="text" value={p.title} onChange={(ev) => updateProject(idx, 'title', ev.target.value)} placeholder="Project title" className="px-3 py-2 border rounded" />
                        <div className="grid grid-cols-2 gap-2">
                          <input type="text" value={p.start || ''} onChange={(ev) => updateProject(idx, 'start', ev.target.value)} placeholder="Start" className="px-3 py-2 border rounded" />
                          <input type="text" value={p.end || ''} onChange={(ev) => updateProject(idx, 'end', ev.target.value)} placeholder="End" className="px-3 py-2 border rounded" />
                        </div>
                      </div>
                      <div className="flex items-center justify-between">
                        <p className="text-xs text-gray-500">One bullet per field. Use ** ** for bold.</p>
                        <button
                          type="button"
                          onClick={() => addProjectBullet(idx)}
                          className="text-xs px-3 py-1 bg-emerald-50 text-emerald-700 rounded border border-emerald-200 hover:bg-emerald-100"
                        >
                          Add bullet
                        </button>
                      </div>
                      <div className="mt-2 space-y-2">
                        {projBullets.length === 0 && (
                          <p className="text-xs text-gray-500">No bullets yet.</p>
                        )}
                        {projBullets.map((bullet, bulletIdx) => {
                          const bulletKey = `proj-${idx}-${bulletIdx}`;
                          return (
                          <div key={bulletIdx} className="flex gap-2 items-start">
                            <label className="mt-2">
                              <input
                                type="checkbox"
                                checked={selectedBullets.has(bulletKey)}
                                onChange={() => toggleBulletSelection(bulletKey)}
                                disabled={isBatchRephrasing}
                                className="h-3.5 w-3.5"
                                aria-label="Select bullet for rephrase"
                              />
                            </label>
                            <textarea
                              ref={(el) => {
                                if (!projectBulletRefs.current[idx]) projectBulletRefs.current[idx] = [];
                                projectBulletRefs.current[idx][bulletIdx] = el;
                              }}
                              value={bullet}
                              onChange={(ev) => updateProjectBulletInline(idx, bulletIdx, ev.target.value)}
                              rows={2}
                              className="flex-1 px-3 py-2 border rounded font-mono text-sm"
                              placeholder={`Bullet ${bulletIdx + 1}`}
                            />
                            <button
                              type="button"
                              onClick={() => removeProjectBullet(idx, bulletIdx)}
                              className="text-[11px] px-2 py-1 bg-red-50 text-red-700 rounded border border-red-200 hover:bg-red-100 self-start"
                            >
                              Remove
                            </button>
                          </div>
                        );
                        })}
                      </div>
                    </div>
                  );
                  })}
                  {dynamicProjects.length === 0 && (
                    <p className="text-sm text-gray-500">No projects yet. Click Add to create one.</p>
                  )}
                </div>
              </div>
            )}

            {!useDynamic && (<>
            {/* Project 1 Card */}
            <div className="bg-white rounded-xl shadow-lg p-6 border border-gray-100">
              <h2 className="text-xl font-bold text-gray-800 mb-3 flex items-center gap-2">
                <span className="text-2xl"></span> Project 1
              </h2>
              <input
                type="text"
                value={project1Title}
                onChange={(e) => setProject1Title(e.target.value)}
                placeholder="Project Title"
                className="w-full px-4 py-2 border border-gray-300 rounded-lg mb-3 focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
              />
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs text-gray-500">One bullet per field. Use ** ** for bold.</p>
                <button
                  type="button"
                  onClick={() => setProject1Bullets(addBulletLine(project1Bullets))}
                  className="text-xs px-3 py-1 bg-emerald-50 text-emerald-700 rounded border border-emerald-200 hover:bg-emerald-100"
                >
                  Add bullet
                </button>
              </div>
              <div className="space-y-2">
                {project1BulletLines.length === 0 && (
                  <p className="text-xs text-gray-500">No bullets yet.</p>
                )}
                {project1BulletLines.map((bullet, bulletIdx) => {
                  const bulletKey = `proj1-${bulletIdx}`;
                  return (
                  <div key={bulletIdx} className="flex gap-2 items-start">
                    <label className="mt-2">
                      <input
                        type="checkbox"
                        checked={selectedBullets.has(bulletKey)}
                        onChange={() => toggleBulletSelection(bulletKey)}
                        disabled={isBatchRephrasing}
                        className="h-3.5 w-3.5"
                        aria-label="Select bullet for rephrase"
                      />
                    </label>
                    <textarea
                      ref={(el) => { project1BulletRefs.current[bulletIdx] = el; }}
                      value={bullet}
                      onChange={(ev) => setProject1Bullets(updateBulletLine(project1Bullets, bulletIdx, ev.target.value))}
                      rows={2}
                      className="flex-1 px-3 py-2 border rounded font-mono text-sm"
                      placeholder={`Bullet ${bulletIdx + 1}`}
                    />
                    <button
                      type="button"
                      onClick={() => setProject1Bullets(removeBulletLine(project1Bullets, bulletIdx))}
                      className="text-[11px] px-2 py-1 bg-red-50 text-red-700 rounded border border-red-200 hover:bg-red-100 self-start"
                    >
                      Remove
                    </button>
                  </div>
                );
                })}
              </div>
            </div>

            {/* Project 2 Card */}
            <div className="bg-white rounded-xl shadow-lg p-6 border border-gray-100">
              <h2 className="text-xl font-bold text-gray-800 mb-3 flex items-center gap-2">
                <span className="text-2xl"></span> Project 2
              </h2>
              <input
                type="text"
                value={project2Title}
                onChange={(e) => setProject2Title(e.target.value)}
                placeholder="Project Title"
                className="w-full px-4 py-2 border border-gray-300 rounded-lg mb-3 focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
              />
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs text-gray-500">One bullet per field. Use ** ** for bold.</p>
                <button
                  type="button"
                  onClick={() => setProject2Bullets(addBulletLine(project2Bullets))}
                  className="text-xs px-3 py-1 bg-emerald-50 text-emerald-700 rounded border border-emerald-200 hover:bg-emerald-100"
                >
                  Add bullet
                </button>
              </div>
              <div className="space-y-2">
                {project2BulletLines.length === 0 && (
                  <p className="text-xs text-gray-500">No bullets yet.</p>
                )}
                {project2BulletLines.map((bullet, bulletIdx) => {
                  const bulletKey = `proj2-${bulletIdx}`;
                  return (
                  <div key={bulletIdx} className="flex gap-2 items-start">
                    <label className="mt-2">
                      <input
                        type="checkbox"
                        checked={selectedBullets.has(bulletKey)}
                        onChange={() => toggleBulletSelection(bulletKey)}
                        disabled={isBatchRephrasing}
                        className="h-3.5 w-3.5"
                        aria-label="Select bullet for rephrase"
                      />
                    </label>
                    <textarea
                      ref={(el) => { project2BulletRefs.current[bulletIdx] = el; }}
                      value={bullet}
                      onChange={(ev) => setProject2Bullets(updateBulletLine(project2Bullets, bulletIdx, ev.target.value))}
                      rows={2}
                      className="flex-1 px-3 py-2 border rounded font-mono text-sm"
                      placeholder={`Bullet ${bulletIdx + 1}`}
                    />
                    <button
                      type="button"
                      onClick={() => setProject2Bullets(removeBulletLine(project2Bullets, bulletIdx))}
                      className="text-[11px] px-2 py-1 bg-red-50 text-red-700 rounded border border-red-200 hover:bg-red-100 self-start"
                    >
                      Remove
                    </button>
                  </div>
                );
                })}
              </div>
            </div>
            </>) }

            {/* Static Skills (hidden when dynamic skills present or dynamic mode) */}
            {Object.keys(dynamicSkills || {}).length === 0 && !useDynamic && (
              <div className="bg-white rounded-xl shadow-lg p-6 border border-gray-100">
                <h2 className="text-xl font-bold text-gray-800 mb-4 flex items-center gap-2">
                  <span className="text-2xl"></span> Technical Skills
                </h2>
                <div className="space-y-3">
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">Languages</label>
                  <input
                    type="text"
                    value={languages}
                    onChange={(e) => setLanguages(e.target.value)}
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">AI/ML</label>
                  <input
                    type="text"
                    value={aiml}
                    onChange={(e) => setAiml(e.target.value)}
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">Cloud/Infrastructure</label>
                  <input
                    type="text"
                    value={cloud}
                    onChange={(e) => setCloud(e.target.value)}
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">Systems</label>
                  <input
                    type="text"
                    value={systems}
                    onChange={(e) => setSystems(e.target.value)}
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">Monitoring/Security</label>
                  <input
                    type="text"
                    value={monitoring}
                    onChange={(e) => setMonitoring(e.target.value)}
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
                  />
                </div>
              </div>
            </div>
            )}

            {/* Dynamic Skills Editor */}
            {(useDynamic || Object.keys(dynamicSkills || {}).length > 0) && (
              <div className="bg-white rounded-xl shadow-lg p-6 border border-gray-100">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-xl font-bold text-gray-800 flex items-center gap-2">
                    <span className="text-2xl"></span> Skills 
                  </h2>
                  <button onClick={addSkill} className="flex items-center gap-2 text-emerald-700 hover:text-emerald-900" title="Add skill category">
                    <PlusCircle size={20} /> Add
                  </button>
                </div>
                <div className="space-y-3">
                  {Object.entries(dynamicSkills || {}).map(([k, v]) => {
                    const tokens = parseSkillList(v);
                    const pending = skillNewValue[k] || '';
                    return (
                      <div key={k} className="space-y-2">
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={k}
                            onChange={(ev) => updateSkillKey(k, ev.target.value)}
                            placeholder="Category (e.g., Languages)"
                            className="px-3 py-2 border rounded w-64"
                          />
                          <button onClick={() => removeSkill(k)} className="text-red-600 hover:text-red-700" title="Remove category">
                            <Trash2 size={18} />
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {tokens.map((t) => (
                            <span key={t} className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs bg-indigo-50 text-indigo-700 border border-indigo-200">
                              {t}
                              <button className="ml-1 text-indigo-600 hover:text-indigo-900" onClick={() => removeSkillToken(k, t)} title="Remove">
                                <X size={14} />
                              </button>
                            </span>
                          ))}
                          <input
                            type="text"
                            value={pending}
                            onChange={(e) => setSkillNewValue(prev => ({ ...prev, [k]: e.target.value }))}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ',') {
                                e.preventDefault();
                                const val = e.currentTarget.value.replace(/,$/, '');
                                addSkillToken(k, val);
                              }
                            }}
                            onBlur={(e) => {
                              const val = e.currentTarget.value.trim();
                              if (val) addSkillToken(k, val);
                            }}
                            placeholder="Add skill (Enter)"
                            className="px-2 py-1 border rounded text-sm"
                          />
                        </div>
                        {tokens.length === 0 && (
                          <p className="text-xs text-gray-500">Add skills as chips; press Enter to add. Click × to remove.</p>
                        )}
                        <hr className="border-gray-200" />
                      </div>
                    );
                  })}
                  {Object.keys(dynamicSkills || {}).length === 0 && (
                    <p className="text-sm text-gray-500">No skill categories yet. Click Add to create one.</p>
                  )}
                </div>
              </div>
            )}

            {/* Dynamic Education Editor */}
            {useDynamic && (
              <div className="bg-white rounded-xl shadow-lg p-6 border border-gray-100">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-xl font-bold text-gray-800 flex items-center gap-2">
                    <span className="text-2xl"></span> Education 
                  </h2>
                  <button onClick={addEducation} className="flex items-center gap-2 text-emerald-700 hover:text-emerald-900" title="Add education">
                    <PlusCircle size={20} /> Add
                  </button>
                </div>
                <div className="space-y-4">
                  {dynamicEducation.map((e, idx) => (
                    <div key={idx} className="border border-gray-200 rounded-lg p-4 relative">
                      <button
                        onClick={() => removeEducation(idx)}
                        className="absolute top-3 right-3 text-red-600 hover:text-red-700"
                        title="Remove this education"
                      >
                        <Trash2 size={18} />
                      </button>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <input type="text" value={e.institution} onChange={(ev) => updateEducation(idx, 'institution', ev.target.value)} placeholder="Institution" className="px-3 py-2 border rounded" />
                        <input type="text" value={e.degree} onChange={(ev) => updateEducation(idx, 'degree', ev.target.value)} placeholder="Degree" className="px-3 py-2 border rounded" />
                        <input type="text" value={e.location} onChange={(ev) => updateEducation(idx, 'location', ev.target.value)} placeholder="Location" className="px-3 py-2 border rounded" />
                        <div className="grid grid-cols-2 gap-2">
                          <input type="text" value={e.start} onChange={(ev) => updateEducation(idx, 'start', ev.target.value)} placeholder="Start" className="px-3 py-2 border rounded" />
                          <input type="text" value={e.end} onChange={(ev) => updateEducation(idx, 'end', ev.target.value)} placeholder="End" className="px-3 py-2 border rounded" />
                        </div>
                        <input type="text" value={e.gpa} onChange={(ev) => updateEducation(idx, 'gpa', ev.target.value)} placeholder="GPA" className="px-3 py-2 border rounded" />
                      </div>
                      <p className="text-xs text-gray-500 mt-3">Relevant coursework (comma separated)</p>
                      <input type="text" value={Array.isArray(e.coursework) ? e.coursework.join(', ') : (e.coursework || '')} onChange={(ev) => updateEducation(idx, 'coursework', ev.target.value)} placeholder="Coursework" className="w-full mt-1 px-3 py-2 border rounded" />
                    </div>
                  ))}
                  {dynamicEducation.length === 0 && (
                  <p className="text-sm text-gray-500">No education yet. Click Add to create one.</p>
                )}
              </div>
            </div>
          )}
	            {sectionOrderCard}
	            {layoutCard}
	            {renderCookQueuePanel({
	              title: 'Cook Queue',
	              description: 'Finished resumes appear here above Paste JSON. Click one to load it into the editor.',
	            })}

	            {/* Paste JSON Card */}
	            <div className="bg-white rounded-xl shadow-lg p-6 border border-gray-100">
              <h2 className="text-xl font-bold text-gray-800 mb-3 flex items-center gap-2">
                <span className="text-2xl"></span> Paste JSON
              </h2>
              <p className="text-xs text-gray-500 mb-3">Paste resume JSON and click Apply. Common key variants are auto-mapped to the editor schema.</p>
              <textarea
                value={jsonText}
                onChange={(e) => setJsonText(e.target.value)}
                rows={8}
                className="w-full px-4 py-3 border border-gray-300 rounded-lg font-mono text-sm focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
                placeholder={`{
  "personal": { "name": "...", "email": "...", "phone": "...", "location": "...", "linkedin": "...", "github": "..." },
  "experience": [
    { "company": "...", "role": "...", "location": "...", "start": "...", "end": "...", "bullets": ["...", "..."] }
  ],
  "education": [
    { "institution": "...", "degree": "...", "gpa": "...", "location": "...", "start": "...", "end": "...", "coursework": ["...", "..."] }
  ],
  "projects": [
    { "title": "...", "start": "...", "end": "...", "bullets": ["...", "..."] }
  ],
  "skills": {
    "Languages": "...",
    "AI/ML": "...",
    "Cloud/Infrastructure": "...",
    "Systems": "...",
    "Monitoring/Security": "..."
  }
}`}
              />
              {jsonError && (
                <div className="mt-2 text-sm text-red-600">{jsonError}</div>
              )}
              <div className="mt-3 flex gap-2">
                <button
                  onClick={applyPastedJson}
                  className="flex items-center gap-2 px-4 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition-all shadow-md hover:shadow-lg"
                  title="Apply pasted JSON"
                >
                  <Upload size={18} />
                  Apply JSON
                </button>
                <button
                  onClick={() => { setJsonText(''); setJsonError(null); }}
                  className="px-4 py-2 bg-gray-100 text-gray-800 rounded-lg hover:bg-gray-200 transition-all"
                >
                  Clear
                </button>
                <button
                  onClick={() => { setIsEditingLatex(true); setCustomLatex(overrideLatex != null ? overrideLatex : latexCode); }}
                  className="px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition-all shadow-md hover:shadow-lg"
                >
                  Edit LaTeX
                </button>
              </div>
              <div className="mt-6">
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-md font-semibold text-gray-800">Current JSON (live)</h3>
                  <button
                    onClick={copyJSON}
                    className={`flex items-center gap-2 px-3 py-1.5 rounded ${jsonCopied ? 'bg-emerald-600 text-white' : 'bg-slate-700 text-white hover:bg-slate-800'}`}
                    title="Copy current state as JSON"
                  >
                    <Copy size={16} /> {jsonCopied ? 'Copied!' : 'Copy'}
                  </button>
                </div>
                <textarea
                  readOnly
                  value={currentResumeJSONText}
                  rows={10}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg font-mono text-xs bg-gray-50"
                />
              </div>
              </div>
            </>)}
          </div>

          {/* RIGHT: PDF Preview */}
          <div className="lg:sticky lg:top-6 h-fit">
            <div className="bg-white rounded-xl shadow-2xl p-8 border border-gray-200">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-xl font-bold text-gray-800 flex items-center gap-2">
                  <span className="text-2xl"></span> PDF Preview
                </h2>
                <div className="text-sm text-gray-600 font-mono truncate max-w-[60%]" title={predictedPdfName}>
                  {predictedPdfName}
                </div>
              </div>
              
              {compileError && (
                <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded mb-4">
                  <p className="font-semibold">Compilation Error:</p>
                  <pre className="text-xs mt-2 overflow-auto">{compileError}</pre>
                </div>
              )}
              
              {pdfData ? (
                <iframe
                  src={`data:application/pdf;base64,${pdfData}`}
                  className="w-full border-2 border-gray-300 rounded"
                  style={{height: '80vh'}}
                  title="PDF Preview"
                />
              ) : (
                <div className="flex items-center justify-center h-96 bg-gray-100 rounded">
                  <div className="text-center">
                    <RefreshCw size={48} className="mx-auto text-gray-400 animate-spin mb-4" />
                    <p className="text-gray-600">Compiling PDF...</p>
                  </div>
                </div>
              )}
              <div className="mt-4 flex items-center gap-3">
                <button
                  onClick={copyFirstPageAsPNG}
                  disabled={!pdfData || pngBusy}
                  className={`flex items-center gap-2 px-4 py-2 rounded-lg transition-all shadow ${(!pdfData || pngBusy) ? 'bg-gray-200 text-gray-500 cursor-not-allowed' : (pngCopied ? 'bg-emerald-600 text-white' : 'bg-slate-700 text-white hover:bg-slate-800')}`}
                  title="Copy first PDF page as PNG"
                >
                  <Copy size={18} />
                  {pngCopied ? 'PNG Copied!' : (pngBusy ? 'Rendering…' : 'Copy first page PNG')}
                </button>
                <span className="text-xs text-gray-500">Copies only the first page as a PNG to your clipboard; falls back to download if clipboard not supported.</span>
              </div>
            </div>
          </div>
        </div>
      </div>
      ) : activeView === 'tracker' ? (
      <div className="max-w-[95%] mx-auto px-6 py-6">
        <div className="bg-white rounded-xl shadow-2xl p-6 border border-gray-200">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-2xl font-bold text-gray-800">Application Tracker</h2>
            <div className="flex gap-2">
              <input
                type="text"
                value={appsQuery}
                onChange={(e) => setAppsQuery(e.target.value)}
                placeholder="Search company, title, name, email"
                className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
              <button
                onClick={fetchApplications}
                className="px-3 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 text-sm"
                disabled={appsLoading}
                title="Refresh"
              >
                {appsLoading ? 'Refreshing…' : 'Refresh'}
              </button>
            </div>
          </div>
	          <div className="mb-4 rounded-xl border border-gray-200 bg-gradient-to-br from-slate-50 via-white to-slate-50 p-4">
	            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-sm font-semibold text-gray-800">Motivation</h3>
                <p className="text-xs text-gray-500">Set a daily target and watch today's apply streak climb.</p>
              </div>
              <div className="flex items-center gap-2">
                <label className="text-xs font-semibold text-gray-600">Target</label>
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={motivationTargetValue}
                  onChange={(e) => {
                    const next = Math.floor(Number(e.target.value));
                    setMotivationTarget(Number.isFinite(next) ? Math.max(0, next) : 0);
                  }}
                  className="w-24 px-2 py-1 border border-gray-300 rounded-lg text-sm"
                />
              </div>
            </div>
            <div className="mt-3">
              <div className="flex items-center justify-between text-xs text-gray-500">
                <span>{appliedTodayCount} applied today</span>
                <span>{motivationTargetValue > 0 ? `${motivationPercent}%` : 'Set a target'}</span>
              </div>
              <div className="mt-2 h-3 rounded-full bg-slate-200/70 overflow-hidden ring-1 ring-slate-200">
                <div
                  className={`h-full transition-all duration-700 ease-out ${motivationComplete ? 'bg-gradient-to-r from-emerald-500 via-lime-400 to-emerald-500' : 'bg-gradient-to-r from-indigo-500 via-blue-500 to-sky-400'}`}
                  style={{ width: `${motivationPercent}%` }}
                />
              </div>
              <div className="mt-2 flex items-center justify-between text-xs">
                <span className={motivationComplete ? 'text-emerald-700 font-semibold' : 'text-gray-600'}>
                  {motivationComplete ? 'Target reached. Keep the momentum.' : `${motivationRemaining} to go`}
                </span>
                {motivationTargetValue > 0 && (
                  <span className="text-gray-400">{appliedTodayCount}/{motivationTargetValue}</span>
                )}
	              </div>
	            </div>
	          </div>
	          {renderCookQueuePanel({
	            title: 'Cook Queue',
	            description: 'Ready resumes can be loaded straight into the editor and Paste JSON section.',
	          })}
	          {/* Tabs: Pending / Applied */}
	          <div className="mb-3">
            <div className="inline-flex rounded-lg overflow-hidden border border-gray-200 bg-gray-50">
              <button
                onClick={() => setAppsTab('pending')}
                className={`px-4 py-2 text-sm ${appsTab === 'pending' ? 'bg-indigo-600 text-white' : 'text-gray-700 hover:bg-gray-200'}`}
                title="Show applications not yet applied"
              >
                Pending ({(Array.isArray(apps) ? apps : []).filter(r => !r.applied).length})
              </button>
              <button
                onClick={() => setAppsTab('applied')}
                className={`px-4 py-2 text-sm border-l border-gray-200 ${appsTab === 'applied' ? 'bg-indigo-600 text-white' : 'text-gray-700 hover:bg-gray-200'}`}
                title="Show applied applications"
              >
                Applied ({(Array.isArray(apps) ? apps : []).filter(r => !!r.applied).length})
              </button>
            </div>
          </div>
          {appsError && (
            <div className="mb-3 text-sm text-red-600">{appsError}</div>
          )}
          {/* Copy/Export toolbar directly above the table */}
          <div className="mb-2 flex items-center justify-between">
            <div className="flex gap-2">
              <button
                onClick={copySelectedToClipboard}
                className="px-3 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 text-sm"
                title="Copy selected rows to clipboard as TSV for Google Sheets"
              >
                Copy Selected
              </button>
              <button
                onClick={deleteSelectedApplications}
                className="px-3 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 text-sm"
                title="Delete selected rows and their PDF files"
                disabled={deletingSelected}
              >
                {deletingSelected ? 'Deleting…' : 'Delete Selected'}
              </button>
              {/* Export to Google Sheets removed per preference for local CSV */}
              <label className="flex items-center gap-1 text-xs text-gray-600">
                <input type="checkbox" checked={includeHeaders} onChange={(e) => setIncludeHeaders(e.target.checked)} />
                Include headers
              </label>
            </div>
            <div className="text-xs text-gray-500">
              Selected: {Array.from(selectedPaths).length}
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="text-left border-b">
                  <th className="py-2 px-3">
                    <input
                      type="checkbox"
                      checked={allSelectedOnFilter}
                      ref={(el) => {
                        if (el) el.indeterminate = !allSelectedOnFilter && someSelectedOnFilter;
                      }}
                      onChange={toggleSelectAllFiltered}
                    />
                  </th>
                  {appsTableColumns.map((key) => (
                    <th key={key} className="py-2 px-3 cursor-pointer select-none" onClick={() => {
                      if (appsSortKey === key) setAppsSortDir(appsSortDir === 'asc' ? 'desc' : 'asc');
                      setAppsSortKey(key);
                    }}>
                      <div className="flex items-center gap-1">
                        <span className="capitalize">{key.replace('_',' ')}</span>
                        {appsSortKey === key && (
                          <span className="text-xs text-gray-500">{appsSortDir === 'asc' ? '▲' : '▼'}</span>
                        )}
                      </div>
                    </th>
                  ))}
                  <th className="py-2 px-3">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredSortedApps.length === 0 ? (
                  <tr><td colSpan={appsTableColumns.length + 2} className="py-6 text-center text-gray-500">No applications found.</td></tr>
                ) : (
                  filteredSortedApps.map((r) => {
                    const caseData = applicationCases[r.file_path] || null;
                    const caseError = applicationCaseErrors[r.file_path] || '';
                    const caseLoading = !!applicationCaseLoading[r.file_path];
                    const caseReviewing = !!applicationCaseReviewing[r.file_path];
                    const caseAsking = !!applicationCaseAsking[r.file_path];
                    const caseQuestionDraft = applicationCaseQuestionDrafts[r.file_path] || '';
                    const review = caseData?.review || null;
                    return (
                      <React.Fragment key={r.file_path}>
                        <tr
                          className={`border-b ${r.applied ? 'bg-green-50' : 'hover:bg-gray-50'}`}
                          onClick={() => startEditRemarks(r)}
                        >
                          <td className="py-2 px-3" onClick={(e) => e.stopPropagation()}>
                            <input type="checkbox" checked={selectedPaths.has(r.file_path)} onChange={() => toggleSelectRow(r)} />
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap">{r.timestamp}</td>
                          <td className="py-2 px-3 flex items-center gap-2">
                            {r.remarks && r.remarks.trim() ? (
                              <MessageSquare size={16} className="text-emerald-600" title="Has remarks" />
                            ) : (
                              <MessageSquare size={16} className="text-gray-300" title="No remarks" />
                            )}
                            <span className="truncate" title={r.company}>{r.company}</span>
                          </td>
                          <td className="py-2 px-3">{r.job_title}</td>
                          <td className="py-2 px-3">{r.name}</td>
                          <td className="py-2 px-3" onClick={(e) => e.stopPropagation()}>
                            <a href={`mailto:${r.email}`} className="text-indigo-600 hover:underline">{r.email}</a>
                          </td>
                          <td className="py-2 px-3" onClick={(e) => e.stopPropagation()}>
                            <input type="checkbox" checked={!!r.applied} onChange={(e) => toggleApplied(r, e.target.checked)} />
                          </td>
                          <td className="py-2 px-3" onClick={(e) => e.stopPropagation()}>
                            {r.application_link ? (
                              <button
                                type="button"
                                className="text-blue-600 hover:underline"
                                onClick={() => openApplicationLink(r)}
                                title="Open application link and copy resume"
                              >
                                Open
                              </button>
                            ) : ''}
                          </td>
                          <td className="py-2 px-3" onClick={(e) => e.stopPropagation()}>
                            {r.file_path ? (
                              <button
                                className="text-indigo-600 hover:underline"
                                title="Click to copy file name, double-click to open"
                                onClick={() => handleCopyFileName(r)}
                                onDoubleClick={() => openResumeFile(r)}
                              >
                                {fileNameFromPathTop(r.file_path)}
                              </button>
                            ) : ''}
                          </td>
                          <td className="py-2 px-3" onClick={(e) => e.stopPropagation()}>
                            <button className="text-red-600 hover:text-red-800" title="Delete" onClick={() => deleteApplication(r)}>
                              <Trash2 size={18} />
                            </button>
                          </td>
                        </tr>
                        {expandedRowPath === r.file_path && (
                          <tr className="bg-gray-50 border-b">
                            <td colSpan={appsTableColumns.length + 2} className="py-3 px-3">
                              <div className="space-y-4">
                                <div className="flex items-start gap-3">
                                  <MessageSquare size={18} className="mt-1 text-gray-500" />
                                  <div className="flex-1">
                                    <textarea
                                      value={remarksDraft}
                                      onChange={(e) => setRemarksDraft(e.target.value)}
                                      rows={3}
                                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                                      placeholder="Add remarks..."
                                    />
                                    <div className="mt-2 flex gap-2">
                                      <button
                                        className="px-3 py-1 bg-emerald-600 text-white rounded hover:bg-emerald-700 text-sm"
                                        onClick={() => saveRemarks(r)}
                                      >
                                        Save Remarks
                                      </button>
                                      <button
                                        className="px-3 py-1 bg-gray-100 text-gray-800 rounded hover:bg-gray-200 text-sm"
                                        onClick={() => setExpandedRowPath(null)}
                                      >
                                        Close
                                      </button>
                                    </div>
                                  </div>
                                </div>

                                <div className="rounded-xl border border-slate-200 bg-white p-4">
                                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                                    <div>
                                      <h4 className="text-sm font-semibold text-slate-800">Application Case</h4>
                                      <p className="text-xs text-slate-500 mt-1">
                                        JD {caseData?.job_description ? 'ready' : 'missing'} · Resume snapshot {caseData?.resume_json ? 'ready' : 'missing'} · Review {review ? 'ready' : 'not run'}
                                      </p>
                                      <p className="text-xs text-slate-500 mt-1">
                                        Use this after saving a loaded resume. Run ATS Review, then ask follow up questions like why this role fits, what is weak, or how to answer application prompts.
                                      </p>
                                    </div>
                                    <div className="flex flex-wrap gap-2">
                                      <button
                                        type="button"
                                        onClick={() => loadApplicationCase(r)}
                                        disabled={caseLoading}
                                        className={`px-3 py-1.5 rounded text-xs ${caseLoading ? 'bg-gray-200 text-gray-500 cursor-not-allowed' : 'bg-white border border-gray-300 text-gray-800 hover:bg-gray-50'}`}
                                      >
                                        {caseLoading ? 'Loading...' : 'Refresh Case'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => runApplicationCaseReview(r)}
                                        disabled={caseLoading || caseReviewing || !caseData?.job_description || !caseData?.resume_json}
                                        className={`px-3 py-1.5 rounded text-xs ${caseLoading || caseReviewing || !caseData?.job_description || !caseData?.resume_json ? 'bg-gray-200 text-gray-500 cursor-not-allowed' : 'bg-indigo-600 text-white hover:bg-indigo-700'}`}
                                      >
                                        {caseReviewing ? 'Reviewing...' : (review ? 'Refresh ATS Review' : 'Run ATS Review')}
                                      </button>
                                    </div>
                                  </div>

                                  {caseError && (
                                    <div className="mt-3 text-sm text-red-600">{caseError}</div>
                                  )}

                                  {caseData?.review && (
                                    <>
                                      <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-3">
                                        <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 p-3">
                                          <div className="text-xs font-semibold uppercase tracking-wide text-indigo-700">ATS Score</div>
                                          <div className="mt-2 text-2xl font-bold text-indigo-900">{review?.scores?.ats_score ?? '-'}</div>
                                        </div>
                                        <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3">
                                          <div className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Recruiter Fit</div>
                                          <div className="mt-2 text-2xl font-bold text-emerald-900">{review?.scores?.recruiter_fit_score ?? '-'}</div>
                                        </div>
                                        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                                          <div className="text-xs font-semibold uppercase tracking-wide text-slate-700">Interview Likelihood</div>
                                          <div className="mt-2 text-sm font-semibold text-slate-900">{review?.final_assessment?.interview_likelihood || 'Not stated'}</div>
                                        </div>
                                      </div>

                                      <div className="mt-4 grid grid-cols-1 lg:grid-cols-3 gap-4">
                                        <div>
                                          <h5 className="text-xs font-semibold uppercase tracking-wide text-gray-600">Strengths</h5>
                                          <div className="mt-2 space-y-2">
                                            {(Array.isArray(review?.strengths) ? review.strengths : []).slice(0, 4).map((item, index) => (
                                              <p key={`strength-${index}`} className="text-sm text-gray-700">{item}</p>
                                            ))}
                                          </div>
                                        </div>
                                        <div>
                                          <h5 className="text-xs font-semibold uppercase tracking-wide text-gray-600">Weaknesses</h5>
                                          <div className="mt-2 space-y-2">
                                            {(Array.isArray(review?.weaknesses) ? review.weaknesses : []).slice(0, 4).map((item, index) => (
                                              <p key={`weakness-${index}`} className="text-sm text-gray-700">{item}</p>
                                            ))}
                                          </div>
                                        </div>
                                        <div>
                                          <h5 className="text-xs font-semibold uppercase tracking-wide text-gray-600">Missing Keywords</h5>
                                          <div className="mt-2 flex flex-wrap gap-2">
                                            {(Array.isArray(review?.missing_keywords_or_concepts) ? review.missing_keywords_or_concepts : []).slice(0, 8).map((item) => (
                                              <span key={item} className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs text-amber-800">{item}</span>
                                            ))}
                                          </div>
                                        </div>
                                      </div>

                                      {review?.final_assessment?.summary && (
                                        <div className="mt-4 rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm text-gray-700">
                                          {review.final_assessment.summary}
                                        </div>
                                      )}

                                      {(Array.isArray(review?.rewrite_priorities) ? review.rewrite_priorities : []).length > 0 && (
                                        <div className="mt-4">
                                          <h5 className="text-xs font-semibold uppercase tracking-wide text-gray-600">Rewrite Priorities</h5>
                                          <div className="mt-2 space-y-2">
                                            {review.rewrite_priorities.slice(0, 3).map((item) => (
                                              <div key={`priority-${item.priority}`} className="rounded-lg border border-gray-200 bg-gray-50 p-3">
                                                <div className="text-sm font-semibold text-gray-800">{item.priority}. {item.change}</div>
                                                <div className="text-xs text-gray-600 mt-1">{item.why_it_matters}</div>
                                              </div>
                                            ))}
                                          </div>
                                        </div>
                                      )}
                                    </>
                                  )}

                                  {!caseData?.review && !caseError && (
                                    <div className="mt-4 rounded-lg border border-dashed border-gray-300 bg-gray-50 p-3 text-sm text-gray-600">
                                      Run ATS Review after the case has both a saved job description and a saved resume JSON snapshot.
                                    </div>
                                  )}

                                  <div className="mt-4 border-t border-gray-200 pt-4">
                                    <div className="flex items-center justify-between gap-3">
                                      <h5 className="text-sm font-semibold text-slate-800">Ask This Case</h5>
                                      <span className="text-xs text-slate-500">Drafts first person application answers or grounded analysis from the JD, resume JSON, and latest review</span>
                                    </div>
                                    <div className="mt-3 max-h-56 overflow-auto space-y-2 rounded-lg border border-gray-200 bg-gray-50 p-3">
                                      {(Array.isArray(caseData?.qa_history) ? caseData.qa_history : []).length === 0 ? (
                                        <p className="text-sm text-gray-500">No follow up questions yet.</p>
                                      ) : (
                                        (caseData.qa_history || []).map((entry, index) => (
                                          <div key={`${entry?.timestamp || 'msg'}-${index}`} className={`rounded-lg px-3 py-2 text-sm ${entry?.role === 'assistant' ? 'bg-white border border-indigo-100 text-slate-700' : 'bg-indigo-600 text-white'}`}>
                                            <div className="text-[11px] font-semibold uppercase tracking-wide opacity-80">{entry?.role === 'assistant' ? 'Case Answer' : 'Question'}</div>
                                            <div className="mt-1 whitespace-pre-wrap">{entry?.content}</div>
                                          </div>
                                        ))
                                      )}
                                    </div>
                                    <div className="mt-3 flex flex-col gap-2 lg:flex-row">
                                      <textarea
                                        value={caseQuestionDraft}
                                        onChange={(e) => setApplicationCaseQuestionDrafts((prev) => ({ ...prev, [r.file_path]: e.target.value }))}
                                        rows={3}
                                        className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm"
                                        placeholder="Ask something like: Why Benchling? Tell me about yourself. Or: Why is this resume weak for the role?"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => askApplicationCaseQuestion(r)}
                                        disabled={caseAsking || !String(caseQuestionDraft || '').trim() || !caseData?.job_description || !caseData?.resume_json}
                                        className={`px-4 py-2 rounded-lg text-sm ${caseAsking || !String(caseQuestionDraft || '').trim() || !caseData?.job_description || !caseData?.resume_json ? 'bg-gray-200 text-gray-500 cursor-not-allowed' : 'bg-slate-800 text-white hover:bg-slate-900'}`}
                                      >
                                        {caseAsking ? 'Asking...' : 'Ask Case'}
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
      </div>
      </div>
      ) : activeView === 'skillmap' ? (
      skillMapView
      ) : activeView === 'prompter' ? (
      <div className="max-w-[95%] mx-auto px-6 py-6">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* LEFT: Template + single JD */}
          <div className="bg-white rounded-xl shadow-lg p-6 border border-gray-100 space-y-4">
            <h2 className="text-xl font-bold text-gray-800">Prompt Builder</h2>
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-2">Generic Prompt Template</label>
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <button
                  onClick={() => {
                    setPromptTemplate(promptTemplateDefault);
                    setLoadNotice('Prompt template reset to default');
                    setTimeout(() => setLoadNotice(null), 2000);
                  }}
                  className="px-2.5 py-1 text-[11px] rounded border border-gray-300 bg-white text-gray-800 hover:bg-gray-50"
                >
                  Reset to Default
                </button>
                <button
                  onClick={() => {
                    const trimmed = String(promptTemplate || '').trim();
                    if (!trimmed) {
                      setLoadNotice('Template is empty; not set as default');
                      setTimeout(() => setLoadNotice(null), 2000);
                      return;
                    }
                    setPromptTemplateDefault(promptTemplate);
                    setLoadNotice('Default prompt template updated');
                    setTimeout(() => setLoadNotice(null), 2000);
                  }}
                  className="px-2.5 py-1 text-[11px] rounded border border-gray-300 bg-white text-gray-800 hover:bg-gray-50"
                >
                  Set as Default
                </button>
                <button
                  onClick={() => {
                    setPromptTemplateDefault(DEFAULT_PROMPT_TEMPLATE);
                    setPromptTemplate(DEFAULT_PROMPT_TEMPLATE);
                    setLoadNotice('Restored built-in prompt template');
                    setTimeout(() => setLoadNotice(null), 2000);
                  }}
                  className="px-2.5 py-1 text-[11px] rounded border border-gray-300 bg-white text-gray-800 hover:bg-gray-50"
                >
                  Restore Built-in
                </button>
              </div>
              <textarea
                value={promptTemplate}
                onChange={(e) => setPromptTemplate(e.target.value)}
                rows={12}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg font-mono text-xs"
                placeholder={`Write a template using {JD} and {RESUME_JSON} placeholders.\n\nExample:\nTask: Tailor resume JSON to the JD. Return JSON only.\n\nJD:\n{JD}\n\nResume:\n{RESUME_JSON}`}
              />
              <p className="text-[11px] text-gray-500 mt-1">
                Use placeholders: {`{JD}`} and {`{RESUME_JSON}`}. Defaults are saved locally.
              </p>
            </div>
            <div>
              <div className="flex items-center justify-between gap-3 mb-2">
                <label className="block text-sm font-semibold text-gray-700">Job Description</label>
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-1 text-[11px] text-gray-600">
                    <input
                      type="checkbox"
                      checked={autoSaveJD}
                      onChange={(e) => setAutoSaveJD(e.target.checked)}
                      className="accent-indigo-600"
                    />
                    Auto-save on paste
                  </label>
                  <button
                    onClick={() => saveJobDescription(jobDesc, 'manual')}
                    disabled={!String(jobDesc || '').trim() || jdSaveStatus === 'saving'}
                    className={`px-2.5 py-1 rounded text-xs border ${jdSaveStatus === 'saving' ? 'bg-gray-200 text-gray-500 border-gray-200' : 'bg-white text-gray-800 border-gray-300 hover:bg-gray-50'}`}
                  >
                    {jdSaveStatus === 'saving' ? 'Saving...' : 'Save JD'}
                  </button>
                  <button
                    onClick={() => summarizeJobDescription(jobDesc, 'manual')}
                    disabled={!String(jobDesc || '').trim() || jdSkillsStatus === 'loading'}
                    className={`px-2.5 py-1 rounded text-xs border ${jdSkillsStatus === 'loading' ? 'bg-gray-200 text-gray-500 border-gray-200' : 'bg-white text-gray-800 border-gray-300 hover:bg-gray-50'}`}
                  >
                    {jdSkillsStatus === 'loading' ? 'Analyzing...' : 'Summarize Skills'}
                  </button>
                </div>
              </div>
              <textarea
                value={jobDesc}
                onChange={handleJobDescChange}
                onPaste={handleJobDescPaste}
                rows={10}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg font-mono text-sm"
                placeholder="Paste job description here..."
              />
              {jdSaveStatus === 'saved' && (
                <p className="text-[11px] text-emerald-700 mt-1">
                  Saved{jdSavePath ? ` to ${jdSavePath}` : ''}.
                </p>
              )}
              {jdSaveStatus === 'error' && (
                <p className="text-[11px] text-red-600 mt-1">Save failed. Is the backend running?</p>
              )}
              <div className="mt-3">
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-sm font-semibold text-gray-700">Required Skills Summary</label>
                  <span className="text-[11px] text-gray-500">
                    {jdSkillsStatus === 'loading' ? 'Analyzing...' : jdSkillsStatus === 'error' ? 'Summary failed' : jdSkillsStatus === 'ready' ? 'Updated' : ''}
                  </span>
                </div>
                <textarea
                  readOnly
                  value={jdSkillsSummary}
                  rows={8}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg font-mono text-xs"
                  placeholder="Paste a job description to generate a skills summary..."
                />
              </div>
              <div className="mt-3">
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-sm font-semibold text-gray-700">Skills Summary Prompt</label>
                  <button
                    onClick={() => {
                      setJdSkillsInstruction(DEFAULT_JD_SKILLS_SUMMARY_PROMPT);
                      setLoadNotice('Skills summary prompt reset');
                      setTimeout(() => setLoadNotice(null), 2000);
                    }}
                    className="px-2.5 py-1 text-[11px] rounded border border-gray-300 bg-white text-gray-800 hover:bg-gray-50"
                  >
                    Reset to Default
                  </button>
                </div>
                <textarea
                  value={jdSkillsInstruction}
                  onChange={(e) => setJdSkillsInstruction(e.target.value)}
                  rows={4}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg font-mono text-xs"
                  placeholder="Customize how skills are extracted..."
                />
                <p className="text-[11px] text-gray-500 mt-1">
                  Used for Summarize Skills and JD JSON analysis. Saved locally.
                </p>
              </div>
            </div>
          </div>

          {/* RIGHT: Generated prompt */}
          <div className="bg-white rounded-xl shadow-lg p-6 border border-gray-100 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-gray-800">Generated Prompt</h3>
              <div className="flex items-center gap-2">
                <button
                  onClick={async () => { try { await navigator.clipboard.writeText(promptForCopy); setPromptCopied(true); setTimeout(()=>setPromptCopied(false),1500);} catch { window.prompt('Copy prompt:', promptForCopy);} }}
                  className={`flex items-center gap-2 px-3 py-1.5 rounded ${promptCopied ? 'bg-emerald-600 text-white' : 'bg-slate-700 text-white hover:bg-slate-800'}`}
                >
                  <Copy size={16} /> {promptCopied ? 'Copied!' : 'Copy Prompt'}
                </button>
	                <button
	                  onClick={cookResumeFromPrompt}
	                  disabled={isCooking || !String(promptForCopy || '').trim()}
	                  className={`flex items-center gap-2 px-3 py-1.5 rounded ${isCooking || !String(promptForCopy || '').trim() ? 'bg-gray-200 text-gray-500 cursor-not-allowed' : 'bg-amber-600 text-white hover:bg-amber-700'}`}
	                >
	                  <RefreshCw size={16} className={isCooking ? 'animate-spin' : ''} /> {isCooking ? 'QUEUEING...' : 'RUN PIPELINE'}
	                </button>
                <button
                  onClick={() => setActiveView('settings')}
                  className="px-3 py-1.5 rounded bg-indigo-600 text-white hover:bg-indigo-700 text-sm"
                >
                  Open Settings
                </button>
              </div>
            </div>
            <textarea
              readOnly
              value={promptForCopy}
              rows={20}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg font-mono text-xs"
            />
	            {cookError && (
	              <p className="text-xs text-red-600">{cookError}</p>
	            )}
	            {renderCookQueuePanel({
	              title: 'Pipeline Status',
	              description: 'Each run now generates multiple resume variants, scores them with three reviewers, revises the best one, and keeps the final improved result.',
	            })}
	            <div>
	              <h4 className="text-sm font-semibold text-gray-700 mb-1">Base Resume JSON (current)</h4>
	              <textarea readOnly value={baseResumeJSONText} rows={12} className="w-full px-3 py-2 border border-gray-300 rounded-lg font-mono text-xs" />
	            </div>
	          </div>
        </div>
        <div className="mt-6 bg-white rounded-xl shadow-lg p-6 border border-gray-100 space-y-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <h3 className="text-lg font-semibold text-gray-800">Prompt List from JD JSON</h3>
              <p className="text-xs text-gray-500">Load a JSON array of job descriptions and the app will immediately queue pipelines for every job, then move them into Seen.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="file"
                accept="application/json,.json"
                ref={promptJobsInputRef}
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files && e.target.files[0];
                  if (!file) return;
                  loadPromptJobsFromFile(file);
                  e.target.value = '';
                }}
              />
              <button
                onClick={() => promptJobsInputRef.current && promptJobsInputRef.current.click()}
                className="flex items-center gap-2 px-3 py-1.5 rounded bg-emerald-600 text-white hover:bg-emerald-700 text-xs"
              >
                <Upload size={14} />
                Load JD JSON
              </button>
              <button
                onClick={enqueueSelectedPromptJobs}
                disabled={!selectedPromptJobs.size || enqueueCooking || promptJobsAnalyzing}
                className={`flex items-center gap-2 px-3 py-1.5 rounded text-xs ${!selectedPromptJobs.size || enqueueCooking || promptJobsAnalyzing ? 'bg-gray-200 text-gray-500 cursor-not-allowed' : 'bg-amber-600 text-white hover:bg-amber-700'}`}
              >
                <RefreshCw size={14} className={enqueueCooking ? 'animate-spin' : ''} />
                {enqueueCooking ? 'Queueing...' : 'Queue Pipelines'}
              </button>
              <button
                onClick={() => removePromptJobsByKeys(selectedPromptJobs)}
                disabled={!selectedPromptJobs.size}
                className={`flex items-center gap-2 px-3 py-1.5 rounded text-xs ${!selectedPromptJobs.size ? 'bg-gray-200 text-gray-500 cursor-not-allowed' : 'bg-red-600 text-white hover:bg-red-700'}`}
              >
                <Trash2 size={14} />
                Delete Selected
              </button>
              <span className="text-[11px] text-gray-500">
                Loading a JD JSON now queues all listed jobs automatically.
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-gray-600">
            {promptJobsFileName ? (
              <span className="truncate max-w-[20rem]" title={promptJobsFileName}>
                Loaded: {promptJobsFileName} ({promptJobs.length} jobs)
              </span>
            ) : (
              <span>No JD JSON loaded.</span>
            )}
            {promptJobsProgress.total > 0 && (
              <span>
                Progress: {promptJobsProgress.done}/{promptJobsProgress.total}
              </span>
            )}
            <span>
              Queue: {cookQueueCounts.queued + cookQueueCounts.processing} active, {cookQueueCounts.ready} ready
            </span>
            {selectedPromptJobs.size > 0 && (
              <span>
                Selected: {selectedPromptJobs.size}
              </span>
            )}
            {promptJobsError && (
              <span className="text-red-600">{promptJobsError}</span>
            )}
          </div>
          <div className="space-y-3 max-h-[520px] overflow-auto">
            {promptJobs.length === 0 ? (
              <div className="text-sm text-gray-500">Load a JSON file to list job descriptions.</div>
            ) : (
              promptJobs.map((job) => {
                let statusLabel = 'Not analyzed';
                let statusClass = 'text-gray-500';
                if (job.summaryStatus === 'loading') {
                  statusLabel = 'Analyzing...';
                  statusClass = 'text-indigo-600';
                } else if (job.summaryStatus === 'done') {
                  statusLabel = 'Summary ready';
                  statusClass = 'text-emerald-600';
                } else if (job.summaryStatus === 'error') {
                  statusLabel = 'Summary failed';
                  statusClass = 'text-red-600';
                } else if (job.summaryStatus === 'skipped') {
                  statusLabel = 'No JD';
                  statusClass = 'text-amber-600';
                }
                const rawDesc = String(job.description || '').replace(/\s+/g, ' ').trim();
                const preview = rawDesc ? `${rawDesc.slice(0, 180)}${rawDesc.length > 180 ? '...' : ''}` : 'No description found.';
                const summaryPreview = String(job.summary || '').replace(/\s+/g, ' ').trim();
                return (
                  <div
                    key={job.key}
                    role="button"
                    tabIndex={0}
                    title="Click to load job details"
                    onClick={() => selectPromptJob(job)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        selectPromptJob(job);
                      }
                    }}
                    className="border border-gray-200 rounded-lg p-3 bg-gray-50 hover:bg-gray-100 cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <div className="flex items-start gap-3">
                      <input
                        type="checkbox"
                        checked={selectedPromptJobs.has(job.key)}
                        onChange={() => togglePromptJobSelection(job.key)}
                        onClick={(e) => e.stopPropagation()}
                        className="mt-1 h-4 w-4 accent-indigo-600"
                        aria-label="Select job"
                      />
                      <div className="flex-1">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <div className="text-sm font-semibold text-gray-800">
                              {job.title || 'Untitled role'}
                            </div>
                            <div className="text-xs text-gray-500">
                              {job.company || 'Unknown company'}
                              {job.location ? ` - ${job.location}` : ''}
                              {job.jobId ? ` - ${job.jobId}` : ''}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className={`text-[11px] font-semibold ${statusClass}`}>{statusLabel}</span>
                            <button
                              type="button"
                              className="p-2 rounded text-red-600 hover:text-red-800 hover:bg-red-50"
                              title="Delete job"
                              onClick={(e) => {
                                e.stopPropagation();
                                removePromptJobsByKeys([job.key]);
                              }}
                            >
                              <Trash2 size={18} />
                            </button>
                          </div>
                        </div>
                        <div className="mt-2 text-xs text-gray-600">
                          {preview}
                        </div>
                        {summaryPreview ? (
                          <div className="mt-2 text-[11px] text-gray-500">
                            Summary: {summaryPreview.slice(0, 180)}{summaryPreview.length > 180 ? '...' : ''}
                          </div>
                        ) : null}
                        {job.url ? (
                          <a
                            href={job.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] text-blue-600 hover:underline mt-1"
                            onClick={(e) => e.stopPropagation()}
                          >
                            Open posting
                          </a>
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
          <div className="border-t border-gray-200 pt-4">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold text-gray-800">Seen Jobs</h4>
              <span className="text-[11px] text-gray-500">{promptJobsSeen.length} seen</span>
            </div>
            {promptJobsSeen.length === 0 ? (
              <div className="text-sm text-gray-500 mt-2">No jobs seen yet.</div>
            ) : (
              <div className="space-y-2 mt-3 max-h-[260px] overflow-auto">
                {promptJobsSeen.map((job) => {
                  const rawDesc = String(job.description || '').replace(/\s+/g, ' ').trim();
                  const preview = rawDesc ? `${rawDesc.slice(0, 160)}${rawDesc.length > 160 ? '...' : ''}` : 'No description found.';
                  return (
                    <div
                      key={`seen-${job.key}`}
                      role="button"
                      tabIndex={0}
                      title="Click to load job details"
                      onClick={() => selectPromptJob(job)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          selectPromptJob(job);
                        }
                      }}
                      className="border border-gray-200 rounded-lg p-3 bg-white hover:bg-gray-50 cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="text-sm font-semibold text-gray-800">
                          {job.title || 'Untitled role'}
                        </div>
                        <button
                          type="button"
                          className="shrink-0 px-2 py-1 rounded border border-gray-300 bg-white text-[11px] text-gray-700 hover:bg-gray-50"
                          title="Move this job back into the active prompt list"
                          onClick={(e) => {
                            e.stopPropagation();
                            unseePromptJob(job);
                          }}
                        >
                          Unsee
                        </button>
                      </div>
                      <div className="text-xs text-gray-500">
                        {job.company || 'Unknown company'}
                        {job.location ? ` - ${job.location}` : ''}
                        {job.jobId ? ` - ${job.jobId}` : ''}
                      </div>
                      <div className="mt-2 text-xs text-gray-600">
                        {preview}
                      </div>
                      {job.url ? (
                        <a
                          href={job.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] text-blue-600 hover:underline mt-1"
                          onClick={(e) => e.stopPropagation()}
                        >
                          Open posting
                        </a>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
      ) : (
      <div className="max-w-[95%] mx-auto px-6 py-6">
        <div className="bg-white rounded-xl shadow-lg p-6 border border-gray-100 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-2xl font-bold text-gray-800">Settings</h2>
            <div className="flex items-center gap-2">
              <button
                onClick={loadBackendSettings}
                disabled={settingsLoading}
                className={`px-3 py-1.5 text-sm rounded border ${settingsLoading ? 'bg-gray-200 text-gray-500 border-gray-200' : 'bg-white text-gray-800 border-gray-300 hover:bg-gray-50'}`}
              >
                {settingsLoading ? 'Refreshing...' : 'Refresh'}
              </button>
              <button
                onClick={saveBackendSettings}
                disabled={settingsSaving}
                className={`px-3 py-1.5 text-sm rounded border ${settingsSaving ? 'bg-gray-200 text-gray-500 border-gray-200' : 'bg-indigo-600 text-white border-indigo-600 hover:bg-indigo-700'}`}
              >
                {settingsSaving ? 'Saving...' : 'Save Settings'}
              </button>
            </div>
          </div>

          <p className="text-sm text-gray-600">
            Configure backend paths, writer and reviewer models, context retrieval, pipeline variant count, and Google Sheets without editing env files.
          </p>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {[
              ['TAILORED_DIR', 'Tailored Directory'],
              ['CURRENT_DIR', 'Current Directory'],
              ['CURRENT_RESUME_FILE_NAME', 'Current Resume File Name'],
              ['JOB_DESC_PATH', 'Job Description CSV Path'],
              ['SHEETS_CREDENTIALS_PATH', 'Sheets Credentials Path'],
              ['GOOGLE_SHEETS_SPREADSHEET_ID', 'Sheets Spreadsheet ID'],
              ['GOOGLE_SHEETS_SPREADSHEET_NAME', 'Sheets Spreadsheet Name'],
              ['GOOGLE_SHEETS_PENDING_TAB', 'Sheets Pending Tab'],
              ['GOOGLE_SHEETS_APPLIED_TAB', 'Sheets Applied Tab'],
              ['OPENAI_MODEL', 'OpenAI Model'],
              ['OPENAI_WRITER_MODEL', 'OpenAI Writer Model'],
              ['OPENAI_REVIEW_MODEL', 'OpenAI Review Model'],
              ['OPENAI_EMBEDDING_MODEL', 'OpenAI Embedding Model'],
              ['OPENAI_EMBEDDING_API_URL', 'OpenAI Embedding API URL'],
              ['OPENAI_API_URL', 'OpenAI API URL'],
              ['RESUME_VARIANT_COUNT', 'Resume Variant Count'],
              ['CONTEXT_ENGINE_TOP_K', 'Context Engine Top K'],
              ['PIPELINE_EXECUTION_MODE', 'Pipeline Execution Mode'],
              ['PIPELINE_BROKER_URL', 'Pipeline Broker URL'],
              ['PIPELINE_MAX_PARALLEL_WRITERS', 'Pipeline Max Parallel Writers'],
              ['PIPELINE_MAX_PARALLEL_REVIEWS', 'Pipeline Max Parallel Reviews'],
            ].map(([fieldKey, label]) => (
              <label key={fieldKey} className="text-sm text-gray-700">
                <span className="block mb-1 font-medium">{label}</span>
                <input
                  type="text"
                  value={backendSettings[fieldKey] ?? ''}
                  onChange={(e) => setBackendSettings((prev) => ({ ...prev, [fieldKey]: e.target.value }))}
                  className="w-full px-3 py-2 border border-gray-300 rounded text-sm font-mono bg-white"
                />
              </label>
            ))}
          </div>

          <div className="border-t border-gray-200 pt-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold text-gray-800">Pipeline Broker</h3>
                <p className="text-xs text-gray-500">
                  Broker backed queue execution for parallel resume writing and review outside the Flask web process.
                </p>
              </div>
              <button
                onClick={() => loadBrokerStatus()}
                disabled={brokerLoading}
                className={`px-3 py-1.5 text-sm rounded border ${brokerLoading ? 'bg-gray-200 text-gray-500 border-gray-200' : 'bg-white text-gray-800 border-gray-300 hover:bg-gray-50'}`}
              >
                {brokerLoading ? 'Loading...' : 'Refresh Broker'}
              </button>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-4 gap-3">
              <div className="border border-gray-200 rounded-lg p-3 bg-gray-50">
                <div className="text-xs uppercase tracking-wide text-gray-500">Mode</div>
                <div className="mt-1 text-sm font-semibold text-gray-900">{brokerStatus?.execution_mode || backendSettings.PIPELINE_EXECUTION_MODE}</div>
              </div>
              <div className="border border-gray-200 rounded-lg p-3 bg-gray-50">
                <div className="text-xs uppercase tracking-wide text-gray-500">Broker Enabled</div>
                <div className="mt-1 text-sm font-semibold text-gray-900">{brokerStatus?.enabled ? 'yes' : 'no'}</div>
              </div>
              <div className="border border-gray-200 rounded-lg p-3 bg-gray-50">
                <div className="text-xs uppercase tracking-wide text-gray-500">Workers</div>
                <div className="mt-1 text-2xl font-semibold text-gray-900">{brokerStatus?.workers ?? 0}</div>
              </div>
              <div className="border border-gray-200 rounded-lg p-3 bg-gray-50">
                <div className="text-xs uppercase tracking-wide text-gray-500">Queue</div>
                <div className="mt-1 text-sm font-semibold text-gray-900 font-mono break-all">{brokerStatus?.queue_name || 'resume_pipeline'}</div>
              </div>
            </div>
            <p className="text-xs text-gray-500 break-all">
              Broker URL: {brokerStatus?.broker_url || backendSettings.PIPELINE_BROKER_URL}
            </p>
            {brokerStatus?.worker_names?.length ? (
              <div className="flex flex-wrap gap-2">
                {brokerStatus.worker_names.map((workerName) => (
                  <span key={workerName} className="px-2 py-1 rounded-full border border-gray-200 bg-gray-50 text-xs font-mono text-gray-700">
                    {workerName}
                  </span>
                ))}
              </div>
            ) : null}
            {brokerError && (
              <p className="text-sm text-red-600">{brokerError}</p>
            )}
          </div>

          <div className="border-t border-gray-200 pt-4 space-y-3">
            <h3 className="text-lg font-semibold text-gray-800">OpenAI Key</h3>
            <label className="text-sm text-gray-700 block">
              <span className="block mb-1 font-medium">OPENAI_API_KEY</span>
              <input
                type="password"
                autoComplete="new-password"
                value={openaiKeyInput}
                onChange={(e) => setOpenaiKeyInput(e.target.value)}
                placeholder={backendSettings.OPENAI_API_KEY_SET ? 'Stored on server (enter new key to rotate)' : 'Enter key to enable OpenAI features'}
                className="w-full px-3 py-2 border border-gray-300 rounded text-sm font-mono bg-white"
              />
            </label>
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input
                type="checkbox"
                checked={clearOpenaiKey}
                onChange={(e) => setClearOpenaiKey(e.target.checked)}
              />
              Clear stored OpenAI key on save
            </label>
            <p className="text-xs text-gray-500">
              Key status: {backendSettings.OPENAI_API_KEY_SET ? 'set on server' : 'not set'}. Leave key blank to keep current value.
            </p>
          </div>

          <div className="border-t border-gray-200 pt-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold text-gray-800">Context Engine</h3>
                <p className="text-xs text-gray-500">
                  Retrieval memory for the writer, reviewers, reviser, and application case Q and A.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => loadContextEngineStatus()}
                  disabled={contextEngineLoading}
                  className={`px-3 py-1.5 text-sm rounded border ${contextEngineLoading ? 'bg-gray-200 text-gray-500 border-gray-200' : 'bg-white text-gray-800 border-gray-300 hover:bg-gray-50'}`}
                >
                  {contextEngineLoading ? 'Loading...' : 'Refresh Index'}
                </button>
                <button
                  onClick={() => rebuildContextEngine({ full: true })}
                  disabled={contextEngineRebuilding}
                  className={`px-3 py-1.5 text-sm rounded border ${contextEngineRebuilding ? 'bg-gray-200 text-gray-500 border-gray-200' : 'bg-amber-600 text-white border-amber-600 hover:bg-amber-700'}`}
                >
                  {contextEngineRebuilding ? 'Rebuilding...' : 'Rebuild Index'}
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-4 gap-3">
              <div className="border border-gray-200 rounded-lg p-3 bg-gray-50">
                <div className="text-xs uppercase tracking-wide text-gray-500">Documents</div>
                <div className="mt-1 text-2xl font-semibold text-gray-900">{contextEngineStatus?.documents ?? 0}</div>
              </div>
              <div className="border border-gray-200 rounded-lg p-3 bg-gray-50">
                <div className="text-xs uppercase tracking-wide text-gray-500">Top K</div>
                <div className="mt-1 text-2xl font-semibold text-gray-900">{contextEngineStatus?.top_k ?? backendSettings.CONTEXT_ENGINE_TOP_K}</div>
              </div>
              <div className="border border-gray-200 rounded-lg p-3 bg-gray-50">
                <div className="text-xs uppercase tracking-wide text-gray-500">Embedding Model</div>
                <div className="mt-1 text-sm font-medium text-gray-900 break-all">{contextEngineStatus?.embedding_model || backendSettings.OPENAI_EMBEDDING_MODEL}</div>
              </div>
              <div className="border border-gray-200 rounded-lg p-3 bg-gray-50">
                <div className="text-xs uppercase tracking-wide text-gray-500">Bootstrap State</div>
                <div className="mt-1 text-sm font-medium text-gray-900">{contextEngineStatus?.bootstrapped ? 'ready' : 'not bootstrapped'}</div>
              </div>
            </div>
            <div className="border border-gray-200 rounded-lg p-3 bg-white space-y-2">
              <div className="text-sm font-medium text-gray-800">Indexed Document Kinds</div>
              {contextEngineStatus?.by_kind && Object.keys(contextEngineStatus.by_kind).length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
                  {Object.entries(contextEngineStatus.by_kind).map(([kind, count]) => (
                    <div key={kind} className="flex items-center justify-between rounded border border-gray-200 px-3 py-2 text-sm">
                      <span className="font-mono text-gray-700">{kind}</span>
                      <span className="text-gray-900 font-semibold">{count}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-gray-500">No indexed documents yet.</p>
              )}
              <p className="text-xs text-gray-500 break-all">
                DB Path: {contextEngineStatus?.db_path || 'Unavailable'}
              </p>
            </div>
            {contextEngineError && (
              <p className="text-sm text-red-600">{contextEngineError}</p>
            )}
          </div>

          <div className="border-t border-gray-200 pt-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-gray-800">Default Resume JSON</h3>
              <div className="flex items-center gap-2">
                <button
                  onClick={saveDefaultResumeJson}
                  className="px-3 py-1.5 text-sm rounded border bg-indigo-600 text-white border-indigo-600 hover:bg-indigo-700"
                >
                  Save Default
                </button>
                <button
                  onClick={resetDefaultResumeJsonToBuiltIn}
                  className="px-3 py-1.5 text-sm rounded border bg-white text-gray-800 border-gray-300 hover:bg-gray-50"
                >
                  Reset Built-in
                </button>
                <button
                  onClick={loadConfiguredDefaultIntoEditor}
                  className="px-3 py-1.5 text-sm rounded border bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700"
                >
                  Load In Editor
                </button>
              </div>
            </div>
            <p className="text-xs text-gray-500">
              Friend can paste their base resume JSON here. This becomes the default used when JSON input is empty and on initial editor load.
            </p>
            <textarea
              value={defaultResumeJsonText}
              onChange={(e) => {
                setDefaultResumeJsonText(e.target.value);
                if (defaultResumeJsonError) setDefaultResumeJsonError('');
              }}
              rows={14}
              className="w-full px-3 py-2 border border-gray-300 rounded text-xs font-mono bg-white"
            />
            {defaultResumeJsonError && (
              <p className="text-sm text-red-600">{defaultResumeJsonError}</p>
            )}
          </div>

          {settingsError && (
            <p className="text-sm text-red-600">{settingsError}</p>
          )}
          {settingsNotice && !settingsError && (
            <p className="text-sm text-emerald-700">{settingsNotice}</p>
          )}
        </div>
      </div>
      )}
    </div>
  );
}
