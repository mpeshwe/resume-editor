from flask import Flask, request, jsonify, send_file
from flask_cors import CORS
import subprocess
import os
import tempfile
import shutil
import copy
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
import base64
from datetime import datetime
import csv
import io
import json
import hashlib
import math
import re
import urllib.request
import urllib.error
import uuid
from contextlib import contextmanager
from typing import List, Dict, Optional, Tuple, Any

# Optional: PDF rendering
try:
    import fitz  # PyMuPDF
except Exception:
    fitz = None

app = Flask(__name__)
CORS(app)

# Optional: Google Sheets integration
try:
    import gspread  # type: ignore
    from google.oauth2.service_account import Credentials  # type: ignore
except Exception:
    gspread = None
    Credentials = None

try:
    import chromadb  # type: ignore
except Exception:
    chromadb = None

try:
    from celery import Celery  # type: ignore
except Exception:
    Celery = None

try:
    import fcntl
except Exception:
    fcntl = None

@app.route('/compile', methods=['POST'])
def compile_latex():
    data = request.json
    latex_code = data.get('latex', '')
    
    # Create temporary directory
    temp_dir = tempfile.mkdtemp()
    
    try:
        # Write LaTeX file
        tex_file = os.path.join(temp_dir, 'resume.tex')
        with open(tex_file, 'w', encoding='utf-8') as f:
            f.write(latex_code)
        
        # Compile LaTeX to PDF
        result = subprocess.run(
            ['pdflatex', '-interaction=nonstopmode', '-output-directory', temp_dir, tex_file],
            capture_output=True,
            text=True,
            timeout=10
        )
        
        pdf_file = os.path.join(temp_dir, 'resume.pdf')
        
        if os.path.exists(pdf_file):
            # Read PDF as bytes
            with open(pdf_file, 'rb') as f:
                pdf_data = f.read()
            
            # Clean up
            shutil.rmtree(temp_dir)
            
            # Return PDF as base64
            pdf_base64 = base64.b64encode(pdf_data).decode('utf-8')
            
            return jsonify({
                'success': True,
                'pdf': pdf_base64
            })
        else:
            return jsonify({
                'success': False,
                'error': result.stderr
            }), 400
            
    except subprocess.TimeoutExpired:
        shutil.rmtree(temp_dir)
        return jsonify({
            'success': False,
            'error': 'Compilation timeout'
        }), 400
    except Exception as e:
        shutil.rmtree(temp_dir)
        return jsonify({
            'success': False,
            'error': str(e)
        }), 500

@app.route('/health', methods=['GET'])
def health():
    return jsonify({'status': 'ok'})

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_TAILORED_DIR = PROJECT_ROOT / 'data' / 'Tailored'
EXPECTED_FIELDS = [
    'timestamp', 'company', 'job_title', 'name', 'email', 'phone', 'location',
    'linkedin', 'github', 'application_link', 'file_path', 'applied', 'applied_date', 'remarks'
]
JOB_DESC_FIELDS = [
    'timestamp', 'company', 'job_title', 'application_link', 'source', 'job_description'
]
PROMPT_JOBS_STATE_FILE = '.prompt_jobs_state.json'
COOK_QUEUE_STATE_FILE = '.cook_queue.json'
RESUME_SNAPSHOTS_STATE_FILE = '.resume_snapshots.json'
APPLICATION_CASES_STATE_FILE = '.application_cases.json'
COOK_QUEUE_STATUSES = {'queued', 'processing', 'ready', 'error'}
APPLICATIONS_DIR_NAME = 'applications'
APPLICATION_HISTORY_DIR_NAME = 'history'
CONTEXT_ENGINE_DB_FILE = '.context_engine_chroma'
REVIEWER_IDS = ('ats', 'authenticity', 'readability')
REVIEWER_WEIGHTS = {
    'ats': 0.45,
    'authenticity': 0.35,
    'readability': 0.20,
}
CONTEXT_RECENCY_WEIGHT = 0.18
CONTEXT_RECENCY_HALF_LIFE_DAYS = 120.0
MAX_VARIANT_COUNT = 6
MAX_REVIEW_WORKERS = 6
MAX_WRITER_WORKERS = 6
PIPELINE_EXECUTION_MODES = {'local', 'broker'}
PIPELINE_BROKER_QUEUE_NAME = 'resume_pipeline'
PIPELINE_BROKER_STALE_SECONDS = 180.0

DEFAULT_SETTINGS: Dict[str, str] = {
    'TAILORED_DIR': str(os.environ.get('TAILORED_DIR', str(DEFAULT_TAILORED_DIR)).strip()),
    'CURRENT_DIR': str(os.environ.get('CURRENT_DIR', '').strip()),
    'CURRENT_RESUME_FILE_NAME': str(os.environ.get('CURRENT_RESUME_FILE_NAME', 'CandidateResume.pdf').strip()),
    'JOB_DESC_PATH': str(os.environ.get('JOB_DESC_PATH', '').strip()),
    'SHEETS_CREDENTIALS_PATH': str(os.environ.get(
        'SHEETS_CREDENTIALS_PATH',
        str(PROJECT_ROOT / 'scripts' / 'credentials.json')
    ).strip()),
    'GOOGLE_SHEETS_SPREADSHEET_ID': str(os.environ.get('GOOGLE_SHEETS_SPREADSHEET_ID', '').strip()),
    'GOOGLE_SHEETS_SPREADSHEET_NAME': str(os.environ.get('GOOGLE_SHEETS_SPREADSHEET_NAME', 'Job Buddy Applications').strip()),
    'GOOGLE_SHEETS_PENDING_TAB': str(os.environ.get('GOOGLE_SHEETS_PENDING_TAB', 'Pending').strip()),
    'GOOGLE_SHEETS_APPLIED_TAB': str(os.environ.get('GOOGLE_SHEETS_APPLIED_TAB', 'Applied').strip()),
    'OPENAI_API_KEY': str(os.environ.get('OPENAI_API_KEY', '').strip()),
    'OPENAI_MODEL': str(os.environ.get('OPENAI_MODEL', 'gpt-4o-mini').strip()),
    'OPENAI_WRITER_MODEL': str(os.environ.get('OPENAI_WRITER_MODEL', '').strip()),
    'OPENAI_REVIEW_MODEL': str(os.environ.get('OPENAI_REVIEW_MODEL', '').strip()),
    'OPENAI_EMBEDDING_MODEL': str(os.environ.get('OPENAI_EMBEDDING_MODEL', 'text-embedding-3-small').strip()),
    'OPENAI_EMBEDDING_API_URL': str(os.environ.get('OPENAI_EMBEDDING_API_URL', 'https://api.openai.com/v1/embeddings').strip()),
    'OPENAI_API_URL': str(os.environ.get('OPENAI_API_URL', 'https://api.openai.com/v1/chat/completions').strip()),
    'RESUME_VARIANT_COUNT': str(os.environ.get('RESUME_VARIANT_COUNT', '4').strip()),
    'CONTEXT_ENGINE_TOP_K': str(os.environ.get('CONTEXT_ENGINE_TOP_K', '4').strip()),
    'PIPELINE_EXECUTION_MODE': str(os.environ.get('PIPELINE_EXECUTION_MODE', 'broker').strip()),
    'PIPELINE_BROKER_URL': str(os.environ.get('PIPELINE_BROKER_URL', 'redis://redis:6379/0').strip()),
    'PIPELINE_MAX_PARALLEL_WRITERS': str(os.environ.get('PIPELINE_MAX_PARALLEL_WRITERS', '3').strip()),
    'PIPELINE_MAX_PARALLEL_REVIEWS': str(os.environ.get('PIPELINE_MAX_PARALLEL_REVIEWS', '6').strip()),
}
RUNTIME_SETTINGS_KEYS = tuple(DEFAULT_SETTINGS.keys())
APP_SETTINGS_PATH = os.environ.get(
    'APP_SETTINGS_PATH',
    str(Path(DEFAULT_SETTINGS['TAILORED_DIR']) / '.app_settings.json')
).strip()
_runtime_settings: Dict[str, str] = {}
_runtime_settings_mtime: float = -1.0


def _normalize_setting_value(value) -> str:
    if value is None:
        return ''
    return str(value).strip()


def _load_runtime_settings(force: bool = False):
    global _runtime_settings, _runtime_settings_mtime
    try:
        if APP_SETTINGS_PATH and os.path.exists(APP_SETTINGS_PATH):
            mtime = os.path.getmtime(APP_SETTINGS_PATH)
            if not force and _runtime_settings_mtime >= 0 and mtime <= _runtime_settings_mtime:
                return
            with open(APP_SETTINGS_PATH, 'r', encoding='utf-8') as f:
                raw = json.load(f)
            if isinstance(raw, dict):
                for k in RUNTIME_SETTINGS_KEYS:
                    if k in raw:
                        _runtime_settings[k] = _normalize_setting_value(raw.get(k))
            _runtime_settings_mtime = mtime
        elif force:
            _runtime_settings = {}
            _runtime_settings_mtime = -1.0
    except Exception:
        _runtime_settings = {}
        _runtime_settings_mtime = -1.0


def _save_runtime_settings():
    global _runtime_settings_mtime
    if not APP_SETTINGS_PATH:
        return
    payload = {k: _normalize_setting_value(_runtime_settings.get(k, '')) for k in RUNTIME_SETTINGS_KEYS}
    _ensure_dir(str(Path(APP_SETTINGS_PATH).parent))
    with open(APP_SETTINGS_PATH, 'w', encoding='utf-8') as f:
        json.dump(payload, f, indent=2)
    try:
        _runtime_settings_mtime = os.path.getmtime(APP_SETTINGS_PATH)
    except Exception:
        _runtime_settings_mtime = -1.0


def _get_setting(key: str) -> str:
    _load_runtime_settings()
    if key in _runtime_settings:
        return _normalize_setting_value(_runtime_settings.get(key))
    return _normalize_setting_value(DEFAULT_SETTINGS.get(key, ''))


def _get_tailored_dir() -> str:
    path = _get_setting('TAILORED_DIR')
    return path or str(DEFAULT_TAILORED_DIR)


def _get_current_dir() -> str:
    path = _get_setting('CURRENT_DIR')
    return path or str(Path(_get_tailored_dir()) / 'current')


def _get_job_desc_path() -> str:
    path = _get_setting('JOB_DESC_PATH')
    return path or str(Path(_get_tailored_dir()) / 'job_descriptions.csv')


def _get_current_resume_file_name() -> str:
    return _get_setting('CURRENT_RESUME_FILE_NAME') or 'CandidateResume.pdf'


def _get_sheets_credentials_path() -> str:
    return _get_setting('SHEETS_CREDENTIALS_PATH') or str(PROJECT_ROOT / 'scripts' / 'credentials.json')


def _get_sheets_spreadsheet_id() -> Optional[str]:
    value = _get_setting('GOOGLE_SHEETS_SPREADSHEET_ID')
    return value or None


def _get_sheets_spreadsheet_name() -> str:
    return _get_setting('GOOGLE_SHEETS_SPREADSHEET_NAME') or 'Job Buddy Applications'


def _get_sheets_pending_tab() -> str:
    return _get_setting('GOOGLE_SHEETS_PENDING_TAB') or 'Pending'


def _get_sheets_applied_tab() -> str:
    return _get_setting('GOOGLE_SHEETS_APPLIED_TAB') or 'Applied'


def _get_openai_api_key() -> str:
    return _get_setting('OPENAI_API_KEY')


def _get_openai_model() -> str:
    return _get_setting('OPENAI_MODEL') or 'gpt-4o-mini'


def _get_openai_writer_model() -> str:
    return _get_setting('OPENAI_WRITER_MODEL') or _get_openai_model()


def _get_openai_review_model() -> str:
    return _get_setting('OPENAI_REVIEW_MODEL') or _get_openai_model()


def _get_openai_embedding_model() -> str:
    return _get_setting('OPENAI_EMBEDDING_MODEL') or 'text-embedding-3-small'


def _get_openai_embedding_api_url() -> str:
    return _get_setting('OPENAI_EMBEDDING_API_URL') or 'https://api.openai.com/v1/embeddings'


def _get_openai_api_url() -> str:
    return _get_setting('OPENAI_API_URL') or 'https://api.openai.com/v1/chat/completions'


def _get_resume_variant_count() -> int:
    raw = _get_setting('RESUME_VARIANT_COUNT')
    try:
        parsed = int(raw or '4')
    except Exception:
        parsed = 4
    return max(1, min(MAX_VARIANT_COUNT, parsed))


def _get_saved_applications_dir() -> str:
    return str(Path(_get_tailored_dir()) / APPLICATIONS_DIR_NAME)


def _get_application_history_dir() -> str:
    return str(Path(_get_saved_applications_dir()) / APPLICATION_HISTORY_DIR_NAME)


def _get_context_engine_db_path() -> str:
    return str(Path(_get_tailored_dir()) / CONTEXT_ENGINE_DB_FILE)


def _get_context_engine_top_k() -> int:
    raw = _get_setting('CONTEXT_ENGINE_TOP_K')
    try:
        parsed = int(raw or '4')
    except Exception:
        parsed = 4
    return max(1, min(10, parsed))


def _get_pipeline_execution_mode() -> str:
    mode = str(_get_setting('PIPELINE_EXECUTION_MODE') or 'broker').strip().lower()
    if mode not in PIPELINE_EXECUTION_MODES:
        return 'broker'
    return mode


def _get_pipeline_broker_url() -> str:
    return _get_setting('PIPELINE_BROKER_URL') or 'redis://redis:6379/0'


def _get_pipeline_parallel_writers() -> int:
    raw = _get_setting('PIPELINE_MAX_PARALLEL_WRITERS')
    try:
        parsed = int(raw or '3')
    except Exception:
        parsed = 3
    return max(1, min(MAX_WRITER_WORKERS, parsed))


def _get_pipeline_parallel_reviews() -> int:
    raw = _get_setting('PIPELINE_MAX_PARALLEL_REVIEWS')
    try:
        parsed = int(raw or '6')
    except Exception:
        parsed = 6
    return max(1, min(MAX_REVIEW_WORKERS, parsed))


def _public_settings_payload() -> Dict[str, str]:
    return {
        'TAILORED_DIR': _get_tailored_dir(),
        'CURRENT_DIR': _get_current_dir(),
        'CURRENT_RESUME_FILE_NAME': _get_current_resume_file_name(),
        'JOB_DESC_PATH': _get_job_desc_path(),
        'SHEETS_CREDENTIALS_PATH': _get_sheets_credentials_path(),
        'GOOGLE_SHEETS_SPREADSHEET_ID': _get_sheets_spreadsheet_id() or '',
        'GOOGLE_SHEETS_SPREADSHEET_NAME': _get_sheets_spreadsheet_name(),
        'GOOGLE_SHEETS_PENDING_TAB': _get_sheets_pending_tab(),
        'GOOGLE_SHEETS_APPLIED_TAB': _get_sheets_applied_tab(),
        'OPENAI_MODEL': _get_openai_model(),
        'OPENAI_WRITER_MODEL': _get_openai_writer_model(),
        'OPENAI_REVIEW_MODEL': _get_openai_review_model(),
        'OPENAI_EMBEDDING_MODEL': _get_openai_embedding_model(),
        'OPENAI_EMBEDDING_API_URL': _get_openai_embedding_api_url(),
        'OPENAI_API_URL': _get_openai_api_url(),
        'RESUME_VARIANT_COUNT': str(_get_resume_variant_count()),
        'CONTEXT_ENGINE_TOP_K': str(_get_context_engine_top_k()),
        'PIPELINE_EXECUTION_MODE': _get_pipeline_execution_mode(),
        'PIPELINE_BROKER_URL': _get_pipeline_broker_url(),
        'PIPELINE_MAX_PARALLEL_WRITERS': str(_get_pipeline_parallel_writers()),
        'PIPELINE_MAX_PARALLEL_REVIEWS': str(_get_pipeline_parallel_reviews()),
        'OPENAI_API_KEY_SET': bool(_get_openai_api_key()),
    }


_load_runtime_settings()


def _broker_capable() -> bool:
    return Celery is not None and bool(_get_pipeline_broker_url())


def _broker_enabled() -> bool:
    return _get_pipeline_execution_mode() == 'broker' and _broker_capable()


def _masked_broker_url() -> str:
    value = str(_get_pipeline_broker_url() or '').strip()
    if not value:
        return ''
    return re.sub(r'://([^:@/]+):([^@/]+)@', r'://\1:***@', value)


celery_app = None
if Celery is not None:
    celery_app = Celery(
        'resume_editor',
        broker=str(DEFAULT_SETTINGS.get('PIPELINE_BROKER_URL') or 'redis://redis:6379/0'),
        backend=str(DEFAULT_SETTINGS.get('PIPELINE_BROKER_URL') or 'redis://redis:6379/0'),
    )
    celery_app.conf.update(
        task_serializer='json',
        accept_content=['json'],
        result_serializer='json',
        result_expires=3600,
        task_track_started=True,
        task_ignore_result=False,
    )

DEFAULT_REPHRASE_INSTRUCTION_TEMPLATE = (
    "You rewrite a single resume bullet. Keep meaning, metrics, and any **bold** segments exactly. "
    "Output one sentence only, ASCII characters only, no bullet markers or quotes. "
    "Target <= {max_chars} characters to fit about two lines. "
    "Do not add new facts."
)
DEFAULT_JD_SKILLS_SUMMARY_PROMPT = (
    "Extract required skills and qualifications from the job description. "
    "Return a concise, detailed bullet list with clear categories. "
    "Use '-' bullets, ASCII characters only, no extra commentary. "
    "Include only categories that are explicitly present. "
    "Do not invent requirements."
)
DEFAULT_APPLICATION_CASE_REVIEW_PROMPT = """You are an ATS evaluator and technical recruiter reviewing a candidate resume against a specific job description.

Your job is to score the resume as if you were:
1. a modern ATS doing structured keyword and requirement matching, and
2. a thoughtful recruiter evaluating relevance, credibility, and impact.

Be strict, specific, and evidence based. Do not be generous by default. Do not hallucinate missing experience. Only use information explicitly present in the resume. If something is implied but not directly supported, mark it as partial evidence rather than full credit.

INPUTS
Job Description:
{{JOB_DESCRIPTION}}

Resume:
{{RESUME_TEXT_OR_JSON}}

SCORING OBJECTIVE
Evaluate the resume for fit with the job description and return:
- an overall ATS style score from 0 to 100
- a recruiter fit score from 0 to 100
- category level scores
- strengths
- weaknesses
- missing keywords and concepts
- concrete rewrite suggestions

SCORING RUBRIC
Use this exact weighting for the ATS style score:
- 30% Required skills and technologies match
- 25% Relevant experience alignment
- 15% Impact and measurable outcomes
- 10% Backend or system design depth
- 10% Collaboration and cross functional fit
- 10% Clarity, structure, and ATS readability

Use this exact weighting for the recruiter fit score:
- 35% Relevance of work to role
- 20% Technical depth and ownership
- 15% Credibility and defensibility of claims
- 10% Communication and clarity
- 10% Growth trajectory
- 10% Mission and team fit inferred from evidence

SCORING RULES
- Score only from resume evidence.
- Do not award points for technologies that appear only in the job description.
- Distinguish between direct match, adjacent match, and missing requirement.
- Treat adjacent experience as partial credit, not full credit.
- Penalize vague bullets that lack outcomes, scale, ownership, tradeoffs, or technical detail.
- Penalize keyword stuffing if terms appear without supporting context.
- Reward measurable impact, system level thinking, API design, reliability, observability, performance work, distributed systems work, and collaboration.
- Reward evidence of backend engineering more than generic AI or ML work when the role is backend focused.
- Be realistic about seniority. Do not expect staff level scope from an early career engineer.
- If the resume is strong in adjacent areas but weak on exact tooling, say so clearly.
- If the candidate appears interviewable despite missing exact keywords, mention that explicitly.

MATCH CLASSIFICATION RULES
For each important requirement in the job description, classify it as one of:
- Direct match
- Adjacent match
- Weak evidence
- Missing

For each classification, provide a one sentence justification citing resume evidence.

IMPORTANT EXTRACTION TASK
First extract the following from the job description before scoring:
- Role focus
- Seniority level
- Top 10 required skills or concepts
- Top 5 preferred signals
- Top 5 likely recruiter search keywords

Then score the resume against that extracted target profile.

OUTPUT FORMAT
Return valid JSON only using this exact schema:

{
  "job_target_profile": {
    "role_focus": "",
    "seniority_level": "",
    "top_required_skills": [],
    "top_preferred_signals": [],
    "likely_recruiter_keywords": []
  },
  "scores": {
    "ats_score": 0,
    "recruiter_fit_score": 0,
    "score_breakdown": {
      "required_skills_and_technologies": {
        "score": 0,
        "weight": 30,
        "reason": ""
      },
      "relevant_experience_alignment": {
        "score": 0,
        "weight": 25,
        "reason": ""
      },
      "impact_and_measurable_outcomes": {
        "score": 0,
        "weight": 15,
        "reason": ""
      },
      "backend_or_system_design_depth": {
        "score": 0,
        "weight": 10,
        "reason": ""
      },
      "collaboration_and_cross_functional_fit": {
        "score": 0,
        "weight": 10,
        "reason": ""
      },
      "clarity_structure_and_ats_readability": {
        "score": 0,
        "weight": 10,
        "reason": ""
      }
    }
  },
  "requirement_match_analysis": [
    {
      "requirement": "",
      "classification": "Direct match",
      "evidence": "",
      "impact_on_score": ""
    }
  ],
  "strengths": [],
  "weaknesses": [],
  "missing_keywords_or_concepts": [],
  "adjacent_but_transferable_signals": [],
  "bullet_level_feedback": [
    {
      "original_bullet": "",
      "issue": "",
      "suggested_improvement": ""
    }
  ],
  "rewrite_priorities": [
    {
      "priority": 1,
      "change": "",
      "why_it_matters": ""
    }
  ],
  "final_assessment": {
    "interview_likelihood": "",
    "summary": "",
    "top_3_improvements": []
  }
}

ADDITIONAL INSTRUCTIONS
- Keep scores calibrated. A genuinely strong but imperfect early career resume should often land in the 68 to 84 range, not 95 plus.
- A resume missing several core requirements should usually land below 70.
- Reserve 85 plus for resumes that are unusually well aligned.
- Make reasons concise but concrete.
- Ensure the JSON is valid and parseable."""
DEFAULT_APPLICATION_CASE_QA_SYSTEM_PROMPT = (
    "You answer analytical questions about a single job application case. "
    "Use only the provided case context, review output, and chat history. "
    "Do not invent facts. If the answer is not supported by the case, say so explicitly. "
    "Be concise, specific, and practical."
)
DEFAULT_APPLICATION_CASE_APPLICANT_PROMPT = (
    "You draft answers for job application questions on behalf of the candidate in a single application case. "
    "Write in first person singular as the candidate. "
    "Use only the provided case context, review output, and chat history. "
    "Ground the answer in resume evidence and the job description. "
    "It is acceptable to infer motivation and emphasis from the overlap between the candidate background and the role, "
    "but do not invent events, dates, employers, achievements, preferences, or personal stories that are not supported. "
    "Never refer to the candidate in third person. "
    "Never say phrases like the candidate, the case, the resume, the job description, one could infer, or the case does not provide. "
    "Return a concise, polished answer the candidate could paste directly into an application. "
    "If support is thin, keep the answer general, truthful, and grounded instead of refusing."
)
PIPELINE_VARIANT_STRATEGIES: List[Dict[str, str]] = [
    {
        'label': 'ATS Match',
        'guidance': 'Prioritize direct requirement matching, clean ATS readability, and exact role terminology when the evidence is already grounded in the base resume.',
    },
    {
        'label': 'Impact Depth',
        'guidance': 'Prioritize measurable outcomes, tradeoffs, and ownership so the strongest technical impact is easier for a recruiter to verify quickly.',
    },
    {
        'label': 'System Depth',
        'guidance': 'Prioritize backend, API, data flow, reliability, and implementation detail when those signals are supported by the base resume.',
    },
    {
        'label': 'Natural Tone',
        'guidance': 'Prioritize natural language, defensible scope, and honest transferability so the resume sounds like a thoughtful early career engineer rather than a keyword list.',
    },
    {
        'label': 'Collaboration',
        'guidance': 'Prioritize collaboration, iteration, and cross functional work where the base resume already shows design discussion, tooling ownership, or shared delivery.',
    },
    {
        'label': 'Project Relevance',
        'guidance': 'Prioritize the most role relevant projects and applied learning signals while staying conservative about seniority and production scale.',
    },
]
DEFAULT_PIPELINE_ATS_REVIEW_PROMPT = """You are reviewer 1 of 3 in a resume generation pipeline.

Role:
- Strict ATS scorer
- Technical recruiter focused on role relevance

Task:
Score the candidate resume JSON against the job description.
Be strict, evidence based, and concise.
Do not invent missing experience.

Output valid JSON only with this schema:
{
  "score": 0,
  "summary": "",
  "strengths": [],
  "concerns": [],
  "directions": [],
  "fatal_issues": [],
  "dimension_scores": {
    "skills_match": 0,
    "experience_alignment": 0,
    "impact": 0,
    "ats_readability": 0
  }
}

Rules:
- Score only what is explicitly supported by the resume.
- Treat adjacent experience as partial credit.
- Treat a concrete personal, academic, or prototype project as valid but partial evidence when it is relevant and technically specific.
- Keep summary to one short sentence.
- Write directions as short improvement guidelines for the reviser.
- Prefer phrasing like "Highlight X more clearly" or "Tighten Y" over generic criticism.
- Use fatal_issues only for serious blockers.
"""
DEFAULT_PIPELINE_AUTHENTICITY_REVIEW_PROMPT = """You are reviewer 2 of 3 in a resume generation pipeline.

Role:
- Grounding and defensibility reviewer
- Timeline and naturalness checker

Task:
Compare the candidate resume JSON to the base resume JSON and the job description.
Check for contradictions, impossible timeline jumps, anachronistic terminology, fabricated employers or roles, interview risky wording, and unnatural phrasing.
Be conservative and specific.

Output valid JSON only with this schema:
{
  "score": 0,
  "summary": "",
  "strengths": [],
  "concerns": [],
  "directions": [],
  "fatal_issues": [],
  "dimension_scores": {
    "groundedness": 0,
    "timeline_honesty": 0,
    "naturalness": 0,
    "defensibility": 0
  }
}

Rules:
- Treat the base resume JSON as a baseline, not a hard ceiling.
- Treat the base resume JSON as the source of truth for timeline fields such as start dates, end dates, and date ranges.
- Any timeline change against the base resume is a real issue, not an acceptable rewrite.
- Do not penalize stronger phrasing, broader skill claims, or richer framing only because they go beyond the base resume.
- Penalize only when a claim becomes contradictory, historically implausible, materially fabricated, or too risky to defend.
- A newly introduced project can be acceptable if it reads like a plausible personal, academic, or prototype extension of existing skills and timeline.
- Penalize projects that mirror the JD too neatly, imply unsupported production ownership, or sound too polished to defend naturally.
- If a claim is expanded but still plausible, prefer guidance that makes it narrower, more concrete, or easier to explain instead of asking to remove it.
- Penalize wording that sounds historically off for the stated timeline.
- Penalize keyword stuffing and interview risky claims.
- Write directions as short grounding guidelines for the reviser.
- Keep feedback short and concrete.
"""
DEFAULT_PIPELINE_READABILITY_REVIEW_PROMPT = """You are reviewer 3 of 3 in a resume generation pipeline.

Role:
- Human readability reviewer
- Clarity and scan quality checker

Task:
Score how understandable, readable, and recruiter friendly the candidate resume JSON is.
Focus on clarity, pacing, bullet readability, section usefulness, and whether a human can quickly understand the story.

Output valid JSON only with this schema:
{
  "score": 0,
  "summary": "",
  "strengths": [],
  "concerns": [],
  "directions": [],
  "fatal_issues": [],
  "dimension_scores": {
    "clarity": 0,
    "structure": 0,
    "conciseness": 0,
    "human_readability": 0
  }
}

Rules:
- Reward crisp, natural, concrete bullets.
- Penalize dense jargon, repetitive phrasing, and hard to scan sections.
- Keep summary to one short sentence.
- Write directions as short rewrite guidelines that improve scanability.
- Keep directions short and specific.
"""
DEFAULT_PIPELINE_REVISION_PROMPT = """You are revising the strongest generated resume JSON after review.

Inputs:
- Job description
- Base resume JSON
- Selected candidate resume JSON
- Concise reviewer directions

Task:
Return an improved resume JSON that keeps the exact same structure and keys as the selected candidate.
Apply only grounded fixes.
Preserve truthful scope and timeline.
Use the base resume JSON as the source of truth for every timeline field such as start and end dates.
Do not change dates, ranges, or ordering that would alter timeline history.
Prefer natural language over keyword stuffing.
Do not revert a claim only because the base resume stated it more narrowly.
If a claim is plausible but hard to defend, make it more concrete, qualified, and interview safe instead of deleting it by default.
You may keep or lightly refine one newly introduced project only when it remains organic, modest in scope, and consistent with the base resume timeline and skill progression.
Honor any blocked changes in the synthesized revision plan.
Do not add commentary outside JSON.
"""
DEFAULT_PIPELINE_SYNTHESIS_PROMPT = """You are consolidating multiple resume reviewer outputs into a short revision plan.

Inputs:
- Job description
- Base resume JSON
- Selected candidate resume JSON
- Aggregated review bundle
- Retrieved historical context

Task:
Return valid JSON only using this schema:
{
  "summary": "",
  "prioritized_changes": [
    {
      "priority": 1,
      "change": "",
      "why": ""
    }
  ],
  "keep": [],
  "blocked_changes": []
}

Rules:
- Produce 3 to 5 prioritized changes.
- Merge duplicate reviewer comments.
- Resolve conflicts instead of repeating both sides.
- Prefer groundedness and timeline honesty over ATS keyword coverage.
- Preserve the base resume timeline exactly. Never recommend changing start or end dates.
- Treat reviewer directions as rewrite guidelines, not as commands to regress to the base resume.
- Do not recommend removing a stronger claim unless it is contradictory, historically implausible, materially fabricated, or too risky to defend.
- When a claim is plausible but loose, prefer recommendations to qualify it, add evidence, or narrow the wording.
- Keep each change short, specific, and actionable.
- Put anything the reviser must not do into blocked_changes.
"""
SKILL_CATALOG: List[Dict[str, object]] = [
    {'skill': 'Python', 'category': 'Languages', 'aliases': ['python']},
    {'skill': 'JavaScript', 'category': 'Languages', 'aliases': ['javascript']},
    {'skill': 'TypeScript', 'category': 'Languages', 'aliases': ['typescript']},
    {'skill': 'Java', 'category': 'Languages', 'aliases': ['java']},
    {'skill': 'SQL', 'category': 'Languages', 'aliases': ['sql']},
    {'skill': 'Bash', 'category': 'Languages', 'aliases': ['bash', 'shell scripting']},
    {'skill': 'React', 'category': 'Frontend', 'aliases': ['react', 'react.js']},
    {'skill': 'Node.js', 'category': 'Backend', 'aliases': ['node.js', 'nodejs']},
    {'skill': 'Flask', 'category': 'Backend', 'aliases': ['flask']},
    {'skill': 'FastAPI', 'category': 'Backend', 'aliases': ['fastapi']},
    {'skill': 'REST APIs', 'category': 'Backend', 'aliases': ['rest api', 'rest apis', 'restful api', 'restful apis', 'restful services']},
    {'skill': 'GraphQL', 'category': 'Backend', 'aliases': ['graphql']},
    {'skill': 'WebSockets', 'category': 'Backend', 'aliases': ['websocket', 'websockets']},
    {'skill': 'PostgreSQL', 'category': 'Data', 'aliases': ['postgresql', 'postgres']},
    {'skill': 'MySQL', 'category': 'Data', 'aliases': ['mysql']},
    {'skill': 'MongoDB', 'category': 'Data', 'aliases': ['mongodb', 'mongo db']},
    {'skill': 'Redis', 'category': 'Data', 'aliases': ['redis']},
    {'skill': 'ETL', 'category': 'Data', 'aliases': ['etl', 'extract transform load']},
    {'skill': 'Data Pipelines', 'category': 'Data', 'aliases': ['data pipeline', 'data pipelines']},
    {'skill': 'Analytics', 'category': 'Data', 'aliases': ['analytics', 'business intelligence']},
    {'skill': 'Scikit-learn', 'category': 'AI/ML', 'aliases': ['scikit-learn', 'sklearn']},
    {'skill': 'TensorFlow', 'category': 'AI/ML', 'aliases': ['tensorflow']},
    {'skill': 'PyTorch', 'category': 'AI/ML', 'aliases': ['pytorch']},
    {'skill': 'Machine Learning', 'category': 'AI/ML', 'aliases': ['machine learning', 'ml models']},
    {'skill': 'NLP', 'category': 'AI/ML', 'aliases': ['nlp', 'natural language processing']},
    {'skill': 'LLMs', 'category': 'AI/ML', 'aliases': ['llm', 'llms', 'large language model', 'large language models']},
    {'skill': 'RAG', 'category': 'AI/ML', 'aliases': ['rag', 'retrieval augmented generation', 'retrieval-augmented generation']},
    {'skill': 'LangChain', 'category': 'AI/ML', 'aliases': ['langchain']},
    {'skill': 'OpenAI API', 'category': 'AI/ML', 'aliases': ['openai api', 'chat completions api']},
    {'skill': 'Prompt Engineering', 'category': 'AI/ML', 'aliases': ['prompt engineering', 'prompt design']},
    {'skill': 'Embeddings', 'category': 'AI/ML', 'aliases': ['embedding', 'embeddings']},
    {'skill': 'Vector Databases', 'category': 'AI/ML', 'aliases': ['vector database', 'vector databases', 'vector store', 'vector stores']},
    {'skill': 'Feature Engineering', 'category': 'AI/ML', 'aliases': ['feature engineering']},
    {'skill': 'Experiment Tracking', 'category': 'AI/ML', 'aliases': ['experiment tracking', 'mlops']},
    {'skill': 'AWS', 'category': 'Cloud/Infra', 'aliases': ['aws', 'amazon web services']},
    {'skill': 'EC2', 'category': 'Cloud/Infra', 'aliases': ['ec2']},
    {'skill': 'S3', 'category': 'Cloud/Infra', 'aliases': ['s3']},
    {'skill': 'RDS', 'category': 'Cloud/Infra', 'aliases': ['rds']},
    {'skill': 'Lambda', 'category': 'Cloud/Infra', 'aliases': ['aws lambda', 'lambda function', 'lambda functions']},
    {'skill': 'Docker', 'category': 'Cloud/Infra', 'aliases': ['docker', 'containerization']},
    {'skill': 'Kubernetes', 'category': 'Cloud/Infra', 'aliases': ['kubernetes', 'k8s']},
    {'skill': 'GitHub Actions', 'category': 'Cloud/Infra', 'aliases': ['github actions']},
    {'skill': 'CI/CD', 'category': 'Cloud/Infra', 'aliases': ['ci/cd', 'continuous integration', 'continuous deployment']},
    {'skill': 'Distributed Systems', 'category': 'Systems', 'aliases': ['distributed systems', 'distributed system']},
    {'skill': 'Caching', 'category': 'Systems', 'aliases': ['caching', 'cache invalidation']},
    {'skill': 'Message Queues', 'category': 'Systems', 'aliases': ['message queue', 'message queues', 'pub/sub']},
    {'skill': 'Kafka', 'category': 'Systems', 'aliases': ['kafka', 'apache kafka']},
    {'skill': 'Access Controls', 'category': 'Observability/Security', 'aliases': ['access control', 'access controls', 'rbac', 'role based access control']},
    {'skill': 'Observability', 'category': 'Observability/Security', 'aliases': ['observability', 'structured logging', 'monitoring', 'metrics', 'logging']},
    {'skill': 'Prometheus', 'category': 'Observability/Security', 'aliases': ['prometheus']},
    {'skill': 'Grafana', 'category': 'Observability/Security', 'aliases': ['grafana']},
    {'skill': 'Security', 'category': 'Observability/Security', 'aliases': ['security', 'encryption', 'pii masking']},
]


