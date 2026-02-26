import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Copy, Download, RefreshCw, Upload, Trash2, PlusCircle, ExternalLink, MessageSquare, X } from 'lucide-react';

const DEFAULT_REPHRASE_MAX_CHARS = 180;
const DEFAULT_REPHRASE_INSTRUCTION_TEMPLATE = (
  'You rewrite a single resume bullet. Keep meaning, metrics, and any **bold** segments exactly. '
  + 'Output one sentence only, ASCII characters only, no bullet markers or quotes. '
  + 'Target <= {max_chars} characters to fit about two lines. '
  + 'Do not add new facts.'
);
const DEFAULT_PROMPT_TEMPLATE = `You are a senior resume writing assistant.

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
  OPENAI_MODEL: 'gpt-4o-mini',
  OPENAI_API_URL: 'https://api.openai.com/v1/chat/completions',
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
const getDefaultRephraseInstruction = (maxChars = DEFAULT_REPHRASE_MAX_CHARS) => (
  DEFAULT_REPHRASE_INSTRUCTION_TEMPLATE.split('{max_chars}').join(String(maxChars))
);
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000').replace(/\/+$/, '');

export default function ResumeEditor() {
  const [name, setName] = useState('Manas Ajay Peshwe');
  const [email, setEmail] = useState('manaspeshwe@gmail.com');
  const [phone, setPhone] = useState('+1 (510) 377-4680');
  const [linkedin, setLinkedin] = useState('https://www.linkedin.com/in/manas-peshwe/');
  const [github, setGithub] = useState('https://github.com/mpeshwe/');
  const [location, setLocation] = useState('Buffalo, NY');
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
  const [activeView, setActiveView] = useState('editor');
  // Prompt builder state
  const [promptTemplateDefault, setPromptTemplateDefault] = useState(() => (
    readLocalStorage(STORAGE_KEYS.promptTemplateDefault, DEFAULT_PROMPT_TEMPLATE)
  ));
  const [promptTemplate, setPromptTemplate] = useState(() => {
    const stored = readLocalStorage(STORAGE_KEYS.promptTemplate, null);
    if (stored !== null) return stored;
    return readLocalStorage(STORAGE_KEYS.promptTemplateDefault, DEFAULT_PROMPT_TEMPLATE);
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
  const [autoAnalyzePromptJobs, setAutoAnalyzePromptJobs] = useState(false);
  const [selectedPromptJobs, setSelectedPromptJobs] = useState(() => new Set());
  const [promptJobsSeen, setPromptJobsSeen] = useState([]);
  const promptJobsInputRef = useRef(null);
  const promptJobsRunIdRef = useRef(0);
  const [selectedBullets, setSelectedBullets] = useState(() => new Set());
  const [isBatchRephrasing, setIsBatchRephrasing] = useState(false);
  const [backendSettings, setBackendSettings] = useState(BACKEND_SETTINGS_DEFAULTS);
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsError, setSettingsError] = useState('');
  const [settingsNotice, setSettingsNotice] = useState('');
  const [openaiKeyInput, setOpenaiKeyInput] = useState('');
  const [clearOpenaiKey, setClearOpenaiKey] = useState(false);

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
    `Developed a domain-specific RAG chatbot, enhancing conversational AI quality and improving customer support outcomes based on internal evaluations.
Optimized RAG workflows with OCR, PII masking, vector indexing, and LangChain-based orchestration, improving response times and retrieval accuracy.
Created and deployed models across AWS environments; built APIs to streamline data ingestion and integrate with Large Language Model (LLM) pipelines.
Implemented comprehensive testing frameworks for AI model validation, achieving 50\% reduction in production bugs and ensuring reliable model performance across diverse datasets.
Built monitoring and alerting systems using Prometheus and Grafana, proactively identifying system bottlenecks and reducing downtime by 30\%.`
  );
  
  const [tcsBullets, setTcsBullets] = useState(
    `Built high-performance platforms on AWS (Lambda, SageMaker, DynamoDB), delivering scalable and reliable infrastructure for enterprise financial analytics.
