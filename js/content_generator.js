// ============================
// CONTENT GENERATOR - AI生成服务
// ============================

import { SetupWizard } from './setup_wizard.js';
import { UIManager } from './ui_manager.js';

export const ContentGenerator = {
  serverReady: true,  // Served from same origin, always ready
  _rand(arr) { return arr[Math.floor(Math.random() * arr.length)]; },
  _randomMsg() { return this._rand([
    '编织命运...', '命运之轮转动...', '世界线延伸中...', '故事正在成形...',
    '墨迹未干...', '思绪涌动...', '笔尖轻点...', '命运的经纬浮现...',
    '创世之手轻抚虚空...', '世界在混沌中凝结...', '新篇待启...',
  ]); },

  generate(fieldId, label) {
    // For ability, show preference dialog instead
    if (fieldId === 'c-ability') {
      this.promptAbility();
      return;
    }
    const genre = document.getElementById('w-genre').value || '东方玄幻';
    const el = document.getElementById(fieldId);

    const payload = {
      field_id: fieldId,
      genre: genre,
      world_name: '',
      world_desc: document.getElementById('w-desc').value.trim(),
      era: document.getElementById('w-era').value.trim(),
      locations: document.getElementById('w-locations').value.trim(),
      factions: SetupWizard._getFieldValue('w-factions-bulk'),
      power_system: document.getElementById('w-power-system').value.trim(),
      name: document.getElementById('c-name')?.value?.trim() || '',
      sex: document.getElementById('c-sex')?.value || '男',
      age: document.getElementById('c-age')?.value || '',
      personality: document.getElementById('c-personality')?.value?.trim() || '',
      background: document.getElementById('c-background')?.value?.trim() || '',
    };

    // Show loading
    if (el) { el.value = this._randomMsg(); el.style.borderColor = 'var(--ai-color)'; el.style.opacity = '0.7'; el.classList.add('ai-loading'); }

    this._callAPI(payload, fieldId, label, el);
  },

  async _callAPI(payload, fieldId, label, el) {
    if (!this.serverReady) {
      this._fallbackGenerate(fieldId, label, el);
      return;
    }
    try {
      const resp = await fetch('/generate?_=' + Date.now(), {
        method: 'POST',
        headers: {'Content-Type': 'application/json', 'Cache-Control': 'no-cache'},
        body: JSON.stringify(payload),
        cache: 'no-store',
        signal: AbortSignal.timeout(90000),
      });
      const data = await resp.json();

      if (data.ok && data.content) {
        // Direct response
        this._fillField(fieldId, data.content, label, el);
      } else if (data.ok && data.queued) {
        // Queued - poll for result
        await this._pollForResult(data.request_id, fieldId, label, el);
      } else {
        throw new Error(data.error || 'unknown');
      }
    } catch(e) {
      console.warn('AI API failed, using fallback:', e.message);
      this._fallbackGenerate(fieldId, label, el);
    }
  },

  async _pollForResult(rid, fieldId, label, el) {
    for (let i = 0; i < 30; i++) {
      await new Promise(r => setTimeout(r, 2000));
      try {
        const resp = await fetch('/status/' + rid, {signal: AbortSignal.timeout(5000)});
        const data = await resp.json();
        if (data.ready) {
          this._fillField(fieldId, data.content, label, el);
          return;
        }
      } catch(e) { /* retry */ }
      if (el) el.value = `${this._randomMsg()} (${(i+1)*2}s)`;
    }
    throw new Error('poll timeout');
  },

  _fillField(fieldId, content, label, el) {
    if (fieldId === 'w-factions-bulk') {
      SetupWizard._applyFactionsBulk(content);
      el = document.querySelector('#faction-list .faction-item:first-child input');
    } else if (fieldId === 'c-name') {
      // Show name suggestions as clickable chips
      this._showNameSuggestions(content);
      el = document.getElementById('c-name');
    }
    if (el) {
      el.classList.remove('ai-loading');
      el.value = fieldId === 'c-name' ? '' : content;  // Don't overwrite name input, user picks from chips
      el.style.opacity = '1';
      el.style.borderColor = 'var(--ai-color)';
      setTimeout(() => { el.style.borderColor = ''; }, 2000);
    }
    UIManager.toast(label + ' 已生成！', 'success');
  },

  _fallbackGenerate(fieldId, label, el) {
    // Use template engine as last resort
    const genre = document.getElementById('w-genre').value || '东方玄幻';
    let result = '[生成失败，请重试或手动填写]';
    const g = genre;

    if (fieldId === 'w-desc') result = this._genWorldDesc(g, '');
    else if (fieldId === 'w-era') result = this._genEra(g);
    else if (fieldId === 'w-locations') result = this._genLocations(g);
    else if (fieldId === 'w-factions-bulk') result = this._genFactions(g);
    else if (fieldId === 'w-power-system') result = this._genPowerSystem(g);
    else if (fieldId === 'c-name') {
      result = this._genCharName(g, document.getElementById('c-sex').value);
      this._showNameSuggestions(result);
    }
    else if (fieldId === 'c-personality') result = this._genPersonality(g);
    else if (fieldId === 'c-one-line') result = this._genOneLine(g);
    else if (fieldId === 'c-appearance') result = this._genAppearance(g);
    else if (fieldId === 'c-background') result = this._genBackground(g);
    else if (fieldId === 'c-ability') result = this._genAbility(g);
    else if (fieldId === 'c-goal') result = this._genGoal(g);

    this._fillField(fieldId, result, label + '（离线）', el);
  },

  _genWorldDesc(genre, name) {
    const templates = {
      '东方玄幻': [
        `在无尽的苍穹之下，${name||'苍澜大陆'}横亘万古。这里灵气充沛，万物有灵。人族、妖族、魔族三足鼎立，修仙者以天地灵气淬炼己身，追求那传说中的飞升之境。古老的宗门如同天上的星辰，散落在大陆各处，维系着脆弱的平衡。然而，千年一次的灵气潮汐即将来临——那既是机缘，也是灾难。`,
        `${name||'玄黄世界'}，一块被遗忘在宇宙角落的古老大界。修行文明在此繁衍了百万年，诞生过无数仙帝神王。但上古一战打碎了天道，从此无人能证道飞升。如今的世界被七大圣地瓜分，凡人蝼蚁般生存在夹缝中。直到有一枚神秘的玉佩在废墟中出土……`,
      ],
      '仙侠修真': [
        `${name||'太虚界'}——三千世界之一。天道有缺，仙路已断万年。修真者从炼气起步，历经筑基、金丹、元婴、化神，方有望一窥天道。各大宗门明争暗斗，魔道邪修蠢蠢欲动。传闻中，上古时期曾有九位仙帝联手补天，却在最后一刻失败，留下了九道仙帝传承。`,
        `灵气如潮，仙门林立。${name||'青云大陆'}上，正道七宗、魔道六派、散修联盟三足鼎立。每百年一次的仙门大比，决定了年轻一辈的命运走向。而在这看似繁荣的表象之下，一个关于"仙界之门"的古老秘密正在被重新唤醒。`,
      ],
      '西方魔幻': [
        `${name||'艾尔德兰'}，众神遗弃之地。千年前的神魔战争摧毁了天空之桥，人界与神界从此隔绝。魔法成为了人类对抗魔兽、争夺生存空间的唯一武器。王国、帝国、自由城邦在废墟上重建文明，法师塔如利剑般刺向天空。而传说中的"世界之核"，正在某处缓缓苏醒。`,
        `在${name||'米德加尔特'}大陆，魔法与剑并存。精灵隐于森林、矮人固守山峦、龙族翱翔天际，而人类则在各大王国中繁衍生息。魔法学院培养着一代代法师，骑士团守护着王国的边境。古老预言说：当七星连珠之日，世界之门将再度开启。`,
      ],
      '科幻末世': [
        `${name||'新纪元2177年'}。核战争、瘟疫、AI叛乱——人类文明在百年内被毁于一旦。幸存者躲在残破的穹顶城内，靠着回收旧世界的科技苟延残喘。荒原上，变异生物横行，纳米风暴肆虐。但废墟之下埋藏的秘密，或许能改变一切。`,
        `公元${name||'2245'}年。地球已不再是人类的摇篮，而是一座巨大的废墟。气候崩溃、生态系统瓦解，仅存的数百万人聚居在"方舟城"中。城外是变异生物的领地，城内是各大家族的权力游戏。而一个从废墟中出土的古代装置，指向了人类真正的起源。`,
      ],
      '都市异能': [
        `${name||'现代都市'}的表象之下，隐藏着一个不为人知的世界。觉醒者——拥有超自然能力的人类——在暗中维持着世界的平衡。政府的"特别事务局"与民间的"觉醒者联盟"微妙的共存着。一场突如其来的灵气复苏，开始让越来越多的普通人觉醒异能。`,
        `在${name||'临渊市'}这座千万人口的超级都市里，有一群被称为"异人"的存在。他们可能是写字楼里的上班族，也可能是街边的小贩。表面平静的都市之下，各方势力暗流涌动。而当一名普通大学生意外获得上古传承的那一刻，整个异人世界都感受到了震动。`,
      ],
      '重生穿越': [
        `${name||'大乾王朝'}永安十七年。一个从现代穿越而来的灵魂，占据了一具濒死的少年身体。前世记忆与今生的家族恩怨交织在一起。科举、权谋、江湖、修真——这是一个群雄逐鹿的大时代。而来自后世的见识，将成为改变一切的最大变数。`,
        `睁开眼的那一刻，${name||'苏辰'}发现自己回到了十年前。前世那个被人踩在脚下的废物，如今拥有了重来一次的机会。所有曾经欺辱过他的人，所有还未发生的历史大事件，都在他的脑海中清晰无比。这一次，他不会再做一个旁观者。`,
      ],
      '游戏异界': [
        `${name||'无尽世界'}，全球首款全沉浸式VRMMO。当一亿玩家同时登录的那一天，服务器发生了未知的异常——所有人的意识被锁在了游戏世界之中。死亡意味着真正的死亡，升级变成了生存的唯一途径。而主角意外获得了一个隐藏职业，成为了这场生死游戏中最不可预测的变数。`,
        `穿越到${name||'永恒大陆'}的第十天，${name||'主角'}才意识到这不是一场梦。他变成了自己最熟悉的游戏角色——满级大号的一切化为乌有，只剩下一个新手村的小号。但游戏面板还在，系统提示还在，这意味着他可以重新升级。而且这次——他知道所有的隐藏任务和彩蛋。`,
      ],
      '悬疑灵异': [
        `${name||'幽都'}——传说中阴阳两界的夹缝之地。每隔六十年，幽冥之门便会开启七天。届时亡魂回返，恶鬼横行。守夜人一族世代守护着这扇门的封印。但在上一个甲子，封印出现了裂痕。如今新的六十年之期将至，更大的恐怖正在酝酿。`,
        `${name||'雾隐镇'}，一个在地图上找不到的小镇。这里的居民有一个共同的秘密：他们都能看到常人看不到的东西。镇上有一家名为"渡灵阁"的古董店，店主专门处理各种"不干净"的委托。当一桩连环失踪案将线索全部指向这个小镇时，真正的恐怖才刚刚开始。`,
      ],
      '历史架空': [
        `${name||'大炎'}立国三百年，内忧外患，风雨飘摇。北有游牧铁骑虎视眈眈，南有海寇频频侵扰。朝廷党争不断，地方豪强割据。一个穿越者带着后世的记忆来到这个时代，从一介书生开始，科考入仕，步步为营。他要在这乱世之中，闯出一条前所未有的路。`,
        `${name||'永和'}六年，盛世之下暗流涌动。商业繁荣催生了早期的资本主义萌芽，但腐朽的官僚体系和僵化的科举制度束缚着社会的活力。一个来自现代的灵魂，将在这个最好的时代、也是最坏的时代里，掀起一场静默的革命。`,
      ],
      '武侠江湖': [
        `${name||'天元大陆'}，武林至尊，号令天下。五岳剑派、少林武当、魔教日月神教——各大门派把控着江湖的话语权。一场十年一度的武林大会即将召开，胜负不仅关乎名声，更关乎各大势力的兴衰。而在江湖最底层，一个无门无派的少年正在悄悄练成失传已久的绝世武功。`,
        `江湖是什么？在${name||'无名'}看来，江湖不是侠客行侠仗义，而是人性的修罗场。东厂、锦衣卫、六大门派、十二连环坞——朝廷与江湖的势力盘根错节。当他无意间卷入一场波及整个武林的阴谋时，他必须在这个尔虞我诈的世界里杀出一条血路。`,
      ],
      '大千世界': [
        `${name||'无尽星域'}——三千大千世界的交汇之地。修真者、魔法师、机械战士、灵能觉醒者……来自不同文明的力量在此碰撞。星辰商会控制着跨界贸易，时空管理局维持着脆弱的秩序。而一个来自低等世界的少年，意外获得了穿越万界的能力。`,
        `在${name||'万界交汇点'}，宇宙的真实面貌展露无遗。这里没有统一的力量体系，没有唯一的真理。科技文明与修仙文明在这里共存，亡灵法师与量子工程师同桌论道。主角——一个不知自己来自哪个世界的失忆者，将在这片混乱而精彩的土地上寻找自己的来处。`,
      ],
      '同人番外': [
        `${name||''}——来自那部你熟知的作品世界。剧中未讲完的故事在此延续，那些意难平的角落等待你的脚步。`],
    };

    const list = templates[genre] || templates['大千世界'];
    const base = this._rand(list);

    // Add minor randomness to make each generation feel unique
    const addons = [
      '\n\n在这个世界的暗处，还有更多未被世人所知的秘密。',
      '\n\n传说中，每隔千年就会出现一位"天命之人"，改变世界的格局。',
      `\n\n${name||'这个世界'}的未来，正在被一股无形的力量推动着。`,
      '\n\n没有人知道，一场足以颠覆整个世界格局的巨变正在酝酿。',
      '',
    ];
    return base + this._rand(addons);
  },

  _genEra(genre, worldDesc, worldName) {
    const eras = {
      '东方玄幻': ['灵气复苏后的繁荣纪元', '上古仙魔大战后的废墟时代', '万族争霸的黄金时代', '帝落时代——仙帝陨落后的千年'],
      '仙侠修真': ['末法时代——灵气日益稀薄', '宗门鼎盛的上古纪元', '飞升之路断绝后的混乱千年', '第三次仙道大兴的开端'],
      '西方魔幻': ['神魔战争后的第二纪元', '魔法复兴的黄金时代', '龙族凋零后的诸王时代', '世界之门即将开启的黎明前夕'],
      '科幻末世': ['核战后第三十七年', '大崩坏的废墟时代', 'AI觉醒后的新纪元', '方舟城纪元·第52年'],
      '都市异能': ['灵气初现的过渡时期', '觉醒者公开化的新时代', '暗中博弈的二十年', '现代都市·异能者隐世时代'],
      '重生穿越': ['王朝中期的转折点', '大变革时代的前夜', '盛世将衰的关键时刻', '历史的十字路口'],
      '游戏异界': ['服务器开启·第1天', '公测异常后的混乱期', '玩家被困一周年纪念日', '系统崩溃后的新世界·第100天'],
      '悬疑灵异': ['甲子轮回·幽冥之门开启前夕', '幽都动荡的非常时期', '百鬼夜行的暗夜时代', '守夜人传承的末期'],
      '历史架空': ['王朝中兴的关键时期', '大变革前夜的太平盛世', '乱世将至的暗流涌动期', '新旧交替的历史转折点'],
      '武侠江湖': ['武林盟主换届之年', '百年一遇的武林大会前夕', '魔教崛起·正道危机', '绝世武功重现江湖的动荡时期'],
      '大千世界': ['万界交汇的繁荣时代', '时空裂缝频发的混乱时期', '多元宇宙碰撞的新纪元', '跨界文明融合的黄金时代'],
      '同人番外': ['原作宇宙的一角', '剧情线之外的平行时空'],
    };
    return this._rand(eras[genre] || eras['大千世界']);
  },

  _genLocations(genre, worldDesc, worldName, era) {
    const sets = {
      '东方玄幻': [`${worldName||'苍澜'}城——大陆最繁华的交易中心\n青云峰——七大圣地之一，剑修圣地\n黑水沼泽——妖族领地，危机四伏\n星陨谷——上古战场遗迹，隐藏着仙人传承`],
      '仙侠修真': [`太虚山——正道七宗之首·太虚宗所在\n幽都——魔道六派盘踞的黑暗地带\n散修城——无门无派的修行者聚集地\n天剑谷——传说中上古剑仙的埋剑之所`],
      '西方魔幻': [`王都——人类王国的政治中心\n魔法学院·星塔——培养法师的最高学府\n暗影森林——精灵族的最后栖息地\n龙脊山脉——远古巨龙沉眠之地`],
      '科幻末世': [`方舟城·中心区——人类最后的文明堡垒\n废铁荒原——拾荒者的天堂、变异生物的猎场\n旧世界遗迹——埋藏着战前科技的废墟\n穹顶之下——人工生态圈的实验区`],
      '都市异能': [`临渊市——觉醒事件最高发的超级都市\n特别事务局总部——政府管控异能的秘密机构\n黑市——异能者之间交易情报和资源的灰色地带\n深巷酒馆——觉醒者联盟的秘密聚会点`],
      '重生穿越': [`京城——权力的中心，暗流涌动\n江南水乡——商贾云集、才子辈出之地\n边关军营——铁血与功勋的熔炉\n天机阁——掌握天下情报的神秘组织`],
      '游戏异界': [`新手村——一切开始的地方\n主城——玩家交易和组队的中心\n暗影迷宫——第一个高难度副本\n世界之巅——传说中终极BOSS的巢穴`],
      '悬疑灵异': [`渡灵阁——处理灵异事件的神秘店铺\n幽冥之井——阴阳两界最薄弱的交界点\n守夜人祖祠——封印幽冥之门的核心所在\n雾隐镇——异常事件频发的诡异小镇`],
      '历史架空': [`京城——权力与阴谋的舞台\n江南商会——新经济力量的代表\n北境长城——抵御外敌的最后屏障\n东林书院——新思潮的发源地`],
      '武侠江湖': [`少林寺——武林泰山北斗\n黑木崖——日月神教总坛\n聚贤庄——江湖豪杰聚会之地\n铸剑谷——天下第一剑铸造之所`],
      '大千世界': [`万界城——多文明交汇的中心枢纽\n星辰商会总部——掌控跨界贸易的巨头\n时间裂缝——通往其他世界的入口\n虚空图书馆——收藏了所有文明知识的超维空间`],
      '同人番外': [`原作舞台——那部作品中你最熟悉的场景\n番外之地——原作不曾展开的角落`],
    };
    return this._rand(sets[genre] || sets['大千世界']);
  },

  _genFactions(genre, worldDesc, worldName) {
    const sets = {
      '东方玄幻': [`正道联盟（秩序·善良）：由五大圣地组成的修行者联盟，维护大陆和平\n魔族（混乱·邪恶）：来自深渊的古老种族，觊觎地表世界已久\n散修会（绝对中立）：无门无派的自由修行者，崇尚个人自由\n妖族（混乱·中立）：非人种族的联合，既非正亦非邪`],
      '仙侠修真': [`正道七宗（秩序·善良）：修真界正统，以维护天道为己任\n魔道六派（混乱·邪恶）：不走正道的修行者，手段狠辣\n天机阁（绝对中立）：掌握天下情报的神秘势力，不参与纷争\n散修联盟（混乱·中立）：无门无派的修行者互助组织`],
      '西方魔幻': [`光明教廷（秩序·善良）：信仰光明之神的庞大宗教势力\n暗影议会（混乱·邪恶）：追求力量不惜代价的黑暗法师团体\n冒险者公会（绝对中立）：管理冒险委托和情报的中立机构\n龙血氏族（混乱·中立）：拥有龙族血脉的半龙人部落`],
      '科幻末世': [`方舟议会（秩序·中立）：管理方舟城的统治机构\n拾荒者联盟（混乱·善良）：在废土生存的自由拾荒者\n变异兄弟会（混乱·邪恶）：崇尚进化的极端组织\n旧日科技教团（绝对中立）：致力于回收和研究旧世界科技`],
      '都市异能': [`特别事务局（秩序·中立）：政府秘密部门，管控觉醒者\n觉醒者联盟（混乱·善良）：民间觉醒者的自发性组织\n暗影集团（混乱·邪恶）：利用异能牟取暴利的犯罪组织\n观星会（绝对中立）：研究觉醒现象的学术组织`],
      '重生穿越': [`皇权派（秩序·中立）：维护当前统治的保守势力\n改革派（混乱·善良）：推动社会变革的新兴力量\n江湖势力（混乱·中立）：游离于朝堂之外的江湖力量\n外部威胁（混乱·邪恶）：觊觎中原的外部势力`],
      '游戏异界': [`秩序公会（秩序·善良）：维护游戏世界秩序的玩家联盟\n混沌旅团（混乱·邪恶）：以破坏和掠夺为乐的公会\n情报组织（绝对中立）：贩卖攻略和情报的中立势力\n原住民联盟（混乱·中立）：NPC觉醒后形成的独立势力`],
      '悬疑灵异': [`守夜人（秩序·善良）：守护人间不受鬼怪侵扰的古老组织\n幽冥教（混乱·邪恶）：崇拜死亡、试图开启幽冥之门的邪教\n通灵协会（绝对中立）：研究灵魂和冥界现象的学术机构\n妖物猎人（混乱·中立）：以猎杀恶鬼换取报酬的赏金猎人`],
      '历史架空': [`保皇党（秩序·中立）：忠于皇室的传统势力\n革新派（混乱·善良）：倡导改良的新兴士绅阶层\n外族（混乱·邪恶）：觊觎中原富庶的北方势力\n商帮（绝对中立）：掌握经济命脉的商会联盟`],
      '武侠江湖': [`五岳剑派（秩序·善良）：名门正派的代表\n日月神教（混乱·邪恶）：江湖第一魔教\n丐帮（混乱·善良）：人数最多的江湖帮派\n铸剑山庄（绝对中立）：兵器铸造世家，不问江湖纷争`],
      '大千世界': [`星辰商会（绝对中立）：掌控跨界贸易的超级财团\n时空管理局（秩序·中立）：维护多元宇宙秩序的官方机构\n毁灭之潮（混乱·邪恶）：吞噬世界的跨维度灾难\n流浪者同盟（混乱·善良）：失去家园的文明幸存者联盟`],
      '同人番外': [`主角方（立场不定）：你所选角色的阵营\n反对方（立场不定）：原作中与主角立场相左的势力\n旁观者（绝对中立）：原作中保持中立的力量`],
    };
    return this._rand(sets[genre] || sets['大千世界']);
  },

  _genPowerSystem(genre, worldDesc) {
    const systems = {
      '东方玄幻': [`凡人境 → 蜕凡境 → 超凡境 → 入圣境 → 圣王境 → 帝境\n每境分初/中/高/巅峰四阶\n修炼核心：灵力积累 + 法则感悟\n特殊：帝境之上有传说中的"飞升境"`],
      '仙侠修真': [`炼气 → 筑基 → 金丹 → 元婴 → 化神 → 合体 → 大乘 → 渡劫\n每级分前期/中期/后期/圆满\n修炼根基：灵根资质决定上限\n每突破一级寿元大幅增长`],
      '西方魔幻': [`魔法学徒 → 初级法师 → 中级法师 → 高级法师 → 大法师 → 贤者 → 法神\n魔力等级从1环到9环，9环之上为禁咒\n修炼核心：精神力强度 + 魔力容量\n战士体系：见习→正式→精英→大师→传奇→史诗→神话`],
      '科幻末世': [`普通人 → 强化者 → 超能者 → 进化者 → 主宰者 → 新人类\n基因觉醒等级：F→E→D→C→B→A→S→SS→SSS\n核心技术：基因改造 + 纳米强化 + AI融合`],
      '都市异能': [`觉醒者 → 操控者 → 掌控者 → 领域者 → 法则者 → 至尊\n异能等级：F→E→D→C→B→A→S→SS→SSS\n觉醒方式：先天觉醒 / 后天激发 / 传承觉醒`],
      '重生穿越': [`凡人 → 修炼者 → 高手 → 宗师 → 大宗师 → 天人 → 圣人\n每个境界分九品\n核心：内力/灵力 + 境界感悟\n特殊：主角因有前世记忆，进度远超同辈`],
      '游戏异界': [`等级制：Lv.1 ~ Lv.100\n每10级一转职，解锁新技能树\n属性：力量/敏捷/智力/精神/体力\n装备品质：白→绿→蓝→紫→橙→红→金色传说`],
      '悬疑灵异': [`普通人 → 灵觉者 → 通灵者 → 驱魔师 → 镇魂师 → 阴阳师 → 判官\n灵力阶层：微→弱→中→强→极→圣\n核心：灵魂强度 + 法器 + 咒术修为`],
      '历史架空': [`普通人 → 武者 → 武师 → 大师 → 宗师 → 大宗师 → 天人\n内力分级：九品至一品，一品之上为天境\n文武双修路线：可走科举文路或江湖武路`],
      '武侠江湖': [`不入流 → 三流 → 二流 → 一流 → 顶尖 → 宗师 → 大宗师 → 天人合一\n内功心法：黄级→玄级→地级→天级→神级\n核心：内功深厚程度 + 招式境界`],
      '大千世界': [`凡人 → 超凡者 → 掌控者 → 领域者 → 世界主 → 宇宙级\n力量体系多元化：修真/魔法/科技/灵能混合\n核心：对法则和规则的理解深度\n跨文明评级标准统一化`],
      '同人番外': [`遵循原作力量体系设定\n具体由AI自动提取填充`],
    };
    return this._rand(systems[genre] || systems['大千世界']);
  },

  _genCharName(genre, sex) {
    const maleNames = ['林夜','苏寒','秦烈','叶无道','赵云轩','萧炎','楚风','沈剑心','铁无双','柳惊鸿','辰南','叶凡','霍云','段凌天','方尘','韩立','石昊','王林','罗峰','周元'];
    const femaleNames = ['苏晴雪','柳烟雨','叶倾城','秦若兰','沈落雁','楚清歌','白浅浅','林幽幽','慕容九','南宫婉儿','韩月','云曦','姬如雪','花千骨','凤清儿','宁荣荣','小舞','紫妍','绫清竹','纳兰嫣然'];
    const pool = sex === '女' ? femaleNames : maleNames;
    // Return 12 random unique names
    const shuffled = [...pool].sort(() => Math.random() - 0.5);
    return shuffled.slice(0, 12).join('\n');
  },

  _genPersonality(genre) {
    const pool = [
      '外表冷静内敛，内心炽热执着。对敌人毫不留情，对朋友两肋插刀。行事谨慎、谋定后动，但在关键时刻从不缺乏放手一搏的勇气。',
      '随性洒脱，看似什么都不在乎，实则心中有一把尺。讨厌束缚和规则，向往自由自在的生活。遇到不公之事会挺身而出，哪怕代价惨重。',
      '表面温和谦逊，骨子里骄傲要强。对力量的渴望近乎偏执，但从不走捷径。擅长隐忍，该出手时雷霆万钧。',
      '性格坚韧如磐石，沉默寡言但心思细腻。不善于表达感情，却会用行动守护珍视的一切。在逆境中反而越战越勇。',
      '聪慧机敏、善于算计，但底色善良。看似风流不羁的外表下，藏着一颗不愿辜负任何人的心。',
    ];
    return this._rand(pool);
  },

  _genOneLine(genre) {
    const pool = [
      '一个被命运选中的普通人，在乱世中挣扎求存，最终走向了谁也无法预料的道路。',
      '从最底层崛起的传奇——他的每一步，都在颠覆这个世界的规则。',
      '当所有人以为他只是棋子时，他早已在布自己的局。',
      '拥有前世记忆的重生者，这一世，他要弥补所有的遗憾。',
      '平凡出身的少年，凭借一股不服输的劲头，在这乱世中闯出了自己的名号。',
      '他以为自己只是旁观者，却发现早已身不由己地卷入了风暴中心。',
    ];
    return this._rand(pool);
  },

  _genAppearance(genre) {
    const pool = [
      '黑色短发略显凌乱，一双深邃的眼睛仿佛能看透人心。修长挺拔的身材透着一股韧劲，虽不魁梧却蕴藏着惊人的爆发力。常穿一件简约的深色外衣，手腕处隐约可见一道古老的印记。',
      '剑眉星目，五官棱角分明，带有一股锋锐之气。身形修长，每一个动作都干净利落。最引人注目的是那双眼睛——平常温和平静，一旦认真起来就如出鞘的利剑。',
      '清秀的面容带着一丝不易察觉的疲惫，仿佛承载了太多不该属于这个年纪的重量。身姿瘦削却站得笔直，给人一种永不屈服的坚毅感。',
    ];
    return this._rand(pool);
  },

  _genBackground(genre, worldDesc, worldName) {
    const pool = [
      `出身普通家庭，本该度过平凡的一生。但一次意外彻底改变了他的命运——他在废墟中发现了那件改变一切的物品。从那一刻起，他的生命轨迹被彻底改写。没有显赫的家世，没有强大的靠山，有的只是一颗永不服输的心和那个不愿说出口的执念。`,
      `曾经的天才少年，因一场变故而跌落神坛，受尽冷眼与嘲笑。三年的沉寂几乎让所有人遗忘了他——但只有他自己知道，在那段最黑暗的日子里，他获得了远超从前的东西。如今，是时候让所有人重新记住他的名字了。`,
      `从小在混乱的环境中长大，幼年的经历锻造了他远超同龄人的心智。他早已习惯了独自面对一切。直到命运之轮将他推到了风口浪尖——他这才发现，自己从来都不是一个普通人。`,
    ];
    return this._rand(pool);
  },

  _genAbility(genre, power, worldDesc) {
    const base = [
      `- 隐藏天赋：远超常人的潜力，尚未完全觉醒。在生死关头会爆发出惊人的力量。\n- 特殊物品：一枚神秘的传承之物，蕴含着古老意志的碎片，可传授失传已久的技艺。\n- 生存本能：长期在恶劣环境中磨练出的战斗直觉和危机意识，对危险的感知极为敏锐。\n- 学习能力：极强的领悟力，能快速掌握新的技能和知识。`,
      `- 先天优势：体质特殊，对灵气的亲和度远超常人。修炼速度是普通人的数倍。\n- 战斗本能：在无数次生死搏杀中锤炼出的战斗技巧，不依赖花哨的招式，每一击都直指要害。\n- 意志力：经历过常人难以想象的磨难，精神力远超同辈，几乎不可能被精神类攻击击溃。`,
      `- 传承之力：获得了某种上古传承，拥有独特的修炼路径和特殊能力。\n- 多面手：各种武器和战斗风格都能快速上手，不局限于单一的战斗方式。\n- 洞察力：能够看穿对手的弱点和破绽，在战斗中占据先机。`,
    ];
    const enhanced = power ? `\n\n【能力体系参考】\n${power.split('\n').slice(0, 3).join('\n')}\n\n主角当前位于此体系的基础阶段，但成长潜力已远超当前等级。` : '';
    return this._rand(base) + enhanced;
  },

  _genGoal(genre, worldDesc) {
    const pool = [
      '寻找失散亲人的下落，在这乱世中守护自己所珍视的一切。',
      '变强——变得足够强，强到再也不用向任何人低头。',
      '揭开身世之谜，找到自己真正的来处。',
      '在这个残酷的世界里活下去，然后活得比所有人都好。',
      '守护身边每一个重要的人，不再让任何人因自己而受伤。',
      '改变这个世界的规则——让它变得对普通人公平一些。',
    ];
    return this._rand(pool);
  },

  _showNameSuggestions(content) {
    const names = content.split('\n')
      .map(n => n.replace(/^[\d\.\-、\s]+/, '').trim())
      .filter(n => n.length >= 2 && n.length <= 6 && !/^[a-zA-Z]+$/.test(n));
    if (names.length < 3) return;
    const container = document.getElementById('name-suggestions');
    if (!container) return;
    container.innerHTML = names.map(n =>
      `<span class="name-chip" onclick="ContentGenerator.pickName('${n.replace(/'/g, "\\'")}')" title="点击选择">${n}</span>`
    ).join('');
    container.style.display = 'flex';
  },

  pickName(name) {
    const input = document.getElementById('c-name');
    const container = document.getElementById('name-suggestions');
    if (input) input.value = name;
    if (container) {
      container.querySelectorAll('.name-chip').forEach(c => {
        c.classList.toggle('selected', c.textContent.trim() === name);
      });
    }
  },

  promptAbility() {
    UIManager.showModal('ability-pref-overlay');
  },

  generateAbility(type) {
    UIManager.hideModal('ability-pref-overlay');
    const label = '能力详细设定';
    const el = document.getElementById('c-ability');
    if (el) {
      el.value = this._randomMsg();
      el.style.borderColor = 'var(--ai-color)';
      el.style.opacity = '0.7';
      el.classList.add('ai-loading');
    }
    // Use modified payload with ability_type
    const genre = document.getElementById('w-genre').value || '东方玄幻';
    const payload = {
      field_id: 'c-ability',
      genre, ability_type: type,
      world_name: '',
      world_desc: document.getElementById('w-desc').value.trim(),
      era: document.getElementById('w-era').value.trim(),
      locations: document.getElementById('w-locations').value.trim(),
      factions: SetupWizard._getFieldValue('w-factions-bulk'),
      power_system: document.getElementById('w-power-system').value.trim(),
      name: document.getElementById('c-name')?.value?.trim() || '',
      sex: document.getElementById('c-sex')?.value || '男',
      age: document.getElementById('c-age')?.value || '',
      personality: document.getElementById('c-personality')?.value?.trim() || '',
      background: document.getElementById('c-background')?.value?.trim() || '',
    };
    this._callAPI(payload, 'c-ability', label, el);
  }
};

// ============================