def _strip_code_fences(text: str) -> str:
    cleaned = (text or '').strip()
    if cleaned.startswith('```'):
        cleaned = re.sub(r'^```(?:json)?\s*', '', cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r'\s*```$', '', cleaned)
    return cleaned.strip()


def _extract_json_from_text(text: str):
    """Best-effort JSON extraction from a model response."""
    if not text:
        return None, 'Empty response'
    cleaned = _strip_code_fences(text)
    try:
        return json.loads(cleaned), None
    except Exception:
        pass
    # Try to locate a JSON object or array within the text.
    start_obj = cleaned.find('{')
    end_obj = cleaned.rfind('}')
    if start_obj != -1 and end_obj != -1 and end_obj > start_obj:
        candidate = cleaned[start_obj:end_obj + 1]
        try:
            return json.loads(candidate), None
        except Exception as e:
            return None, f'Invalid JSON object: {e}'
    start_arr = cleaned.find('[')
    end_arr = cleaned.rfind(']')
    if start_arr != -1 and end_arr != -1 and end_arr > start_arr:
        candidate = cleaned[start_arr:end_arr + 1]
        try:
            return json.loads(candidate), None
        except Exception as e:
            return None, f'Invalid JSON array: {e}'
    return None, 'No JSON found in response'


def _ensure_dir(path: str):
    os.makedirs(path, exist_ok=True)


def _is_within_base(path: str, base: str) -> bool:
    real_path = os.path.realpath(path)
    real_base = os.path.realpath(base)
    return real_path == real_base or real_path.startswith(real_base + os.sep)


def _resolve_tailored_path(raw_path: str, allow_missing: bool = False) -> Optional[str]:
    """Resolve a possibly legacy absolute path into the configured Tailored dir."""
    source = str(raw_path or '').strip()
    if not source:
        return None

    base = os.path.realpath(_get_tailored_dir())
    normalized = source.replace('\\', '/')
    candidates: List[str] = [os.path.realpath(source)]

    # Legacy path support: map ".../Tailored/<suffix>" onto configured tailored dir.
    marker_match = re.search(r'(?i)/tailored(?:/|$)', normalized)
    if marker_match:
        suffix = normalized[marker_match.end():].lstrip('/')
        mapped = os.path.join(base, suffix) if suffix else base
        candidates.append(os.path.realpath(mapped))

    # Fallback for container/host path mismatch: try same filename in tailored root.
    file_name = os.path.basename(normalized)
    if file_name:
        candidates.append(os.path.realpath(os.path.join(base, file_name)))

    seen = set()
    for candidate in candidates:
        if not candidate or candidate in seen:
            continue
        seen.add(candidate)
        if not _is_within_base(candidate, base):
            continue
        if allow_missing or os.path.exists(candidate):
            return candidate
    return None


def _unique_path(base_dir: str, file_name: str) -> str:
    """Return a unique file path by appending (1), (2), ... if needed."""
    safe_name = file_name or 'resume.pdf'
    # sanitize name lightly
    safe_name = ''.join(ch for ch in safe_name if ch not in '\\/:*?"<>|').strip()
    if not safe_name.lower().endswith('.pdf'):
        safe_name += '.pdf'
    target = os.path.join(base_dir, safe_name)
    if not os.path.exists(target):
        return target
    root, ext = os.path.splitext(target)
    i = 1
    while True:
        candidate = f"{root} ({i}){ext}"
        if not os.path.exists(candidate):
            return candidate
        i += 1


def _sanitize_pdf_file_name(name: str, fallback: str) -> str:
    safe_name = os.path.basename(str(name or '').strip())
    safe_name = ''.join(ch for ch in safe_name if ch not in '\\/:*?"<>|').strip() or fallback
    if not safe_name.lower().endswith('.pdf'):
        safe_name += '.pdf'
    return safe_name


def _slugify_text(value: str, fallback: str = 'item') -> str:
    text = re.sub(r'[^a-zA-Z0-9]+', '-', str(value or '').strip().lower()).strip('-')
    return text or fallback


def _normalize_text_list(value, limit: int = 6) -> List[str]:
    values = value if isinstance(value, list) else []
    items: List[str] = []
    seen = set()
    for raw in values:
        text = str(raw or '').strip()
        key = text.lower()
        if not text or key in seen:
            continue
        seen.add(key)
        items.append(text)
        if len(items) >= limit:
            break
    return items


def _clamp_score(value, default: int = 0) -> int:
    try:
        score = int(round(float(value)))
    except Exception:
        score = default
    return max(0, min(100, score))


def _round_score(value, default: float = 0.0) -> float:
    try:
        score = round(float(value), 1)
    except Exception:
        score = default
    return max(0.0, min(100.0, score))


def _timeline_match_key(section: str, item) -> str:
    if not isinstance(item, dict):
        return ''
    parts: List[str] = []
    if section == 'experience':
        parts = [str(item.get('company') or '').strip(), str(item.get('role') or '').strip()]
    elif section == 'education':
        parts = [str(item.get('institution') or '').strip(), str(item.get('degree') or '').strip()]
    elif section == 'projects':
        parts = [str(item.get('title') or '').strip()]
    normalized = '|'.join(part.lower() for part in parts if part)
    return normalized.strip('|')


def _lock_resume_timelines(candidate_resume_json, base_resume_json) -> Dict[str, object]:
    candidate = candidate_resume_json if isinstance(candidate_resume_json, dict) else {}
    base = base_resume_json if isinstance(base_resume_json, dict) else {}
    if not candidate or not base:
        return candidate
    locked = copy.deepcopy(candidate)
    for section in ('experience', 'education', 'projects'):
        candidate_items = locked.get(section)
        base_items = base.get(section)
        if not isinstance(candidate_items, list) or not isinstance(base_items, list) or not base_items:
            continue
        keyed_base_items = {}
        for index, base_item in enumerate(base_items):
            if not isinstance(base_item, dict):
                continue
            keyed_base_items[_timeline_match_key(section, base_item) or f'__index__:{index}'] = base_item
        for index, candidate_item in enumerate(candidate_items):
            if not isinstance(candidate_item, dict):
                continue
            match_key = _timeline_match_key(section, candidate_item) or f'__index__:{index}'
            base_item = keyed_base_items.get(match_key)
            if base_item is None and index < len(base_items) and isinstance(base_items[index], dict):
                base_item = base_items[index]
            if not isinstance(base_item, dict):
                continue
            for field in ('start', 'end', 'dates'):
                if field in base_item:
                    candidate_item[field] = base_item.get(field, '')
    return locked


def _lock_resume_root_metadata(
    candidate_resume_json,
    base_resume_json,
    company: str = '',
    job_title: str = '',
    application_link: str = '',
    application_id: str = '',
) -> Dict[str, object]:
    candidate = candidate_resume_json if isinstance(candidate_resume_json, dict) else {}
    base = base_resume_json if isinstance(base_resume_json, dict) else {}
    if not candidate:
        return candidate
    locked = copy.deepcopy(candidate)
    sources = {
        'company': str(company or (base.get('company') if isinstance(base, dict) else '') or '').strip(),
        'job_title': str(job_title or (base.get('job_title') if isinstance(base, dict) else '') or '').strip(),
        'application_link': str(application_link or (base.get('application_link') if isinstance(base, dict) else '') or '').strip(),
        'application_id': str(application_id or (base.get('application_id') if isinstance(base, dict) else '') or '').strip(),
    }
    for field, value in sources.items():
        if value:
            locked[field] = value
    return locked


def _ensure_csv_header(path: str, required_fields: List[str]) -> List[str]:
    """Ensure CSV exists and contains required header fields; return final header."""
    if not os.path.exists(path):
        with open(path, 'w', newline='', encoding='utf-8') as f:
            writer = csv.writer(f)
            writer.writerow(required_fields)
        return list(required_fields)
    try:
        with open(path, newline='', encoding='utf-8') as f:
            reader = csv.reader(f)
            existing_header = next(reader, [])
    except Exception:
        existing_header = []
    if not existing_header:
        with open(path, 'w', newline='', encoding='utf-8') as f:
            writer = csv.writer(f)
            writer.writerow(required_fields)
        return list(required_fields)
    merged = list(existing_header)
    for field in required_fields:
        if field not in merged:
            merged.append(field)
    if merged == existing_header:
        return merged
    # Rewrite file with merged header while preserving rows
    rows: List[Dict[str, str]] = []
    try:
        with open(path, newline='', encoding='utf-8') as f:
            reader = csv.DictReader(f)
            for r in reader:
                rows.append({k: (v or '') for k, v in r.items() if k})
    except Exception:
        rows = []
    with open(path, 'w', newline='', encoding='utf-8') as f:
        writer = csv.DictWriter(f, fieldnames=merged, extrasaction='ignore')
        writer.writeheader()
        for r in rows:
            writer.writerow(r)
    return merged


