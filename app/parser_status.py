"""Status parser — pure functions, no dependencies on ai_server.py."""
import re


def _parse_int(s):
    """Robustly extract an integer from a string, stripping annotations and whitespace.
    Handles cases like '5', '+5', '-3', '1（长辈的关心）', '10 (备注)'."""
    s = s.strip()
    # Strip trailing parenthesized annotations
    while re.search(r'[（(][^）)]*[）)]$', s):
        s = re.sub(r'[（(][^）)]*[）)]$', '', s).strip()
    # Try direct int conversion
    try:
        return int(s)
    except ValueError:
        pass
    # Try extracting a signed number
    m = re.search(r'[-+]?\d+', s)
    if m:
        return int(m.group())
    raise ValueError(f'Cannot parse int from: {s!r}')


def _validate_intimacy(updates):
    """Clamp intimacy changes to reasonable bounds (-40 to +40 per change)."""
    if 'new_characters' in updates:
        for c in updates['new_characters']:
            c['intimacy'] = max(-40, min(100, c.get('intimacy', 0)))
    if 'relation_changes' in updates:
        clamped = {}
        for name, delta in updates['relation_changes'].items():
            clamped[name] = max(-40, min(40, delta))
        updates['relation_changes'] = clamped
    return updates



def _parse_status_updates(raw):
    """Parse the 【状态】 block from AI output into structured updates."""
    updates = {}
    current_key = None
    for line in raw.split('\n'):
        line = line.strip()
        if not line:
            continue
        if ':' in line and not line.startswith(' '):
            key, val = line.split(':', 1)
            key = key.strip()
            val = val.strip()
            if key == '健康':
                updates['health'] = val
            elif key == '心情':
                updates['mood'] = val
            elif key == '新人物':
                chars = []
                junk_names = {'无', '没有', '暂无', '无新', '未获得', '无变化'}
                for part in val.split('|'):
                    part = part.strip()
                    if not part:
                        continue
                    # Format: 张三(师傅,亲密度60,青云山隐世高人)
                    name = part.split('(')[0].strip()
                    if name in junk_names: continue
                    rest = part[len(name)+1:-1] if part.endswith(')') and '(' in part else ''
                    fields = [f.strip() for f in rest.split(',')]
                    relation = fields[0] if len(fields) > 0 else '路人'
                    intimacy = 0
                    bg = ''
                    for f in fields:
                        if f.startswith('亲密度'):
                            try: intimacy = _parse_int(f[3:])
                            except: pass
                        elif f and not f.startswith('亲密度') and not (len(fields)==1 and f==fields[0]):
                            bg = f
                    if len(fields) > 1 and not any(f.startswith('亲密度') for f in fields) and not bg:
                        bg = fields[-1] if len(fields) > 1 else ''
                    chars.append({'name': name, 'relation': relation, 'intimacy': intimacy, 'background': bg})
                if chars:
                    updates['new_characters'] = chars
            elif key == '关系变化':
                changes = {}
                for part in val.split('|'):
                    part = part.strip()
                    if '+' in part:
                        n, v = part.rsplit('+', 1)
                        changes[n.strip()] = _parse_int(v)
                    elif '-' in part:
                        n, v = part.rsplit('-', 1)
                        changes[n.strip()] = -_parse_int(v)
                if changes:
                    updates['relation_changes'] = changes
            elif key == '新技能':
                skills = []
                for part in val.split('|'):
                    part = part.strip()
                    if not part or part in ('无', '没有', '没有新技能', '暂无'):
                        continue
                    if '(' in part:
                        name = part.split('(')[0].strip()
                        desc = part[len(name)+1:-1] if part.endswith(')') else ''
                    else:
                        name = part
                        desc = ''
                    if name: skills.append({'name': name, 'level': 1, 'desc': desc})
                if skills:
                    updates['new_skills'] = skills
            elif key == '新物品':
                items = []
                # Also split by 、 and ， in addition to |
                raw_parts = val.replace('，', '|').replace('、', '|').split('|')
                for part in raw_parts:
                    part = part.strip()
                    if not part:
                        continue
                    if '(' in part:
                        name_qty = part.split('(')[0].strip()
                        desc = part.split('(')[1].rstrip(')') if '(' in part else ''
                    else:
                        name_qty = part
                        desc = ''
                    if 'x' in name_qty:
                        name, qty_str = name_qty.rsplit('x', 1)
                        qty = int(qty_str) if qty_str.isdigit() else 1
                    else:
                        name = name_qty
                        qty = 1
                    items.append({'name': name.strip(), 'qty': qty, 'desc': desc})
                if items:
                    updates['new_items'] = items
            elif key == '消耗物品':
                used = []
                for part in val.split('|'):
                    part = part.strip()
                    if not part or part in ('无', '没有', '暂无'):
                        continue
                    if 'x' in part:
                        name, qty_str = part.rsplit('x', 1)
                        qty = int(qty_str) if qty_str.isdigit() else 1
                    else:
                        name = part
                        qty = 1
                    used.append({'name': name.strip(), 'qty': qty})
                if used:
                    updates['consumed_items'] = used
            elif key == '失去物品':
                lost = []
                for part in val.split('|'):
                    part = part.strip()
                    if not part or part in ('无', '没有', '暂无'):
                        continue
                    if 'x' in part:
                        name, qty_str = part.rsplit('x', 1)
                        qty = int(qty_str) if qty_str.isdigit() else 1
                    else:
                        name = part
                        qty = 1
                    lost.append({'name': name.strip(), 'qty': qty})
                if lost:
                    updates['lost_items'] = lost
            elif key == '失去技能':
                lost_skills = []
                for part in val.split('|'):
                    part = part.strip()
                    if not part or part in ('无', '没有', '暂无'):
                        continue
                    lost_skills.append(part)
                if lost_skills:
                    updates['lost_skills'] = lost_skills
            elif key == '技能升级':
                leveled = []
                for part in val.split('|'):
                    part = part.strip()
                    if not part or part in ('无', '没有', '暂无'):
                        continue
                    if '+' in part:
                        name, lv = part.rsplit('+', 1)
                        leveled.append({'name': name.strip(), 'delta': int(lv) if lv.strip().isdigit() else 1})
                    else:
                        leveled.append({'name': part, 'delta': 1})
                if leveled:
                    updates['skill_levels'] = leveled
            elif key == '技能进化':
                evolved = []
                for part in val.split('|'):
                    part = part.strip()
                    if not part or part in ('无', '没有', '暂无'):
                        continue
                    if '→' in part:
                        old, new = part.split('→', 1)
                        old = old.strip()
                        new = new.strip()
                        new_name = new.split('(')[0].strip() if '(' in new else new
                        desc = new.split('(')[1].rstrip(')') if '(' in new else ''
                        evolved.append({'old': old, 'new': new_name, 'desc': desc})
                if evolved:
                    updates['skill_evolutions'] = evolved
            elif key == '伏笔':
                if val and val != '无':
                    foreshadows = [f.strip() for f in val.split('|') if f.strip()]
                    if foreshadows:
                        updates['foreshadows'] = foreshadows
            elif key == '伏笔回收':
                if val and val != '无':
                    resolved = [f.strip() for f in val.split('|') if f.strip()]
                    if resolved:
                        updates['foreshadows_resolved'] = resolved
            elif key == '当前地点':
                if val and val != '无':
                    updates['current_location'] = val
            elif key not in ('健康','心情','新人物','关系变化','新技能','失去技能','新物品','消耗物品','失去物品','技能升级','技能进化','伏笔','伏笔回收','当前地点'):
                # Any unknown stat = direct numeric change (e.g., 体力: -5, 生命值: +10)
                try:
                    delta = _parse_int(val)
                    if -100 <= delta <= 100:
                        updates.setdefault('stat_changes', {})[key] = delta
                except:
                    pass  # Not a numeric value, skip
    return updates



