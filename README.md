# Resume Editor (React + Vite)

Interactive LaTeX resume editor with live PDF preview. Now supports loading JSON to dynamically populate Personal Info, Experience, Education, Projects, and Skills.

## Docker Quick Start (Recommended for sharing)

This is the easiest way to share with a friend.

1. Clone and enter the repo:
   - `git clone <your-repo-url>`
   - `cd resume-editor`
2. Start everything:
   - `./scripts/docker_setup.sh`
3. Open:
   - `http://localhost:5173`
4. Stop when done:
   - `./scripts/docker_stop.sh`

What runs:
- Frontend container at `http://localhost:5173`
- Backend container at `http://localhost:5000`
- Persistent backend data in local folder `./data/Tailored` (bind-mounted into backend container)

Optional environment variables for AI/Sheets features:
- Create/edit root `.env` and set values like:
  - `OPENAI_API_KEY=...`
  - `OPENAI_MODEL=gpt-4o-mini`
  - `GOOGLE_SHEETS_SPREADSHEET_ID=...`

## Local Quick Start (without Docker)

1. Run setup once:
   - `./scripts/setup.sh`
2. Start both services:
   - `./scripts/dev.sh`
3. Open:
   - `http://localhost:5173`

Or run each service in separate terminals:
- `./scripts/run_backend.sh`
- `./scripts/run_frontend.sh`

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
- The importer now auto-maps common schema variants (for example `workExperience`, `basics`, `technicalSkills`, object-map sections), so friends can load differently shaped resume JSON without manual rewrites first.

## Job Description Archive

When you paste a job description in the Prompt view, the app can auto-save it for later analysis.

- Saved to `job_descriptions.csv` under `TAILORED_DIR` (default: `./data/Tailored` for local runs, `/data/Tailored` in Docker).
- Toggle "Auto-save on paste" or click "Save JD" to save manually.
- Backend endpoint: `POST /job_descriptions/save`.

## Bullet Rephrase (OpenAI)

Each bullet field has a "Rephrase" button that calls the backend to shorten and reword a single bullet.

- Set `OPENAI_API_KEY` before starting the Flask server.
- Optional: override model with `OPENAI_MODEL` (default: `gpt-4o-mini`).
- You can also configure OpenAI key/model, paths, and Sheets settings from the Prompt view's **Backend Settings** panel (saved server-side in `APP_SETTINGS_PATH`).

## Troubleshooting

- PDF not rendering: ensure the Flask server is running and `pdflatex` is installed.
- Invalid JSON: the UI shows an error message. Validate your JSON format.
- Docker build is very large: TeX packages are installed in the backend image so PDF compilation works inside container.
