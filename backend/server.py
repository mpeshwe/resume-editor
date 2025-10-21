from flask import Flask, request, jsonify, send_file
from flask_cors import CORS
import subprocess
import os
import tempfile
import shutil
from pathlib import Path

app = Flask(__name__)
CORS(app)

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
            import base64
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

if __name__ == '__main__':
    app.run(debug=True, port=5000)
