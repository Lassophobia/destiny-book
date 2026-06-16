"""Structured error classes for the Destiny Book API."""
from werkzeug.exceptions import HTTPException


class AppError(HTTPException):
    """Base application error with structured JSON response."""
    code = 500
    error_code = 'INTERNAL_ERROR'
    description = '服务器内部错误'

    def __init__(self, description=None, error_code=None):
        if description is not None:
            self.description = description
        if error_code is not None:
            self.error_code = error_code
        super().__init__(description=self.description)

    def get_body(self, environ=None, scope=None):
        import json
        return json.dumps({
            'ok': False,
            'code': self.error_code,
            'error': self.description,
        }, ensure_ascii=False)

    def get_headers(self, environ=None, scope=None):
        return [('Content-Type', 'application/json; charset=utf-8')]


class ConfigError(AppError):
    """API key not configured or invalid."""
    code = 401
    error_code = 'NOT_CONFIGURED'


class AIError(AppError):
    """DeepSeek API returned an error or empty response."""
    code = 502
    error_code = 'AI_ERROR'


class AITimeoutError(AIError):
    """DeepSeek API request timed out."""
    error_code = 'AI_TIMEOUT'


class AIResponseError(AIError):
    """DeepSeek returned unparseable content."""
    error_code = 'AI_RESPONSE_MALFORMED'


class InputError(AppError):
    """User input validation failed."""
    code = 400
    error_code = 'INVALID_INPUT'