def _extract_from_narrative(story_text, updates):
    """Fallback: scan narrative text for skill/item patterns, only when status block missed them.
    Tight patterns + blacklist to avoid abstract concepts and junk."""
    import re
    # Skills: 学会了X, 掌握了X, 领悟了X, 觉醒了X, 习得了X, 获得了X能力, X天赋觉醒
    skill_patterns = [
        r'(?:学会了?|掌握了?|领悟了?|觉醒了?|习得了?|修成了?|参悟了?)\s*[「『《]?(.{2,15}?)[」』》]?\s*(?:技能|能力|剑法|刀法|掌法|拳法|功法|心法|秘诀|秘术|法术|术法|神通|奥义|天赋)',
        r'(?:获得了?|得到了?|开启了?)\s*[「『《]?(.{2,15}?)[」』》]?\s*(?:技能|能力|天赋)',
        r'[「『《](.{2,15}?)[」』》]\s*(?:技能|能力|剑法|刀法|功法|心法|天赋)\s*(?:觉醒|领悟|掌握|习得|学会)',
        r'(?:系统提示|面板提示)[：:]\s*(?:获得|领悟|觉醒)\s*[「『《]?(.{2,15}?)[」』》]?\s*(?:技能|能力)',
    ]
    found_skills = set()
    for pat in skill_patterns:
        for m in re.finditer(pat, story_text):
            name = m.group(1).strip()
            if name and len(name) >= 2:
                found_skills.add(name)

    if found_skills:
        existing = {s['name'] for s in updates.get('new_skills', [])}
        for name in found_skills:
            if name not in existing:
                updates.setdefault('new_skills', []).append({'name': name, 'level': 1, 'desc': '剧情中获得'})

    # Items extraction DISABLED — only important items from status block are recorded
    # (keeping skill extraction and evolution below)
    # to avoid matching abstract concepts like "信任", "勇气", "情报".
    # Only match: 获得了XxN, 捡到了一把X, 收到了三枚X, 入手了X(N个)
    item_patterns = [
        # Pattern A: explicit quantity 获得了精铁剑x2 / 捡到了银子x5
        r'(?:获得了?|得到了?|捡到了?|收到了?|入手了?|取得了?|拾取了?|拿起了?|找到了?|掏出了?)\s*(.{1,20}?)x(\d+)',
        # Pattern B: physical unit suffix 捡到了一把铁剑 / 找到了几瓶丹药 / 拿起一瓶水
        r'(?:获得了?|得到了?|捡到了?|收到了?|入手了?|取得了?|拾取了?|发现了?|找到了?|拿起了?|掏出了?|揣进了?|装进了?|带上了?)\s*.{0,4}?[把柄枚本件瓶张颗粒块根株袋套卷杯只](.{1,12}?)(?:的|，|。|！|？|$|,|和)',
        # Pattern C: 从XX拿/取/捡了YY (e.g. 从桌上拿起了矿泉水)
        r'(?:从\S+?(?:拿起了?|取了?|捡了?|抓起))\s*(.{1,15}?)(?:的|，|。|！|？|\s|$)',
    ]
    found_items = {}
    for pat in item_patterns:
        for m in re.finditer(pat, story_text):
            groups = m.groups()
            if len(groups) == 2 and groups[1] and groups[1].isdigit():
                # Pattern A: name + qty
                name = groups[0].strip()
                qty = int(groups[1])
            else:
                # Pattern B: unit suffix match
                full = m.group(0)
                # Extract name after unit word
                name = groups[-1].strip() if groups[-1] else full.split('了')[1].strip() if '了' in full else ''
                qty = 1
                if not name or len(name) < 2:
                    continue

            # Comprehensive blacklist: abstract concepts, emotions, information
            skip_words = {
                '无','没有','暂无','无新','无特殊','无变化','未获得',
                '信息','消息','线索','情报','回答','回应','答复','答案',
                '机会','可能','时间','力量','勇气','信心','记忆','印象','经验','教训',
                '感觉','灵感','启示','指引','方向','道路','慰藉','安慰',
                '新的','一个','一种','一些','不少','很多','极大','大量',
                '信任','认可','尊重','好感','友谊','情谊','爱情','仇恨','敌意','善意',
                '希望','决心','意志','信念','觉悟','领悟','顿悟','觉醒',
                '帮助','援助','支持','庇护','保护','承诺','誓言','约定',
                '宁静','平静','安宁','安详','放松','解脱','释然','自由',
                '优势','劣势','主动','被动','先机','转机','契机','机遇',
                '关注','注意','重视','青睐','赏识','欣赏','敬佩','崇拜','羡慕',
                '名声','声望','名誉','威信','地位','身份','资格','权限',
                '内心','心灵','精神','灵魂','意识','思维','思想','心智',
                '平静下来','冷静下来','镇定下来','缓和','缓解','减轻',
                '紧张','恐惧','畏惧','害怕','焦虑','不安','担忧','顾虑',
            }
            name = name.strip()
            if not name or len(name) < 2 or len(name) > 20:
                continue
            if name in skip_words:
                continue
            if name.endswith('了') or name.endswith('的') or name.endswith('地'):
                continue

            found_items[name] = found_items.get(name, 0) + qty

    if found_items:
        existing = {i['name'] for i in updates.get('new_items', [])}
        for name, qty in found_items.items():
            if name not in existing:
                updates.setdefault('new_items', []).append({'name': name, 'qty': qty, 'desc': '剧情中获得'})

    # Skill upgrades: 突破了、精进了、提升了、进阶了 + 技能名
    levelup_patterns = [
        r'(?:突破了?|精进了?|提升了?|进阶了?|升级了?|达到了?新境界)\s*(.{2,15}?)(?:的|，|。|！|？|$)',
        r'(.{2,15}?)(?:突破|精进|提升|进阶|升级)到(?:了?)(?:第?(\d+)[层级]|新境界)',
    ]
    for pat in levelup_patterns:
        for m in re.finditer(pat, story_text):
            name = m.group(1).strip()
            if name and len(name) >= 2 and name not in ('自己','实力','修为','境界','能力','技能'):
                # Only add if not already in skill_levels
                existing_levels = {(s['name'] if isinstance(s, dict) else s) for s in updates.get('skill_levels', [])}
                if name not in existing_levels:
                    updates.setdefault('skill_levels', []).append({'name': name, 'delta': 1})

    # Skill evolution: 进化为、蜕变为、升华 + 旧技能→新技能
    evo_pattern = r'(.{2,10}?)(?:进化|蜕变|升华)为\s*(.{2,15}?)(?:的|，|。|！|？|$)'
    existing_evos = {(e.get('old','') if isinstance(e, dict) else e) for e in updates.get('skill_evolutions', [])}
    for m in re.finditer(evo_pattern, story_text):
        old, new = m.group(1).strip(), m.group(2).strip()
        if old and new and old not in existing_evos:
            updates.setdefault('skill_evolutions', []).append({'old': old, 'new': new, 'desc': '剧情中进化'})

    return updates

