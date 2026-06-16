"""Tests for app/parser_status.py."""
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
from app.parser_status import _validate_intimacy, _parse_status_updates


class TestValidateIntimacy:
    def test_normal_range(self):
        updates = {'relation_changes': {'张三': 10, '李四': -5}}
        result = _validate_intimacy(updates)
        assert result['relation_changes']['张三'] == 10
        assert result['relation_changes']['李四'] == -5
    
    def test_clamp_upper(self):
        updates = {'relation_changes': {'张三': 100}}
        result = _validate_intimacy(updates)
        assert result['relation_changes']['张三'] == 40
    
    def test_clamp_lower(self):
        updates = {'relation_changes': {'张三': -100}}
        result = _validate_intimacy(updates)
        assert result['relation_changes']['张三'] == -40
    
    def test_new_character_intimacy_clamp(self):
        updates = {'new_characters': [{'name': '张三', 'intimacy': 200}]}
        result = _validate_intimacy(updates)
        assert result['new_characters'][0]['intimacy'] == 100
    
    def test_new_character_intimacy_negative(self):
        updates = {'new_characters': [{'name': '张三', 'intimacy': -100}]}
        result = _validate_intimacy(updates)
        assert result['new_characters'][0]['intimacy'] == -40


class TestParseStatusUpdates:
    def test_stat_change(self):
        result = _parse_status_updates('生命: -15\n法力: +5')
        assert result.get('stat_changes', {}).get('生命') == -15
        assert result.get('stat_changes', {}).get('法力') == 5
    
    def test_new_item_single(self):
        result = _parse_status_updates('新物品: 铁剑')
        items = result.get('new_items', [])
        assert any('铁剑' in i.get('name', '') for i in items)
    
    def test_new_skill(self):
        result = _parse_status_updates('新技能: 御剑术')
        skills = result.get('new_skills', [])
        assert any('御剑术' in s.get('name', '') for s in skills)
    
    def test_empty_input(self):
        result = _parse_status_updates('')
        assert result == {}
    
    def test_stat_change_exp(self):
        result = _parse_status_updates('经验: 50')
        assert result.get('stat_changes', {}).get('经验') == 50


if __name__ == '__main__':
    import pytest
    pytest.main([__file__, '-v'])
