"""Static file serving routes."""
import json, os
from flask import jsonify, send_from_directory


def register(app, config):
    html_path = config['html_path']
    resp_dir = config['resp_dir']

    @app.route('/')
    def index():
        return open(html_path, encoding='utf-8').read(), 200, {'Content-Type': 'text/html; charset=utf-8'}

    @app.route('/js/<path:filename>')
    def serve_js(filename):
        return send_from_directory('js', filename, mimetype='application/javascript')

    @app.route('/static/css/<path:filename>')
    def serve_css(filename):
        return send_from_directory('static/css', filename, mimetype='text/css')

    @app.route('/status/<rid>', methods=['GET'])
    def status(rid):
        resp_file = resp_dir / f'{rid}.json'
        if resp_file.exists():
            with open(resp_file, 'r', encoding='utf-8') as f:
                data = json.load(f)
            return jsonify({'ok': True, 'ready': True, 'content': data.get('content', '')})
        return jsonify({'ok': True, 'ready': False})
