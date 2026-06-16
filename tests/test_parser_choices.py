"""Tests for app/parser_choices.py."""
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
from app.parser_choices import parse_choice_line


class TestParseChoiceLine:
    def test_simple_choice(self):
        ch = parse_choice_line('打开门')
        assert ch is not None
        assert ch['text'] == '打开门'
    
    def test_recommended_choice(self):
        ch = parse_choice_line('*打开门')
        assert ch is not None
        assert ch['text'] == '打开门'
        assert ch.get('tag') == 'recommended'
    
    def test_with_effects(self):
        ch = parse_choice_line('打开门|hp+10|mp-5')
        assert ch is not None
        assert ch['effects'].get('hp') == 10
        assert ch['effects'].get('mp') == -5
    
    def test_with_tag(self):
        ch = parse_choice_line('寻找线索（调查）')
        assert ch is not None
        assert '寻找线索' in ch['text']
    
    def test_numbered_prefix(self):
        ch = parse_choice_line('1. 打开门')
        assert ch is not None
        assert ch['text'] == '打开门'
    
    def test_chinese_number(self):
        ch = parse_choice_line('一、打开门')
        assert ch is not None
        assert ch['text'] == '打开门'
    
    def test_empty_line(self):
        assert parse_choice_line('') is None
    
    def test_symbol_only(self):
        assert parse_choice_line('---') is None
    
    def test_short_text(self):
        assert parse_choice_line('a') is None


if __name__ == '__main__':
    import pytest
    pytest.main([__file__, '-v'])
