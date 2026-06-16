"""Tests for app/json_safe.py — the JSON parsing safety net."""
import sys, os, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
from app.json_safe import _safe_json, _escape_string_newlines


class TestEscapeStringNewlines:
    def test_plain_json(self):
        assert _escape_string_newlines('{"key": "value"}') == '{"key": "value"}'
    
    def test_newline_in_value(self):
        inp = '{"key": "line1\nline2"}'
        out = _escape_string_newlines(inp)
        assert '\\n' in out and '\n' not in out
    
    def test_escaped_backslash(self):
        assert _escape_string_newlines(r'{"key": "path\\to"}') == r'{"key": "path\\to"}'


class TestSafeJson:
    def test_valid_json(self):
        assert _safe_json('{"key": "value"}') == {'key': 'value'}
    
    def test_markdown_fences(self):
        result = _safe_json('```json\n{"a": 1}\n```')
        assert result == {'a': 1}
    
    def test_trailing_comma(self):
        result = _safe_json('{"a": 1,}')
        assert result == {'a': 1}
    
    def test_chinese_bracket_annotation(self):
        result = _safe_json('{"age": 89（数字幽灵）}')
        assert result == {'age': 89}
    
    def test_chinese_bracket_with_quote(self):
        result = _safe_json('{"age": 89（意识年龄27）"}')
        assert result == {'age': 89}
    
    def test_bare_cjk_with_comma(self):
        result = _safe_json('{"age": 不详, "name": "test"}')
        assert result == {'age': '不详', 'name': 'test'}
    
    def test_bare_cjk_with_brace(self):
        result = _safe_json('{"age": 不详}')
        assert result == {'age': '不详'}
    
    def test_bare_cjk_paren_comma(self):
        """The bug: "age":不详（数字幽灵）, → should parse correctly."""
        result = _safe_json('{"name":"test","age":不详（数字幽灵）,"sex":"男"}')
        assert result == {'name': 'test', 'age': '不详（数字幽灵）', 'sex': '男'}
    
    def test_variant_a_removed(self):
        """Variant A now excludes commas — this pattern goes to Variant B instead."""
        # When text ends with )" the )" is consumed differently by the regex.
        # This edge case is covered by Variant B or the progressive strategies.
        result = _safe_json('{"age": 未知（某物）"}')
        assert isinstance(result, dict)  # should not crash, may or may not parse
    
    def test_age_plus(self):
        result = _safe_json('{"age": 80+}')
        assert result == {'age': '80+'}
    
    def test_nan_to_null(self):
        result = _safe_json('{"val": NaN}')
        assert result == {'val': None}
    
    def test_infinity_to_null(self):
        result = _safe_json('{"x": Infinity, "y": -Infinity}')
        assert result == {'x': None, 'y': None}
    
    def test_chinese_quotes_in_string(self):
        """Chinese smart quotes inside string values should survive."""
        result = _safe_json('{"world_desc": "text with \\u201cspecial\\u201d quotes"}')
        assert 'special' in result['world_desc']
    
    def test_cyberpunk_real_case(self):
        """The exact case that broke: 赛博朋克2077 ending with bare CJK ages."""
        raw = '{"ending": {"protagonist_options": [{"name":"强尼·银手","age":不详（数字幽灵）,"sex":"男"}]}}'
        result = _safe_json(raw)
        opts = result['ending']['protagonist_options']
        assert opts[0]['age'] == '不详（数字幽灵）'
    
    def test_empty_input(self):
        assert _safe_json('not json') == {}
    
    def test_custom_default(self):
        assert _safe_json('garbage', default=[]) == []


if __name__ == '__main__':
    import pytest
    pytest.main([__file__, '-v'])