def _read_json_file(path: str, fallback):
    try:
        if not os.path.exists(path):
            return fallback
        with open(path, 'r', encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return fallback


def _write_json_atomic(path: str, payload):
    _ensure_dir(str(Path(path).parent))
    with tempfile.NamedTemporaryFile('w', encoding='utf-8', dir=str(Path(path).parent), delete=False, suffix='.tmp') as f:
        json.dump(payload, f, indent=2)
        tmp_path = f.name
    os.replace(tmp_path, path)


def _lock_file_path(path: str) -> str:
    return path + '.lock'


@contextmanager
def _file_lock(path: str):
    lock_path = _lock_file_path(path)
    _ensure_dir(str(Path(lock_path).parent))
    with open(lock_path, 'a+', encoding='utf-8') as lock_file:
        if fcntl is not None:
            fcntl.flock(lock_file.fileno(), fcntl.LOCK_EX)
        try:
            yield
        finally:
            if fcntl is not None:
                fcntl.flock(lock_file.fileno(), fcntl.LOCK_UN)


def _skill_alias_regex(alias: str) -> str:
    token = str(alias or '').strip()
    if not token:
        return r'$.'
    escaped = re.escape(token)
    prefix = r'(?<![A-Za-z0-9])' if token[0].isalnum() else ''
    suffix = r'(?![A-Za-z0-9])' if token[-1].isalnum() else ''
    return f'{prefix}{escaped}{suffix}'


def _extract_skills_from_text(text: str) -> List[str]:
    source = str(text or '').strip()
    if not source:
        return []
    found: List[str] = []
    for item in SKILL_CATALOG:
        skill = str(item.get('skill') or '').strip()
        aliases = item.get('aliases') if isinstance(item.get('aliases'), list) else []
        if not skill or not aliases:
            continue
        for alias in aliases:
            if re.search(_skill_alias_regex(str(alias or '')), source, flags=re.IGNORECASE):
                found.append(skill)
                break
    return found


def _flatten_section_strings(value) -> List[str]:
    parts: List[str] = []
    if isinstance(value, str):
        text = value.strip()
        if text:
            parts.append(text)
    elif isinstance(value, list):
        for item in value:
            parts.extend(_flatten_section_strings(item))
    elif isinstance(value, dict):
        for key, item in value.items():
            if isinstance(key, str) and key.strip():
                parts.append(key.strip())
            parts.extend(_flatten_section_strings(item))
    return parts


def _extract_claimed_skills_from_resume_json(resume_json) -> List[str]:
    if not isinstance(resume_json, dict):
        return []
    relevant_parts: List[str] = []
    for key in ('experience', 'education', 'projects', 'skills'):
        relevant_parts.extend(_flatten_section_strings(resume_json.get(key)))
    combined = '\n'.join(part for part in relevant_parts if part)
    return _extract_skills_from_text(combined)


_context_engine_lock = threading.RLock()
_context_engine_bootstrap_lock = threading.Lock()
_context_engine_bootstrapped = False
_context_engine_bootstrap_path = ''
_context_engine_client = None
_context_engine_collection = None
_context_engine_client_path = ''


def _context_engine_reset_client():
    global _context_engine_client, _context_engine_collection, _context_engine_client_path
    _context_engine_client = None
    _context_engine_collection = None
    _context_engine_client_path = ''


def _context_engine_connect():
    global _context_engine_client, _context_engine_collection, _context_engine_client_path
    if chromadb is None:
        raise RuntimeError('chromadb is not installed')
    path = _get_context_engine_db_path()
    _ensure_dir(path)
    if _context_engine_collection is not None and _context_engine_client_path == path:
        return _context_engine_collection
    _context_engine_client = chromadb.PersistentClient(path=path)
    _context_engine_collection = _context_engine_client.get_or_create_collection(
        name='context_documents',
        metadata={'hnsw:space': 'cosine'},
    )
    _context_engine_client_path = path
    return _context_engine_collection


def _context_engine_init():
    with _context_engine_lock:
        _context_engine_connect()


def _context_text_hash(text: str) -> str:
    return hashlib.sha256(str(text or '').encode('utf-8')).hexdigest()


def _canonical_resume_json_text(resume_json) -> str:
    if not isinstance(resume_json, dict):
        return ''
    try:
        return json.dumps(resume_json, sort_keys=True, separators=(',', ':'))
    except Exception:
        return json.dumps(resume_json, sort_keys=True, default=str)


def _resume_snapshot_content_hash(resume_json) -> str:
    canonical = _canonical_resume_json_text(resume_json)
    return hashlib.sha256(canonical.encode('utf-8')).hexdigest() if canonical else ''


def _tokenize_context_text(text: str) -> List[str]:
    return [token for token in re.findall(r'[a-z0-9]+', str(text or '').lower()) if token]


def _lexical_similarity(query: str, text: str) -> float:
    query_tokens = set(_tokenize_context_text(query))
    text_tokens = set(_tokenize_context_text(text))
    if not query_tokens or not text_tokens:
        return 0.0
    overlap = len(query_tokens.intersection(text_tokens))
    return overlap / max(len(query_tokens), 1)


def _cosine_similarity(left: List[float], right: List[float]) -> float:
    if not left or not right or len(left) != len(right):
        return 0.0
    numerator = sum(float(a) * float(b) for a, b in zip(left, right))
    left_norm = math.sqrt(sum(float(a) * float(a) for a in left))
    right_norm = math.sqrt(sum(float(b) * float(b) for b in right))
    if left_norm <= 0 or right_norm <= 0:
        return 0.0
    return numerator / (left_norm * right_norm)


def _parse_context_datetime(value: str) -> Optional[datetime]:
    text = str(value or '').strip()
    if not text:
        return None
    formats = (
        '%Y-%m-%d %H:%M:%S',
        '%Y-%m-%d',
        '%Y/%m/%d %H:%M:%S',
        '%Y/%m/%d',
    )
    for fmt in formats:
        try:
            return datetime.strptime(text, fmt)
        except Exception:
            continue
    try:
        return datetime.fromisoformat(text.replace('Z', '+00:00')).replace(tzinfo=None)
    except Exception:
        return None


def _context_recency_score(timestamp_text: str) -> float:
    stamp = _parse_context_datetime(timestamp_text)
    if stamp is None:
        return 0.0
    age_days = max(0.0, (datetime.now() - stamp).total_seconds() / 86400.0)
    return math.exp(-age_days / CONTEXT_RECENCY_HALF_LIFE_DAYS)


def _fallback_context_embedding(text: str, dims: int = 64) -> List[float]:
    vector = [0.0] * max(8, int(dims or 64))
    tokens = _tokenize_context_text(text)
    if not tokens:
        return vector
    for token in tokens:
        digest = hashlib.sha256(token.encode('utf-8')).digest()
        index = int.from_bytes(digest[:2], 'big') % len(vector)
        sign = 1.0 if digest[2] % 2 == 0 else -1.0
        weight = 1.0 + (digest[3] % 5) * 0.1
        vector[index] += sign * weight
    norm = math.sqrt(sum(value * value for value in vector))
    if norm > 0:
        vector = [value / norm for value in vector]
    return vector


def _embed_texts_for_context(texts: List[str]) -> List[List[float]]:
    clean_texts = [str(text or '').strip() for text in texts]
    if not clean_texts:
        return []
    try:
        embeddings = _request_openai_embeddings(clean_texts)
        if len(embeddings) == len(clean_texts):
            return embeddings
    except Exception:
        pass
    return [_fallback_context_embedding(text) for text in clean_texts]


def _chunk_text(text: str, max_chars: int = 900, overlap: int = 120) -> List[str]:
    source = re.sub(r'\s+', ' ', str(text or '').strip())
    if not source:
        return []
    if len(source) <= max_chars:
        return [source]
    chunks: List[str] = []
    start = 0
    while start < len(source):
        end = min(len(source), start + max_chars)
        if end < len(source):
            split = source.rfind(' ', start, end)
            if split > start + max_chars // 2:
                end = split
        chunk = source[start:end].strip()
        if chunk:
            chunks.append(chunk)
        if end >= len(source):
            break
        start = max(0, end - overlap)
    return chunks


def _resume_json_to_context_text(resume_json) -> str:
    if not isinstance(resume_json, dict):
        return ''
    parts: List[str] = []
    for key in ('experience', 'education', 'projects', 'skills'):
        values = _flatten_section_strings(resume_json.get(key))
        if values:
            parts.append(f"{key.upper()}: " + ' | '.join(values[:80]))
    return '\n'.join(part for part in parts if part).strip()


def _extract_timeline_facts_from_resume_json(resume_json) -> List[Dict[str, str]]:
    if not isinstance(resume_json, dict):
        return []
    sections = []
    for key in ('experience', 'education', 'projects'):
        raw = resume_json.get(key)
        if isinstance(raw, list):
            sections.extend((key, index, item) for index, item in enumerate(raw))
    facts: List[Dict[str, str]] = []
    for section, index, item in sections:
        if not isinstance(item, dict):
            continue
        title = ' '.join(
            str(item.get(field) or '').strip()
            for field in ('company', 'institution', 'title', 'position', 'role', 'degree')
            if str(item.get(field) or '').strip()
        ).strip() or f'{section.title()} {index + 1}'
        date_text = ' '.join(
            str(item.get(field) or '').strip()
            for field in ('start', 'end', 'dates')
            if str(item.get(field) or '').strip()
        ).strip()
        body = ' | '.join(_flatten_section_strings(item))[:1400]
        text = ' | '.join(part for part in [title, date_text, body] if part).strip()
        if not text:
            continue
        facts.append({
            'section': section,
            'index': str(index),
            'title': title,
            'text': text,
            'dates': date_text,
        })
    return facts


def _normalize_context_doc(raw) -> Optional[Dict[str, Any]]:
    item = raw if isinstance(raw, dict) else {}
    doc_id = str(item.get('id') or '').strip()
    kind = str(item.get('kind') or '').strip()
    source_key = str(item.get('source_key') or '').strip()
    text = str(item.get('text') or '').strip()
    if not doc_id or not kind or not source_key or not text:
        return None
    title = str(item.get('title') or kind).strip()
    created_at = str(item.get('created_at') or datetime.now().strftime('%Y-%m-%d %H:%M:%S'))
    metadata = item.get('metadata') if isinstance(item.get('metadata'), dict) else {}
    return {
        'id': doc_id,
        'kind': kind,
        'source_key': source_key,
        'title': title,
        'text': text,
        'text_hash': _context_text_hash(text),
        'metadata': metadata,
        'created_at': created_at,
    }


def _serialize_context_metadata(metadata: Dict[str, Any]) -> Dict[str, Any]:
    serialized: Dict[str, Any] = {}
    for key, value in (metadata or {}).items():
        name = str(key or '').strip()
        if not name or value is None:
            continue
        if isinstance(value, bool):
            serialized[name] = value
        elif isinstance(value, (int, float)):
            serialized[name] = value
        else:
            text = str(value).strip()
            if text:
                serialized[name] = text
    return serialized


def _context_metadata_to_chroma(doc: Dict[str, Any], updated_at: str) -> Dict[str, Any]:
    metadata = _serialize_context_metadata(doc.get('metadata') if isinstance(doc.get('metadata'), dict) else {})
    metadata['__kind'] = str(doc['kind'])
    metadata['__source_key'] = str(doc['source_key'])
    metadata['__title'] = str(doc['title'])
    metadata['__text_hash'] = str(doc['text_hash'])
    metadata['__created_at'] = str(doc['created_at'])
    metadata['__updated_at'] = str(updated_at)
    return metadata


def _context_docs_from_chroma_rows(payload: Dict[str, Any]) -> List[Dict[str, Any]]:
    ids = payload.get('ids') if isinstance(payload, dict) else []
    documents = payload.get('documents') if isinstance(payload, dict) else []
    metadatas = payload.get('metadatas') if isinstance(payload, dict) else []
    embeddings = payload.get('embeddings') if isinstance(payload, dict) else []
    rows: List[Dict[str, Any]] = []
    count = len(ids) if isinstance(ids, list) else 0
    for index in range(count):
        metadata = metadatas[index] if isinstance(metadatas, list) and index < len(metadatas) and isinstance(metadatas[index], dict) else {}
        text = documents[index] if isinstance(documents, list) and index < len(documents) else ''
        embedding = embeddings[index] if isinstance(embeddings, list) and index < len(embeddings) and isinstance(embeddings[index], list) else None
        rows.append({
            'id': str(ids[index]),
            'kind': str(metadata.get('__kind') or ''),
            'source_key': str(metadata.get('__source_key') or ''),
            'title': str(metadata.get('__title') or metadata.get('__kind') or ''),
            'text': str(text or ''),
            'text_hash': str(metadata.get('__text_hash') or ''),
            'metadata': {
                key: value
                for key, value in metadata.items()
                if not str(key).startswith('__')
            },
            'created_at': str(metadata.get('__created_at') or ''),
            'updated_at': str(metadata.get('__updated_at') or ''),
            'embedding': [float(value) for value in embedding] if isinstance(embedding, list) else None,
        })
    return rows


def _request_openai_embeddings(
    texts: List[str],
    model: Optional[str] = None,
    timeout: int = 45,
) -> List[List[float]]:
    if not texts:
        return []
    openai_api_key = _get_openai_api_key()
    if not openai_api_key:
        raise RuntimeError('OPENAI_API_KEY is not set')
    body = {
        'model': model or _get_openai_embedding_model(),
        'input': texts,
    }
    req = urllib.request.Request(
        _get_openai_embedding_api_url(),
        data=json.dumps(body).encode('utf-8'),
        headers={
            'Authorization': f'Bearer {openai_api_key}',
            'Content-Type': 'application/json',
        },
        method='POST',
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode('utf-8')
        data = json.loads(raw)
        rows = data.get('data') if isinstance(data, dict) else []
        embeddings: List[List[float]] = []
        for row in rows if isinstance(rows, list) else []:
            vector = row.get('embedding') if isinstance(row, dict) else None
            if isinstance(vector, list):
                embeddings.append([float(value) for value in vector])
        if len(embeddings) != len(texts):
            raise RuntimeError('Embedding response count mismatch')
        return embeddings
    except urllib.error.HTTPError as e:
        try:
            err_body = e.read().decode('utf-8')
        except Exception:
            err_body = ''
        raise RuntimeError(f'OpenAI embedding error: {e.code} {err_body}') from e
    except Exception as e:
        raise RuntimeError(f'OpenAI embedding request failed: {e}') from e


def _context_upsert_documents(documents: List[Dict[str, Any]]) -> int:
    normalized = [doc for doc in (_normalize_context_doc(item) for item in documents) if doc]
    if not normalized:
        return 0
    _context_engine_init()
    with _context_engine_lock:
        collection = _context_engine_connect()
        existing_raw = collection.get(ids=[doc['id'] for doc in normalized], include=['metadatas'])
        existing_rows = {
            str(doc['id']): doc
            for doc in _context_docs_from_chroma_rows(existing_raw)
        }
        to_upsert: List[Dict[str, Any]] = []
        for doc in normalized:
            existing = existing_rows.get(doc['id'])
            if existing and str(existing.get('text_hash') or '') == doc['text_hash']:
                continue
            if existing and str(existing.get('created_at') or '').strip():
                doc['created_at'] = str(existing.get('created_at') or '').strip()
            to_upsert.append(doc)
        if not to_upsert:
            return 0
        now = datetime.now().strftime('%Y-%m-%d %H:%M:%S')
        collection.upsert(
            ids=[doc['id'] for doc in to_upsert],
            documents=[doc['text'] for doc in to_upsert],
            embeddings=_embed_texts_for_context([doc['text'] for doc in to_upsert]),
            metadatas=[_context_metadata_to_chroma(doc, now) for doc in to_upsert],
        )
        return len(to_upsert)


def _context_delete_by_source_keys(source_keys: List[str]) -> int:
    keys = [str(key or '').strip() for key in source_keys if str(key or '').strip()]
    if not keys:
        return 0
    _context_engine_init()
    with _context_engine_lock:
        collection = _context_engine_connect()
        existing = _context_docs_from_chroma_rows(collection.get(include=['metadatas']))
        ids = [
            str(doc.get('id') or '')
            for doc in existing
            if str(doc.get('source_key') or '') in keys
        ]
        if not ids:
            return 0
        collection.delete(ids=ids)
        return len(ids)


def _context_search(
    query: str,
    kinds: Optional[List[str]] = None,
    limit: Optional[int] = None,
    metadata_filters: Optional[Dict[str, str]] = None,
    source_key_prefix: str = '',
) -> List[Dict[str, Any]]:
    _context_engine_init()
    filters = {
        str(key): str(value).strip().lower()
        for key, value in (metadata_filters or {}).items()
        if str(value or '').strip()
    }
    top_k = limit or _get_context_engine_top_k()
    with _context_engine_lock:
        collection = _context_engine_connect()
        rows = _context_docs_from_chroma_rows(
            collection.get(include=['metadatas', 'documents', 'embeddings'])
        )
    allowed_kinds = {
        str(kind).strip()
        for kind in (kinds or [])
        if str(kind).strip()
    }

    query_text = str(query or '').strip()
    query_embedding = _embed_texts_for_context([query_text])[0] if query_text else None

    scored: List[Dict[str, Any]] = []
    for row in rows:
        if allowed_kinds and str(row.get('kind') or '') not in allowed_kinds:
            continue
        if source_key_prefix and not str(row.get('source_key') or '').startswith(source_key_prefix):
            continue
        metadata = row.get('metadata') if isinstance(row.get('metadata'), dict) else {}
        if filters:
            matched = True
            for key, expected in filters.items():
                actual = str(metadata.get(key) or '').strip().lower()
                if actual != expected:
                    matched = False
                    break
            if not matched:
                continue
        text = str(row.get('text') or '')
        embedding = row.get('embedding') if isinstance(row.get('embedding'), list) else None
        score = 0.0
        if query_embedding and embedding:
            score = _cosine_similarity(query_embedding, embedding)
        elif query_text:
            score = _lexical_similarity(query_text, text)
        timestamp_text = (
            str(metadata.get('timestamp') or '').strip()
            or str(row.get('created_at') or '').strip()
        )
        recency_score = _context_recency_score(timestamp_text)
        if query_text:
            score = ((1.0 - CONTEXT_RECENCY_WEIGHT) * score) + (CONTEXT_RECENCY_WEIGHT * recency_score)
        else:
            score = recency_score
        if filters:
            score += 0.02 * len(filters)
        if score <= 0 and query_text:
            continue
        scored.append({
            'id': str(row.get('id') or ''),
            'kind': str(row.get('kind') or ''),
            'source_key': str(row.get('source_key') or ''),
            'title': str(row.get('title') or ''),
            'text': text,
            'metadata': metadata if isinstance(metadata, dict) else {},
            'score': round(score, 4),
        })
    scored.sort(key=lambda item: float(item.get('score') or 0), reverse=True)
    return scored[:top_k]


def _format_context_pack(task_name: str, docs: List[Dict[str, Any]]) -> str:
    items = docs if isinstance(docs, list) else []
    if not items:
        return ''
    lines = [f"Context Pack for {task_name}:"]
    for index, doc in enumerate(items, start=1):
        title = str(doc.get('title') or doc.get('kind') or f'Doc {index}').strip()
        text = re.sub(r'\s+', ' ', str(doc.get('text') or '').strip())
        if len(text) > 320:
            text = text[:317].rstrip() + '...'
        lines.append(f"{index}. [{title}] {text}")
    return '\n'.join(lines)


def _context_engine_status() -> Dict[str, Any]:
    _context_engine_init()
    with _context_engine_lock:
        collection = _context_engine_connect()
        total = int(collection.count())
        rows = _context_docs_from_chroma_rows(collection.get(include=['metadatas']))
    by_kind: Dict[str, int] = {}
    for row in rows:
        kind = str(row.get('kind') or '').strip()
        if not kind:
            continue
        by_kind[kind] = by_kind.get(kind, 0) + 1
    return {
        'db_path': _get_context_engine_db_path(),
        'documents': total,
        'by_kind': by_kind,
        'bootstrapped': _context_engine_bootstrapped,
        'embedding_model': _get_openai_embedding_model(),
        'top_k': _get_context_engine_top_k(),
        'provider': 'chroma',
    }


def _get_resume_snapshots_state_path() -> str:
    return str(Path(_get_tailored_dir()) / RESUME_SNAPSHOTS_STATE_FILE)


def _normalize_resume_snapshot_item(raw, fallback_index: int = 0) -> Dict[str, object]:
    item = raw if isinstance(raw, dict) else {}
    resume_json = item.get('resume_json')
    if not isinstance(resume_json, dict):
        resume_json = None
    content_hash = str(item.get('content_hash') or '').strip()
    if not content_hash and resume_json is not None:
        content_hash = _resume_snapshot_content_hash(resume_json)
    raw_skills = item.get('claimed_skills')
    claimed_skills = []
    if isinstance(raw_skills, list):
        claimed_skills = [str(skill or '').strip() for skill in raw_skills if str(skill or '').strip()]
    elif resume_json is not None:
        claimed_skills = _extract_claimed_skills_from_resume_json(resume_json)
    deduped_skills: List[str] = []
    seen_skills = set()
    for skill in claimed_skills:
        if skill in seen_skills:
            continue
        seen_skills.add(skill)
        deduped_skills.append(skill)
    applied_raw = str(item.get('applied') or '').strip().lower()
    return {
        'id': str(item.get('id') or item.get('file_path') or fallback_index),
        'timestamp': str(item.get('timestamp') or item.get('saved_at') or item.get('created_at') or ''),
        'company': str(item.get('company') or ''),
        'job_title': str(item.get('job_title') or item.get('title') or ''),
        'application_link': str(item.get('application_link') or item.get('url') or ''),
        'file_path': str(item.get('file_path') or ''),
        'applied': applied_raw in {'true', '1', 'yes', 'y'},
        'applied_date': str(item.get('applied_date') or ''),
        'source': str(item.get('source') or 'saved_resume'),
        'source_ref': str(item.get('source_ref') or ''),
        'content_hash': content_hash,
        'claimed_skills': deduped_skills,
        'resume_json': resume_json,
    }


def _read_resume_snapshots_state() -> Dict[str, List[Dict[str, object]]]:
    payload = _read_json_file(_get_resume_snapshots_state_path(), {})
    raw_items = payload.get('items') if isinstance(payload, dict) else []
    items = [_normalize_resume_snapshot_item(item, index) for index, item in enumerate(raw_items or [])] if isinstance(raw_items, list) else []
    return {'items': items}


def _write_resume_snapshots_state(state: Dict[str, List[Dict[str, object]]]):
    _write_json_atomic(_get_resume_snapshots_state_path(), {'items': state.get('items', [])})


_resume_snapshots_lock = threading.Lock()


def _upsert_resume_snapshot(item: Dict[str, object]) -> Dict[str, object]:
    normalized = _normalize_resume_snapshot_item(item)
    file_path = str(normalized.get('file_path') or '')
    snapshot_id = str(normalized.get('id') or '').strip()
    with _resume_snapshots_lock:
        state = _read_resume_snapshots_state()
        replaced = False
        next_items: List[Dict[str, object]] = []
        for existing in state.get('items', []):
            existing_id = str(existing.get('id') or '').strip()
            existing_file_path = str(existing.get('file_path') or '').strip()
            if (file_path and existing_file_path == file_path) or (snapshot_id and existing_id == snapshot_id):
                next_items.append(normalized)
                replaced = True
            else:
                next_items.append(existing)
        if not replaced:
            next_items.append(normalized)
        state['items'] = next_items
        _write_resume_snapshots_state(state)
    try:
        _index_resume_snapshot_item(normalized)
    except Exception:
        pass
    return normalized


def _update_resume_snapshot_for_file(file_path: str, **updates):
    target = str(file_path or '').strip()
    if not target:
        return
    changed = False
    with _resume_snapshots_lock:
        state = _read_resume_snapshots_state()
        next_items: List[Dict[str, object]] = []
        for index, existing in enumerate(state.get('items', [])):
            if str(existing.get('file_path') or '') != target:
                next_items.append(existing)
                continue
            merged = dict(existing)
            merged.update(updates)
            next_items.append(_normalize_resume_snapshot_item(merged, index))
            changed = True
        if changed:
            state['items'] = next_items
            _write_resume_snapshots_state(state)
    if changed:
        try:
            _index_resume_snapshot_for_file(target)
        except Exception:
            pass


def _remove_resume_snapshot_for_file(file_path: str):
    target = str(file_path or '').strip()
    if not target:
        return
    with _resume_snapshots_lock:
        state = _read_resume_snapshots_state()
        next_items = [
            item for item in state.get('items', [])
            if str(item.get('file_path') or '') != target
        ]
        if len(next_items) == len(state.get('items', [])):
            return
        state['items'] = next_items
        _write_resume_snapshots_state(state)
    try:
        _context_delete_by_source_keys([_context_source_key('resume', target)])
    except Exception:
        pass


def _build_resume_snapshot_id(
    resume_json,
    source: str = '',
    source_ref: str = '',
    company: str = '',
    job_title: str = '',
    application_link: str = '',
    file_path: str = '',
) -> str:
    content_hash = _resume_snapshot_content_hash(resume_json)
    identity_parts = [
        str(source or '').strip(),
        str(source_ref or '').strip(),
        str(file_path or '').strip(),
        str(application_link or '').strip(),
        str(company or '').strip(),
        str(job_title or '').strip(),
        content_hash,
    ]
    seed = '||'.join(identity_parts)
    return f"snapshot::{hashlib.sha256(seed.encode('utf-8')).hexdigest()[:24]}"


def _snapshot_resume_state(
    resume_json,
    source: str = '',
    company: str = '',
    job_title: str = '',
    application_link: str = '',
    file_path: str = '',
    applied: bool = False,
    applied_date: str = '',
    source_ref: str = '',
    timestamp: str = '',
) -> Dict[str, object]:
    if not isinstance(resume_json, dict):
        raise RuntimeError('resume_json is required')
    normalized_source = str(source or 'snapshot').strip() or 'snapshot'
    normalized_source_ref = str(source_ref or application_link or file_path or f'{company}|{job_title}').strip()
    snapshot_id = _build_resume_snapshot_id(
        resume_json,
        source=normalized_source,
        source_ref=normalized_source_ref,
        company=company,
        job_title=job_title,
        application_link=application_link,
        file_path=file_path,
    )
    existing = None
    for item in _read_resume_snapshots_state().get('items', []):
        if str(item.get('id') or '').strip() == snapshot_id:
            existing = item
            break
    if existing is not None:
        return {'snapshot': existing, 'created': False}
    snapshot = _upsert_resume_snapshot({
        'id': snapshot_id,
        'timestamp': str(timestamp or datetime.now().strftime('%Y-%m-%d %H:%M:%S')).strip(),
        'company': str(company or '').strip(),
        'job_title': str(job_title or '').strip(),
        'application_link': str(application_link or '').strip(),
        'file_path': str(file_path or '').strip(),
        'applied': bool(applied),
        'applied_date': str(applied_date or '').strip(),
        'source': normalized_source,
        'source_ref': normalized_source_ref,
        'content_hash': _resume_snapshot_content_hash(resume_json),
        'resume_json': resume_json,
    })
    return {'snapshot': snapshot, 'created': True}


def _get_application_cases_state_path() -> str:
    return str(Path(_get_tailored_dir()) / APPLICATION_CASES_STATE_FILE)


def _normalize_application_case_chat_item(raw, fallback_role: str = 'user') -> Dict[str, str]:
    item = raw if isinstance(raw, dict) else {}
    role = str(item.get('role') or fallback_role).strip().lower()
    if role not in {'user', 'assistant'}:
        role = fallback_role
    return {
        'role': role,
        'content': str(item.get('content') or '').strip(),
        'timestamp': str(item.get('timestamp') or datetime.now().strftime('%Y-%m-%d %H:%M:%S')),
    }


def _normalize_application_case(raw) -> Dict[str, object]:
    item = raw if isinstance(raw, dict) else {}
    resume_json = item.get('resume_json')
    if not isinstance(resume_json, dict):
        resume_json = None
    review = item.get('review')
    if not isinstance(review, dict):
        review = None
    raw_history = item.get('qa_history')
    qa_history = []
    if isinstance(raw_history, list):
        qa_history = [
            _normalize_application_case_chat_item(entry)
            for entry in raw_history
            if str((entry or {}).get('content') if isinstance(entry, dict) else '').strip()
        ]
    return {
        'file_path': str(item.get('file_path') or '').strip(),
        'company': str(item.get('company') or '').strip(),
        'job_title': str(item.get('job_title') or '').strip(),
        'application_link': str(item.get('application_link') or '').strip(),
        'application_id': str(item.get('application_id') or '').strip(),
        'timestamp': str(item.get('timestamp') or '').strip(),
        'applied': bool(item.get('applied')),
        'applied_date': str(item.get('applied_date') or '').strip(),
        'remarks': str(item.get('remarks') or '').strip(),
        'job_description': str(item.get('job_description') or '').strip(),
        'jd_skills_summary': str(item.get('jd_skills_summary') or '').strip(),
        'generation_prompt': str(item.get('generation_prompt') or '').strip(),
        'resume_json': resume_json,
        'review': review,
        'review_raw': str(item.get('review_raw') or '').strip(),
        'review_generated_at': str(item.get('review_generated_at') or '').strip(),
        'qa_history': qa_history,
        'created_at': str(item.get('created_at') or '').strip(),
        'updated_at': str(item.get('updated_at') or '').strip(),
    }


def _read_application_cases_state() -> Dict[str, List[Dict[str, object]]]:
    payload = _read_json_file(_get_application_cases_state_path(), {})
    raw_items = payload.get('items') if isinstance(payload, dict) else []
    items = [_normalize_application_case(item) for item in raw_items] if isinstance(raw_items, list) else []
    return {'items': items}


def _write_application_cases_state(state: Dict[str, List[Dict[str, object]]]):
    _write_json_atomic(_get_application_cases_state_path(), {'items': state.get('items', [])})


_application_cases_lock = threading.Lock()


def _find_application_row(file_path: str) -> Optional[Dict[str, str]]:
    target = str(file_path or '').strip()
    if not target:
        return None
    for row in _read_applications_csv_rows():
        if str(row.get('file_path') or '').strip() == target:
            return row
    return None


def _find_resume_snapshot_for_file(file_path: str) -> Optional[Dict[str, object]]:
    target = str(file_path or '').strip()
    if not target:
        return None
    for item in _read_resume_snapshots_state().get('items', []):
        if str(item.get('file_path') or '').strip() == target:
            return item
    return None


def _application_case_match_keys(source: Dict[str, str]) -> List[str]:
    return _application_match_keys({
        'company': source.get('company', ''),
        'job_title': source.get('job_title', ''),
        'application_link': source.get('application_link', ''),
    })


def _read_saved_job_description_rows() -> List[Dict[str, str]]:
    path = _get_job_desc_path()
    rows: List[Dict[str, str]] = []
    if not os.path.exists(path):
        return rows
    try:
        with open(path, newline='', encoding='utf-8') as f:
            reader = csv.DictReader(f)
            for row in reader:
                rows.append({str(k): str(v or '') for k, v in row.items() if k})
    except Exception:
        return []
    return rows


def _find_best_case_context(application_row: Dict[str, str]) -> Dict[str, object]:
    target_keys = set(_application_match_keys(application_row))
    if not target_keys:
        return {}
    candidates: List[Dict[str, object]] = []
    for row in _read_saved_job_description_rows():
        candidates.append({
            'keys': set(_application_case_match_keys({
                'company': row.get('company', ''),
                'job_title': row.get('job_title', ''),
                'application_link': row.get('application_link', ''),
            })),
            'job_description': str(row.get('job_description') or '').strip(),
            'jd_skills_summary': '',
            'generation_prompt': '',
            'timestamp': str(row.get('timestamp') or '').strip(),
            'score': 3 if str(row.get('job_description') or '').strip() else 0,
        })
    prompt_state = _load_prompt_jobs_state()
    prompt_timestamp = str(prompt_state.get('updated_at') or '').strip()
    for bucket in ('jobs', 'seen'):
        for item in prompt_state.get(bucket, []):
            candidates.append({
                'keys': set(_prompt_job_match_keys(item)),
                'job_description': str(item.get('description') or '').strip(),
                'jd_skills_summary': str(item.get('summary') or '').strip(),
                'generation_prompt': '',
                'timestamp': prompt_timestamp,
                'score': (3 if str(item.get('description') or '').strip() else 0) + (1 if str(item.get('summary') or '').strip() else 0),
            })
    for item in _read_cook_queue_state().get('items', []):
        candidates.append({
            'keys': set(_application_case_match_keys({
                'company': str(item.get('company') or ''),
                'job_title': str(item.get('job_title') or ''),
                'application_link': str(item.get('application_link') or ''),
            })),
            'job_description': str(item.get('description') or '').strip(),
            'jd_skills_summary': str(item.get('summary') or '').strip(),
            'generation_prompt': str(item.get('prompt') or '').strip(),
            'timestamp': str(item.get('created_at') or '').strip(),
            'score': (
                (3 if str(item.get('description') or '').strip() else 0)
                + (1 if str(item.get('summary') or '').strip() else 0)
                + (1 if str(item.get('prompt') or '').strip() else 0)
            ),
        })
    best: Dict[str, object] = {}
    best_score = -1
    for candidate in candidates:
        candidate_keys = candidate.get('keys')
        if not isinstance(candidate_keys, set) or not candidate_keys.intersection(target_keys):
            continue
        score = int(candidate.get('score') or 0)
        if score > best_score:
            best = candidate
            best_score = score
    return {
        'job_description': str(best.get('job_description') or '').strip(),
        'jd_skills_summary': str(best.get('jd_skills_summary') or '').strip(),
        'generation_prompt': str(best.get('generation_prompt') or '').strip(),
        'timestamp': str(best.get('timestamp') or '').strip(),
    } if best_score >= 0 else {}


def _merge_application_case(existing, updates) -> Dict[str, object]:
    now = datetime.now().strftime('%Y-%m-%d %H:%M:%S')
    base = _normalize_application_case(existing or {})
    raw = updates if isinstance(updates, dict) else {}
    if not base.get('created_at'):
        base['created_at'] = str(raw.get('created_at') or now)
    text_fields = [
        'file_path', 'company', 'job_title', 'application_link', 'application_id', 'timestamp',
        'applied_date', 'remarks', 'job_description', 'jd_skills_summary', 'generation_prompt',
        'review_raw', 'review_generated_at',
    ]
    for key in text_fields:
        if key in raw:
            base[key] = str(raw.get(key) or '').strip()
    if 'applied' in raw:
        raw_applied = raw.get('applied')
        if isinstance(raw_applied, str):
            base['applied'] = raw_applied.strip().lower() in {'true', '1', 'yes', 'y'}
        else:
            base['applied'] = bool(raw_applied)
    if 'resume_json' in raw:
        resume_json = raw.get('resume_json')
        if isinstance(resume_json, dict):
            base['resume_json'] = resume_json
    if 'review' in raw:
        review = raw.get('review')
        base['review'] = review if isinstance(review, dict) else None
    if 'qa_history' in raw and isinstance(raw.get('qa_history'), list):
        base['qa_history'] = [
            _normalize_application_case_chat_item(entry)
            for entry in raw.get('qa_history', [])
            if str((entry or {}).get('content') if isinstance(entry, dict) else '').strip()
        ]
    base['updated_at'] = now
    return _normalize_application_case(base)


def _upsert_application_case(updates) -> Dict[str, object]:
    raw = updates if isinstance(updates, dict) else {}
    file_path = str(raw.get('file_path') or '').strip()
    if not file_path:
        raise RuntimeError('file_path is required for application cases')
    with _application_cases_lock:
        state = _read_application_cases_state()
        merged = None
        next_items: List[Dict[str, object]] = []
        for item in state.get('items', []):
            if str(item.get('file_path') or '').strip() == file_path:
                merged = _merge_application_case(item, raw)
                next_items.append(merged)
            else:
                next_items.append(item)
        if merged is None:
            merged = _merge_application_case({'file_path': file_path}, raw)
            next_items.append(merged)
        state['items'] = next_items
        _write_application_cases_state(state)
    try:
        _index_application_case_for_file(file_path)
    except Exception:
        pass
    return merged


def _remove_application_case_for_file(file_path: str):
    target = str(file_path or '').strip()
    if not target:
        return
    with _application_cases_lock:
        state = _read_application_cases_state()
        next_items = [
            item for item in state.get('items', [])
            if str(item.get('file_path') or '').strip() != target
        ]
        if len(next_items) == len(state.get('items', [])):
            return
        state['items'] = next_items
        _write_application_cases_state(state)
    try:
        _context_delete_by_source_keys([_context_source_key('case', target)])
    except Exception:
        pass


def _ensure_application_case(file_path: str) -> Optional[Dict[str, object]]:
    target = str(file_path or '').strip()
    if not target:
        return None
    existing = None
    for item in _read_application_cases_state().get('items', []):
        if str(item.get('file_path') or '').strip() == target:
            existing = item
            break
    app_row = _find_application_row(target)
    if existing is None and app_row is None:
        return None
    updates: Dict[str, object] = {'file_path': target}
    if app_row is not None:
        updates.update({
            'company': app_row.get('company', ''),
            'job_title': app_row.get('job_title', ''),
            'application_link': app_row.get('application_link', ''),
            'timestamp': app_row.get('timestamp', ''),
            'applied': app_row.get('applied', ''),
            'applied_date': app_row.get('applied_date', ''),
            'remarks': app_row.get('remarks', ''),
        })
        best_context = _find_best_case_context(app_row)
        if best_context.get('job_description'):
            updates['job_description'] = best_context.get('job_description')
        if best_context.get('jd_skills_summary'):
            updates['jd_skills_summary'] = best_context.get('jd_skills_summary')
        if best_context.get('generation_prompt'):
            updates['generation_prompt'] = best_context.get('generation_prompt')
    snapshot = _find_resume_snapshot_for_file(target)
    if snapshot is not None and isinstance(snapshot.get('resume_json'), dict):
        updates['resume_json'] = snapshot.get('resume_json')
        if not updates.get('timestamp'):
            updates['timestamp'] = snapshot.get('timestamp', '')
    if existing is not None and isinstance(existing.get('review'), dict):
        updates['review'] = existing.get('review')
        updates['review_raw'] = existing.get('review_raw', '')
        updates['review_generated_at'] = existing.get('review_generated_at', '')
    if existing is not None:
        if isinstance(existing.get('qa_history'), list):
            updates['qa_history'] = existing.get('qa_history', [])
        if existing.get('application_id') and not updates.get('application_id'):
            updates['application_id'] = existing.get('application_id', '')
        if existing.get('job_description') and not updates.get('job_description'):
            updates['job_description'] = existing.get('job_description', '')
        if existing.get('jd_skills_summary') and not updates.get('jd_skills_summary'):
            updates['jd_skills_summary'] = existing.get('jd_skills_summary', '')
        if existing.get('generation_prompt') and not updates.get('generation_prompt'):
            updates['generation_prompt'] = existing.get('generation_prompt', '')
        if isinstance(existing.get('resume_json'), dict) and 'resume_json' not in updates:
            updates['resume_json'] = existing.get('resume_json')
    return _upsert_application_case(updates)


def _validate_application_case_grounding(case: Dict[str, object]):
    if not str(case.get('job_description') or '').strip():
        raise RuntimeError('Application case is missing a job description')
    if not isinstance(case.get('resume_json'), dict):
        raise RuntimeError('Application case is missing a saved resume JSON snapshot')


def _review_application_case(case: Dict[str, object]) -> Tuple[Dict[str, object], str]:
    _validate_application_case_grounding(case)
    job_description = str(case.get('job_description') or '').strip()
    resume_json = case.get('resume_json')
    context_pack = _build_context_pack(
        'application_case_review',
        job_description=job_description,
        company=str(case.get('company') or '').strip(),
        job_title=str(case.get('job_title') or '').strip(),
        application_link=str(case.get('application_link') or '').strip(),
        candidate_resume_json=resume_json,
    )
    prompt = (
        DEFAULT_APPLICATION_CASE_REVIEW_PROMPT
        .replace('{{JOB_DESCRIPTION}}', job_description)
        .replace('{{RESUME_TEXT_OR_JSON}}', json.dumps(resume_json, indent=2))
    )
    if context_pack.get('formatted'):
        prompt = f"{prompt}\n\nRetrieved Context:\n{context_pack['formatted']}"
    parsed, raw = _request_openai_json(
        [
            {'role': 'system', 'content': 'Return only valid JSON. No markdown or commentary.'},
            {'role': 'user', 'content': prompt},
        ],
        temperature=0.2,
        max_tokens=3200,
        model=_get_openai_review_model(),
        timeout=60,
    )
    parsed['generated_at'] = datetime.now().strftime('%Y-%m-%d %H:%M:%S')
    return parsed, raw


def _application_case_question_mode(question: str) -> str:
    text = str(question or '').strip().lower()
    if not text:
        return 'analysis'
    analysis_patterns = (
        r'\b(score|ats|review|analy[sz]e|analysis|critique|feedback|weak|weaker|missing|gap|improve|rewrite|rank|compare|fit|match)\b',
    )
    applicant_patterns = (
        r'^\s*why\s+[a-z0-9& ,.\-]+\?\s*$',
        r'\bwhy do you want to (?:work|join)\b',
        r'\bwhy (?:this|the) (?:company|role|job|team)\b',
        r'\bwhy (?:us|here)\b',
        r'\bhow should i answer\b',
        r'\bdraft (?:an? )?answer\b',
        r'\bwrite (?:an? )?answer\b',
        r'\btell me about yourself\b',
        r'\bintroduce yourself\b',
        r'\bwalk me through your resume\b',
        r'\bwhy should we hire you\b',
        r'\bwhat (?:are|were) your (?:early )?achievements\b',
        r'\bwhat are you proud of\b',
        r'\bcover letter\b',
        r'\bmotivat(?:ion|ed)\b',
        r'\bwhy are you interested\b',
    )
    if any(re.search(pattern, text, flags=re.IGNORECASE) for pattern in analysis_patterns):
        return 'analysis'
    if any(re.search(pattern, text, flags=re.IGNORECASE) for pattern in applicant_patterns):
        return 'applicant_answer'
    return 'analysis'


def _application_case_qa_system_prompt(question: str) -> str:
    if _application_case_question_mode(question) == 'applicant_answer':
        return DEFAULT_APPLICATION_CASE_APPLICANT_PROMPT
    return DEFAULT_APPLICATION_CASE_QA_SYSTEM_PROMPT


def _answer_application_case_question(case: Dict[str, object], question: str) -> str:
    _validate_application_case_grounding(case)
    question_mode = _application_case_question_mode(question)
    context_pack = _build_context_pack(
        'case_qa',
        job_description=str(case.get('job_description') or '').strip(),
        company=str(case.get('company') or '').strip(),
        job_title=str(case.get('job_title') or '').strip(),
        application_link=str(case.get('application_link') or '').strip(),
        candidate_resume_json=case.get('resume_json'),
        question=question,
    )
    prompt_sections = [
        f"Company: {str(case.get('company') or '').strip()}",
        f"Role: {str(case.get('job_title') or '').strip()}",
        f"Application Link: {str(case.get('application_link') or '').strip()}",
        f"Answer Mode: {'Applicant draft answer in first person' if question_mode == 'applicant_answer' else 'Case analysis'}",
        "",
        "Job Description:",
        str(case.get('job_description') or '').strip() or '[Missing job description]',
        "",
        "Resume JSON:",
        json.dumps(case.get('resume_json') if isinstance(case.get('resume_json'), dict) else {}, indent=2),
        "",
        "Latest ATS Review JSON:",
        json.dumps(case.get('review') if isinstance(case.get('review'), dict) else {}, indent=2),
    ]
    if context_pack.get('formatted'):
        prompt_sections.extend(["", "Retrieved Context:", str(context_pack.get('formatted') or '').strip()])
    messages: List[Dict[str, str]] = [
        {'role': 'system', 'content': _application_case_qa_system_prompt(question)},
        {'role': 'user', 'content': '\n'.join(prompt_sections).strip()},
    ]
    history = case.get('qa_history') if isinstance(case.get('qa_history'), list) else []
    for item in history[-8:]:
        role = str((item or {}).get('role') if isinstance(item, dict) else '').strip().lower()
        content = str((item or {}).get('content') if isinstance(item, dict) else '').strip()
        if role in {'user', 'assistant'} and content:
            messages.append({'role': role, 'content': content})
    messages.append({'role': 'user', 'content': str(question or '').strip()})
    return _request_openai_chat(
        messages,
        temperature=0.2,
        max_tokens=700,
        model=_get_openai_review_model(),
        timeout=50,
    )


def _job_skill_signal_key(company: str, job_title: str, application_link: str, fallback: str) -> str:
    link_key = _normalize_match_link(application_link)
    if link_key:
        return f'link:{link_key}'
    company_key = _normalize_match_text(company)
    title_key = _normalize_match_text(job_title)
    if company_key and title_key:
        return f'company_title:{company_key}|{title_key}'
    return fallback


def _merge_job_skill_signal(signals: Dict[str, Dict[str, object]], *, company: str = '', job_title: str = '', application_link: str = '', description: str = '', summary: str = '', source: str = '', timestamp: str = ''):
    key = _job_skill_signal_key(company, job_title, application_link, fallback=f'fallback:{len(signals)}')
    if key not in signals:
        signals[key] = {
            'key': key,
            'company': str(company or ''),
            'job_title': str(job_title or ''),
            'application_link': str(application_link or ''),
            'timestamp': str(timestamp or ''),
            'sources': [],
            'summary_parts': [],
            'description_parts': [],
        }
    entry = signals[key]
    if company and not entry.get('company'):
        entry['company'] = str(company)
    if job_title and not entry.get('job_title'):
        entry['job_title'] = str(job_title)
    if application_link and not entry.get('application_link'):
        entry['application_link'] = str(application_link)
    if timestamp and not entry.get('timestamp'):
        entry['timestamp'] = str(timestamp)
    if source and source not in entry['sources']:
        entry['sources'].append(source)
    summary_text = str(summary or '').strip()
    description_text = str(description or '').strip()
    if summary_text and summary_text not in entry['summary_parts']:
        entry['summary_parts'].append(summary_text)
    if description_text and description_text not in entry['description_parts']:
        entry['description_parts'].append(description_text)


def _skill_priority_rank(priority: str) -> int:
    return {'High': 0, 'Medium': 1, 'Low': 2}.get(str(priority or ''), 3)


def _build_skill_map_payload(current_resume_json=None) -> Dict[str, object]:
    current_claims = set(_extract_claimed_skills_from_resume_json(current_resume_json))
    resume_snapshots = _read_resume_snapshots_state().get('items', [])
    cook_queue_items = _read_cook_queue_state().get('items', [])

    historical_claim_sources: List[Dict[str, object]] = []
    for snapshot in resume_snapshots:
        claimed_skills = snapshot.get('claimed_skills')
        if isinstance(claimed_skills, list) and claimed_skills:
            historical_claim_sources.append(snapshot)

    for item in cook_queue_items:
        result_json = item.get('result_json')
        if not isinstance(result_json, dict):
            continue
        claimed_skills = _extract_claimed_skills_from_resume_json(result_json)
        if not claimed_skills:
            continue
        historical_claim_sources.append({
            'timestamp': str(item.get('completed_at') or item.get('created_at') or ''),
            'company': str(item.get('company') or ''),
            'job_title': str(item.get('job_title') or ''),
            'application_link': str(item.get('application_link') or ''),
            'file_path': '',
            'applied': False,
            'applied_date': '',
            'source': 'cook_queue',
            'claimed_skills': claimed_skills,
            'resume_json': result_json,
        })

    job_signals: Dict[str, Dict[str, object]] = {}

    job_desc_path = _get_job_desc_path()
    if os.path.exists(job_desc_path):
        try:
            with open(job_desc_path, newline='', encoding='utf-8') as f:
                reader = csv.DictReader(f)
                for row in reader:
                    _merge_job_skill_signal(
                        job_signals,
                        company=str((row or {}).get('company') or ''),
                        job_title=str((row or {}).get('job_title') or ''),
                        application_link=str((row or {}).get('application_link') or ''),
                        description=str((row or {}).get('job_description') or ''),
                        source='job_description',
                        timestamp=str((row or {}).get('timestamp') or ''),
                    )
        except Exception:
            pass

    prompt_state = _load_prompt_jobs_state()
    prompt_timestamp = str(prompt_state.get('updated_at') or '')
    for bucket in ('jobs', 'seen'):
        for item in prompt_state.get(bucket, []):
            _merge_job_skill_signal(
                job_signals,
                company=str(item.get('company') or ''),
                job_title=str(item.get('title') or ''),
                application_link=str(item.get('url') or ''),
                description=str(item.get('description') or ''),
                summary=str(item.get('summary') or ''),
                source=f'prompt_{bucket}',
                timestamp=prompt_timestamp,
            )

    for item in cook_queue_items:
        _merge_job_skill_signal(
            job_signals,
            company=str(item.get('company') or ''),
            job_title=str(item.get('job_title') or ''),
            application_link=str(item.get('application_link') or ''),
            description=str(item.get('description') or ''),
            summary=str(item.get('summary') or ''),
            source='cook_queue',
            timestamp=str(item.get('created_at') or ''),
        )

    all_items: Dict[str, Dict[str, object]] = {
        str(item.get('skill')): {
            'skill': str(item.get('skill')),
            'category': str(item.get('category') or 'Other'),
            'requested_count': 0,
            'claimed_current': str(item.get('skill')) in current_claims,
            'claimed_history_count': 0,
            'gap': False,
            'priority': 'Low',
            'status': 'monitor',
            'action': 'Monitor',
            'sample_requested_by': [],
            'sample_claimed_by': [],
        }
        for item in SKILL_CATALOG
    }

    def ensure_skill_entry(skill_name: str) -> Dict[str, object]:
        if skill_name not in all_items:
            all_items[skill_name] = {
                'skill': skill_name,
                'category': 'Other',
                'requested_count': 0,
                'claimed_current': skill_name in current_claims,
                'claimed_history_count': 0,
                'gap': False,
                'priority': 'Low',
                'status': 'monitor',
                'action': 'Monitor',
                'sample_requested_by': [],
                'sample_claimed_by': [],
            }
        return all_items[skill_name]

    for source in historical_claim_sources:
        for skill_name in source.get('claimed_skills', []) if isinstance(source.get('claimed_skills'), list) else []:
            item = ensure_skill_entry(str(skill_name))
            item['claimed_history_count'] += 1
            claimed_samples = item.get('sample_claimed_by')
            if isinstance(claimed_samples, list) and len(claimed_samples) < 3:
                claimed_samples.append({
                    'company': str(source.get('company') or ''),
                    'job_title': str(source.get('job_title') or ''),
                    'timestamp': str(source.get('timestamp') or ''),
                    'source': str(source.get('source') or ''),
                    'file_path': str(source.get('file_path') or ''),
                    'applied': bool(source.get('applied')),
                })

    for signal in job_signals.values():
        combined = '\n\n'.join([
            *[str(part) for part in signal.get('summary_parts', []) if str(part).strip()],
            *[str(part) for part in signal.get('description_parts', []) if str(part).strip()],
        ])
        if not combined.strip():
            continue
        for skill_name in _extract_skills_from_text(combined):
            item = ensure_skill_entry(skill_name)
            item['requested_count'] += 1
            requested_samples = item.get('sample_requested_by')
            if isinstance(requested_samples, list) and len(requested_samples) < 3:
                requested_samples.append({
                    'company': str(signal.get('company') or ''),
                    'job_title': str(signal.get('job_title') or ''),
                    'timestamp': str(signal.get('timestamp') or ''),
                    'source': ', '.join(signal.get('sources', [])[:2]) if isinstance(signal.get('sources'), list) else '',
                })

    for skill_name in current_claims:
        ensure_skill_entry(skill_name)['claimed_current'] = True

    skill_items: List[Dict[str, object]] = []
    for item in all_items.values():
        requested_count = int(item.get('requested_count') or 0)
        claimed_current = bool(item.get('claimed_current'))
        claimed_history_count = int(item.get('claimed_history_count') or 0)
        gap = requested_count > 0 and not claimed_current
        if gap and requested_count >= 6:
            priority = 'High'
            action = 'Build evidence through a project or deeper applied work'
            status = 'gap'
        elif gap and requested_count >= 3:
            priority = 'Medium'
            action = 'Targeted learning plus one interview ready example'
            status = 'gap'
        elif gap and requested_count >= 1:
            priority = 'Low'
            action = 'Monitor demand and learn if it matches your target roles'
            status = 'gap'
        elif claimed_current and requested_count >= 6 and claimed_history_count <= 1:
            priority = 'Medium'
            action = 'Deepen resume evidence with stronger stories and metrics'
            status = 'claimed'
        elif claimed_current and requested_count >= 1:
            priority = 'Low'
            action = 'Maintain and keep evidence current'
            status = 'claimed'
        elif requested_count >= 1:
            priority = 'Low'
            action = 'Monitor demand'
            status = 'requested'
        elif claimed_current or claimed_history_count >= 1:
            priority = 'Low'
            action = 'Already part of your profile'
            status = 'claimed'
        else:
            priority = 'Low'
            action = 'Monitor'
            status = 'monitor'
        item['gap'] = gap
        item['priority'] = priority
        item['status'] = status
        item['action'] = action
        if requested_count or claimed_current or claimed_history_count:
            skill_items.append(item)

    skill_items.sort(
        key=lambda item: (
            _skill_priority_rank(str(item.get('priority') or '')),
            -int(item.get('requested_count') or 0),
            0 if bool(item.get('gap')) else 1,
            str(item.get('skill') or '').lower(),
        )
    )

    categories: List[Dict[str, object]] = []
    for category in sorted({str(item.get('category') or 'Other') for item in skill_items}):
        category_items = [item for item in skill_items if str(item.get('category') or 'Other') == category]
        categories.append({
            'category': category,
            'skills': len(category_items),
            'requested': sum(1 for item in category_items if int(item.get('requested_count') or 0) > 0),
            'claimed_current': sum(1 for item in category_items if bool(item.get('claimed_current'))),
            'gaps': sum(1 for item in category_items if bool(item.get('gap'))),
        })

    applications_total = len(_read_applications_csv_rows())
    snapshot_count = len(resume_snapshots)
    notes: List[str] = []
    missing_snapshots = max(applications_total - snapshot_count, 0)
    if missing_snapshots > 0:
        notes.append(
            f'{missing_snapshots} saved application entries predate resume JSON snapshots, so historical claim coverage is partial until those resumes are re-saved.'
        )
    if not current_claims:
        notes.append('Current editor JSON did not contribute any recognized skills to the live view.')

    priority_items = [item for item in skill_items if bool(item.get('gap')) or str(item.get('priority') or '') == 'Medium']
    claimed_items = [item for item in skill_items if bool(item.get('claimed_current'))]

    return {
        'generated_at': datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
        'summary': {
            'tracked_skills': len(skill_items),
            'current_claimed': len(current_claims),
            'requested_skills': sum(1 for item in skill_items if int(item.get('requested_count') or 0) > 0),
            'high_priority_gaps': sum(1 for item in skill_items if bool(item.get('gap')) and str(item.get('priority') or '') == 'High'),
            'medium_priority_gaps': sum(1 for item in skill_items if bool(item.get('gap')) and str(item.get('priority') or '') == 'Medium'),
            'resume_snapshots': snapshot_count,
            'claim_sources': len(historical_claim_sources),
            'job_signals': len(job_signals),
        },
        'categories': categories,
        'priority': priority_items,
        'claimed': claimed_items,
        'all_skills': skill_items,
        'notes': notes,
    }


def _get_prompt_jobs_state_path() -> str:
    return str(Path(_get_tailored_dir()) / PROMPT_JOBS_STATE_FILE)


def _get_cook_queue_state_path() -> str:
    return str(Path(_get_tailored_dir()) / COOK_QUEUE_STATE_FILE)


def _normalize_prompt_job_item(raw, fallback_index: int = 0) -> Dict[str, str]:
    item = raw if isinstance(raw, dict) else {}
    description = str(item.get('description') or item.get('job_description') or '').strip()
    summary = str(
        item.get('summary')
        or item.get('skills_summary')
        or item.get('skillsSummary')
        or ''
    ).strip()
    status = str(item.get('summaryStatus') or item.get('summary_status') or '').strip().lower()
    if summary:
        status = 'done'
    elif description:
        status = status if status in {'loading', 'error'} else 'idle'
    else:
        status = 'skipped'
    return {
        'key': str(item.get('key') or item.get('jobId') or item.get('id') or fallback_index),
        'jobId': str(item.get('jobId') or item.get('job_id') or item.get('id') or ''),
        'title': str(item.get('title') or item.get('job_title') or ''),
        'company': str(item.get('company') or item.get('company_name') or ''),
        'location': str(item.get('location') or ''),
        'url': str(item.get('url') or item.get('jobLink') or item.get('application_link') or ''),
        'description': description,
        'summary': summary,
        'summaryStatus': status,
    }


def _normalize_prompt_jobs_state(payload) -> Dict[str, object]:
    raw = payload if isinstance(payload, dict) else {}
    jobs_raw = raw.get('jobs')
    seen_raw = raw.get('seen')
    jobs = [_normalize_prompt_job_item(item, index) for index, item in enumerate(jobs_raw or [])] if isinstance(jobs_raw, list) else []
    seen = [_normalize_prompt_job_item(item, index) for index, item in enumerate(seen_raw or [])] if isinstance(seen_raw, list) else []
    return {
        'file_name': str(raw.get('file_name') or raw.get('fileName') or ''),
        'jobs': jobs,
        'seen': seen,
        'updated_at': str(raw.get('updated_at') or raw.get('updatedAt') or ''),
    }


def _normalize_match_text(value: str) -> str:
    return re.sub(r'\s+', ' ', str(value or '').strip().lower())


def _normalize_match_link(value: str) -> str:
    text = str(value or '').strip()
    if not text:
        return ''
    text = re.sub(r'#.*$', '', text)
    text = text.rstrip('/')
    return text.lower()


def _seconds_since_timestamp(value: str) -> float:
    text = str(value or '').strip()
    if not text:
        return float('inf')
    for fmt in ('%Y-%m-%d %H:%M:%S', '%Y-%m-%dT%H:%M:%S'):
        try:
            parsed = datetime.strptime(text, fmt)
            return max(0.0, (datetime.now() - parsed).total_seconds())
        except Exception:
            continue
    return float('inf')


def _prompt_job_match_keys(job: Dict[str, str]) -> List[str]:
    keys: List[str] = []
    link = _normalize_match_link(job.get('url', ''))
    if link:
        keys.append(f'link:{link}')
    company = _normalize_match_text(job.get('company', ''))
    title = _normalize_match_text(job.get('title', ''))
    if company and title:
        keys.append(f'company_title:{company}|{title}')
    return keys


def _application_match_keys(row: Dict[str, str]) -> List[str]:
    keys: List[str] = []
    link = _normalize_match_link(row.get('application_link', ''))
    if link:
        keys.append(f'link:{link}')
    company = _normalize_match_text(row.get('company', ''))
    title = _normalize_match_text(row.get('job_title', ''))
    if company and title:
        keys.append(f'company_title:{company}|{title}')
    return keys


def _reconcile_prompt_jobs_state_with_applied(payload) -> Dict[str, object]:
    state = _normalize_prompt_jobs_state(payload)
    applied_rows = [
        row for row in _read_applications_csv_rows()
        if str(row.get('applied', '')).strip().lower() in {'true', '1', 'yes', 'y'}
    ]
    applied_keys = {
        key
        for row in applied_rows
        for key in _application_match_keys(row)
        if key
    }
    seen_by_key: Dict[str, Dict[str, str]] = {}
    seen_order: List[str] = []

    def add_seen(job: Dict[str, str]):
        job_key = str(job.get('key') or '')
        if not job_key:
            return
        if job_key not in seen_by_key:
            seen_order.append(job_key)
        seen_by_key[job_key] = _normalize_prompt_job_item(job)

    for job in state.get('seen', []):
        add_seen(job)

    remaining_jobs: List[Dict[str, str]] = []
    for job in state.get('jobs', []):
        match_keys = _prompt_job_match_keys(job)
        if match_keys and any(key in applied_keys for key in match_keys):
            add_seen(job)
            continue
        remaining_jobs.append(_normalize_prompt_job_item(job))

    return {
        'file_name': str(state.get('file_name') or ''),
        'jobs': remaining_jobs,
        'seen': [seen_by_key[key] for key in seen_order],
        'updated_at': datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
    }


def _load_prompt_jobs_state() -> Dict[str, object]:
    path = _get_prompt_jobs_state_path()
    state = _reconcile_prompt_jobs_state_with_applied(_read_json_file(path, {}))
    _write_json_atomic(path, state)
    return state


def _save_prompt_jobs_state(payload) -> Dict[str, object]:
    state = _reconcile_prompt_jobs_state_with_applied(payload)
    _write_json_atomic(_get_prompt_jobs_state_path(), state)
    return state


def _request_openai_chat(
    messages: List[Dict[str, str]],
    temperature: float = 0.3,
    max_tokens: int = 2000,
    model: Optional[str] = None,
    timeout: int = 40,
) -> str:
    openai_api_key = _get_openai_api_key()
    if not openai_api_key:
        raise RuntimeError('OPENAI_API_KEY is not set')

    body = {
        'model': model or _get_openai_model(),
        'messages': messages,
        'temperature': temperature,
        'max_tokens': max_tokens,
    }
    req = urllib.request.Request(
        _get_openai_api_url(),
        data=json.dumps(body).encode('utf-8'),
        headers={
            'Authorization': f'Bearer {openai_api_key}',
            'Content-Type': 'application/json',
        },
        method='POST',
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode('utf-8')
        data = json.loads(raw)
        return str(data.get('choices', [{}])[0].get('message', {}).get('content', '')).strip()
    except urllib.error.HTTPError as e:
        try:
            err_body = e.read().decode('utf-8')
        except Exception:
            err_body = ''
        raise RuntimeError(f'OpenAI error: {e.code} {err_body}') from e
    except Exception as e:
        raise RuntimeError(f'OpenAI request failed: {e}') from e


def _is_retryable_model_error(message: str) -> bool:
    text = str(message or '').strip().lower()
    if not text:
        return False
    retryable_markers = (
        'internal error',
        'error finding id',
        'openai request failed',
        'openai error: 429',
        'openai error: 500',
        'openai error: 502',
        'openai error: 503',
        'openai error: 504',
        'temporarily unavailable',
        'timeout',
        'connection reset',
    )
    return any(marker in text for marker in retryable_markers)


def _reviewer_failure_summary(error) -> str:
    if _is_retryable_model_error(str(error or '')):
        return 'Reviewer request failed temporarily.'
    return 'Review step failed for this candidate.'


def _request_openai_json(
    messages: List[Dict[str, str]],
    temperature: float = 0.2,
    max_tokens: int = 1200,
    model: Optional[str] = None,
    timeout: int = 40,
) -> Tuple[Dict[str, object], str]:
    last_error = None
    for attempt in range(3):
        try:
            raw = _request_openai_chat(
                messages,
                temperature=temperature,
                max_tokens=max_tokens,
                model=model,
                timeout=timeout,
            )
            parsed, err = _extract_json_from_text(raw)
            if err:
                raise RuntimeError(f'Invalid JSON from model: {err}')
            if not isinstance(parsed, dict):
                raise RuntimeError('Model returned non-object JSON')
            return parsed, raw
        except Exception as e:
            last_error = e
            if attempt >= 2 or not _is_retryable_model_error(str(e)):
                break
            time.sleep(0.75 * (attempt + 1))
    raise RuntimeError(str(last_error or 'OpenAI JSON request failed'))


def _cook_prompt_to_resume_json(
    prompt: str,
    temperature: float = 0.3,
    max_tokens: int = 2000,
    model: Optional[str] = None,
) -> Tuple[Dict[str, object], str]:
    content = _request_openai_chat(
        [
            {'role': 'system', 'content': 'Return only valid JSON. Do not include explanations or markdown.'},
            {'role': 'user', 'content': str(prompt or '').strip()},
        ],
        temperature=temperature,
        max_tokens=max_tokens,
        model=model,
    )
    parsed, err = _extract_json_from_text(content)
    if err:
        raise RuntimeError(f'Invalid JSON from model: {err}')
    if not isinstance(parsed, dict):
        raise RuntimeError('Model returned non-object JSON')
    return parsed, content


def _normalize_pipeline_reviewer_result(raw, reviewer_id: str = '') -> Dict[str, object]:
    item = raw if isinstance(raw, dict) else {}
    raw_dimensions = item.get('dimension_scores') if isinstance(item.get('dimension_scores'), dict) else {}
    dimension_scores = {
        str(key): _clamp_score(value)
        for key, value in raw_dimensions.items()
        if str(key or '').strip()
    }
    summary = str(item.get('summary') or item.get('reason') or '').strip()
    error = str(item.get('error') or '').strip()
    if not summary and error:
        summary = error
    return {
        'reviewer_id': reviewer_id or str(item.get('reviewer_id') or '').strip(),
        'score': _clamp_score(item.get('score')),
        'summary': summary,
        'strengths': _normalize_text_list(item.get('strengths'), limit=4),
        'concerns': _normalize_text_list(item.get('concerns'), limit=4),
        'directions': _normalize_text_list(item.get('directions'), limit=6),
        'fatal_issues': _normalize_text_list(item.get('fatal_issues'), limit=4),
        'dimension_scores': dimension_scores,
        'error': error,
    }


def _normalize_revision_synthesis(raw) -> Dict[str, object]:
    item = raw if isinstance(raw, dict) else {}
    prioritized_raw = item.get('prioritized_changes') if isinstance(item.get('prioritized_changes'), list) else []
    prioritized_changes: List[Dict[str, object]] = []
    for index, entry in enumerate(prioritized_raw, start=1):
        if not isinstance(entry, dict):
            continue
        change = str(entry.get('change') or '').strip()
        why = str(entry.get('why') or '').strip()
        if not change:
            continue
        try:
            priority = int(entry.get('priority') or index)
        except Exception:
            priority = index
        prioritized_changes.append({
            'priority': max(1, priority),
            'change': change,
            'why': why,
        })
    prioritized_changes.sort(key=lambda entry: int(entry.get('priority') or 0))
    return {
        'summary': str(item.get('summary') or '').strip(),
        'prioritized_changes': prioritized_changes[:5],
        'keep': _normalize_text_list(item.get('keep'), limit=4),
        'blocked_changes': _normalize_text_list(item.get('blocked_changes'), limit=4),
    }


def _compile_revision_feedback(candidate: Dict[str, object], synthesis: Optional[Dict[str, object]] = None) -> List[str]:
    if isinstance(synthesis, dict):
        prioritized = synthesis.get('prioritized_changes') if isinstance(synthesis.get('prioritized_changes'), list) else []
        lines = []
        for entry in prioritized[:5]:
            if not isinstance(entry, dict):
                continue
            change = str(entry.get('change') or '').strip()
            why = str(entry.get('why') or '').strip()
            if not change:
                continue
            lines.append(f"{change}{f' ({why})' if why else ''}")
        blocked = [
            f"Do not: {note}"
            for note in _normalize_text_list(synthesis.get('blocked_changes'), limit=3)
        ]
        combined = _normalize_text_list([*lines, *blocked], limit=6)
        if combined:
            return combined
    review = _normalize_pipeline_review_bundle(candidate.get('review'))
    directions = _normalize_text_list(review.get('top_directions'), limit=6)
    if directions:
        return directions
    fallbacks = [
        f"Resolve: {issue}"
        for issue in _normalize_text_list(review.get('fatal_issues'), limit=4)
    ] + _normalize_text_list(review.get('top_concerns'), limit=4)
    return _normalize_text_list(fallbacks, limit=6)


def _aggregate_pipeline_review(reviewers: Dict[str, Dict[str, object]]) -> Dict[str, object]:
    normalized = {
        reviewer_id: _normalize_pipeline_reviewer_result(review, reviewer_id)
        for reviewer_id, review in (reviewers or {}).items()
        if reviewer_id in REVIEWER_IDS
    }
    weighted_total = 0.0
    total_weight = 0.0
    for reviewer_id, weight in REVIEWER_WEIGHTS.items():
        if reviewer_id not in normalized:
            continue
        weighted_total += float(normalized[reviewer_id].get('score') or 0) * weight
        total_weight += weight
    base_score = (weighted_total / total_weight) if total_weight else 0.0
    fatal_issues = _normalize_text_list(
        [issue for review in normalized.values() for issue in review.get('fatal_issues', [])],
        limit=6,
    )
    penalty = min(18.0, float(len(fatal_issues)) * 6.0)
    authenticity_score = float((normalized.get('authenticity') or {}).get('score') or 0)
    if normalized and authenticity_score < 60:
        penalty += 5.0
    aggregate_score = _round_score(base_score - penalty)
    strengths = _normalize_text_list(
        [value for review in normalized.values() for value in review.get('strengths', [])],
        limit=5,
    )
    concerns = _normalize_text_list(
        [value for review in normalized.values() for value in review.get('concerns', [])],
        limit=5,
    )
    directions = _normalize_text_list(
        [value for review in normalized.values() for value in review.get('directions', [])],
        limit=6,
    )
    summary_parts = [
        str(normalized.get(reviewer_id, {}).get('summary') or '').strip()
        for reviewer_id in REVIEWER_IDS
        if reviewer_id in normalized
    ]
    summary = ' '.join(part for part in summary_parts if part).strip()
    if len(summary) > 320:
        summary = summary[:317].rstrip() + '...'
    return {
        'aggregate_score': aggregate_score,
        'summary': summary,
        'top_strengths': strengths,
        'top_concerns': concerns,
        'top_directions': directions,
        'fatal_issues': fatal_issues,
        'reviewer_scores': {
            reviewer_id: int(normalized[reviewer_id].get('score') or 0)
            for reviewer_id in REVIEWER_IDS
            if reviewer_id in normalized
        },
        'reviewers': normalized,
    }


def _normalize_pipeline_review_bundle(raw) -> Dict[str, object]:
    item = raw if isinstance(raw, dict) else {}
    reviewers_raw = item.get('reviewers') if isinstance(item.get('reviewers'), dict) else {}
    if reviewers_raw:
        return _aggregate_pipeline_review(reviewers_raw)
    return {
        'aggregate_score': _round_score(item.get('aggregate_score')),
        'summary': str(item.get('summary') or '').strip(),
        'top_strengths': _normalize_text_list(item.get('top_strengths'), limit=5),
        'top_concerns': _normalize_text_list(item.get('top_concerns'), limit=5),
        'top_directions': _normalize_text_list(item.get('top_directions'), limit=6),
        'fatal_issues': _normalize_text_list(item.get('fatal_issues'), limit=6),
        'reviewer_scores': {
            str(key): _clamp_score(value)
            for key, value in (item.get('reviewer_scores') or {}).items()
            if str(key or '').strip()
        } if isinstance(item.get('reviewer_scores'), dict) else {},
        'reviewers': {},
    }


def _normalize_cook_queue_candidate(raw, fallback_index: int = 0) -> Dict[str, object]:
    item = raw if isinstance(raw, dict) else {}
    result_json = item.get('result_json')
    if not isinstance(result_json, dict):
        result_json = None
    review = _normalize_pipeline_review_bundle(item.get('review'))
    try:
        index = int(item.get('index') or fallback_index)
    except Exception:
        index = fallback_index
    label = str(item.get('label') or f'Variant {index}').strip() or f'Variant {index}'
    status = str(item.get('status') or '').strip().lower()
    if status not in {'generated', 'reviewed', 'error'}:
        status = 'error' if str(item.get('error') or '').strip() else ('reviewed' if result_json and review.get('aggregate_score') else 'generated')
    return {
        'index': max(1, index),
        'label': label,
        'strategy': str(item.get('strategy') or '').strip(),
        'status': status,
        'prompt_suffix': str(item.get('prompt_suffix') or '').strip(),
        'generated_at': str(item.get('generated_at') or '').strip(),
        'reviewed_at': str(item.get('reviewed_at') or '').strip(),
        'raw_response': str(item.get('raw_response') or '').strip(),
        'result_json': result_json,
        'error': str(item.get('error') or '').strip(),
        'review': review,
    }


def _public_cook_queue_candidate(candidate: Dict[str, object]) -> Dict[str, object]:
    review = _normalize_pipeline_review_bundle(candidate.get('review'))
    return {
        'index': candidate.get('index'),
        'label': candidate.get('label'),
        'strategy': candidate.get('strategy'),
        'status': candidate.get('status'),
        'error': candidate.get('error'),
        'aggregate_score': review.get('aggregate_score'),
        'summary': review.get('summary'),
        'reviewer_scores': review.get('reviewer_scores'),
        'top_directions': review.get('top_directions'),
        'top_concerns': review.get('top_concerns'),
        'fatal_issues': review.get('fatal_issues'),
    }


def _pipeline_variant_spec(index: int) -> Dict[str, str]:
    return PIPELINE_VARIANT_STRATEGIES[index % len(PIPELINE_VARIANT_STRATEGIES)]


def _build_variant_prompt(base_prompt: str, variant_index: int, variant_count: int) -> Tuple[str, Dict[str, str]]:
    strategy = _pipeline_variant_spec(max(0, variant_index - 1))
    prompt = (
        f"{str(base_prompt or '').rstrip()}\n\n"
        f"Additional writer guidance for variant {variant_index} of {variant_count}:\n"
        "- Produce a distinct but still truthful alternative.\n"
        "- Use the base resume JSON as the source of truth for all timeline fields such as start and end dates. Do not change them.\n"
        "- You may improve existing projects or introduce at most one new project entry only when it is a highly realistic personal, academic, or prototype extension of the base resume and helps close a relevant JD gap.\n"
        "- Prefer organic, interviewable project scope over polished product claims or unsupported production ownership.\n"
        f"- {strategy['guidance']}\n"
        "- Keep the same JSON structure, keys, and ordering constraints.\n"
        "- Return JSON only.\n"
    )
    return prompt, strategy


def _pipeline_reviewer_prompt(reviewer_id: str) -> str:
    if reviewer_id == 'ats':
        return DEFAULT_PIPELINE_ATS_REVIEW_PROMPT
    if reviewer_id == 'authenticity':
        return DEFAULT_PIPELINE_AUTHENTICITY_REVIEW_PROMPT
    return DEFAULT_PIPELINE_READABILITY_REVIEW_PROMPT


def _run_pipeline_reviewer(
    reviewer_id: str,
    job_description: str,
    base_resume_json,
    candidate_resume_json,
) -> Dict[str, object]:
    context_pack = _build_context_pack(
        reviewer_id,
        job_description=job_description,
        company='',
        job_title='',
        base_resume_json=base_resume_json,
        candidate_resume_json=candidate_resume_json,
    )
    user_parts = [
        "Job Description:",
        str(job_description or '').strip(),
        "",
        "Retrieved Context:",
        str(context_pack.get('formatted') or '[No additional context retrieved]').strip(),
        "",
        "Base Resume JSON:",
        json.dumps(base_resume_json if isinstance(base_resume_json, dict) else {}, indent=2),
        "",
        "Candidate Resume JSON:",
        json.dumps(candidate_resume_json if isinstance(candidate_resume_json, dict) else {}, indent=2),
    ]
    try:
        parsed, _raw = _request_openai_json(
            [
                {'role': 'system', 'content': _pipeline_reviewer_prompt(reviewer_id)},
                {'role': 'user', 'content': '\n'.join(user_parts).strip()},
            ],
            temperature=0.1,
            max_tokens=1000,
            model=_get_openai_review_model(),
            timeout=50,
        )
        return _normalize_pipeline_reviewer_result(parsed, reviewer_id)
    except Exception as e:
        return _normalize_pipeline_reviewer_result({
            'score': 0,
            'summary': 'Review failed for this candidate.',
            'concerns': [str(e)],
            'directions': ['Retry review for this candidate'],
            'fatal_issues': ['Reviewer response unavailable'],
            'error': str(e),
        }, reviewer_id)


def _generate_pipeline_variant_candidate(
    variant_index: int,
    variant_count: int,
    prompt: str,
    writer_context_text: str,
    base_resume_json,
    company: str,
    job_title: str,
    application_link: str,
    application_id: str,
    temperature: float,
    max_tokens: int,
) -> Dict[str, object]:
    variant_prompt, strategy = _build_variant_prompt(prompt, variant_index, variant_count)
    if writer_context_text:
        variant_prompt = (
            f"{variant_prompt.rstrip()}\n\n"
            "Retrieved Context:\n"
            f"{writer_context_text}\n\n"
            "Use retrieved context only as supporting pattern guidance. Do not copy facts that are not directly supported by the base resume JSON.\n"
        )
    variant_temperature = min(0.6, max(0.15, float(temperature or 0.3) + ((variant_index - 1) % 3) * 0.05))
    try:
        result_json, raw_response = _cook_prompt_to_resume_json(
            variant_prompt,
            temperature=variant_temperature,
            max_tokens=max_tokens,
            model=_get_openai_writer_model(),
        )
        result_json = _lock_resume_root_metadata(
            result_json,
            base_resume_json,
            company=company,
            job_title=job_title,
            application_link=application_link,
            application_id=application_id,
        )
        result_json = _lock_resume_timelines(result_json, base_resume_json)
        return _normalize_cook_queue_candidate({
            'index': variant_index,
            'label': f"Variant {variant_index} - {strategy['label']}",
            'strategy': strategy['label'],
            'prompt_suffix': strategy['guidance'],
            'generated_at': datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
            'raw_response': raw_response,
            'result_json': result_json,
            'status': 'generated',
        }, fallback_index=variant_index)
    except Exception as e:
        return _normalize_cook_queue_candidate({
            'index': variant_index,
            'label': f"Variant {variant_index} - {strategy['label']}",
            'strategy': strategy['label'],
            'prompt_suffix': strategy['guidance'],
            'generated_at': datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
            'status': 'error',
            'error': str(e),
        }, fallback_index=variant_index)


def _review_resume_candidate_bundle(job_description: str, base_resume_json, candidate_resume_json) -> Dict[str, object]:
    tasks = {}
    max_workers = min(_get_pipeline_parallel_reviews(), max(1, len(REVIEWER_IDS)))
    with ThreadPoolExecutor(max_workers=max_workers) as executor:
        for reviewer_id in REVIEWER_IDS:
            tasks[executor.submit(
                _run_pipeline_reviewer,
                reviewer_id,
                job_description,
                base_resume_json,
                candidate_resume_json,
            )] = reviewer_id
        reviewers: Dict[str, Dict[str, object]] = {}
        for future in as_completed(tasks):
            reviewer_id = tasks[future]
            try:
                reviewers[reviewer_id] = future.result()
            except Exception as e:
                reviewers[reviewer_id] = _normalize_pipeline_reviewer_result({
                    'score': 0,
                    'summary': _reviewer_failure_summary(e),
                    'concerns': [str(e)],
                    'fatal_issues': ['Review step failed'],
                    'error': str(e),
                }, reviewer_id)
    return _aggregate_pipeline_review(reviewers)


def _choose_best_pipeline_candidate(candidates: List[Dict[str, object]]) -> Optional[Dict[str, object]]:
    eligible = [candidate for candidate in candidates if isinstance(candidate.get('result_json'), dict)]
    if not eligible:
        return None

    def sort_key(candidate: Dict[str, object]):
        review = _normalize_pipeline_review_bundle(candidate.get('review'))
        reviewer_scores = review.get('reviewer_scores') if isinstance(review.get('reviewer_scores'), dict) else {}
        return (
            float(review.get('aggregate_score') or 0),
            int(reviewer_scores.get('authenticity') or 0),
            int(reviewer_scores.get('ats') or 0),
            int(reviewer_scores.get('readability') or 0),
            -int(candidate.get('index') or 0),
        )

    return max(eligible, key=sort_key)


def _synthesize_revision_feedback(
    job_description: str,
    base_resume_json,
    candidate_resume_json,
    review_bundle: Dict[str, object],
    company: str = '',
    job_title: str = '',
    application_link: str = '',
    run_id: str = '',
) -> Dict[str, object]:
    context_pack = _build_context_pack(
        'reviser',
        job_description=job_description,
        company=company,
        job_title=job_title,
        application_link=application_link,
        base_resume_json=base_resume_json,
        candidate_resume_json=candidate_resume_json,
        run_id=run_id,
    )
    user_parts = [
        "Job Description:",
        str(job_description or '').strip(),
        "",
        "Retrieved Context:",
        str(context_pack.get('formatted') or '[No additional context retrieved]').strip(),
        "",
        "Base Resume JSON:",
        json.dumps(base_resume_json if isinstance(base_resume_json, dict) else {}, indent=2),
        "",
        "Selected Candidate Resume JSON:",
        json.dumps(candidate_resume_json if isinstance(candidate_resume_json, dict) else {}, indent=2),
        "",
        "Aggregated Review Bundle:",
        json.dumps(_normalize_pipeline_review_bundle(review_bundle), indent=2),
    ]
    try:
        parsed, _raw = _request_openai_json(
            [
                {'role': 'system', 'content': DEFAULT_PIPELINE_SYNTHESIS_PROMPT},
                {'role': 'user', 'content': '\n'.join(user_parts).strip()},
            ],
            temperature=0.1,
            max_tokens=900,
            model=_get_openai_review_model(),
            timeout=50,
        )
        return _normalize_revision_synthesis(parsed)
    except Exception:
        return _normalize_revision_synthesis({})


def _revise_selected_candidate(
    job_description: str,
    base_resume_json,
    candidate_resume_json,
    directions: List[str],
    synthesis: Optional[Dict[str, object]] = None,
    company: str = '',
    job_title: str = '',
    application_link: str = '',
    run_id: str = '',
) -> Tuple[Dict[str, object], str]:
    review_notes = '\n'.join(f"- {direction}" for direction in directions) if directions else "- Improve clarity while preserving groundedness."
    context_pack = _build_context_pack(
        'reviser',
        job_description=job_description,
        company=company,
        job_title=job_title,
        application_link=application_link,
        base_resume_json=base_resume_json,
        candidate_resume_json=candidate_resume_json,
        run_id=run_id,
    )
    user_parts = [
        "Job Description:",
        str(job_description or '').strip(),
        "",
        "Retrieved Context:",
        str(context_pack.get('formatted') or '[No additional context retrieved]').strip(),
        "",
        "Base Resume JSON:",
        json.dumps(base_resume_json if isinstance(base_resume_json, dict) else {}, indent=2),
        "",
        "Selected Candidate Resume JSON:",
        json.dumps(candidate_resume_json if isinstance(candidate_resume_json, dict) else {}, indent=2),
        "",
        "Synthesized Revision Plan:",
        json.dumps(_normalize_revision_synthesis(synthesis or {}), indent=2),
        "",
        "Reviewer Directions:",
        review_notes,
    ]
    return _request_openai_json(
        [
            {'role': 'system', 'content': DEFAULT_PIPELINE_REVISION_PROMPT},
            {'role': 'user', 'content': '\n'.join(user_parts).strip()},
        ],
        temperature=0.15,
        max_tokens=2600,
        model=_get_openai_writer_model(),
        timeout=60,
    )


def _archive_cook_queue_history(item: Dict[str, object]) -> str:
    history_dir = _get_application_history_dir()
    _ensure_dir(history_dir)
    created_at = str(item.get('created_at') or datetime.now().strftime('%Y-%m-%d %H:%M:%S'))
    timestamp_slug = re.sub(r'[^0-9]+', '', created_at) or datetime.now().strftime('%Y%m%d%H%M%S')
    base_name = '-'.join([
        timestamp_slug,
        _slugify_text(str(item.get('company') or ''), fallback='company'),
        _slugify_text(str(item.get('job_title') or ''), fallback='role'),
        _slugify_text(str(item.get('id') or ''), fallback='run'),
    ])
    path = str(Path(history_dir) / f'{base_name}.json')
    payload = _normalize_cook_queue_item({
        **item,
        'history_path': path,
    })
    _write_json_atomic(path, payload)
    return path


def _run_cook_queue_pipeline(item: Dict[str, object]) -> Dict[str, object]:
    item_id = str(item.get('id') or '').strip()
    prompt = str(item.get('prompt') or '').strip()
    if not prompt:
        raise RuntimeError('Queued job is missing a prompt')
    job_description = str(item.get('description') or '').strip()
    base_resume_json = item.get('base_resume_json') if isinstance(item.get('base_resume_json'), dict) else {}
    company = str(item.get('company') or '').strip()
    job_title = str(item.get('job_title') or '').strip()
    application_link = str(item.get('application_link') or '').strip()
    application_id = str(item.get('job_id') or item.get('application_id') or '').strip()
    variant_count = max(1, min(MAX_VARIANT_COUNT, int(item.get('variant_count') or _get_resume_variant_count())))
    candidates: List[Dict[str, object]] = []
    writer_context = _build_context_pack(
        'writer',
        job_description=job_description,
        company=company,
        job_title=job_title,
        application_link=application_link,
        base_resume_json=base_resume_json,
    )
    writer_context_text = str(writer_context.get('formatted') or '').strip()

    def checkpoint(stage: str, note: str):
        if item_id:
            _update_cook_queue_item(
                item_id,
                pipeline_stage=stage,
                progress_note=note,
                candidates=candidates,
            )

    checkpoint('generating', f'Generating {variant_count} variants in parallel')
    generation_tasks = {}
    completed_generations = 0
    max_generation_workers = min(_get_pipeline_parallel_writers(), max(1, variant_count))
    with ThreadPoolExecutor(max_workers=max_generation_workers) as executor:
        for variant_index in range(1, variant_count + 1):
            generation_tasks[executor.submit(
                _generate_pipeline_variant_candidate,
                variant_index,
                variant_count,
                prompt,
                writer_context_text,
                base_resume_json,
                company,
                job_title,
                application_link,
                application_id,
                float(item.get('temperature') or 0.3),
                int(item.get('max_tokens') or 2000),
            )] = variant_index
        generated_by_index: Dict[int, Dict[str, object]] = {}
        for future in as_completed(generation_tasks):
            variant_index = generation_tasks[future]
            generated_by_index[variant_index] = future.result()
            completed_generations += 1
            checkpoint('generating', f'Generated {completed_generations} of {variant_count} variants')
    candidates = [
        generated_by_index[index]
        for index in sorted(generated_by_index.keys())
    ]

    reviewable_candidates = [candidate for candidate in candidates if isinstance(candidate.get('result_json'), dict)]
    if not reviewable_candidates:
        raise RuntimeError('Failed to generate any resume variants')

    checkpoint('reviewing', f'Reviewing {len(reviewable_candidates)} generated variants')
    review_failures = 0
    completed_reviews = 0
    total_review_tasks = len(reviewable_candidates) * len(REVIEWER_IDS)
    review_results_by_index: Dict[int, Dict[str, Dict[str, object]]] = {
        int(candidate.get('index') or 0): {}
        for candidate in reviewable_candidates
    }
    review_tasks = {}
    max_workers = min(_get_pipeline_parallel_reviews(), max(1, total_review_tasks))
    with ThreadPoolExecutor(max_workers=max_workers) as executor:
        for candidate in reviewable_candidates:
            candidate_index = int(candidate.get('index') or 0)
            candidate_resume_json = candidate.get('result_json')
            for reviewer_id in REVIEWER_IDS:
                review_tasks[executor.submit(
                    _run_pipeline_reviewer,
                    reviewer_id,
                    job_description,
                    base_resume_json,
                    candidate_resume_json,
                )] = (candidate_index, reviewer_id)
        for future in as_completed(review_tasks):
            candidate_index, reviewer_id = review_tasks[future]
            try:
                review_results_by_index[candidate_index][reviewer_id] = future.result()
            except Exception as e:
                review_results_by_index[candidate_index][reviewer_id] = _normalize_pipeline_reviewer_result({
                    'score': 0,
                    'summary': _reviewer_failure_summary(e),
                    'concerns': [str(e)],
                    'fatal_issues': ['Review step failed'],
                    'error': str(e),
                }, reviewer_id)
            completed_reviews += 1
            checkpoint('reviewing', f'Completed {completed_reviews} of {total_review_tasks} review checks')

    for candidate in reviewable_candidates:
        candidate_index = int(candidate.get('index') or 0)
        review_bundle = _aggregate_pipeline_review(review_results_by_index.get(candidate_index, {}))
        if not review_bundle.get('reviewers'):
            review_failures += 1
        candidate['review'] = review_bundle
        candidate['status'] = 'reviewed'
        candidate['reviewed_at'] = datetime.now().strftime('%Y-%m-%d %H:%M:%S')

    if review_failures >= len(reviewable_candidates):
        raise RuntimeError('All reviewers failed to score the generated variants')

    if item_id:
        try:
            _index_current_run_review_context(
                item_id,
                company,
                job_title,
                application_link,
                candidates,
            )
        except Exception:
            pass

    selected_candidate = _choose_best_pipeline_candidate(candidates)
    if selected_candidate is None:
        raise RuntimeError('No reviewable candidate was available after generation')

    selected_review = _normalize_pipeline_review_bundle(selected_candidate.get('review'))
    revision_synthesis = _synthesize_revision_feedback(
        job_description,
        base_resume_json,
        selected_candidate.get('result_json'),
        selected_review,
        company=company,
        job_title=job_title,
        application_link=application_link,
        run_id=item_id,
    )
    revision_feedback = _compile_revision_feedback(selected_candidate, revision_synthesis)
    revised_json = selected_candidate.get('result_json')
    revised_raw = str(selected_candidate.get('raw_response') or '')
    revision_error = ''

    checkpoint('revising', f"Revising top variant {selected_candidate.get('index')}")
    try:
        revised_json, revised_raw = _revise_selected_candidate(
            job_description,
            base_resume_json,
            selected_candidate.get('result_json'),
            revision_feedback,
            synthesis=revision_synthesis,
            company=company,
            job_title=job_title,
            application_link=application_link,
            run_id=item_id,
        )
        revised_json = _lock_resume_root_metadata(
            revised_json,
            base_resume_json,
            company=company,
            job_title=job_title,
            application_link=application_link,
            application_id=str(item.get('job_id') or item.get('application_id') or '').strip(),
        )
        revised_json = _lock_resume_timelines(revised_json, base_resume_json)
    except Exception as e:
        revision_error = str(e)
        revision_feedback = _normalize_text_list([*revision_feedback, 'Revision step failed, using the top reviewed variant as final output.'], limit=6)

    checkpoint('final_review', 'Running final review on the revised candidate')
    final_review = _review_resume_candidate_bundle(job_description, base_resume_json, revised_json)
    if revision_error:
        final_concerns = list(final_review.get('top_concerns') or [])
        final_concerns.append(f'Revision step fallback used: {revision_error}')
        final_review['top_concerns'] = _normalize_text_list(final_concerns, limit=5)

    return {
        'status': 'ready',
        'pipeline_stage': 'completed',
        'progress_note': f"Completed {variant_count} variants and revised the top candidate",
        'variant_count': variant_count,
        'candidates': candidates,
        'selected_candidate_index': int(selected_candidate.get('index') or 0),
        'selected_candidate_score': _round_score(selected_review.get('aggregate_score')),
        'selected_review': selected_review,
        'selected_candidate_result_json': selected_candidate.get('result_json'),
        'revision_synthesis': revision_synthesis,
        'revision_feedback': revision_feedback,
        'result_json': revised_json,
        'raw_response': revised_raw,
        'final_review': final_review,
        'completed_at': datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
        'error': '',
    }


def _normalize_cook_queue_item(raw) -> Dict[str, object]:
    item = raw if isinstance(raw, dict) else {}
    status = str(item.get('status') or 'queued').strip().lower()
    if status not in COOK_QUEUE_STATUSES:
        status = 'queued'
    result_json = item.get('result_json')
    if result_json is not None and not isinstance(result_json, dict):
        result_json = None
    base_resume_json = item.get('base_resume_json')
    if not isinstance(base_resume_json, dict):
        base_resume_json = None
    selected_candidate_result_json = item.get('selected_candidate_result_json')
    if not isinstance(selected_candidate_result_json, dict):
        selected_candidate_result_json = None
    revision_synthesis = _normalize_revision_synthesis(item.get('revision_synthesis'))
    try:
        temperature = float(item.get('temperature', 0.3))
    except Exception:
        temperature = 0.3
    try:
        max_tokens = int(item.get('max_tokens', 2000))
    except Exception:
        max_tokens = 2000
    try:
        variant_count = int(item.get('variant_count') or _get_resume_variant_count())
    except Exception:
        variant_count = _get_resume_variant_count()
    candidates_raw = item.get('candidates') if isinstance(item.get('candidates'), list) else []
    candidates = [
        _normalize_cook_queue_candidate(candidate, fallback_index=index + 1)
        for index, candidate in enumerate(candidates_raw)
    ]
    try:
        selected_candidate_index = int(item.get('selected_candidate_index') or 0)
    except Exception:
        selected_candidate_index = 0
    return {
        'id': str(item.get('id') or uuid.uuid4().hex),
        'status': status,
        'execution_mode': str(item.get('execution_mode') or _get_pipeline_execution_mode()).strip().lower() or 'broker',
        'broker_task_id': str(item.get('broker_task_id') or '').strip(),
        'created_at': str(item.get('created_at') or datetime.now().strftime('%Y-%m-%d %H:%M:%S')),
        'started_at': str(item.get('started_at') or ''),
        'completed_at': str(item.get('completed_at') or ''),
        'company': str(item.get('company') or ''),
        'job_title': str(item.get('job_title') or item.get('title') or ''),
        'job_id': str(item.get('job_id') or item.get('jobId') or ''),
        'application_link': str(item.get('application_link') or item.get('url') or ''),
        'job_key': str(item.get('job_key') or item.get('key') or ''),
        'description': str(item.get('description') or ''),
        'summary': str(item.get('summary') or ''),
        'prompt': str(item.get('prompt') or '').strip(),
        'pipeline_stage': str(item.get('pipeline_stage') or ('completed' if status == 'ready' else 'queued')).strip(),
        'progress_note': str(item.get('progress_note') or '').strip(),
        'variant_count': max(1, min(MAX_VARIANT_COUNT, variant_count)),
        'temperature': temperature,
        'max_tokens': max_tokens,
        'error': str(item.get('error') or ''),
        'raw_response': str(item.get('raw_response') or ''),
        'result_json': result_json,
        'base_resume_json': base_resume_json,
        'candidates': candidates,
        'selected_candidate_index': selected_candidate_index,
        'selected_candidate_score': _round_score(item.get('selected_candidate_score')),
        'selected_review': _normalize_pipeline_review_bundle(item.get('selected_review')),
        'selected_candidate_result_json': selected_candidate_result_json,
        'revision_synthesis': revision_synthesis,
        'revision_feedback': _normalize_text_list(item.get('revision_feedback'), limit=6),
        'final_review': _normalize_pipeline_review_bundle(item.get('final_review')),
        'history_path': str(item.get('history_path') or '').strip(),
    }


def _read_cook_queue_state() -> Dict[str, List[Dict[str, object]]]:
    payload = _read_json_file(_get_cook_queue_state_path(), {})
    raw_items = payload.get('items') if isinstance(payload, dict) else []
    items = [_normalize_cook_queue_item(item) for item in raw_items] if isinstance(raw_items, list) else []
    return {'items': items}


def _write_cook_queue_state(state: Dict[str, List[Dict[str, object]]]):
    _write_json_atomic(_get_cook_queue_state_path(), {'items': state.get('items', [])})


def _queue_counts(items: List[Dict[str, object]]) -> Dict[str, int]:
    counts = {status: 0 for status in sorted(COOK_QUEUE_STATUSES)}
    for item in items:
        status = str(item.get('status') or '')
        if status in counts:
            counts[status] += 1
    return counts


def _public_cook_queue_item(item: Dict[str, object]) -> Dict[str, object]:
    public_item = dict(item)
    public_item.pop('prompt', None)
    public_item.pop('base_resume_json', None)
    public_item.pop('raw_response', None)
    public_item.pop('selected_candidate_result_json', None)
    public_item['revision_synthesis'] = _normalize_revision_synthesis(item.get('revision_synthesis'))
    public_item['candidates'] = [
        _public_cook_queue_candidate(candidate)
        for candidate in (item.get('candidates') or [])
        if isinstance(candidate, dict)
    ]
    return public_item


def _context_source_key(prefix: str, value: str) -> str:
    return f"{prefix}::{str(value or '').strip()}"


def _context_docs_from_job_description_row(row: Dict[str, str], index: int = 0) -> List[Dict[str, Any]]:
    job_description = str(row.get('job_description') or '').strip()
    if not job_description:
        return []
    base_key = _context_source_key(
        'job',
        row.get('application_link') or f"{row.get('company', '')}|{row.get('job_title', '')}|{row.get('timestamp', '')}|{index}",
    )
    title = ' - '.join(part for part in [str(row.get('company') or '').strip(), str(row.get('job_title') or '').strip()] if part) or 'Job Description'
    metadata = {
        'company': str(row.get('company') or '').strip(),
        'job_title': str(row.get('job_title') or '').strip(),
        'application_link': str(row.get('application_link') or '').strip(),
        'timestamp': str(row.get('timestamp') or '').strip(),
        'source': str(row.get('source') or '').strip(),
    }
    docs: List[Dict[str, Any]] = []
    for chunk_index, chunk in enumerate(_chunk_text(job_description), start=1):
        docs.append({
            'id': f'{base_key}::chunk::{chunk_index}',
            'kind': 'job_description',
            'source_key': base_key,
            'title': title,
            'text': chunk,
            'metadata': metadata,
            'created_at': metadata['timestamp'] or datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
        })
    return docs


def _context_docs_from_resume_snapshot(snapshot: Dict[str, Any]) -> List[Dict[str, Any]]:
    source_value = (
        str(snapshot.get('file_path') or '').strip()
        or str(snapshot.get('id') or '').strip()
        or str(snapshot.get('source_ref') or '').strip()
    )
    if not source_value:
        return []
    base_key = _context_source_key('resume', source_value)
    resume_json = snapshot.get('resume_json')
    summary_text = _resume_json_to_context_text(resume_json)
    docs: List[Dict[str, Any]] = []
    metadata = {
        'company': str(snapshot.get('company') or '').strip(),
        'job_title': str(snapshot.get('job_title') or '').strip(),
        'application_link': str(snapshot.get('application_link') or '').strip(),
        'file_path': str(snapshot.get('file_path') or '').strip(),
        'timestamp': str(snapshot.get('timestamp') or '').strip(),
        'source': str(snapshot.get('source') or '').strip(),
        'source_ref': str(snapshot.get('source_ref') or '').strip(),
        'snapshot_id': str(snapshot.get('id') or '').strip(),
    }
    if summary_text:
        docs.append({
            'id': f'{base_key}::summary',
            'kind': 'resume_summary',
            'source_key': base_key,
            'title': f"Resume Summary - {metadata['company'] or metadata['job_title'] or 'Snapshot'}",
            'text': summary_text[:2500],
            'metadata': metadata,
            'created_at': metadata['timestamp'] or datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
        })
    for fact in _extract_timeline_facts_from_resume_json(resume_json):
        docs.append({
            'id': f"{base_key}::timeline::{fact['section']}::{fact['index']}",
            'kind': 'timeline_fact',
            'source_key': base_key,
            'title': fact['title'],
            'text': fact['text'][:1200],
            'metadata': {**metadata, 'section': fact['section'], 'dates': fact['dates']},
            'created_at': metadata['timestamp'] or datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
        })
    return docs


def _context_docs_from_application_case(case: Dict[str, Any]) -> List[Dict[str, Any]]:
    file_path = str(case.get('file_path') or '').strip()
    if not file_path:
        return []
    base_key = _context_source_key('case', file_path)
    metadata = {
        'company': str(case.get('company') or '').strip(),
        'job_title': str(case.get('job_title') or '').strip(),
        'application_link': str(case.get('application_link') or '').strip(),
        'file_path': file_path,
        'timestamp': str(case.get('timestamp') or '').strip(),
    }
    docs: List[Dict[str, Any]] = []
    job_description = str(case.get('job_description') or '').strip()
    if job_description:
        docs.append({
            'id': f'{base_key}::job',
            'kind': 'application_case',
            'source_key': base_key,
            'title': f"Application Case - {metadata['company'] or metadata['job_title'] or 'Case'}",
            'text': job_description[:2200],
            'metadata': metadata,
            'created_at': metadata['timestamp'] or datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
        })
    review = case.get('review') if isinstance(case.get('review'), dict) else {}
    review_summary = ' | '.join(
        [
            str(review.get('final_assessment', {}).get('summary') or '').strip() if isinstance(review.get('final_assessment'), dict) else '',
            ' '.join(_normalize_text_list(review.get('strengths'), limit=3)),
            ' '.join(_normalize_text_list(review.get('weaknesses'), limit=3)),
        ]
    ).strip(' |')
    if review_summary:
        docs.append({
            'id': f'{base_key}::review',
            'kind': 'application_case_review',
            'source_key': base_key,
            'title': f"Case Review - {metadata['company'] or metadata['job_title'] or 'Case'}",
            'text': review_summary[:1800],
            'metadata': metadata,
            'created_at': str(case.get('review_generated_at') or metadata['timestamp'] or datetime.now().strftime('%Y-%m-%d %H:%M:%S')),
        })
    qa_history = case.get('qa_history') if isinstance(case.get('qa_history'), list) else []
    for index, entry in enumerate(qa_history[-6:], start=1):
        if not isinstance(entry, dict) or str(entry.get('role') or '').strip().lower() != 'assistant':
            continue
        content = str(entry.get('content') or '').strip()
        if not content:
            continue
        docs.append({
            'id': f'{base_key}::qa::{index}',
            'kind': 'case_qa',
            'source_key': base_key,
            'title': f"Case Answer - {metadata['company'] or metadata['job_title'] or 'Case'}",
            'text': content[:1600],
            'metadata': metadata,
            'created_at': str(entry.get('timestamp') or metadata['timestamp'] or datetime.now().strftime('%Y-%m-%d %H:%M:%S')),
        })
    return docs


def _context_docs_from_pipeline_history_item(item: Dict[str, Any], history_path: str = '') -> List[Dict[str, Any]]:
    run = _normalize_cook_queue_item(item)
    source_value = history_path or str(run.get('history_path') or run.get('id') or '').strip()
    if not source_value:
        return []
    base_key = _context_source_key('history', source_value)
    metadata = {
        'company': str(run.get('company') or '').strip(),
        'job_title': str(run.get('job_title') or '').strip(),
        'application_link': str(run.get('application_link') or '').strip(),
        'job_id': str(run.get('job_id') or '').strip(),
        'history_path': history_path or str(run.get('history_path') or '').strip(),
        'timestamp': str(run.get('completed_at') or run.get('created_at') or '').strip(),
    }
    docs: List[Dict[str, Any]] = []
    final_review = run.get('final_review') if isinstance(run.get('final_review'), dict) else {}
    final_resume_text = _resume_json_to_context_text(run.get('result_json'))
    winner_text = ' | '.join(
        part for part in [
            str(final_review.get('summary') or '').strip(),
            final_resume_text[:2200],
        ] if part
    ).strip()
    if winner_text:
        docs.append({
            'id': f'{base_key}::winner',
            'kind': 'pipeline_winner',
            'source_key': base_key,
            'title': f"Winning Resume - {metadata['company'] or metadata['job_title'] or 'Run'}",
            'text': winner_text,
            'metadata': {**metadata, 'score': str(final_review.get('aggregate_score') or run.get('selected_candidate_score') or '')},
            'created_at': metadata['timestamp'] or datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
        })
    selected_review = run.get('selected_review') if isinstance(run.get('selected_review'), dict) else {}
    lesson_lines = _normalize_text_list(run.get('revision_feedback'), limit=6)
    reviewer_items = (selected_review.get('reviewers') or {}) if isinstance(selected_review.get('reviewers'), dict) else {}
    for reviewer_id, reviewer in reviewer_items.items():
        reviewer_item = reviewer if isinstance(reviewer, dict) else {}
        text = ' | '.join(
            part for part in [
                str(reviewer_item.get('summary') or '').strip(),
                ' '.join(_normalize_text_list(reviewer_item.get('directions'), limit=4)),
                ' '.join(_normalize_text_list(reviewer_item.get('concerns'), limit=4)),
            ] if part
        ).strip()
        if not text:
            continue
        docs.append({
            'id': f'{base_key}::lesson::{reviewer_id}',
            'kind': 'review_lesson',
            'source_key': base_key,
            'title': f"{reviewer_id.title()} Lesson - {metadata['company'] or metadata['job_title'] or 'Run'}",
            'text': text[:1600],
            'metadata': {**metadata, 'reviewer_id': reviewer_id},
            'created_at': metadata['timestamp'] or datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
        })
    if lesson_lines:
        docs.append({
            'id': f'{base_key}::revision',
            'kind': 'review_lesson',
            'source_key': base_key,
            'title': f"Revision Directions - {metadata['company'] or metadata['job_title'] or 'Run'}",
            'text': ' | '.join(lesson_lines),
            'metadata': {**metadata, 'reviewer_id': 'reviser'},
            'created_at': metadata['timestamp'] or datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
        })
    return docs


def _context_docs_from_current_run_reviews(
    run_id: str,
    company: str,
    job_title: str,
    application_link: str,
    candidates: List[Dict[str, Any]],
) -> List[Dict[str, Any]]:
    run_key = _context_source_key('run', run_id)
    docs: List[Dict[str, Any]] = []
    base_metadata = {
        'company': str(company or '').strip(),
        'job_title': str(job_title or '').strip(),
        'application_link': str(application_link or '').strip(),
    }
    for candidate in candidates:
        index = int(candidate.get('index') or 0)
        review = candidate.get('review') if isinstance(candidate.get('review'), dict) else {}
        reviewer_items = (review.get('reviewers') or {}) if isinstance(review.get('reviewers'), dict) else {}
        for reviewer_id, reviewer in reviewer_items.items():
            reviewer_item = reviewer if isinstance(reviewer, dict) else {}
            text = ' | '.join(
                part for part in [
                    str(reviewer_item.get('summary') or '').strip(),
                    ' '.join(_normalize_text_list(reviewer_item.get('directions'), limit=4)),
                    ' '.join(_normalize_text_list(reviewer_item.get('concerns'), limit=4)),
                ] if part
            ).strip()
            if not text:
                continue
            docs.append({
                'id': f'{run_key}::candidate::{index}::{reviewer_id}',
                'kind': 'run_review_commentary',
                'source_key': run_key,
                'title': f"Run {run_id} Candidate {index} {reviewer_id.title()}",
                'text': text[:1500],
                'metadata': {**base_metadata, 'reviewer_id': reviewer_id, 'candidate_index': str(index)},
                'created_at': datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
            })
    return docs


def _index_resume_snapshot_for_file(file_path: str):
    snapshot = _find_resume_snapshot_for_file(file_path)
    if snapshot:
        _index_resume_snapshot_item(snapshot)
    else:
        source_key = _context_source_key('resume', file_path)
        _context_delete_by_source_keys([source_key])


def _index_resume_snapshot_item(snapshot: Dict[str, Any]):
    source_value = (
        str(snapshot.get('file_path') or '').strip()
        or str(snapshot.get('id') or '').strip()
        or str(snapshot.get('source_ref') or '').strip()
    )
    if not source_value:
        return
    source_key = _context_source_key('resume', source_value)
    _context_delete_by_source_keys([source_key])
    _context_upsert_documents(_context_docs_from_resume_snapshot(snapshot))


def _index_application_case_for_file(file_path: str):
    case = None
    target = str(file_path or '').strip()
    if target:
        for item in _read_application_cases_state().get('items', []):
            if str(item.get('file_path') or '').strip() == target:
                case = item
                break
    source_key = _context_source_key('case', file_path)
    _context_delete_by_source_keys([source_key])
    if case:
        _context_upsert_documents(_context_docs_from_application_case(case))


def _index_pipeline_history_file(history_path: str):
    payload = _read_json_file(history_path, {})
    if isinstance(payload, dict):
        source_key = _context_source_key('history', history_path)
        _context_delete_by_source_keys([source_key])
        _context_upsert_documents(_context_docs_from_pipeline_history_item(payload, history_path=history_path))


def _index_current_run_review_context(
    run_id: str,
    company: str,
    job_title: str,
    application_link: str,
    candidates: List[Dict[str, Any]],
):
    run_key = _context_source_key('run', run_id)
    _context_delete_by_source_keys([run_key])
    docs = _context_docs_from_current_run_reviews(run_id, company, job_title, application_link, candidates)
    if docs:
        _context_upsert_documents(docs)


def _clear_current_run_review_context(run_id: str):
    _context_delete_by_source_keys([_context_source_key('run', run_id)])


def _context_engine_rebuild(full: bool = True) -> Dict[str, Any]:
    global _context_engine_bootstrapped, _context_engine_bootstrap_path
    if full:
        with _context_engine_lock:
            path = _get_context_engine_db_path()
            _context_engine_reset_client()
            if os.path.isdir(path):
                shutil.rmtree(path, ignore_errors=True)
    _context_engine_init()
    documents: List[Dict[str, Any]] = []
    for index, row in enumerate(_read_saved_job_description_rows()):
        documents.extend(_context_docs_from_job_description_row(row, index=index))
    for snapshot in _read_resume_snapshots_state().get('items', []):
        documents.extend(_context_docs_from_resume_snapshot(snapshot))
    for case in _read_application_cases_state().get('items', []):
        documents.extend(_context_docs_from_application_case(case))
    history_dir = Path(_get_application_history_dir())
    if history_dir.exists():
        for history_file in sorted(history_dir.glob('*.json')):
            payload = _read_json_file(str(history_file), {})
            if isinstance(payload, dict):
                documents.extend(_context_docs_from_pipeline_history_item(payload, history_path=str(history_file)))
    indexed = _context_upsert_documents(documents)
    _context_engine_bootstrapped = True
    _context_engine_bootstrap_path = _get_context_engine_db_path()
    status = _context_engine_status()
    status['indexed'] = indexed
    return status


def _ensure_context_engine_bootstrap():
    global _context_engine_bootstrapped, _context_engine_bootstrap_path
    current_db_path = _get_context_engine_db_path()
    if _context_engine_bootstrapped and _context_engine_bootstrap_path == current_db_path:
        return
    with _context_engine_bootstrap_lock:
        current_db_path = _get_context_engine_db_path()
        if _context_engine_bootstrapped and _context_engine_bootstrap_path == current_db_path:
            return
        try:
            _context_engine_rebuild(full=False)
        except Exception:
            _context_engine_init()
        _context_engine_bootstrapped = True
        _context_engine_bootstrap_path = current_db_path


def _build_context_pack(
    task_name: str,
    job_description: str = '',
    company: str = '',
    job_title: str = '',
    application_link: str = '',
    base_resume_json=None,
    candidate_resume_json=None,
    question: str = '',
    run_id: str = '',
) -> Dict[str, Any]:
    _ensure_context_engine_bootstrap()
    query_parts = [
        str(company or '').strip(),
        str(job_title or '').strip(),
        str(application_link or '').strip(),
        str(question or '').strip(),
        str(job_description or '').strip()[:900],
        _resume_json_to_context_text(candidate_resume_json)[:900],
        _resume_json_to_context_text(base_resume_json)[:600],
    ]
    query = '\n'.join(part for part in query_parts if part).strip()
    docs: List[Dict[str, Any]] = []
    if task_name == 'writer':
        docs.extend(_context_search(query, kinds=['pipeline_winner', 'review_lesson', 'timeline_fact', 'resume_summary']))
    elif task_name == 'ats':
        docs.extend(_context_search(query, kinds=['review_lesson', 'pipeline_winner'], metadata_filters={'reviewer_id': 'ats'}))
    elif task_name == 'authenticity':
        docs.extend(_context_search(query, kinds=['timeline_fact', 'resume_summary', 'review_lesson'], metadata_filters={'reviewer_id': 'authenticity'}))
    elif task_name == 'readability':
        docs.extend(_context_search(query, kinds=['review_lesson', 'pipeline_winner'], metadata_filters={'reviewer_id': 'readability'}))
    elif task_name == 'reviser':
        if run_id:
            docs.extend(_context_search(query, kinds=['run_review_commentary'], source_key_prefix=_context_source_key('run', run_id)))
        docs.extend(_context_search(query, kinds=['review_lesson', 'pipeline_winner']))
    elif task_name == 'case_qa':
        docs.extend(_context_search(query, kinds=['application_case_review', 'case_qa', 'pipeline_winner', 'review_lesson']))
    elif task_name == 'application_case_review':
        docs.extend(_context_search(query, kinds=['pipeline_winner', 'review_lesson'], metadata_filters={'reviewer_id': 'ats'}))
    deduped: List[Dict[str, Any]] = []
    seen = set()
    for doc in docs:
        doc_id = str(doc.get('id') or '').strip()
        if not doc_id or doc_id in seen:
            continue
        seen.add(doc_id)
        deduped.append(doc)
    return {
        'task': task_name,
        'documents': deduped[:_get_context_engine_top_k()],
        'formatted': _format_context_pack(task_name, deduped[:_get_context_engine_top_k()]),
    }


_cook_queue_lock = threading.Lock()
_cook_queue_wakeup = threading.Event()
_cook_queue_worker: Optional[threading.Thread] = None


def _sync_celery_broker_config():
    if celery_app is None:
        return None
    broker_url = _get_pipeline_broker_url()
    if not broker_url:
        return None
    if str(getattr(celery_app.conf, 'broker_url', '') or '') != broker_url:
        celery_app.conf.broker_url = broker_url
        celery_app.conf.result_backend = broker_url
    return celery_app


def _broker_status() -> Dict[str, object]:
    status: Dict[str, object] = {
        'enabled': _broker_enabled(),
        'capable': _broker_capable(),
        'execution_mode': _get_pipeline_execution_mode(),
        'broker_url': _masked_broker_url(),
        'queue_name': PIPELINE_BROKER_QUEUE_NAME,
        'workers': 0,
        'worker_names': [],
    }
    broker_app = _sync_celery_broker_config()
    if broker_app is None:
        status['error'] = 'Celery is not installed or PIPELINE_BROKER_URL is empty'
        return status
    try:
        ping = broker_app.control.inspect(timeout=1).ping() or {}
        status['workers'] = len(ping.keys())
        status['worker_names'] = sorted(ping.keys())
    except Exception as e:
        status['error'] = str(e)
    return status


def _broker_task_state(task_id: str) -> str:
    target_id = str(task_id or '').strip()
    if not target_id:
        return ''
    broker_app = _sync_celery_broker_config()
    if broker_app is None:
        return ''
    try:
        return str(broker_app.AsyncResult(target_id).state or '').strip().upper()
    except Exception:
        return ''


def _should_recover_processing_item(item: Dict[str, object]) -> bool:
    if str(item.get('status') or '').strip().lower() != 'processing':
        return False
    if not _broker_enabled():
        return True
    started_age = _seconds_since_timestamp(str(item.get('started_at') or item.get('created_at') or ''))
    task_state = _broker_task_state(str(item.get('broker_task_id') or '').strip())
    if task_state in {'FAILURE', 'REVOKED'}:
        return True
    if task_state == 'SUCCESS' and started_age >= 10.0:
        return True
    if started_age >= PIPELINE_BROKER_STALE_SECONDS and task_state in {'', 'PENDING'}:
        return True
    return False


def _recover_cook_queue_items():
    with _cook_queue_lock, _file_lock(_get_cook_queue_state_path()):
        state = _read_cook_queue_state()
        changed = False
        for item in state['items']:
            if not _should_recover_processing_item(item):
                continue
            item['status'] = 'queued'
            item['started_at'] = ''
            item['completed_at'] = ''
            item['error'] = ''
            item['broker_task_id'] = ''
            item['pipeline_stage'] = 'queued'
            item['progress_note'] = 'Recovered after broker restart' if _broker_enabled() else 'Recovered after restart'
            changed = True
        if changed:
            _write_cook_queue_state(state)


def _get_cook_queue_item(item_id: str) -> Optional[Dict[str, object]]:
    target_id = str(item_id or '').strip()
    if not target_id:
        return None
    with _cook_queue_lock, _file_lock(_get_cook_queue_state_path()):
        state = _read_cook_queue_state()
        for item in state['items']:
            if str(item.get('id') or '') == target_id:
                return dict(item)
    return None


def _claim_cook_queue_item_by_id(item_id: str, broker_task_id: str = '') -> Optional[Dict[str, object]]:
    target_id = str(item_id or '').strip()
    task_id = str(broker_task_id or '').strip()
    if not target_id:
        return None
    with _cook_queue_lock, _file_lock(_get_cook_queue_state_path()):
        state = _read_cook_queue_state()
        for item in state['items']:
            if str(item.get('id') or '') != target_id:
                continue
            current_status = str(item.get('status') or '').strip().lower()
            if current_status == 'processing':
                existing_task_id = str(item.get('broker_task_id') or '').strip()
                if task_id and existing_task_id and existing_task_id != task_id:
                    return None
                return dict(item)
            if current_status != 'queued':
                return None
            item['status'] = 'processing'
            item['pipeline_stage'] = 'starting'
            item['progress_note'] = 'Preparing pipeline run'
            item['started_at'] = datetime.now().strftime('%Y-%m-%d %H:%M:%S')
            item['completed_at'] = ''
            item['error'] = ''
            if task_id:
                item['broker_task_id'] = task_id
            _write_cook_queue_state(state)
            return dict(item)
    return None


def _claim_next_cook_queue_item() -> Optional[Dict[str, object]]:
    with _cook_queue_lock, _file_lock(_get_cook_queue_state_path()):
        state = _read_cook_queue_state()
        for item in state['items']:
            if item.get('status') != 'queued':
                continue
            item['status'] = 'processing'
            item['pipeline_stage'] = 'starting'
            item['progress_note'] = 'Preparing pipeline run'
            item['started_at'] = datetime.now().strftime('%Y-%m-%d %H:%M:%S')
            item['completed_at'] = ''
            item['error'] = ''
            _write_cook_queue_state(state)
            return dict(item)
    return None


def _update_cook_queue_item(item_id: str, **updates):
    with _cook_queue_lock, _file_lock(_get_cook_queue_state_path()):
        state = _read_cook_queue_state()
        for item in state['items']:
            if str(item.get('id') or '') != str(item_id):
                continue
            item.update(updates)
            _write_cook_queue_state(state)
            return


def _remove_cook_queue_item(item_id: str) -> Tuple[bool, List[Dict[str, object]]]:
    with _cook_queue_lock, _file_lock(_get_cook_queue_state_path()):
        state = _read_cook_queue_state()
        keep_items: List[Dict[str, object]] = []
        removed = False
        target_id = str(item_id or '')
        for item in state.get('items', []):
            if str(item.get('id') or '') == target_id:
                removed = True
                continue
            keep_items.append(item)
        if removed:
            state['items'] = keep_items
            _write_cook_queue_state(state)
        items = [_public_cook_queue_item(item) for item in state.get('items', [])]
        return removed, items


def _clear_cook_queue_items() -> Tuple[int, List[Dict[str, object]]]:
    with _cook_queue_lock, _file_lock(_get_cook_queue_state_path()):
        state = _read_cook_queue_state()
        removed = len(state.get('items', []))
        if removed:
            state['items'] = []
            _write_cook_queue_state(state)
        items = [_public_cook_queue_item(item) for item in state.get('items', [])]
        return removed, items


def _retry_cook_queue_items(item_ids: Optional[List[str]] = None, failed_only: bool = False) -> Tuple[int, List[Dict[str, object]], List[str]]:
    target_ids = {str(item_id or '').strip() for item_id in (item_ids or []) if str(item_id or '').strip()}
    dispatched_ids: List[str] = []
    retried_ids: List[str] = []
    with _cook_queue_lock, _file_lock(_get_cook_queue_state_path()):
        state = _read_cook_queue_state()
        changed = False
        for item in state.get('items', []):
            item_id = str(item.get('id') or '').strip()
            if not item_id:
                continue
            if failed_only and str(item.get('status') or '').strip().lower() != 'error':
                continue
            if target_ids and item_id not in target_ids:
                continue
            item.update({
                'status': 'queued',
                'pipeline_stage': 'queued',
                'progress_note': 'Retrying pipeline run',
                'error': '',
                'broker_task_id': '',
                'started_at': '',
                'completed_at': '',
                'result_json': None,
                'raw_response': '',
                'selected_candidate_index': 0,
                'selected_candidate_score': 0.0,
                'selected_review': _normalize_pipeline_review_bundle({}),
                'selected_candidate_result_json': None,
                'revision_synthesis': _normalize_revision_synthesis({}),
                'revision_feedback': [],
                'final_review': _normalize_pipeline_review_bundle({}),
                'history_path': '',
                'candidates': [],
            })
            retried_ids.append(item_id)
            changed = True
        if changed:
            _write_cook_queue_state(state)
    if not retried_ids:
        items = [_public_cook_queue_item(item) for item in _read_cook_queue_state().get('items', [])]
        return 0, items, []
    if _broker_enabled():
        for item_id in retried_ids:
            try:
                broker_task_id = _dispatch_cook_queue_item(item_id)
                _update_cook_queue_item(
                    item_id,
                    broker_task_id=broker_task_id,
                    progress_note='Queued in broker',
                )
                dispatched_ids.append(item_id)
            except Exception as e:
                _update_cook_queue_item(
                    item_id,
                    status='error',
                    pipeline_stage='error',
                    completed_at=datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
                    error=f'Failed to submit broker job: {e}',
                    progress_note='Broker dispatch failed',
                )
    else:
        _cook_queue_wakeup.set()
        dispatched_ids = list(retried_ids)
    items = [_public_cook_queue_item(item) for item in _read_cook_queue_state().get('items', [])]
    return len(retried_ids), items, dispatched_ids


def _cook_queue_worker_loop():
    while True:
        item = _claim_next_cook_queue_item()
        if item is None:
            _cook_queue_wakeup.wait(timeout=30)
            _cook_queue_wakeup.clear()
            continue
        _run_cook_queue_item(item)
        time.sleep(0.05)


def _run_cook_queue_item(item: Dict[str, object]):
    try:
        updates = _run_cook_queue_pipeline(item)
        if isinstance(updates.get('result_json'), dict):
            try:
                _snapshot_resume_state(
                    updates.get('result_json'),
                    source='pipeline_final',
                    company=str(item.get('company') or '').strip(),
                    job_title=str(item.get('job_title') or '').strip(),
                    application_link=str(item.get('application_link') or '').strip(),
                    source_ref=str(item.get('id') or '').strip(),
                    timestamp=str(updates.get('completed_at') or '').strip(),
                )
            except Exception:
                pass
        history_path = _archive_cook_queue_history({**item, **updates})
        if history_path:
            try:
                _index_pipeline_history_file(history_path)
            except Exception:
                pass
        _update_cook_queue_item(
            str(item.get('id') or ''),
            **updates,
            history_path=history_path,
        )
    except Exception as e:
        history_path = ''
        try:
            history_path = _archive_cook_queue_history({
                **item,
                'status': 'error',
                'pipeline_stage': 'error',
                'completed_at': datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
                'error': str(e),
            })
        except Exception:
            history_path = ''
        if history_path:
            try:
                _index_pipeline_history_file(history_path)
            except Exception:
                pass
        _update_cook_queue_item(
            str(item.get('id') or ''),
            status='error',
            pipeline_stage='error',
            completed_at=datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
            error=str(e),
            history_path=history_path,
        )
    finally:
        run_id = str(item.get('id') or '').strip()
        if run_id:
            try:
                _clear_current_run_review_context(run_id)
            except Exception:
                pass


def _ensure_cook_queue_worker():
    global _cook_queue_worker
    if _cook_queue_worker is not None and _cook_queue_worker.is_alive():
        return
    _recover_cook_queue_items()
    _cook_queue_worker = threading.Thread(
        target=_cook_queue_worker_loop,
        name='cook-queue-worker',
        daemon=True,
    )
    _cook_queue_worker.start()


def _ensure_cook_queue_runtime():
    _recover_cook_queue_items()
    if _broker_enabled():
        _dispatch_pending_broker_items()
        return
    _ensure_cook_queue_worker()


def _dispatch_cook_queue_item(item_id: str) -> str:
    broker_app = _sync_celery_broker_config()
    if broker_app is None:
        raise RuntimeError('Pipeline broker is not available')
    task = broker_app.send_task(
        'backend.server.process_cook_queue_item',
        args=[str(item_id or '').strip()],
        queue=PIPELINE_BROKER_QUEUE_NAME,
    )
    return str(task.id or '').strip()


def _dispatch_pending_broker_items():
    if not _broker_enabled():
        return
    pending_ids: List[str] = []
    with _cook_queue_lock, _file_lock(_get_cook_queue_state_path()):
        state = _read_cook_queue_state()
        for item in state.get('items', []):
            if str(item.get('status') or '').strip().lower() != 'queued':
                continue
            if str(item.get('broker_task_id') or '').strip():
                continue
            if _seconds_since_timestamp(str(item.get('created_at') or '')) < 15.0:
                continue
            pending_ids.append(str(item.get('id') or '').strip())
    for item_id in pending_ids:
        if not item_id:
            continue
        try:
            broker_task_id = _dispatch_cook_queue_item(item_id)
            _update_cook_queue_item(item_id, broker_task_id=broker_task_id, progress_note='Queued in broker')
        except Exception:
            continue


if celery_app is not None:
    @celery_app.task(name='backend.server.process_cook_queue_item')
    def process_cook_queue_item(item_id: str):
        _load_runtime_settings(force=True)
        broker_task_id = ''
        try:
            request_obj = getattr(process_cook_queue_item, 'request', None)
            broker_task_id = str(getattr(request_obj, 'id', '') or '').strip()
        except Exception:
            broker_task_id = ''
        item = _claim_cook_queue_item_by_id(item_id, broker_task_id=broker_task_id)
        if item is None:
            return {'success': False, 'skipped': True, 'reason': 'queue_item_unavailable'}
        _run_cook_queue_item(item)
        return {'success': True, 'item_id': str(item.get('id') or '').strip()}


@app.route('/settings', methods=['GET'])
def get_settings():
    return jsonify({'success': True, 'settings': _public_settings_payload()})


@app.route('/settings', methods=['POST'])
def update_settings():
    global _context_engine_bootstrapped, _context_engine_bootstrap_path
    payload = request.json or {}
    if not isinstance(payload, dict):
        return jsonify({'success': False, 'error': 'Invalid settings payload'}), 400

    allowed = set(RUNTIME_SETTINGS_KEYS)
    changed: List[str] = []
    for key in allowed:
        if key in payload and key != 'OPENAI_API_KEY':
            _runtime_settings[key] = _normalize_setting_value(payload.get(key))
            changed.append(key)

    if payload.get('CLEAR_OPENAI_API_KEY'):
        _runtime_settings['OPENAI_API_KEY'] = ''
        changed.append('OPENAI_API_KEY')
    elif 'OPENAI_API_KEY' in payload:
        key_val = _normalize_setting_value(payload.get('OPENAI_API_KEY'))
        if key_val:
            _runtime_settings['OPENAI_API_KEY'] = key_val
            changed.append('OPENAI_API_KEY')

    try:
        _save_runtime_settings()
    except Exception as e:
        return jsonify({'success': False, 'error': f'Failed to persist settings: {e}'}), 500

    if set(changed).intersection({'PIPELINE_BROKER_URL', 'PIPELINE_EXECUTION_MODE'}):
        try:
            _sync_celery_broker_config()
        except Exception:
            pass

    if set(changed).intersection({'TAILORED_DIR', 'JOB_DESC_PATH', 'OPENAI_EMBEDDING_MODEL', 'OPENAI_EMBEDDING_API_URL'}):
        _context_engine_bootstrapped = False
        _context_engine_bootstrap_path = ''
        try:
            _context_engine_rebuild(full=True)
        except Exception:
            pass

    return jsonify({'success': True, 'changed': sorted(set(changed)), 'settings': _public_settings_payload()})


@app.route('/context_engine/status', methods=['GET'])
def context_engine_status_get():
    try:
        _ensure_context_engine_bootstrap()
        return jsonify({'success': True, 'status': _context_engine_status()})
    except Exception as e:
        return jsonify({'success': False, 'error': f'Failed to load context engine status: {e}'}), 500


@app.route('/pipeline_broker/status', methods=['GET'])
def pipeline_broker_status_get():
    try:
        return jsonify({'success': True, 'status': _broker_status()})
    except Exception as e:
        return jsonify({'success': False, 'error': f'Failed to load pipeline broker status: {e}'}), 500


@app.route('/context_engine/rebuild', methods=['POST'])
def context_engine_rebuild_post():
    payload = request.json or {}
    full = bool(payload.get('full', True))
    try:
        status = _context_engine_rebuild(full=full)
        return jsonify({'success': True, 'status': status})
    except Exception as e:
        return jsonify({'success': False, 'error': f'Failed to rebuild context engine: {e}'}), 500


# -------------------------------
# Google Sheets helpers
# -------------------------------

def _sheets_enabled() -> bool:
    if gspread is None or Credentials is None:
        return False
    try:
        return os.path.exists(_get_sheets_credentials_path())
    except Exception:
        return False


def _get_sheets_client():
    scopes = [
        'https://www.googleapis.com/auth/spreadsheets',
        'https://www.googleapis.com/auth/drive',
    ]
    creds = Credentials.from_service_account_file(_get_sheets_credentials_path(), scopes=scopes)
    client = gspread.authorize(creds)
    return client


def _open_or_create_spreadsheet(client) -> 'gspread.Spreadsheet':
    # Prefer by ID if provided
    spreadsheet_id = _get_sheets_spreadsheet_id()
    spreadsheet_name = _get_sheets_spreadsheet_name()
    if spreadsheet_id:
        try:
            return client.open_by_key(spreadsheet_id)
        except Exception:
            pass
    # Try by name
    try:
        return client.open(spreadsheet_name)
    except Exception:
        # Create if not found
        sh = client.create(spreadsheet_name)
        return sh


def _ensure_worksheet(sh, title: str, header: List[str]):
    try:
        ws = sh.worksheet(title)
    except Exception:
        ws = sh.add_worksheet(title=title, rows=1000, cols=max(20, len(header)))
        ws.update('1:1', [header])
        return ws
    # Ensure header row has at least the expected fields
    try:
        existing = ws.row_values(1)
    except Exception:
        existing = []
    if not existing:
        ws.update('1:1', [header])
    else:
        # Merge existing with EXPECTED_FIELDS maintaining existing order first
        merged = list(existing)
        for k in header:
            if k not in merged:
                merged.append(k)
        if merged != existing:
            ws.update('1:1', [merged])
    return ws


def _worksheet_headers(ws) -> List[str]:
    try:
        return ws.row_values(1)
    except Exception:
        return []


def _header_index(header: List[str], key: str) -> int:
    try:
        return header.index(key)
    except ValueError:
        return -1


def _ws_find_rows_by_key(ws, header: List[str], key: str, value: str) -> List[int]:
    if not header:
        header = _worksheet_headers(ws)
    col_idx = _header_index(header, key)
    if col_idx == -1:
        return []
    # gspread is 1-based columns; fetch that column, find matches
    try:
        col = ws.col_values(col_idx + 1)
    except Exception:
        col = []
    # Return row indices (1-based). Skip header row (index 0 in col list -> row 1)
    rows = []
    for i, val in enumerate(col, start=1):
        if i == 1:
            continue
        if str(val or '') == str(value or ''):
            rows.append(i)
    return rows


def _dict_to_row(header: List[str], row: Dict[str, str]) -> List[str]:
    return [str(row.get(k, '')) for k in header]


def _remove_rows(ws, row_numbers: List[int]):
    # Delete in reverse order to keep indices stable
    for rn in sorted(set(row_numbers), reverse=True):
        try:
            ws.delete_rows(rn)
        except Exception:
            pass


def _upsert_row(ws, header: List[str], key_field: str, row: Dict[str, str]):
    values = _dict_to_row(header, row)
    # Find existing by key
    existing_rows = _ws_find_rows_by_key(ws, header, key_field, row.get(key_field, ''))
    if existing_rows:
        # Update the first occurrence
        rn = existing_rows[0]
        rng = f'{rn}:{rn}'
        ws.update(rng, [values])
        # Remove duplicates if any beyond first
        _remove_rows(ws, existing_rows[1:])
    else:
        ws.append_row(values, table_range='A1')


def _sync_row_to_sheets(row: Dict[str, str], applied: bool) -> Dict[str, str]:
    """Ensure the row is present only in the appropriate tab (Applied/Pending)."""
    if not _sheets_enabled():
        return {'success': False, 'skipped': True, 'reason': 'sheets_disabled'}
    try:
        client = _get_sheets_client()
        sh = _open_or_create_spreadsheet(client)
        # Ensure both worksheets
        ws_pending = _ensure_worksheet(sh, _get_sheets_pending_tab(), EXPECTED_FIELDS)
        ws_applied = _ensure_worksheet(sh, _get_sheets_applied_tab(), EXPECTED_FIELDS)
        # Normalize applied value in row to string
        row = dict(row)
        row['applied'] = 'true' if applied else 'false'
        # Remove from the opposite sheet
        for ws in (ws_applied if not applied else ws_pending,):
            hdr = _worksheet_headers(ws)
            matches = _ws_find_rows_by_key(ws, hdr, 'file_path', row.get('file_path', ''))
            if matches:
                _remove_rows(ws, matches)
        # Upsert into the correct sheet
        ws_target = ws_applied if applied else ws_pending
        hdr = _worksheet_headers(ws_target)
        if not hdr:
            hdr = list(EXPECTED_FIELDS)
            ws_target.update('1:1', [hdr])
        _upsert_row(ws_target, hdr, 'file_path', row)
        return {'success': True}
    except Exception as e:
        return {'success': False, 'error': str(e)}


@app.route('/save_pdf', methods=['POST'])
def save_pdf():
    """Accepts base64 PDF and metadata, writes to local folder and logs to a CSV."""
    payload = request.json or {}
    pdf_b64 = payload.get('pdf_base64')
    meta = payload.get('meta', {})
    file_name = payload.get('file_name') or 'resume.pdf'
    resume_json = payload.get('resume_json')
    if not isinstance(resume_json, dict):
        resume_json = None

    if not pdf_b64:
        return jsonify({'success': False, 'error': 'Missing pdf_base64'}), 400

    # Decode
    try:
        pdf_bytes = base64.b64decode(pdf_b64)
    except Exception:
        return jsonify({'success': False, 'error': 'Invalid base64 PDF'}), 400

    tailored_dir = _get_tailored_dir()
    applications_dir = _get_saved_applications_dir()
    # Ensure target directory exists
    _ensure_dir(tailored_dir)
    _ensure_dir(applications_dir)

    # Save PDF
    target_path = _unique_path(applications_dir, file_name)
    try:
        with open(target_path, 'wb') as f:
            f.write(pdf_bytes)
    except Exception as e:
        return jsonify({'success': False, 'error': f'Failed to save PDF: {e}'}), 500

    # Also add to Google Sheet (Pending tab) if enabled
    try:
        if _sheets_enabled():
            # Build row dict consistent with EXPECTED_FIELDS
            now_ts = datetime.now().strftime('%Y-%m-%d %H:%M:%S')
            personal_tmp = meta.get('personal', {})
            row_dict = {
                'timestamp': now_ts,
                'company': meta.get('company', ''),
                'job_title': meta.get('job_title', ''),
                'name': personal_tmp.get('name', ''),
                'email': personal_tmp.get('email', ''),
                'phone': personal_tmp.get('phone', ''),
                'location': personal_tmp.get('location', ''),
                'linkedin': personal_tmp.get('linkedin', ''),
                'github': personal_tmp.get('github', ''),
                'application_link': meta.get('application_link', ''),
                'file_path': target_path,
                'applied': 'false',
                'applied_date': '',
                'remarks': '',
            }
            _sync_row_to_sheets(row_dict, applied=False)
    except Exception:
        # ignore sheet errors on save
        pass

    # Append CSV
    csv_path = os.path.join(tailored_dir, 'applications.csv')
    write_header = not os.path.exists(csv_path)
    now = datetime.now().strftime('%Y-%m-%d %H:%M:%S')
    personal = meta.get('personal', {})
    row = [
        now,
        meta.get('company', ''),
        meta.get('job_title', ''),
        personal.get('name', ''),
        personal.get('email', ''),
        personal.get('phone', ''),
        personal.get('location', ''),
        personal.get('linkedin', ''),
        personal.get('github', ''),
        meta.get('application_link', ''),
        target_path,
        'false',
        '',
        '',
    ]
    try:
        if write_header:
            # Create file with default header
            with open(csv_path, 'w', newline='', encoding='utf-8') as f:
                writer = csv.writer(f)
                writer.writerow(EXPECTED_FIELDS)
        # Determine header of existing file and append row by mapping keys
        with open(csv_path, newline='', encoding='utf-8') as f:
            reader = csv.reader(f)
            existing_header = next(reader)
        fieldnames = list(existing_header or EXPECTED_FIELDS)
        if 'applied_date' not in fieldnames:
            if 'remarks' in fieldnames:
                fieldnames.insert(fieldnames.index('remarks'), 'applied_date')
            else:
                fieldnames.append('applied_date')
        mapping = {
            'timestamp': row[0],
            'company': row[1],
            'job_title': row[2],
            'name': row[3],
            'email': row[4],
            'phone': row[5],
            'location': row[6],
            'linkedin': row[7],
            'github': row[8],
            'application_link': row[9],
            'file_path': row[10],
            'applied': row[11],
            'applied_date': row[12],
            'remarks': row[13],
        }
        # Append using DictWriter preserving existing header columns
        with open(csv_path, 'a', newline='', encoding='utf-8') as f:
            writer = csv.DictWriter(f, fieldnames=fieldnames)
            # Fill only known keys; others get ''
            out = {k: mapping.get(k, '') for k in fieldnames}
            writer.writerow(out)
    except Exception as e:
        # Still succeeded saving the PDF, but CSV failed
        return jsonify({
            'success': True,
            'file_path': target_path,
            'csv': {'success': False, 'error': f'Failed to append CSV: {e}', 'csv_path': csv_path}
        }), 207

    if resume_json is not None:
        try:
            _upsert_resume_snapshot({
                'timestamp': now,
                'company': meta.get('company', ''),
                'job_title': meta.get('job_title', ''),
                'application_link': meta.get('application_link', ''),
                'file_path': target_path,
                'applied': False,
                'applied_date': '',
                'source': 'saved_resume',
                'resume_json': resume_json,
            })
        except Exception:
            pass

    try:
        _upsert_application_case({
            'file_path': target_path,
            'company': meta.get('company', ''),
            'job_title': meta.get('job_title', ''),
            'application_link': meta.get('application_link', ''),
            'application_id': meta.get('application_id', ''),
            'timestamp': now,
            'applied': False,
            'applied_date': '',
            'remarks': '',
            'job_description': meta.get('job_description', ''),
            'jd_skills_summary': meta.get('jd_skills_summary', ''),
            'generation_prompt': meta.get('generation_prompt', ''),
            'resume_json': resume_json,
        })
    except Exception:
        pass

    return jsonify({'success': True, 'file_path': target_path, 'csv': {'success': True, 'csv_path': csv_path}})


@app.route('/save_current_pdf', methods=['POST'])
def save_current_pdf():
    """Save a copy of the provided base64 PDF into CURRENT_DIR.
    Body: { pdf_base64: str, file_name?: str }
    """
    payload = request.json or {}
    b64 = payload.get('pdf_base64')
    name = payload.get('file_name') or 'current.pdf'
    if not b64:
        return jsonify({'success': False, 'error': 'Missing pdf_base64'}), 400
    try:
        data = base64.b64decode(b64)
    except Exception:
        return jsonify({'success': False, 'error': 'Invalid base64 PDF'}), 400
    current_dir = _get_current_dir()
    _ensure_dir(current_dir)
    try:
        target = _unique_path(current_dir, name)
        with open(target, 'wb') as f:
            f.write(data)
        return jsonify({'success': True, 'file_path': target})
    except Exception as e:
        return jsonify({'success': False, 'error': f'Failed to save current PDF: {e}'}), 500


@app.route('/resume_snapshot', methods=['POST'])
def resume_snapshot_create():
    payload = request.json or {}
    resume_json = payload.get('resume_json')
    if not isinstance(resume_json, dict):
        return jsonify({'success': False, 'error': 'Missing resume_json'}), 400
    try:
        result = _snapshot_resume_state(
            resume_json,
            source=str(payload.get('source') or 'manual_snapshot').strip(),
            company=str(payload.get('company') or '').strip(),
            job_title=str(payload.get('job_title') or '').strip(),
            application_link=str(payload.get('application_link') or '').strip(),
            file_path=str(payload.get('file_path') or '').strip(),
            applied=bool(payload.get('applied', False)),
            applied_date=str(payload.get('applied_date') or '').strip(),
            source_ref=str(payload.get('source_ref') or '').strip(),
            timestamp=str(payload.get('timestamp') or '').strip(),
        )
        return jsonify({'success': True, **result})
    except Exception as e:
        return jsonify({'success': False, 'error': f'Failed to create resume snapshot: {e}'}), 500


@app.route('/current/clear', methods=['POST'])
def current_clear():
    """Delete all files in CURRENT_DIR."""
    current_dir = _get_current_dir()
    _ensure_dir(current_dir)
    removed = 0
    try:
        for p in Path(current_dir).iterdir():
            try:
                if p.is_file():
                    p.unlink()
                    removed += 1
            except Exception:
                pass
        return jsonify({'success': True, 'removed': removed, 'dir': current_dir})
    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500


@app.route('/application_case', methods=['GET'])
def application_case_get():
    file_path = str(request.args.get('file_path') or '').strip()
    if not file_path:
        return jsonify({'success': False, 'error': 'Missing file_path'}), 400
    try:
        case = _ensure_application_case(file_path)
        if case is None:
            return jsonify({'success': False, 'error': 'Application case not found'}), 404
        return jsonify({'success': True, 'case': case})
    except Exception as e:
        return jsonify({'success': False, 'error': f'Failed to load application case: {e}'}), 500


@app.route('/application_case/review', methods=['POST'])
def application_case_review():
    payload = request.json or {}
    file_path = str(payload.get('file_path') or '').strip()
    if not file_path:
        return jsonify({'success': False, 'error': 'Missing file_path'}), 400
    if not _get_openai_api_key():
        return jsonify({'success': False, 'error': 'OPENAI_API_KEY is not set'}), 400
    try:
        case = _ensure_application_case(file_path)
        if case is None:
            return jsonify({'success': False, 'error': 'Application case not found'}), 404
        review, raw = _review_application_case(case)
        updated = _upsert_application_case({
            'file_path': file_path,
            'review': review,
            'review_raw': raw,
            'review_generated_at': str(review.get('generated_at') or datetime.now().strftime('%Y-%m-%d %H:%M:%S')),
        })
        return jsonify({'success': True, 'case': updated, 'review': review})
    except Exception as e:
        message = str(e)
        status_code = 400 if 'missing a job description' in message or 'missing a saved resume JSON snapshot' in message else 502
        return jsonify({'success': False, 'error': message}), status_code


@app.route('/application_case/ask', methods=['POST'])
def application_case_ask():
    payload = request.json or {}
    file_path = str(payload.get('file_path') or '').strip()
    question = str(payload.get('question') or '').strip()
    if not file_path:
        return jsonify({'success': False, 'error': 'Missing file_path'}), 400
    if not question:
        return jsonify({'success': False, 'error': 'Missing question'}), 400
    if not _get_openai_api_key():
        return jsonify({'success': False, 'error': 'OPENAI_API_KEY is not set'}), 400
    try:
        case = _ensure_application_case(file_path)
        if case is None:
            return jsonify({'success': False, 'error': 'Application case not found'}), 404
        question_entry = _normalize_application_case_chat_item({
            'role': 'user',
            'content': question,
            'timestamp': datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
        })
        history = list(case.get('qa_history') or [])
        answer = _answer_application_case_question(case, question)
        answer_entry = _normalize_application_case_chat_item({
            'role': 'assistant',
            'content': answer,
            'timestamp': datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
        }, fallback_role='assistant')
        updated = _upsert_application_case({
            'file_path': file_path,
            'qa_history': [*history, question_entry, answer_entry],
        })
        return jsonify({'success': True, 'case': updated, 'answer': answer_entry})
    except Exception as e:
        message = str(e)
        status_code = 400 if 'missing a job description' in message or 'missing a saved resume JSON snapshot' in message else 502
        return jsonify({'success': False, 'error': f'Failed to answer case question: {message}'}), status_code


@app.route('/skill_map', methods=['POST'])
def skill_map():
    payload = request.json or {}
    resume_json = payload.get('resume_json')
    try:
        return jsonify({'success': True, **_build_skill_map_payload(resume_json if isinstance(resume_json, dict) else None)})
    except Exception as e:
        return jsonify({'success': False, 'error': f'Failed to build skill map: {e}'}), 500


@app.route('/prompt_jobs/state', methods=['GET'])
def prompt_jobs_state_get():
    try:
        state = _load_prompt_jobs_state()
        return jsonify({'success': True, **state})
    except Exception as e:
        return jsonify({'success': False, 'error': f'Failed to load prompt jobs state: {e}'}), 500


@app.route('/prompt_jobs/state', methods=['POST'])
def prompt_jobs_state_save():
    payload = request.json or {}
    try:
        state = _save_prompt_jobs_state(payload)
        return jsonify({'success': True, **state})
    except Exception as e:
        return jsonify({'success': False, 'error': f'Failed to save prompt jobs state: {e}'}), 500


@app.route('/job_descriptions/save', methods=['POST'])
def job_descriptions_save():
    """Save a job description for later analysis.
    Body: { job_description: str, company?: str, job_title?: str, application_link?: str, source?: str }
    """
    payload = request.json or {}
    jd_text = str(payload.get('job_description') or payload.get('job_desc') or '').strip()
    if not jd_text:
        return jsonify({'success': False, 'error': 'Missing job_description'}), 400

    row = {
        'timestamp': datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
        'company': str(payload.get('company') or ''),
        'job_title': str(payload.get('job_title') or ''),
        'application_link': str(payload.get('application_link') or ''),
        'source': str(payload.get('source') or ''),
        'job_description': jd_text,
    }

    try:
        job_desc_path = _get_job_desc_path()
        _ensure_dir(str(Path(job_desc_path).parent))
        fieldnames = _ensure_csv_header(job_desc_path, JOB_DESC_FIELDS)
        with open(job_desc_path, 'a', newline='', encoding='utf-8') as f:
            writer = csv.DictWriter(f, fieldnames=fieldnames, extrasaction='ignore')
            writer.writerow({k: row.get(k, '') for k in fieldnames})
        try:
            _context_upsert_documents(_context_docs_from_job_description_row(row))
        except Exception:
            pass
        return jsonify({'success': True, 'csv_path': job_desc_path})
    except Exception as e:
        return jsonify({'success': False, 'error': f'Failed to save job description: {e}'}), 500


@app.route('/job_descriptions/skills_summary', methods=['POST'])
def job_descriptions_skills_summary():
    """Summarize required skills from a job description.
    Body: { job_description: str, instruction?: str }
    """
    payload = request.json or {}
    jd_text = str(payload.get('job_description') or payload.get('job_desc') or payload.get('text') or '').strip()
    if not jd_text:
        return jsonify({'success': False, 'error': 'Missing job_description'}), 400
    openai_api_key = _get_openai_api_key()
    if not openai_api_key:
        return jsonify({'success': False, 'error': 'OPENAI_API_KEY is not set'}), 400

    instruction = str(payload.get('instruction') or '').strip()
    system_prompt = instruction or DEFAULT_JD_SKILLS_SUMMARY_PROMPT
    body = {
        "model": _get_openai_model(),
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": jd_text},
        ],
        "temperature": 0.2,
        "max_tokens": 400,
    }
    req = urllib.request.Request(
        _get_openai_api_url(),
        data=json.dumps(body).encode('utf-8'),
        headers={
            'Authorization': f'Bearer {openai_api_key}',
            'Content-Type': 'application/json',
        },
        method='POST',
    )
    try:
        with urllib.request.urlopen(req, timeout=25) as resp:
            raw = resp.read().decode('utf-8')
        data = json.loads(raw)
        content = data.get('choices', [{}])[0].get('message', {}).get('content', '')
        return jsonify({'success': True, 'summary': str(content).strip()})
    except urllib.error.HTTPError as e:
        try:
            err_body = e.read().decode('utf-8')
        except Exception:
            err_body = ''
        return jsonify({'success': False, 'error': f'OpenAI error: {e.code} {err_body}'}), 502
    except Exception as e:
        return jsonify({'success': False, 'error': f'OpenAI request failed: {e}'}), 502


@app.route('/rephrase', methods=['POST'])
def rephrase():
    """Rephrase a single bullet using OpenAI API.
    Body: { text: str, max_chars?: int, instruction?: str }
    """
    payload = request.json or {}
    text = str(payload.get('text') or '').strip()
    if not text:
        return jsonify({'success': False, 'error': 'Missing text'}), 400
    openai_api_key = _get_openai_api_key()
    if not openai_api_key:
        return jsonify({'success': False, 'error': 'OPENAI_API_KEY is not set'}), 400

    try:
        max_chars = int(payload.get('max_chars', 180))
    except Exception:
        max_chars = 180

    instruction = str(payload.get('instruction') or '').strip()
    system_prompt = instruction or DEFAULT_REPHRASE_INSTRUCTION_TEMPLATE
    system_prompt = system_prompt.replace('{max_chars}', str(max_chars))
    body = {
        "model": _get_openai_model(),
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": text},
        ],
        "temperature": 0.4,
        "max_tokens": 120,
    }
    req = urllib.request.Request(
        _get_openai_api_url(),
        data=json.dumps(body).encode('utf-8'),
        headers={
            'Authorization': f'Bearer {openai_api_key}',
            'Content-Type': 'application/json',
        },
        method='POST',
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            raw = resp.read().decode('utf-8')
        data = json.loads(raw)
        content = data.get('choices', [{}])[0].get('message', {}).get('content', '')
        return jsonify({'success': True, 'text': str(content).strip()})
    except urllib.error.HTTPError as e:
        try:
            err_body = e.read().decode('utf-8')
        except Exception:
            err_body = ''
        return jsonify({'success': False, 'error': f'OpenAI error: {e.code} {err_body}'}), 502
    except Exception as e:
        return jsonify({'success': False, 'error': f'OpenAI request failed: {e}'}), 502


@app.route('/cook_queue', methods=['GET'])
def cook_queue_list():
    try:
        _ensure_cook_queue_runtime()
        state = _read_cook_queue_state()
        items = [_public_cook_queue_item(item) for item in state.get('items', [])]
        return jsonify({
            'success': True,
            'items': items,
            'counts': _queue_counts(items),
            'count': len(items),
        })
    except Exception as e:
        return jsonify({'success': False, 'error': f'Failed to load cook queue: {e}'}), 500


@app.route('/cook_queue/remove', methods=['POST'])
def cook_queue_remove():
    payload = request.json or {}
    item_id = str(payload.get('id') or '').strip()
    if not item_id:
        return jsonify({'success': False, 'error': 'Missing id'}), 400
    try:
        _ensure_cook_queue_runtime()
        removed, items = _remove_cook_queue_item(item_id)
        if not removed:
            return jsonify({
                'success': False,
                'error': 'Queue item not found',
                'items': items,
                'counts': _queue_counts(items),
                'count': len(items),
            }), 404
        return jsonify({
            'success': True,
            'removed': 1,
            'items': items,
            'counts': _queue_counts(items),
            'count': len(items),
        })
    except Exception as e:
        return jsonify({'success': False, 'error': f'Failed to remove cook queue item: {e}'}), 500


@app.route('/cook_queue/clear', methods=['POST'])
def cook_queue_clear():
    try:
        _ensure_cook_queue_runtime()
        removed, items = _clear_cook_queue_items()
        return jsonify({
            'success': True,
            'removed': removed,
            'items': items,
            'counts': _queue_counts(items),
            'count': len(items),
        })
    except Exception as e:
        return jsonify({'success': False, 'error': f'Failed to clear cook queue: {e}'}), 500


@app.route('/cook_queue/retry', methods=['POST'])
def cook_queue_retry():
    payload = request.json or {}
    item_id = str(payload.get('id') or '').strip()
    ids_raw = payload.get('ids') if isinstance(payload.get('ids'), list) else []
    ids = [str(value or '').strip() for value in ids_raw if str(value or '').strip()]
    failed_only = bool(payload.get('failed_only'))
    if item_id:
        ids = [item_id]
    if not ids and not failed_only:
        return jsonify({'success': False, 'error': 'Missing id, ids, or failed_only'}), 400
    try:
        _ensure_cook_queue_runtime()
        retried, items, dispatched_ids = _retry_cook_queue_items(ids, failed_only=failed_only)
        if retried == 0:
            return jsonify({
                'success': False,
                'error': 'No matching queue items to retry',
                'items': items,
                'counts': _queue_counts(items),
                'count': len(items),
            }), 404
        return jsonify({
            'success': True,
            'retried': retried,
            'dispatched': len(dispatched_ids),
            'items': items,
            'counts': _queue_counts(items),
            'count': len(items),
        })
    except Exception as e:
        return jsonify({'success': False, 'error': f'Failed to retry cook queue items: {e}'}), 500


@app.route('/cook_queue/enqueue', methods=['POST'])
def cook_queue_enqueue():
    payload = request.json or {}
    items_raw = payload.get('items') if isinstance(payload, dict) else None
    if not isinstance(items_raw, list) or not items_raw:
        return jsonify({'success': False, 'error': 'Missing items'}), 400
    if not _get_openai_api_key():
        return jsonify({'success': False, 'error': 'OPENAI_API_KEY is not set'}), 400

    try:
        _ensure_cook_queue_runtime()
        new_items: List[Dict[str, object]] = []
        for raw in items_raw:
            prompt = str((raw or {}).get('prompt') or '').strip() if isinstance(raw, dict) else ''
            if not prompt:
                continue
            if isinstance((raw or {}).get('base_resume_json'), dict):
                try:
                    _snapshot_resume_state(
                        (raw or {}).get('base_resume_json'),
                        source='queued_resume',
                        company=str((raw or {}).get('company') or '').strip(),
                        job_title=str((raw or {}).get('job_title') or '').strip(),
                        application_link=str((raw or {}).get('application_link') or '').strip(),
                        source_ref=(
                            str((raw or {}).get('job_key') or '').strip()
                            or str((raw or {}).get('job_id') or '').strip()
                            or str((raw or {}).get('application_link') or '').strip()
                            or f"{str((raw or {}).get('company') or '').strip()}|{str((raw or {}).get('job_title') or '').strip()}"
                        ),
                    )
                except Exception:
                    pass
            normalized = _normalize_cook_queue_item({
                **(raw or {}),
                'id': uuid.uuid4().hex,
                'status': 'queued',
                'execution_mode': _get_pipeline_execution_mode(),
                'pipeline_stage': 'queued',
                'progress_note': 'Waiting for broker worker' if _broker_enabled() else 'Waiting for worker',
                'created_at': datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
                'started_at': '',
                'completed_at': '',
                'result_json': None,
                'raw_response': '',
                'error': '',
                'prompt': prompt,
            })
            new_items.append(normalized)
        if not new_items:
            return jsonify({'success': False, 'error': 'No valid items to enqueue'}), 400

        with _cook_queue_lock, _file_lock(_get_cook_queue_state_path()):
            state = _read_cook_queue_state()
            state['items'].extend(new_items)
            _write_cook_queue_state(state)
        if _broker_enabled():
            for item in new_items:
                try:
                    broker_task_id = _dispatch_cook_queue_item(str(item.get('id') or '').strip())
                    _update_cook_queue_item(
                        str(item.get('id') or '').strip(),
                        broker_task_id=broker_task_id,
                        progress_note='Queued in broker',
                    )
                except Exception as e:
                    _update_cook_queue_item(
                        str(item.get('id') or '').strip(),
                        status='error',
                        pipeline_stage='error',
                        completed_at=datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
                        error=f'Failed to submit broker job: {e}',
                        progress_note='Broker dispatch failed',
                    )
        else:
            _cook_queue_wakeup.set()
        items = [_public_cook_queue_item(item) for item in _read_cook_queue_state().get('items', [])]
        return jsonify({
            'success': True,
            'enqueued': len(new_items),
            'items': items,
            'counts': _queue_counts(items),
            'count': len(items),
        })
    except Exception as e:
        return jsonify({'success': False, 'error': f'Failed to enqueue cook jobs: {e}'}), 500


@app.route('/resume/cook', methods=['POST'])
def resume_cook():
    """Generate a full resume JSON from a prompt."""
    payload = request.json or {}
    prompt = str(payload.get('prompt') or payload.get('text') or '').strip()
    base_resume_json = payload.get('base_resume_json') if isinstance(payload.get('base_resume_json'), dict) else None
    company = str(payload.get('company') or '').strip()
    job_title = str(payload.get('job_title') or '').strip()
    application_link = str(payload.get('application_link') or '').strip()
    application_id = str(payload.get('application_id') or payload.get('job_id') or '').strip()
    if not prompt:
        return jsonify({'success': False, 'error': 'Missing prompt'}), 400
    openai_api_key = _get_openai_api_key()
    if not openai_api_key:
        return jsonify({'success': False, 'error': 'OPENAI_API_KEY is not set'}), 400
    try:
        temperature = float(payload.get('temperature', 0.3))
    except Exception:
        temperature = 0.3
    try:
        max_tokens = int(payload.get('max_tokens', 2000))
    except Exception:
        max_tokens = 2000
    try:
        parsed, raw_content = _cook_prompt_to_resume_json(
            prompt,
            temperature=temperature,
            max_tokens=max_tokens,
            model=_get_openai_writer_model(),
        )
        parsed = _lock_resume_root_metadata(
            parsed,
            base_resume_json,
            company=company,
            job_title=job_title,
            application_link=application_link,
            application_id=application_id,
        )
        if base_resume_json is not None:
            parsed = _lock_resume_timelines(parsed, base_resume_json)
        return jsonify({'success': True, 'json': parsed, 'raw': raw_content})
    except Exception as e:
        message = str(e)
        status_code = 400 if 'OPENAI_API_KEY is not set' in message else 502
        return jsonify({'success': False, 'error': message}), status_code


@app.route('/applications', methods=['GET'])
def applications():
    """Return the tracked applications CSV as JSON rows."""
    csv_path = os.path.join(_get_tailored_dir(), 'applications.csv')
    rows = []
    if not os.path.exists(csv_path):
        return jsonify({'success': True, 'rows': rows, 'count': 0})
    try:
        with open(csv_path, newline='', encoding='utf-8') as f:
            reader = csv.DictReader(f, restkey='_extra')
            for r in reader:
                obj: Dict[str, str] = {}
                for k, v in r.items():
                    if k is None or k == '_extra':
                        continue
                    obj[str(k)] = (v or '')
                # normalize booleans
                applied_val = str(obj.get('applied', '')).strip().lower()
                obj['applied'] = applied_val in ('true', '1', 'yes', 'y')
                # Ensure expected keys exist
                for key in EXPECTED_FIELDS:
                    obj.setdefault(key, '')
                rows.append(obj)
        return jsonify({'success': True, 'rows': rows, 'count': len(rows)})
    except Exception as e:
        return jsonify({'success': False, 'error': f'Failed to read CSV: {e}'}), 500


def _read_applications_csv_rows() -> List[Dict[str, str]]:
    """Read applications CSV rows as list of dicts, normalizing types."""
    csv_path = os.path.join(_get_tailored_dir(), 'applications.csv')
    rows: List[Dict[str, str]] = []
    if not os.path.exists(csv_path):
        return rows
    with open(csv_path, newline='', encoding='utf-8') as f:
        reader = csv.DictReader(f)
        for r in reader:
            obj = {k: (v or '') for k, v in r.items()}
            # normalize applied -> bool-like string; keep original in case
            applied_val = str(obj.get('applied', '')).strip().lower()
            obj['applied'] = 'true' if applied_val in ('true', '1', 'yes', 'y') else 'false'
            rows.append(obj)
    return rows





@app.route('/applications/update', methods=['POST'])
def applications_update():
    """Update a row's applied status or remarks by file_path.
    Body: {file_path: str, applied?: bool, remarks?: str}
    """
    payload = request.json or {}
    file_path = payload.get('file_path')
    applied_present = 'applied' in payload
    applied = bool(payload.get('applied', False)) if applied_present else None
    remarks_present = 'remarks' in payload
    remarks_val = payload.get('remarks') if remarks_present else None
    if not file_path:
        return jsonify({'success': False, 'error': 'Missing file_path'}), 400

    csv_path = os.path.join(_get_tailored_dir(), 'applications.csv')
    if not os.path.exists(csv_path):
        return jsonify({'success': False, 'error': 'CSV not found'}), 404

    try:
        with open(csv_path, newline='', encoding='utf-8') as f:
            reader = csv.DictReader(f, restkey='_extra')
            fieldnames = list(reader.fieldnames or [])
            if 'applied' not in fieldnames:
                fieldnames.append('applied')
            if 'applied_date' not in fieldnames:
                if 'remarks' in fieldnames:
                    fieldnames.insert(fieldnames.index('remarks'), 'applied_date')
                else:
                    fieldnames.append('applied_date')
            if 'remarks' not in fieldnames:
                fieldnames.append('remarks')
            rows = list(reader)
            for r in rows:
                if '_extra' in r:
                    r.pop('_extra', None)

        updated = 0
        today_str = datetime.now().strftime('%Y-%m-%d')
        for r in rows:
            if r.get('file_path', '') == file_path:
                if applied_present:
                    r['applied'] = 'true' if applied else 'false'
                    r['applied_date'] = today_str if applied else ''
                if remarks_present:
                    r['remarks'] = str(remarks_val or '')
                updated += 1

        tmp_path = csv_path + '.tmp'
        with open(tmp_path, 'w', newline='', encoding='utf-8') as f:
            writer = csv.DictWriter(f, fieldnames=fieldnames, extrasaction='ignore')
            writer.writeheader()
            for r in rows:
                # Ensure all keys present
                for key in fieldnames:
                    r.setdefault(key, '')
                writer.writerow(r)
        os.replace(tmp_path, csv_path)
        resp = {'success': True, 'updated': updated}
        if applied_present and updated > 0:
            _update_resume_snapshot_for_file(
                str(file_path),
                applied=bool(applied),
                applied_date=today_str if applied else '',
            )
            _upsert_application_case({
                'file_path': str(file_path),
                'applied': bool(applied),
                'applied_date': today_str if applied else '',
            })
        if remarks_present and updated > 0:
            _upsert_application_case({
                'file_path': str(file_path),
                'remarks': str(remarks_val or ''),
            })
        # If applied toggled, sync this row to Sheets tabs
        if applied_present and updated > 0:
            # Find the updated row data to sync
            row_to_sync: Optional[Dict[str, str]] = None
            for r in rows:
                if r.get('file_path', '') == file_path:
                    row_to_sync = r
                    break
            if row_to_sync is not None:
                sync_res = _sync_row_to_sheets(row_to_sync, applied=bool(applied))
                resp['sheets'] = sync_res
        return jsonify(resp)
    except Exception as e:
        return jsonify({'success': False, 'error': f'Failed to update CSV: {e}'}), 500


@app.route('/applications/delete', methods=['POST'])
def applications_delete():
    """Delete an application row and its PDF file by file_path."""
    payload = request.json or {}
    file_path = payload.get('file_path')
    if not file_path:
        return jsonify({'success': False, 'error': 'Missing file_path'}), 400

    # Resolve path safely inside tailored dir (supports legacy host absolute paths).
    real = _resolve_tailored_path(file_path, allow_missing=True)
    tailored_dir = _get_tailored_dir()
    if not real:
        return jsonify({'success': False, 'error': 'Access denied'}), 403

    csv_path = os.path.join(tailored_dir, 'applications.csv')
    removed = 0
    try:
        if os.path.exists(csv_path):
            with open(csv_path, newline='', encoding='utf-8') as f:
                reader = csv.DictReader(f, restkey='_extra')
                fieldnames = list(reader.fieldnames or [])
                rows = list(reader)
            new_rows = []
            for r in rows:
                if r.get('file_path', '') == file_path:
                    removed += 1
                    continue
                new_rows.append(r)
            tmp_path = csv_path + '.tmp'
            with open(tmp_path, 'w', newline='', encoding='utf-8') as f:
                writer = csv.DictWriter(f, fieldnames=fieldnames)
                writer.writeheader()
                for r in new_rows:
                    # ensure keys
                    for key in fieldnames:
                        r.setdefault(key, '')
                    writer.writerow(r)
            os.replace(tmp_path, csv_path)
    except Exception as e:
        return jsonify({'success': False, 'error': f'Failed to update CSV: {e}'}), 500

    deleted_file = False
    try:
        if os.path.exists(real) and os.path.isfile(real):
            os.remove(real)
            deleted_file = True
    except Exception as e:
        # Return partial success (CSV row removed maybe), file deletion failed
        return jsonify({'success': True, 'deleted_rows': removed, 'deleted_file': False, 'file_error': str(e)}), 207

    if removed > 0:
        _remove_resume_snapshot_for_file(str(file_path))
        _remove_application_case_for_file(str(file_path))

    return jsonify({'success': True, 'deleted_rows': removed, 'deleted_file': deleted_file})


@app.route('/file', methods=['GET'])
def serve_file():
    """Serve a file from the Tailored directory by absolute path query param `path`."""
    path = request.args.get('path', '')
    if not path:
        return jsonify({'success': False, 'error': 'Missing path'}), 400
    # Security: ensure path is within TAILORED_DIR
    try:
        real = _resolve_tailored_path(path)
        if not real:
            return jsonify({'success': False, 'error': 'Access denied'}), 403
        if not os.path.exists(real) or not os.path.isfile(real):
            return jsonify({'success': False, 'error': 'File not found'}), 404
        return send_file(real, mimetype='application/pdf', as_attachment=False, download_name=os.path.basename(real))
    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500


@app.route('/applications/copy_resume', methods=['POST'])
def applications_copy_resume():
    """Copy a resume file into CURRENT_DIR with a fixed name.
    Body: { file_path: str, file_name?: str }
    """
    payload = request.json or {}
    file_path = str(payload.get('file_path') or '').strip()
    if not file_path:
        return jsonify({'success': False, 'error': 'Missing file_path'}), 400

    try:
        real = _resolve_tailored_path(file_path)
        if not real:
            return jsonify({'success': False, 'error': 'Access denied'}), 403
        if not os.path.exists(real) or not os.path.isfile(real):
            return jsonify({'success': False, 'error': 'File not found'}), 404

        current_dir = _get_current_dir()
        _ensure_dir(current_dir)
        name = _sanitize_pdf_file_name(
            str(payload.get('file_name') or _get_current_resume_file_name()),
            'CandidateResume.pdf',
        )
        target = os.path.join(current_dir, name)

        if os.path.exists(target):
            if os.path.isdir(target):
                return jsonify({'success': False, 'error': 'Target path is a directory'}), 400
            try:
                os.remove(target)
            except Exception as e:
                return jsonify({'success': False, 'error': f'Failed to replace existing file: {e}'}), 500

        shutil.copy2(real, target)
        return jsonify({'success': True, 'file_path': target})
    except Exception as e:
        return jsonify({'success': False, 'error': f'Failed to copy resume: {e}'}), 500


@app.route('/pdf_to_png', methods=['POST'])
def pdf_to_png():
    """Render the first page of a base64 PDF as PNG (base64)."""
    if fitz is None:
        return jsonify({'success': False, 'error': 'PyMuPDF not installed on server'}), 500
    payload = request.json or {}
    b64 = payload.get('pdf_base64')
    if not b64:
        return jsonify({'success': False, 'error': 'Missing pdf_base64'}), 400
    try:
        pdf_bytes = base64.b64decode(b64)
    except Exception:
        return jsonify({'success': False, 'error': 'Invalid base64 PDF'}), 400
    try:
        doc = fitz.open(stream=pdf_bytes, filetype='pdf')
        if doc.page_count < 1:
            return jsonify({'success': False, 'error': 'Empty PDF'}), 400
        page = doc.load_page(0)
        mat = fitz.Matrix(2, 2)  # 2x scale for clarity
        pix = page.get_pixmap(matrix=mat, alpha=False)
        png_bytes = pix.tobytes('png')
        png_b64 = base64.b64encode(png_bytes).decode('utf-8')
        return jsonify({'success': True, 'png': png_b64})
    except Exception as e:
        return jsonify({'success': False, 'error': f'Failed to render PNG: {e}'}), 500

if __name__ == '__main__':
    debug_env = os.environ.get('FLASK_DEBUG', '1').strip().lower()
    debug_mode = debug_env not in {'0', 'false', 'no'}
    host = os.environ.get('FLASK_RUN_HOST', '127.0.0.1')
    port = int(os.environ.get('FLASK_RUN_PORT', '5000'))
    app.run(debug=debug_mode, host=host, port=port)
