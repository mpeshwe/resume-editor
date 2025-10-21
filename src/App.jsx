import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Copy, Download, RefreshCw, Upload } from 'lucide-react';

export default function ResumeEditor() {
  const [name, setName] = useState('Manas Ajay Peshwe');
  const [email, setEmail] = useState('mpeshwe@buffalo.edu');
  const [phone, setPhone] = useState('+1 (510) 377-4680');
  const [linkedin, setLinkedin] = useState('https://www.linkedin.com/in/manas-peshwe/');
  const [github, setGithub] = useState('https://github.com/mpeshwe/');
  const [location, setLocation] = useState('Buffalo, NY');
  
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
Designed and implemented secure data pipelines with encryption and access controls, ensuring compliance with financial industry regulations and handling 50{,}000+ sensitive transactions daily.
Maintained comprehensive documentation and conducted knowledge transfer sessions, enabling seamless project handoffs and reducing onboarding time by 15 days.`
  );
  
  const [project1Title, setProject1Title] = useState('Multi-Model Training System with GRPO & Multi-View Fine-Tuning');
  const [project1Bullets, setProject1Bullets] = useState(
    `Built a distributed training system combining a 1.5B student, 7B reward model, and 14B meta-teacher, deployed on dual A100 GPUs with SGLang infrastructure.
Implemented Group Relative Policy Optimization (GRPO) with an adaptive feedback loop, yielding a 20\% relative lift on GSM8K (exact-match, pass@1) compared to a baseline fine-tune.
Engineered context engineering with 4-level adaptive scaffolding (Heavy, Medium, Light, Minimal), dynamically adjusting teaching intensity and achieving 50\% reduction in training failures.
Built a robust response normalization pipeline handling varied formats (JSON, Markdown, prose) and converting to PRM-compatible step-separated format, resolving model compatibility issues across 30{,}000+ training samples.`
  );
  
  const [project2Title, setProject2Title] = useState('JouleTrace: Energy Measurement and Profiling Framework');
  const [project2Bullets, setProject2Bullets] = useState(
    `Built \\textbf{JouleTrace}, a microservice framework for reproducible energy and performance measurement of ML workloads, integrating \\textbf{Intel RAPL} and \\textbf{PCM counters} via a \\textbf{FastAPI interface} for transparent reporting.
Enhanced reproducibility through deterministic scheduling, CPU pinning, and baseline subtraction, yielding stable, variance-bounded power readings across repeated trials.
Deployed asynchronous orchestration using \\textbf{Celery} and \\textbf{Docker}, enabling isolated experiment execution and automated large-batch profiling across heterogeneous nodes.
Added introspection and telemetry modules for full-system observability (CPU states, topology, resource timelines), enabling scalable benchmarking of model training efficiency and energy consumption.`
  );
  
  const [languages, setLanguages] = useState('Python, Go, Java, SQL, JavaScript');
  const [aiml, setAiml] = useState('PyTorch, TensorFlow, Hugging Face, LLM Fine-tuning, NLP, RAG Systems, LangChain, SGLang, Multi-Model Training');
  const [cloud, setCloud] = useState('AWS (SageMaker, Lambda, Bedrock, Textract, Comprehend), Docker, Kubernetes');
  const [systems, setSystems] = useState('Distributed Computing, Consensus Algorithms, Fault Tolerance, Raft Protocol');
  const [monitoring, setMonitoring] = useState('Prometheus, Grafana, Data Encryption, Access Controls');
  
  const [topMargin, setTopMargin] = useState(0.2);
  const [bottomMargin, setBottomMargin] = useState(0.2);
  const [leftMargin, setLeftMargin] = useState(0.3);
  const [rightMargin, setRightMargin] = useState(0.3);
  const [ruleThickness, setRuleThickness] = useState(0.4);
  const [nameSize, setNameSize] = useState('large');
  const [sectionSpacing, setSectionSpacing] = useState(0.6);
  
  const [copied, setCopied] = useState(false);
  const [pdfData, setPdfData] = useState(null);
  const [isCompiling, setIsCompiling] = useState(false);
  const [compileError, setCompileError] = useState(null);
  const fileInputRef = useRef(null);
  const [loadedJsonName, setLoadedJsonName] = useState(null);
  const [loadNotice, setLoadNotice] = useState(null);
  const [jsonText, setJsonText] = useState('');
  const [jsonError, setJsonError] = useState(null);

  // Helpers for JSON import
  const normalizeBullets = (val) => {
    if (!val) return '';
    if (Array.isArray(val)) return val.join('\n');
    const s = String(val);
    return s.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\\n/g, '\n');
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

  const applyJsonToState = (raw) => {
    const data = raw.current_bullets ? raw.current_bullets : raw;
    // Personal
    const p = data.personal || {};
    if (p.name) setName(p.name);
    if (p.email) setEmail(extractEmail(p.email));
    if (p.phone) setPhone(p.phone);
    if (p.linkedin) setLinkedin(extractLink(p.linkedin));
    if (p.github) setGithub(extractLink(p.github));
    if (p.location) setLocation(p.location);

    // Experience: support array form or object map
    let dgraph = '', tcs = '';
    if (Array.isArray(data.experience)) {
      for (const e of data.experience) {
        const company = (e.company || '').toLowerCase();
        if (company.includes('dgraph')) dgraph = normalizeBullets(e.bullets || '');
        if (company.includes('tata consultancy') || company === 'tcs') tcs = normalizeBullets(e.bullets || '');
      }
    } else if (data.experience && typeof data.experience === 'object') {
      if (data.experience['Dgraph Labs']) dgraph = normalizeBullets(data.experience['Dgraph Labs']);
      if (data.experience['Tata Consultancy Services']) tcs = normalizeBullets(data.experience['Tata Consultancy Services']);
    }
    if (dgraph) setDgraphBullets(dgraph);
    if (tcs) setTcsBullets(tcs);

    // Projects
    const projs = Array.isArray(data.projects) ? data.projects : [];
    if (projs[0]) {
      if (projs[0].title) setProject1Title(projs[0].title);
      if (projs[0].bullets != null) setProject1Bullets(normalizeBullets(projs[0].bullets));
    }
    if (projs[1]) {
      if (projs[1].title) setProject2Title(projs[1].title);
      if (projs[1].bullets != null) setProject2Bullets(normalizeBullets(projs[1].bullets));
    }

    // Skills
    const sk = data.skills || {};
    if (sk['Languages']) setLanguages(sk['Languages']);
    if (sk['AI/ML']) setAiml(sk['AI/ML']);
    if (sk['Cloud/Infrastructure']) setCloud(sk['Cloud/Infrastructure']);
    if (sk['Systems']) setSystems(sk['Systems']);
    if (sk['Monitoring/Security']) setMonitoring(sk['Monitoring/Security']);

    setLoadNotice('JSON loaded');
    setTimeout(() => setLoadNotice(null), 2000);
  };

  const applyPastedJson = () => {
    try {
      setJsonError(null);
      if (!jsonText.trim()) {
        setJsonError('Please paste JSON to load.');
        return;
      }
      const parsed = JSON.parse(jsonText);
      applyJsonToState(parsed);
      setLoadedJsonName('Pasted JSON');
    } catch (e) {
      setJsonError('Invalid JSON: ' + (e?.message || 'Unable to parse'));
    }
  };

  const latexCode = useMemo(() => {
    const escapePercents = (s) => s.replace(/(^|[^\\])%/g, '$1\\\%');
    const formatBullets = (text) => {
      return text.split('\n')
        .filter(line => line.trim())
        .map(line => `\\item ${escapePercents(line.trim())}`)
        .join('\n');
    };

    const ghPart = github && github.trim() ? `\\href{${github}}{GitHub}` : '';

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
\\setlength{\\parindent}{0pt}
\\newcommand{\\FullRule}{\\noindent\\rule{\\linewidth}{${ruleThickness}pt}}

\\begin{document}
\\thispagestyle{empty}

\\setlength{\\parindent}{0pt}
\\setlength{\\parskip}{0pt}

{\\centering
  \\${nameSize} \\textbf{${name}}\\par
  \\normalsize \\href{mailto:${email}}{${email}} \\textbar{} ${phone} \\textbar{}
  \\href{${linkedin}}{LinkedIn}${ghPart ? ` \\textbar{} ${ghPart}` : ''}\\par
}

\\vspace{-0.3em}
\\FullRule
\\vspace{0.2em}\\\\
%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%
% PROFESSIONAL EXPERIENCE
%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%
\\noindent \\textbf{PROFESSIONAL EXPERIENCE} \\vspace{${sectionSpacing}em}\\\\
\\noindent \\large \\textbf{Dgraph Labs}\\normalsize \\hfill \\textbf{Sep, 2022 -- Jul, 2024}\\\\
Software Engineer \\hfill Palo Alto,CA
\\begin{itemize}[noitemsep,nolistsep,leftmargin=*]
${formatBullets(dgraphBullets)}
\\end{itemize}

\\vspace{${sectionSpacing}em}
\\noindent \\large \\textbf{Tata Consultancy Services}\\normalsize \\hfill \\textbf{Jul, 2021 -- Aug, 2022}\\\\
System Engineer \\hfill Pune, India
\\begin{itemize}[noitemsep,nolistsep,leftmargin=*]
${formatBullets(tcsBullets)}
\\end{itemize}

\\vspace{-0.2em}
\\FullRule
\\vspace{0.15em}

%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%
% EDUCATION
%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%
\\noindent \\textbf{EDUCATION}\\\\[0.3em]
\\textbf{University at Buffalo} \\hfill \\textbf{Aug, 2024 -- Dec, 2025}\\\\
\\textbf{Master of Science in Computer Science (AI/ML); GPA: 3.92/4.00} \\hfill Buffalo, NY\\\\
Relevant Coursework: Machine Learning, Deep Learning, Distributed Systems, Data Intensive Computing, Design and Analysis of Algorithms, Computer Security, Operating Systems

\\vspace{-0.2em}
\\FullRule
\\vspace{0.2em}

%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%
% PROJECT WORK
%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%
\\noindent \\textbf{PROJECT WORK} \\vspace{0.3em}\\

\\noindent \\textbf{${project1Title}}
\\begin{itemize}[noitemsep,nolistsep,leftmargin=*]
${formatBullets(project1Bullets)}
\\end{itemize}

\\vspace{${sectionSpacing}em}
\\noindent \\textbf{${project2Title}}
\\begin{itemize}[noitemsep,nolistsep,leftmargin=*]
${formatBullets(project2Bullets)}
\\end{itemize}


\\vspace{-0.2em}
\\FullRule
\\vspace{0.2em}

%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%
% TECHNICAL SKILLS
%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%
\\noindent \\textbf{TECHNICAL SKILLS}\\\\[0.3em]
\\noindent \\textbf{Languages:} ${languages}\\\\
\\noindent \\textbf{AI/ML:} ${aiml}\\\\
\\noindent \\textbf{Cloud/Infrastructure:} ${cloud}\\\\
\\noindent \\textbf{Systems:} ${systems}\\\\
\\noindent \\textbf{Monitoring/Security:} ${monitoring}
\\end{document}`;
  }, [name, email, phone, linkedin, github, location, dgraphBullets, tcsBullets,
      project1Title, project1Bullets, project2Title, project2Bullets,
      languages, aiml, cloud, systems, monitoring,
      topMargin, bottomMargin, leftMargin, rightMargin, ruleThickness,
      nameSize, sectionSpacing]);

  // Auto-compile on changes (debounced)
  useEffect(() => {
    const timer = setTimeout(() => {
      compilePDF();
    }, 1000);
    
    return () => clearTimeout(timer);
  }, [latexCode]);

  const compilePDF = async () => {
    setIsCompiling(true);
    setCompileError(null);
    
    try {
      const response = await fetch('http://localhost:5000/compile', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ latex: latexCode }),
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

  const handleCopy = () => {
    navigator.clipboard.writeText(latexCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = () => {
    const blob = new Blob([latexCode], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'resume.tex';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-indigo-50 via-purple-50 to-pink-50">
      {/* Header */}
      <div className="bg-white shadow-md border-b border-gray-200">
        <div className="max-w-[95%] mx-auto px-6 py-4">
          <div className="flex justify-between items-center">
            <div>
              <h1 className="text-3xl font-bold bg-gradient-to-r from-indigo-600 to-purple-600 bg-clip-text text-transparent">
                Resume LaTeX Editor
              </h1>
              <p className="text-gray-600 text-sm mt-1">Edit your resume and see live PDF preview</p>
            </div>
            <div className="flex gap-3 items-center">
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
                className="flex items-center gap-2 px-4 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition-all shadow-md hover:shadow-lg"
                title="Load JSON and populate fields"
              >
                <Upload size={18} />
                Load JSON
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
              <button
                onClick={handleCopy}
                className="flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition-all shadow-md hover:shadow-lg"
              >
                <Copy size={18} />
                {copied ? 'Copied!' : 'Copy LaTeX'}
              </button>
              <button
                onClick={handleDownload}
                className="flex items-center gap-2 px-4 py-2 bg-purple-600 text-white rounded-lg hover:bg-purple-700 transition-all shadow-md hover:shadow-lg"
              >
                <Download size={18} />
                Download .tex
              </button>
              {loadNotice && (
                <span className="text-xs text-emerald-700">{loadNotice}</span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="max-w-[95%] mx-auto px-6 py-6">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          
          {/* LEFT: Editor Controls */}
          <div className="space-y-4 overflow-y-auto" style={{maxHeight: 'calc(100vh - 140px)'}}>
            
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

            {/* Dgraph Labs Card */}
            <div className="bg-white rounded-xl shadow-lg p-6 border border-gray-100">
              <h2 className="text-xl font-bold text-gray-800 mb-2 flex items-center gap-2">
                <span className="text-2xl"></span> Dgraph Labs
              </h2>
              <p className="text-xs text-gray-500 mb-3">One bullet per line. Use \% for percent.</p>
              <textarea
                value={dgraphBullets}
                onChange={(e) => setDgraphBullets(e.target.value)}
                rows={8}
                className="w-full px-4 py-3 border border-gray-300 rounded-lg font-mono text-sm focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
                placeholder="Enter bullets..."
              />
            </div>

            {/* TCS Card */}
            <div className="bg-white rounded-xl shadow-lg p-6 border border-gray-100">
              <h2 className="text-xl font-bold text-gray-800 mb-2 flex items-center gap-2">
                <span className="text-2xl"></span> Tata Consultancy Services
              </h2>
              <p className="text-xs text-gray-500 mb-3">One bullet per line. Use \% for percent.</p>
              <textarea
                value={tcsBullets}
                onChange={(e) => setTcsBullets(e.target.value)}
                rows={8}
                className="w-full px-4 py-3 border border-gray-300 rounded-lg font-mono text-sm focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
                placeholder="Enter bullets..."
              />
            </div>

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
              <p className="text-xs text-gray-500 mb-3">One bullet per line. Use \\textbf{} for bold.</p>
              <textarea
                value={project1Bullets}
                onChange={(e) => setProject1Bullets(e.target.value)}
                rows={7}
                className="w-full px-4 py-3 border border-gray-300 rounded-lg font-mono text-sm focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
                placeholder="Enter bullets..."
              />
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
              <p className="text-xs text-gray-500 mb-3">One bullet per line. Use \\textbf{} for bold.</p>
              <textarea
                value={project2Bullets}
                onChange={(e) => setProject2Bullets(e.target.value)}
                rows={7}
                className="w-full px-4 py-3 border border-gray-300 rounded-lg font-mono text-sm focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
                placeholder="Enter bullets..."
              />
            </div>

            {/* Technical Skills Card */}
            <div className="bg-white rounded-xl shadow-lg p-6 border border-gray-100">
              <h2 className="text-xl font-bold text-gray-800 mb-4 flex items-center gap-2">
                <span className="text-2xl">🛠️</span> Technical Skills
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

            {/* Layout Customization Card */}
            <div className="bg-white rounded-xl shadow-lg p-6 border border-gray-100">
              <h2 className="text-xl font-bold text-gray-800 mb-4 flex items-center gap-2">
                <span className="text-2xl">🎨</span> Layout Customization
              </h2>
              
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

            {/* Paste JSON Card */}
            <div className="bg-white rounded-xl shadow-lg p-6 border border-gray-100">
              <h2 className="text-xl font-bold text-gray-800 mb-3 flex items-center gap-2">
                <span className="text-2xl"></span> Paste JSON
              </h2>
              <p className="text-xs text-gray-500 mb-3">Paste your resume JSON and click Apply to populate fields.</p>
              <textarea
                value={jsonText}
                onChange={(e) => setJsonText(e.target.value)}
                rows={8}
                className="w-full px-4 py-3 border border-gray-300 rounded-lg font-mono text-sm focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
                placeholder={`{
  "personal": { "name": "..." },
  "experience": [ ... ]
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
              </div>
            </div>
          </div>

          {/* RIGHT: PDF Preview */}
          <div className="lg:sticky lg:top-6 h-fit">
            <div className="bg-white rounded-xl shadow-2xl p-8 border border-gray-200">
              <h2 className="text-xl font-bold text-gray-800 mb-4 flex items-center gap-2">
                <span className="text-2xl">📄</span> PDF Preview
              </h2>
              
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
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