Developed ML models with MLOps CI/CD pipelines, cutting training and deployment times by 30\% across 15+ workflows.
Automated document processing with AWS Textract/Comprehend, reducing manual workload by 80\% and accelerating compliance reporting.
Designed and implemented secure data pipelines with encryption and access controls, ensuring compliance with financial industry regulations and handling 50,000+ sensitive transactions daily.
Maintained comprehensive documentation and conducted knowledge transfer sessions, enabling seamless project handoffs and reducing onboarding time by 15 days.`
  );
  
  const [project1Title, setProject1Title] = useState('Multi-Model Training System with GRPO \\& Multi-View Fine-Tuning');
  const [project1Bullets, setProject1Bullets] = useState(
    `Built a distributed training system combining a 1.5B student, 7B reward model, and 14B meta-teacher, deployed on dual A100 GPUs with SGLang infrastructure.
Implemented Group Relative Policy Optimization (GRPO) with an adaptive feedback loop, yielding a 20\% relative lift on GSM8K (exact-match, pass@1) compared to a baseline fine-tune.
Engineered context engineering with 4-level adaptive scaffolding (Heavy, Medium, Light, Minimal), dynamically adjusting teaching intensity and achieving 50\% reduction in training failures.
Built a robust response normalization pipeline handling varied formats (JSON, Markdown, prose) and converting to PRM-compatible step-separated format, resolving model compatibility issues across 30,000+ training samples.`
  );
  
  const [project2Title, setProject2Title] = useState('JouleTrace: Energy Measurement and Profiling Framework');
  const [project2Bullets, setProject2Bullets] = useState(
    `Built JouleTrace, a microservice framework for reproducible energy and performance measurement of ML workloads, integrating Intel RAPL and PCM counters via a FastAPI interface for transparent reporting.
Enhanced reproducibility through deterministic scheduling, CPU pinning, and baseline subtraction, yielding stable, variance-bounded power readings across repeated trials.
Deployed asynchronous orchestration using Celery and Docker, enabling isolated experiment execution and automated large-batch profiling across heterogeneous nodes.
Added introspection and telemetry modules for full-system observability (CPU states, topology, resource timelines), enabling scalable benchmarking of model training efficiency and energy consumption.`
  );
  
  const [languages, setLanguages] = useState('Python, Go, Java, SQL, JavaScript');
  const [aiml, setAiml] = useState('PyTorch, TensorFlow, Hugging Face, LLM Fine-tuning, NLP, RAG Systems, LangChain, SGLang, Multi-Model Training');
  const [cloud, setCloud] = useState('AWS (SageMaker, Lambda, Bedrock, Textract, Comprehend), Docker, Kubernetes');
  const [systems, setSystems] = useState('Distributed Computing, Consensus Algorithms, Fault Tolerance, Raft Protocol');
  const [monitoring, setMonitoring] = useState('Prometheus, Grafana, Data Encryption, Access Controls');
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
            file_name: 'ManasPeshweResume.pdf',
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
    } catch (e) {
      alert('Failed to delete. Is backend running?');
    }
  };

  const startEditRemarks = (row) => {
    setExpandedRowPath(prev => (prev === row.file_path ? null : row.file_path));
    setRemarksDraft(String(row.remarks || ''));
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
      setExpandedRowPath(null);
    } catch (e) {
      alert('Failed to save remarks. Is backend running?');
    }
  };

  const applyJsonToState = (raw) => {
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

    setLoadNotice('JSON loaded');
    setTimeout(() => setLoadNotice(null), 2000);
    // Always dynamic mode
    setUseDynamic(true);
  };

  const applyPastedJson = () => {
    try {
      setJsonError(null);
      const raw = jsonText.trim();
      if (!raw) {
        // Empty field: load default/base resume
        applyJsonToState(activeDefaultResumeJSON);
        setLoadedJsonName('Default Resume');
        // Compile immediately on Apply action
        compilePDF();
        return;
      }
      const parsed = JSON.parse(raw);
      applyJsonToState(parsed);
      setLoadedJsonName('Pasted JSON');
      // Compile immediately on Apply action
      compilePDF();
    } catch (e) {
      setJsonError('Invalid JSON: ' + (e?.message || 'Unable to parse'));
    }
  };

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
      : `\\noindent \\large \\textbf{Dgraph Labs}\\normalsize \\hfill \\textbf{Sep, 2022 -- Jul, 2024}\\\\
Software Engineer \\hfill Palo Alto, CA
\\begin{itemize}${itemizeOptions}
${formatBullets(dgraphBullets)}
\\end{itemize}

