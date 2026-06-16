"""JSON parsing with AI error correction (v4)."""
import json, re, logging


def _escape_string_newlines(text):
    """Escape literal newlines that appear inside JSON string values."""
    result = []
    i = 0
    in_string = False
    escape_next = False
    while i < len(text):
        ch = text[i]
        if escape_next:
            result.append(ch)
            escape_next = False
            i += 1
            continue
        if ch == '\\':
            result.append(ch)
            escape_next = True
            i += 1
            continue
        if ch == '"':
            result.append(ch)
            in_string = not in_string
            i += 1
            continue
        if in_string and ch == '\n':
            result.append('\\n')
            i += 1
            continue
        result.append(ch)
        i += 1
    return ''.join(result)


def _safe_json(raw, default=None):
    """Safely parse AI output as JSON with progressive error correction.
    
    Handles: markdown fences, unescaped quotes, trailing commas,
    Chinese bracket annotations on numbers, bare CJK string values,
    age values like 80+, NaN/Infinity/undefined, and more.
    """
    if default is None:
        default = {}

    content = raw.strip()

    # ── 0. Strip markdown code fences ──
    fence_start = -1
    for f in ['```json', '```JSON', '```']:
        idx = content.find(f)
        if idx != -1 and (fence_start == -1 or idx < fence_start):
            fence_start = idx
    if fence_start != -1:
        nl = content.find('\n', fence_start)
        if nl != -1:
            content = content[nl + 1:].strip()
        else:
            content = content[fence_start + 3:].strip()
        fence_end = content.rfind('```')
        if fence_end != -1:
            content = content[:fence_end].strip()

    # ── 1. Extract outermost JSON {...} or [...] ──
    brace_start = content.find('{')
    bracket_start = content.find('[')
    if (bracket_start != -1 and bracket_start < brace_start) or brace_start == -1:
        # Array
        brace_start = bracket_start
        brace_end = content.rfind(']')
    else:
        brace_end = content.rfind('}')
    if brace_start == -1 or brace_end == -1 or brace_end <= brace_start:
        logging.getLogger('ai_server').error(
            f'_safe_json: no braces found in content ({len(content)} chars): {content[:200]}')
        return default

    content = content[brace_start:brace_end + 1]

    # ── 2. Fix common AI JSON errors ──
    # NOTE: We intentionally do NOT convert Chinese smart quotes (\u201c\u201d)
    # to ASCII quotes — they're valid literal characters inside JSON strings.

    # 2a. Trailing commas in objects and arrays
    content = re.sub(r',\s*([}\]])', r'\1', content)

    # 2b. Chinese bracket annotations after numbers (e.g., 89（数字幽灵）→89)
    content = re.sub(r'(\d+)\s*（[^）]*）\s*"?', r'\1', content)

    # 2c. Bare CJK string values
    # IMPORTANT: Variant B (comma/brace terminator) runs BEFORE Variant A
    # to prevent A from greedily capturing commas into the CJK text.
    # B: "age": 不详（...）,  → no quotes, comma/brace terminated
    content = re.sub(r'(":\s*)([\u4e00-\u9fff][^,}\n]*)(\s*[,}\]])', r'\1"\2"\3', content)
    # A: "age": 未知（...）"  → has closing ", just missing opening
    content = re.sub(r'(":\s*)([\u4e00-\u9fff\uff08][^",}\n]*)"', r'\1"\2"', content)
    # C: "age": 不详（...）\n → no quotes, value ends at line break
    content = re.sub(r'(":\s*)([\u4e00-\u9fff][^\n]*)\n', r'\1"\2"\n', content)

    # 2d. Age values like 80+ → "80+"
    content = re.sub(r'("age":\s*)(\d+\+)(\s*[,}\]])', r'\1"\2"\3', content)

    # 2e. Ellipsis as placeholder
    content = re.sub(r'"\.{2,}[^"]*"', '""', content)

    # 2f. NaN/Infinity/undefined → null
    content = re.sub(r':\s*(NaN|Infinity|-Infinity|undefined)(?=\s*[,}\]])', r': null', content)

    # ── 3. Progressive parsing strategies ──
    strategies = [
        (content, "direct"),
        (re.sub(r'(?<=[,\[{])\s*\n\s*(?=")', ' ', content), "collapse_newlines"),
        (_escape_string_newlines(content), "escape_newlines"),
        (re.sub(r'\s*\n\s*', ' ', content).strip(), "collapse_all_newlines"),
    ]

    for cleaned, strategy in strategies:
        try:
            return json.loads(cleaned)
        except json.JSONDecodeError as e:
            if strategy == "direct":
                ctx_start = max(0, e.pos - 60)
                ctx_end = min(len(content), e.pos + 60)
                logging.getLogger('ai_server').error(
                    f'_safe_json parse error at pos {e.pos}: {e.msg} | '
                    f'context: ...{content[ctx_start:ctx_end]}...')
            continue

    logging.getLogger('ai_server').error(
        f'_safe_json all strategies failed. Content ({len(content)} chars): {content[:300]}')
    return default
