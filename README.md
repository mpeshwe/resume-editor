# Resume Editor (React + Vite)

Interactive LaTeX resume editor with live PDF preview. Now supports loading JSON to dynamically populate Personal Info, Experience, Education, Projects, and Skills.

## Getting Started

- Frontend
  - Install deps: `npm install`
  - Run dev server: `npm run dev`
- Backend (PDF compilation)
  - Requires `pdflatex` on PATH (TeX Live/MacTeX)
  - Install Python deps: `pip install flask flask-cors`
  - Start server: `python backend/server.py`

Open the app (default Vite dev URL), edit fields, and see live PDF preview. The frontend posts your LaTeX to the Flask backend at `http://localhost:5000/compile`.

Common header actions:
- Load JSON via button, paste, or bundled sample
- Copy JSON of current state to clipboard
- Download LaTeX source (`.tex`)
- Download compiled PDF (once ready)

## JSON-Driven Resume

You can load JSON by:
- Clicking "Load JSON" to upload a file
- Pasting JSON in the "Paste JSON" card and clicking "Apply JSON"
- Loading the bundled `public/sample.json` via the "Sample JSON" button

When valid JSON is loaded, the app switches to dynamic mode and uses the JSON to render Experience, Education, and Projects. Skills and Personal fields also populate from JSON.

### JSON Schema

Minimal structure supported:

```
{
  "personal": {
    "name": "...",
    "email": "...",
    "phone": "...",
    "location": "...",
    "linkedin": "https://...",
    "github": "https://..."
  },
  "experience": [
    {
      "company": "...",
      "role": "...",            // alias: title
      "location": "...",
      "start": "...",           // alias: startDate
      "end": "...",             // alias: endDate
      "bullets": ["...", "..."] // or newline string
    }
  ],
  "education": [
    {
      "institution": "...",     // alias: school
      "degree": "...",
      "gpa": "...",
      "location": "...",
      "start": "...",           // alias: startDate
      "end": "...",             // alias: endDate
      "coursework": ["...", "..."] // or comma-separated string
    }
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
}
```

Notes:
- `experience`, `education`, and `projects` fully drive the LaTeX sections when provided.
- Bullets may be arrays of strings or a newline-delimited string.
- A few aliases are supported (e.g., `role`/`title`, `start`/`startDate`).

## Job Description Archive

When you paste a job description in the Prompt view, the app can auto-save it for later analysis.

- Saved to `job_descriptions.csv` under `TAILORED_DIR` (default: `/home/manas/Downloads/Tailored`).
- Toggle "Auto-save on paste" or click "Save JD" to save manually.
- Backend endpoint: `POST /job_descriptions/save`.

## Bullet Rephrase (OpenAI)

Each bullet field has a "Rephrase" button that calls the backend to shorten and reword a single bullet.

- Set `OPENAI_API_KEY` before starting the Flask server.
- Optional: override model with `OPENAI_MODEL` (default: `gpt-4o-mini`).

## Troubleshooting

- PDF not rendering: ensure the Flask server is running and `pdflatex` is installed.
- Invalid JSON: the UI shows an error message. Validate your JSON format.
