from flask import Flask, request, jsonify, send_file
from flask_cors import CORS
import subprocess
import os
import tempfile
import shutil
from pathlib import Path
import base64
from datetime import datetime
import csv
import io
import json
import re
import urllib.request
import urllib.error
from typing import List, Dict, Optional, Tuple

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

DEFAULT_SETTINGS: Dict[str, str] = {
    'TAILORED_DIR': str(os.environ.get('TAILORED_DIR', str(DEFAULT_TAILORED_DIR)).strip()),
    'CURRENT_DIR': str(os.environ.get('CURRENT_DIR', '').strip()),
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
    'OPENAI_API_URL': str(os.environ.get('OPENAI_API_URL', 'https://api.openai.com/v1/chat/completions').strip()),
}
RUNTIME_SETTINGS_KEYS = tuple(DEFAULT_SETTINGS.keys())
APP_SETTINGS_PATH = os.environ.get(
    'APP_SETTINGS_PATH',
    str(Path(DEFAULT_SETTINGS['TAILORED_DIR']) / '.app_settings.json')
).strip()
_runtime_settings: Dict[str, str] = {}


def _normalize_setting_value(value) -> str:
    if value is None:
        return ''
    return str(value).strip()


def _load_runtime_settings():
    global _runtime_settings
    try:
        if APP_SETTINGS_PATH and os.path.exists(APP_SETTINGS_PATH):
            with open(APP_SETTINGS_PATH, 'r', encoding='utf-8') as f:
                raw = json.load(f)
            if isinstance(raw, dict):
                for k in RUNTIME_SETTINGS_KEYS:
                    if k in raw:
                        _runtime_settings[k] = _normalize_setting_value(raw.get(k))
    except Exception:
        _runtime_settings = {}


def _save_runtime_settings():
    if not APP_SETTINGS_PATH:
        return
    payload = {k: _normalize_setting_value(_runtime_settings.get(k, '')) for k in RUNTIME_SETTINGS_KEYS}
    _ensure_dir(str(Path(APP_SETTINGS_PATH).parent))
    with open(APP_SETTINGS_PATH, 'w', encoding='utf-8') as f:
        json.dump(payload, f, indent=2)


def _get_setting(key: str) -> str:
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


def _get_openai_api_url() -> str:
    return _get_setting('OPENAI_API_URL') or 'https://api.openai.com/v1/chat/completions'


def _public_settings_payload() -> Dict[str, str]:
    return {
        'TAILORED_DIR': _get_tailored_dir(),
        'CURRENT_DIR': _get_current_dir(),
        'JOB_DESC_PATH': _get_job_desc_path(),
        'SHEETS_CREDENTIALS_PATH': _get_sheets_credentials_path(),
        'GOOGLE_SHEETS_SPREADSHEET_ID': _get_sheets_spreadsheet_id() or '',
        'GOOGLE_SHEETS_SPREADSHEET_NAME': _get_sheets_spreadsheet_name(),
        'GOOGLE_SHEETS_PENDING_TAB': _get_sheets_pending_tab(),
        'GOOGLE_SHEETS_APPLIED_TAB': _get_sheets_applied_tab(),
        'OPENAI_MODEL': _get_openai_model(),
        'OPENAI_API_URL': _get_openai_api_url(),
        'OPENAI_API_KEY_SET': bool(_get_openai_api_key()),
    }


_load_runtime_settings()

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


@app.route('/settings', methods=['GET'])
def get_settings():
    return jsonify({'success': True, 'settings': _public_settings_payload()})


@app.route('/settings', methods=['POST'])
def update_settings():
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

    return jsonify({'success': True, 'changed': sorted(set(changed)), 'settings': _public_settings_payload()})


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

    if not pdf_b64:
        return jsonify({'success': False, 'error': 'Missing pdf_base64'}), 400

    # Decode
    try:
        pdf_bytes = base64.b64decode(pdf_b64)
    except Exception:
        return jsonify({'success': False, 'error': 'Invalid base64 PDF'}), 400

    tailored_dir = _get_tailored_dir()
    # Ensure target directory exists
    _ensure_dir(tailored_dir)

    # Save PDF
    target_path = _unique_path(tailored_dir, file_name)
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


@app.route('/resume/cook', methods=['POST'])
def resume_cook():
    """Generate a full resume JSON from a prompt."""
    payload = request.json or {}
    prompt = str(payload.get('prompt') or payload.get('text') or '').strip()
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

    body = {
        "model": _get_openai_model(),
        "messages": [
            {"role": "system", "content": "Return only valid JSON. Do not include explanations or markdown."},
            {"role": "user", "content": prompt},
        ],
        "temperature": temperature,
        "max_tokens": max_tokens,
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
        with urllib.request.urlopen(req, timeout=40) as resp:
            raw = resp.read().decode('utf-8')
        data = json.loads(raw)
        content = data.get('choices', [{}])[0].get('message', {}).get('content', '')
        parsed, err = _extract_json_from_text(str(content))
        if err:
            return jsonify({'success': False, 'error': f'Invalid JSON from model: {err}', 'raw': str(content).strip()}), 502
        if not isinstance(parsed, dict):
            return jsonify({'success': False, 'error': 'Model returned non-object JSON', 'raw': str(content).strip()}), 502
        return jsonify({'success': True, 'json': parsed, 'raw': str(content).strip()})
    except urllib.error.HTTPError as e:
        try:
            err_body = e.read().decode('utf-8')
        except Exception:
            err_body = ''
        return jsonify({'success': False, 'error': f'OpenAI error: {e.code} {err_body}'}), 502
    except Exception as e:
        return jsonify({'success': False, 'error': f'OpenAI request failed: {e}'}), 502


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
        name = str(payload.get('file_name') or 'ManasPeshweResume.pdf').strip()
        name = os.path.basename(name)
        name = ''.join(ch for ch in name if ch not in '\\/:*?"<>|').strip() or 'ManasPeshweResume.pdf'
        if not name.lower().endswith('.pdf'):
            name += '.pdf'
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