\\vspace{${sectionSpacing}em}
\\noindent \\large \\textbf{Tata Consultancy Services}\\normalsize \\hfill \\textbf{Jul, 2021 -- Aug, 2022}\\\\
System Engineer \\hfill Pune, India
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
      : `\\textbf{University at Buffalo} \\hfill \\textbf{Aug, 2024 -- Dec, 2025}\\\\
\\textbf{Master of Science in Computer Science (AI/ML); GPA: 3.92/4.00} \\hfill Buffalo, NY\\\\
Relevant Coursework: Machine Learning, Cloud Computing, Distributed Systems, Data Intensive Computing, Operating Systems, Computer Security, Software Engineering`;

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
    const skillsLatex = skillsEntries.length
      ? skillsEntries
          .map(([k, v], i) => `\\noindent \\textbf{${texEscape(k)}:} ${texEscape(v)}${i < skillsEntries.length - 1 ? '\\\\' : ''}`)
          .join('\n')
      : `\\noindent \\textbf{Languages:} ${languages}\\\\\n\\noindent \\textbf{AI/ML:} ${aiml}\\\\\n\\noindent \\textbf{Cloud/Infrastructure:} ${cloud}\\\\\n\\noindent \\textbf{Systems:} ${systems}\\\\\n\\noindent \\textbf{Monitoring/Security:} ${monitoring}`;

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
  const buildExportJSON = () => {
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
            company: 'Dgraph Labs',
            role: 'Software Engineer',
            location: 'Palo Alto, CA',
            start: 'Sep, 2022',
            end: 'Jul, 2024',
            bullets: toArray(dgraphBullets),
          },
          {
            company: 'Tata Consultancy Services',
            role: 'System Engineer',
            location: 'Pune, India',
            start: 'Jul, 2021',
            end: 'Aug, 2022',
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
            institution: 'University at Buffalo',
            degree: 'Master of Science in Computer Science (AI/ML)',
            gpa: '3.92/4.00',
            location: 'Buffalo, NY',
            start: 'Aug, 2024',
            end: 'Dec, 2025',
            coursework: [
              'Machine Learning',
              'Cloud Computing',
              'Distributed Systems',
              'Data Intensive Computing',
              'Operating Systems',
              'Computer Security',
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

  const currentResumeJSONText = useMemo(
    () => JSON.stringify(currentResumeJSON, null, 2),
    [currentResumeJSON]
  );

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
        name: 'Manas Ajay Peshwe',
        email: 'manaspeshwe@gmail.com',
        phone: '+1 (510) 377-4680',
        location: 'Buffalo, NY',
        linkedin: 'https://www.linkedin.com/in/manas-peshwe/',
        github: 'https://github.com/mpeshwe/'
      },
      experience: [
        {
          company: 'Dgraph Labs',
          role: 'Software Engineer',
          location: 'Palo Alto, CA',
          start: 'Sep, 2022',
          end: 'Jul, 2024',
          bullets: toArray(`Developed a domain-specific RAG chatbot, enhancing conversational AI quality and improving customer support outcomes based on internal evaluations.
Optimized RAG workflows with OCR, PII masking, vector indexing, and LangChain-based orchestration, improving response times and retrieval accuracy.
Created and deployed models across AWS environments; built APIs to streamline data ingestion and integrate with Large Language Model (LLM) pipelines.
Implemented comprehensive testing frameworks for AI model validation, achieving 50% reduction in production bugs and ensuring reliable model performance across diverse datasets.
Built monitoring and alerting systems using Prometheus and Grafana, proactively identifying system bottlenecks and reducing downtime by 30%.`)
        },
        {
          company: 'Tata Consultancy Services',
          role: 'System Engineer',
          location: 'Pune, India',
          start: 'Jul, 2021',
          end: 'Aug, 2022',
          bullets: toArray(`Built high-performance platforms on AWS (Lambda, SageMaker, DynamoDB), delivering scalable and reliable infrastructure for enterprise financial analytics.
Developed ML models with MLOps CI/CD pipelines, cutting training and deployment times by 30% across 15+ workflows.
Automated document processing with AWS Textract/Comprehend, reducing manual workload by 80% and accelerating compliance reporting.
Designed and implemented secure data pipelines with encryption and access controls, ensuring compliance with financial industry regulations and handling 50,000+ sensitive transactions daily.
Maintained comprehensive documentation and conducted knowledge transfer sessions, enabling seamless project handoffs and reducing onboarding time by 15 days.`)
        }
      ],
      education: [
        {
          institution: 'University at Buffalo',
          degree: 'Master of Science in Computer Science (AI/ML)',
          gpa: '3.92/4.00',
          location: 'Buffalo, NY',
          start: 'Aug, 2024',
          end: 'Dec, 2025',
          coursework: [
            'Machine Learning',
            'Cloud Computing',
            'Distributed Systems',
            'Data Intensive Computing',
            'Operating Systems',
            'Computer Security',
            'Software Engineering'
          ]
        }
      ],
      projects: [
        {
          title: 'Multi-Model Training System with GRPO & Multi-View Fine-Tuning',
          start: '',
          end: '',
          bullets: toArray(`Built a distributed training system combining a 1.5B student, 7B reward model, and 14B meta-teacher, deployed on dual A100 GPUs with SGLang infrastructure.
Implemented Group Relative Policy Optimization (GRPO) with an adaptive feedback loop, yielding a 20% relative lift on GSM8K (exact-match, pass@1) compared to a baseline fine-tune.
Engineered context engineering with 4-level adaptive scaffolding (Heavy, Medium, Light, Minimal), dynamically adjusting teaching intensity and achieving 50% reduction in training failures.
Built a robust response normalization pipeline handling varied formats (JSON, Markdown, prose) and converting to PRM-compatible step-separated format, resolving model compatibility issues across 30,000+ training samples.`)
        },
        {
          title: 'JouleTrace: Energy Measurement and Profiling Framework',
          start: '',
          end: '',
          bullets: toArray(`Built JouleTrace, a microservice framework for reproducible energy and performance measurement of ML workloads, integrating Intel RAPL and PCM counters via a FastAPI interface for transparent reporting.
Enhanced reproducibility through deterministic scheduling, CPU pinning, and baseline subtraction, yielding stable, variance-bounded power readings across repeated trials.
Deployed asynchronous orchestration using Celery and Docker, enabling isolated experiment execution and automated large-batch profiling across heterogeneous nodes.
Added introspection and telemetry modules for full-system observability (CPU states, topology, resource timelines), enabling scalable benchmarking of model training efficiency and energy consumption.`)
        }
      ],
      skills: {
        Languages: 'Python, Go, Java, SQL, JavaScript',
        'AI/ML': 'PyTorch, TensorFlow, Hugging Face, LLM Fine-tuning, NLP, RAG Systems, LangChain, SGLang, Multi-Model Training',
        'Cloud/Infrastructure': 'AWS (SageMaker, Lambda, Bedrock, Textract, Comprehend), Docker, Kubernetes',
        Systems: 'Distributed Computing, Consensus Algorithms, Fault Tolerance, Raft Protocol',
        'Monitoring/Security': 'Prometheus, Grafana, Data Encryption, Access Controls'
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

  const loadConfiguredDefaultIntoEditor = () => {
    try {
      const parsed = JSON.parse(String(defaultResumeJsonText || '').trim());
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Default resume JSON must be a JSON object.');
      }
      setDefaultResumeJsonError('');
      applyJsonToState(parsed);
      setLoadedJsonName('Default Resume');
      setActiveView('editor');
      compilePDF();
    } catch (e) {
      setDefaultResumeJsonError(`Invalid JSON: ${e?.message || 'Unable to parse'}`);
    }
  };

  // Prompt Builder: use currently loaded/edited resume JSON as base.
  const baseResumeJSONText = useMemo(() => currentResumeJSONText, [currentResumeJSONText]);

  const buildPromptWithExtras = (jdInput, skillsSummaryInput) => {
    const jdText = String(jdInput || '').trim();
    const skillsText = String(skillsSummaryInput || '').trim();
    let promptText = '';
    try {
      promptText = String(promptTemplate || '')
        .replaceAll('{JD}', jdText || '[PASTE JOB DESCRIPTION HERE]')
        .replaceAll('{RESUME_JSON}', baseResumeJSONText);
    } catch {
      promptText = `${promptTemplate}\n\nJob Description:\n${jdText || '[PASTE JOB DESCRIPTION HERE]'}\n\nBase Resume JSON:\n${baseResumeJSONText}`;
    }
    const normalizedPrompt = String(promptText || '').trim();
    const additions = [];
    if (jdText && !normalizedPrompt.includes(jdText)) {
      const hasJDLabel = /job description/i.test(normalizedPrompt);
      additions.push(`${hasJDLabel ? '' : 'Job Description:\n'}${jdText}`);
    }
    if (skillsText && !normalizedPrompt.includes(skillsText)) {
      const hasSkillsLabel = /required skills summary|skills summary/i.test(normalizedPrompt);
      additions.push(`${hasSkillsLabel ? '' : 'Required Skills Summary:\n'}${skillsText}`);
    }
    if (baseResumeJSONText && !normalizedPrompt.includes(baseResumeJSONText)) {
      const hasBaseLabel = /base resume json/i.test(normalizedPrompt);
      additions.push(`${hasBaseLabel ? '' : 'Base Resume JSON:\n'}${baseResumeJSONText}`);
    }
    if (!additions.length) return normalizedPrompt;
    const prefix = normalizedPrompt ? `${normalizedPrompt}\n\n` : '';
    return `${prefix}${additions.join('\n\n')}`;
  };
  const promptForCopy = useMemo(
    () => buildPromptWithExtras(jobDesc, jdSkillsSummary),
    [promptTemplate, baseResumeJSONText, jobDesc, jdSkillsSummary]
  );

  const cookResumeFromPrompt = async () => {
    const promptText = String(promptForCopy || '').trim();
    if (!promptText) {
      setLoadNotice('Prompt is empty');
      setTimeout(() => setLoadNotice(null), 2000);
      return;
    }
    if (isCooking) return;
    setIsCooking(true);
    setCookError(null);
    try {
      const res = await fetch(`${API_BASE_URL}/resume/cook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: promptText }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || `Cook failed (${res.status})`);
      }
      if (!data?.json || typeof data.json !== 'object') {
        throw new Error('No resume JSON returned');
      }
      applyJsonToState(data.json);
      setJsonText(JSON.stringify(data.json, null, 2));
      setJsonError(null);
      setLoadedJsonName('Cooked from prompt');
      setActiveView('editor');
      setLoadNotice('Resume generated from prompt');
      setTimeout(() => setLoadNotice(null), 2000);
      compilePDF();
    } catch (e) {
      const msg = e?.message || 'Cook failed';
      setCookError(msg);
      setLoadNotice(msg);
      setTimeout(() => setLoadNotice(null), 2500);
    } finally {
      setIsCooking(false);
    }
  };

  const saveJobDescription = async (text, source = 'manual') => {
    const jdText = String(text || '').trim();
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
          application_link: applicationLink,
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

  const saveBackendSettings = async () => {
    if (settingsSaving) return;
    setSettingsSaving(true);
    setSettingsError('');
    setSettingsNotice('');
    try {
      const payload = {
        TAILORED_DIR: String(backendSettings.TAILORED_DIR || '').trim(),
        CURRENT_DIR: String(backendSettings.CURRENT_DIR || '').trim(),
        JOB_DESC_PATH: String(backendSettings.JOB_DESC_PATH || '').trim(),
        SHEETS_CREDENTIALS_PATH: String(backendSettings.SHEETS_CREDENTIALS_PATH || '').trim(),
        GOOGLE_SHEETS_SPREADSHEET_ID: String(backendSettings.GOOGLE_SHEETS_SPREADSHEET_ID || '').trim(),
        GOOGLE_SHEETS_SPREADSHEET_NAME: String(backendSettings.GOOGLE_SHEETS_SPREADSHEET_NAME || '').trim(),
        GOOGLE_SHEETS_PENDING_TAB: String(backendSettings.GOOGLE_SHEETS_PENDING_TAB || '').trim(),
        GOOGLE_SHEETS_APPLIED_TAB: String(backendSettings.GOOGLE_SHEETS_APPLIED_TAB || '').trim(),
        OPENAI_MODEL: String(backendSettings.OPENAI_MODEL || '').trim(),
        OPENAI_API_URL: String(backendSettings.OPENAI_API_URL || '').trim(),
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
    } catch (e) {
      setSettingsError(e?.message || 'Failed to save settings');
    } finally {
      setSettingsSaving(false);
    }
  };

  useEffect(() => {
    if (activeView !== 'settings') return;
    loadBackendSettings();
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
      const summaryStatus = summary ? 'done' : (description ? 'idle' : 'skipped');
      return {
        key: String(item?.jobId || item?.id || index),
        jobId: String(item?.jobId || item?.id || ''),
        title: String(item?.title || item?.job_title || ''),
        company: String(item?.company || item?.company_name || ''),
        location: String(item?.location || ''),
        url: String(item?.url || item?.jobLink || item?.application_link || ''),
        description,
        summary,
        summaryStatus,
      };
    });
    return { rows: normalized };
  };

  const analyzePromptJobs = async (jobsOverride = null) => {
    const list = Array.isArray(jobsOverride) ? jobsOverride : promptJobs;
    if (!list.length) return;
    if (promptJobsAnalyzing && !jobsOverride) return;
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
      if (promptJobsRunIdRef.current !== runId) return;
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
        if (promptJobsRunIdRef.current !== runId) return;
        working[i] = { ...working[i], summary, summaryStatus: 'done' };
      } catch (e) {
        failures += 1;
        working[i] = { ...working[i], summaryStatus: 'error' };
      }
      setPromptJobs([...working]);
      doneCount += 1;
      setPromptJobsProgress({ done: doneCount, total });
    }
    if (promptJobsRunIdRef.current !== runId) return;
    if (failures) {
      setPromptJobsError(`Summary failed for ${failures} job${failures === 1 ? '' : 's'}. Check backend and OPENAI_API_KEY.`);
    }
    setPromptJobsAnalyzing(false);
  };

  const loadPromptJobsFromFile = (file) => {
    if (!file) return;
    promptJobsRunIdRef.current += 1;
    setPromptJobsAnalyzing(false);
    setPromptJobsError('');
    setPromptJobsProgress({ done: 0, total: 0 });
    setSelectedPromptJobs(new Set());
    setPromptJobsSeen([]);
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = String(reader.result || '');
        const json = JSON.parse(text);
        const { rows, error } = normalizePromptJobs(json);
        if (!rows) {
          setPromptJobs([]);
          setPromptJobsFileName(file.name);
          setPromptJobsError(error || 'Invalid JSON format.');
          return;
        }
        setPromptJobs(rows);
        setPromptJobsFileName(file.name);
        const doneCount = rows.filter((job) => job.summaryStatus === 'done' && job.summary).length;
        setPromptJobsProgress({ done: doneCount, total: rows.length });
        if (autoAnalyzePromptJobs) {
          analyzePromptJobs(rows);
        }
      } catch (err) {
        setPromptJobs([]);
        setPromptJobsFileName(file.name);
        setPromptJobsError('Invalid JSON file.');
      }
    };
    reader.readAsText(file);
  };

  const removePromptJobsByKeys = (keys) => {
    const keySet = keys instanceof Set ? keys : new Set(keys || []);
    if (!keySet.size) return;
    setPromptJobs((prev) => prev.filter((item) => !keySet.has(item.key)));
    setSelectedPromptJobs((prev) => {
      if (!prev.size) return prev;
      const next = new Set(prev);
      keySet.forEach((key) => next.delete(key));
      return next;
    });
  };

  const markPromptJobSeen = (job) => {
    if (!job) return;
    setPromptJobsSeen((prev) => {
      const idx = prev.findIndex((item) => item.key === job.key);
      if (idx !== -1) {
        const next = [...prev];
        next[idx] = { ...next[idx], ...job };
        return next;
      }
      return [{ ...job }, ...prev];
    });
    removePromptJobsByKeys([job.key]);
  };

  const selectPromptJob = (job) => {
    if (!job) return;
    const rawDesc = String(job.description || '').trim();
    const link = String(job.url || '').trim();
    const jdText = [link ? `Application Link: ${link}` : '', rawDesc].filter(Boolean).join('\n\n');
    setJobDesc(jdText);
    setJobCompany(String(job.company || '').trim());
    setJobTitle(String(job.title || '').trim());
    setApplicationId(String(job.jobId || '').trim());
    setApplicationLink(link);
    markPromptJobSeen(job);
    const summaryText = String(job.summary || '').trim();
    if (summaryText) {
      setJdSkillsSummary(summaryText);
      setJdSkillsStatus('ready');
      return;
    }
    if (!rawDesc) {
      setJdSkillsSummary('');
      setJdSkillsStatus(null);
      return;
    }
    setJdSkillsSummary('');
    summarizeJobDescription(rawDesc, 'prompt_list');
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
        personal: { name, email, phone, location, linkedin, github },
      };
    fetch(`${API_BASE_URL}/save_pdf`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pdf_base64: pdfData, file_name: fileName, meta }),
    })
      .then((res) => res.json())
      .then((res) => {
        if (res && res.success) {
          setLoadNotice(`Saved to folder and logged to CSV`);
          setTimeout(() => setLoadNotice(null), 3500);
          // refresh tracker data if open
          if (activeView === 'tracker') fetchApplications();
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
    applyJsonToState(activeDefaultResumeJSON);
    setUseDynamic(true);
  };

  // On first load, populate dynamic fields with base resume content
  useEffect(() => {
    enableDynamicFromCurrent();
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

  const dgraphBulletLines = splitBulletLines(dgraphBullets);
  const tcsBulletLines = splitBulletLines(tcsBullets);
  const project1BulletLines = splitBulletLines(project1Bullets);
  const project2BulletLines = splitBulletLines(project2Bullets);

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
                {['editor', 'tracker', 'prompter', 'settings'].map((view) => (
                  <button
                    key={view}
                    onClick={() => setActiveView(view)}
                    className={`px-3 py-2 text-sm capitalize ${activeView === view ? 'bg-indigo-600 text-white' : 'text-gray-700 hover:bg-gray-100'}`}
                  >
                    {view === 'prompter' ? 'Prompt' : (view === 'settings' ? 'Settings' : view)}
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
            {loadNotice && (
              <span className="text-xs text-emerald-700">{loadNotice}</span>
            )}
          </div>
        </div>
      </div>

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
            {/* Dgraph Labs Card */}
            <div className="bg-white rounded-xl shadow-lg p-6 border border-gray-100">
              <h2 className="text-xl font-bold text-gray-800 mb-2 flex items-center gap-2">
                <span className="text-2xl"></span> Dgraph Labs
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

            {/* TCS Card */}
            <div className="bg-white rounded-xl shadow-lg p-6 border border-gray-100">
              <h2 className="text-xl font-bold text-gray-800 mb-2 flex items-center gap-2">
                <span className="text-2xl"></span> Tata Consultancy Services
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
                  filteredSortedApps.map((r, i) => (
                    <>
                    <tr
                      key={r.file_path + '-row'}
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
                      <tr key={r.file_path + '-remarks'} className="bg-gray-50 border-b">
                        <td colSpan={appsTableColumns.length + 2} className="py-3 px-3">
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
                                  Cancel
                                </button>
                              </div>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                    </>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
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
                  <RefreshCw size={16} className={isCooking ? 'animate-spin' : ''} /> {isCooking ? 'COOKING...' : 'COOK'}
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
              <p className="text-xs text-gray-500">Load a JSON array of job descriptions. Click a job to populate the Job Description, auto-summarize it, and move it to Seen.</p>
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
                onClick={() => removePromptJobsByKeys(selectedPromptJobs)}
                disabled={!selectedPromptJobs.size}
                className={`flex items-center gap-2 px-3 py-1.5 rounded text-xs ${!selectedPromptJobs.size ? 'bg-gray-200 text-gray-500 cursor-not-allowed' : 'bg-red-600 text-white hover:bg-red-700'}`}
              >
                <Trash2 size={14} />
                Delete Selected
              </button>
              <label className="flex items-center gap-1 text-[11px] text-gray-600">
                <input
                  type="checkbox"
                  checked={autoAnalyzePromptJobs}
                  onChange={(e) => setAutoAnalyzePromptJobs(e.target.checked)}
                  className="accent-indigo-600"
                />
                Auto-analyze on load
              </label>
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
                      className="border border-gray-200 rounded-lg p-3 bg-white"
                    >
                      <div className="text-sm font-semibold text-gray-800">
                        {job.title || 'Untitled role'}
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
            Configure backend paths, OpenAI, and Google Sheets without editing env files.
          </p>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {[
              ['TAILORED_DIR', 'Tailored Directory'],
              ['CURRENT_DIR', 'Current Directory'],
              ['JOB_DESC_PATH', 'Job Description CSV Path'],
              ['SHEETS_CREDENTIALS_PATH', 'Sheets Credentials Path'],
              ['GOOGLE_SHEETS_SPREADSHEET_ID', 'Sheets Spreadsheet ID'],
              ['GOOGLE_SHEETS_SPREADSHEET_NAME', 'Sheets Spreadsheet Name'],
              ['GOOGLE_SHEETS_PENDING_TAB', 'Sheets Pending Tab'],
              ['GOOGLE_SHEETS_APPLIED_TAB', 'Sheets Applied Tab'],
              ['OPENAI_MODEL', 'OpenAI Model'],
              ['OPENAI_API_URL', 'OpenAI API URL'],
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
