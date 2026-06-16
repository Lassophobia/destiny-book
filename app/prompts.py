"""Story mode templates — structured prompt additions for each game style."""
import re

STORY_MODES = {
    "survival": {
        "name": "硬核生存",
        "desc": "资源稀缺，步步危机",
        "temperature": 0.4,
        "extra_prompt": "##Tone（当前回合的叙事基调）\n你正处于一个资源极度稀缺的世界。食物、水源、弹药都是稀缺品。环境本身是最大的对手。每个选项都应该有代价——没有免费的安全，没有充裕的补给。\n\n##Options（选项设计方向）\n- 至少一个选项涉及资源消耗或风险\n- 避免提供\"轻松恢复\"类选项\n- 让玩家感受到物资匮乏的压力",
    },
    "casual": {
        "name": "轻松日常",
        "desc": "轻松幽默，生活气息",
        "temperature": 0.9,
        "extra_prompt": "##Tone（当前回合的叙事基调）\n你正身处于安宁祥和的日常场景中。减少战斗和生死危机，增加人物间温情互动、日常琐事、轻松对话。大事小事都带着一丝幽默感。\n\n##Options（选项设计方向）\n- 选项偏向社交互动、日常决策\n- 可以有小趣味和小意外，但不要灾难性事件\n- 保持轻松愉快的氛围",
    },
    "mystery": {
        "name": "悬疑推理",
        "desc": "线索推理，层层剥开",
        "temperature": 0.6,
        "extra_prompt": "##Tone（当前回合的叙事基调）\n你正身处一个充满谜团的环境中。信息是关键——线索应该逐层揭示，不要一次性交代所有真相。每个场景至少暗示一个疑点或矛盾。人物动机不一定透明，表面现象下面总有隐藏的真意。\n\n##Options（选项设计方向）\n- 至少一个选项涉及观察/调查/推理\n- 提供多个解读方向，有些是误导\n- 让玩家通过选择来逐步揭开真相",
    },
    "epic": {
        "name": "史诗冒险",
        "desc": "宏大叙事，波澜壮阔",
        "temperature": 0.7,
        "extra_prompt": "##Tone（当前回合的叙事基调）\n你正身处史诗级的宏大叙事之中。格局放大——王国的命运、大陆的格局、种族的存亡都在这个回合中。增加戏剧性场景和重大抉择。对话和场景都要有史诗感的厚重。\n\n##Options（选项设计方向）\n- 选项涉及重大后果（影响势力格局/人类命运）\n- 至少一个选项需要牺牲或付出巨大代价\n- 让玩家感到\"这个选择会改变历史走向\"",
    },
    "horror": {
        "name": "恐怖压抑",
        "desc": "心理恐惧，细思极恐",
        "temperature": 0.8,
        "extra_prompt": "##Tone（当前回合的叙事基调）\n你正身处一个逐渐失控的恐怖环境中。气氛优先——环境描写要营造不安感，日常细节中埋藏反常。怪物/恶灵不要直接露面，通过痕迹、声音、第三人的描述来暗示。心理恐惧远胜于血淋淋的画面。\n\n##Options（选项设计方向）\n- 选项本身制造两难（逃跑还是面对？相信直觉还是理性？）\n- 让安全感和控制感逐渐流失\n- 每个选择都有未知的代价",
    },
    "default": {
        "name": "标准模式",
        "desc": "平衡剧情与探索",
        "temperature": 0.5,
        "extra_prompt": "",
    },
}


def get_mode(mode_id):
    """Get mode config by id, returning default if not found."""
    return STORY_MODES.get(mode_id, STORY_MODES["default"])


def list_modes():
    """Return mode list for frontend display (without extra_prompt)."""
    return [
        {"id": k, "name": v["name"], "desc": v["desc"]}
        for k, v in STORY_MODES.items()
    ]
