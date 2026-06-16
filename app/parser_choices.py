"""Choice line parser — pure functions with no dependencies on ai_server.py."""
import re


def parse_choice_line(line):
    """Parse a single choice line into {text, tag, effects, requires?} or None if invalid."""
    if re.match(r'^[\s\(\)（）\[\]【】\-\*\.\/\\]+$', line):
        return None
    is_rec = line.startswith('*')
    if is_rec:
        line = line[1:]
    line = re.sub(r'^[\s]*[A-Za-z0-9一二三四五六七八九十①②③④⑤⑥⑦⑧⑨⑩][\.\)\)、\.\-\s]+', '', line).strip()
    if not line or len(line.strip()) < 2:
        return None
    parts_choice = line.split('|')
    text = parts_choice[0].strip()
    if len(text) < 2 or re.match(r'^[\s\(\)（）\[\]【】\-\*\.\/\\]+$', text):
        return None
    effects = {}
    requires = {}
    for eff in parts_choice[1:]:
        eff = eff.strip()
        if not eff: continue
        if eff.startswith('需要:'):
            req_str = eff[3:].strip()
            for op in ['≥','>=','>']:
                if op in req_str:
                    rname, rval = req_str.split(op, 1)
                    requires[rname.strip()] = int(rval.strip())
                    break
            continue
        for sub in re.split(r'[，,、]', eff):
            sub = sub.strip()
            if not sub: continue
            try: parse_single_effect(sub, effects)
            except: pass
    result = {'text': text, 'tag': 'recommended' if is_rec else '', 'effects': effects}
    if requires: result['requires'] = requires
    return result


def parse_single_effect(eff, effects):
    """Parse one atomic effect like '智力+3' or '获得:铁剑x2', modifying effects dict in-place."""
    stat_map = {'力量':'strength','敏捷':'agility','体质':'constitution','智力':'intelligence','精神':'spirit','感知':'perception'}
    eff = eff.strip()

    # Stat change: "exp+5", "hp-3", "智力+2", "strength+1"
    for cn_name, en_name in stat_map.items():
        if eff.startswith(cn_name):
            val_str = eff[len(cn_name):].lstrip('+-')
            sign = -1 if '-' in eff[len(cn_name):] else 1
            effects[en_name] = sign * int(re.match(r'(\d+)', val_str).group(1))
            return
    for prefix in ('exp','hp','mp','sp'):
        if eff.startswith(prefix):
            rest = eff[len(prefix):]
            val_str = rest.lstrip('+-')
            sign = -1 if '-' in rest else 1
            effects[prefix] = sign * int(re.match(r'(\d+)', val_str).group(1))
            return

    # Item/Skill/Relation by keyword
    if ':' in eff:
        key, val = eff.split(':', 1)
        key = key.strip()
        val = val.strip()
        if key == '获得':
            parts_item = val.split('x')
            qty = int(parts_item[1]) if len(parts_item) > 1 and parts_item[1].strip().isdigit() else 1
            effects.setdefault('items', []).append({'name': parts_item[0].strip(), 'qty': qty, 'desc': ''})
        elif key == '习得':
            effects.setdefault('skills', []).append({'name': val, 'level': 1, 'desc': ''})
        elif key == '关系':
            if '+' in val:
                parts = val.rsplit('+', 1)
                effects.setdefault('relations', {})[parts[0].strip()] = int(parts[1].strip())
            elif '-' in val:
                parts = val.rsplit('-', 1)
                effects.setdefault('relations', {})[parts[0].strip()] = -int(parts[1].strip())
