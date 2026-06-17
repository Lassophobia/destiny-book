// ============================
// STATE MANAGER - 统一状态管理 + 短期记忆 + 道具追踪
// ============================

import { stateEvents } from './state.js';

/**
 * 短期记忆队列 - 存储最近10回合的关键事件
 */
class ShortTermMemory {
  constructor(maxSize = 10) {
    this.maxSize = maxSize;
    this.queue = [];
  }

  add(event) {
    const memory = {
      turn: event.turn || 0,
      timestamp: Date.now(),
      location: event.location || '',
      characters: event.characters || [],
      items: event.items || [],
      event: event.event || '',
      choice: event.choice || null,
      outcome: event.outcome || null,
    };

    // 复制所有额外字段（如 playerDead, description 等）
    for (const [key, val] of Object.entries(event)) {
      if (!(key in memory)) {
        memory[key] = val;
      }
    }

    this.queue.push(memory);

    // FIFO: 超出容量自动移除最旧的
    if (this.queue.length > this.maxSize) {
      this.queue.shift();
    }

    stateEvents.emit('memory:added', memory);
    return memory;
  }

  getRecent(n = 5) {
    return this.queue.slice(-n);
  }

  getLast() {
    return this.queue[this.queue.length - 1] || null;
  }

  getAll() {
    return [...this.queue];
  }

  clear() {
    this.queue = [];
    stateEvents.emit('memory:cleared');
  }

  // 检索包含特定关键词的记忆
  search(keyword) {
    return this.queue.filter(m =>
      m.event.includes(keyword) ||
      m.characters.some(c => c.includes(keyword)) ||
      m.items.some(i => i.includes(keyword))
    );
  }
}

/**
 * 道具追踪器 - 管理道具获得/丢失/使用
 */
class ItemTracker {
  constructor() {
    this.items = {};  // itemId -> itemState
  }

  // 添加道具 (按name去重：已存在则qty++)
  addItem(item) {
    const itemName = (item.name || '未知道具').trim();
    // Check if item with same name already exists
    for (const [existingId, existingItem] of Object.entries(this.items)) {
      if (existingItem.name === itemName) {
        // Deduplicate: increment quantity instead of creating new entry
        existingItem.quantity = (existingItem.quantity || 1) + (item.quantity || 1);
        if (item.description && !existingItem.description) {
          existingItem.description = item.description;
        }
        stateEvents.emit('item:updated', existingItem);
        return existingItem;
      }
    }
    const id = item.id || `item_${Date.now()}`;
    this.items[id] = {
      id: id,
      name: item.name || '未知道具',
      description: item.description || '',
      type: item.type || 'misc',  // weapon, consumable, quest, misc
      rarity: item.rarity || 'common',  // common, rare, legendary
      quantity: item.quantity || 1,
      durability: item.durability !== undefined ? item.durability : 100,  // 耐久度，允许为0
      effects: item.effects || [],
      obtained: Date.now(),
      lastUsed: null,
      metadata: item.metadata || {},
    };

    stateEvents.emit('item:added', this.items[id]);
    return this.items[id];
  }

  // 使用道具
  useItem(itemId, context = {}) {
    const item = this.items[itemId];
    if (!item) {
      return { success: false, message: '道具不存在' };
    }

    if (item.quantity <= 0) {
      return { success: false, message: '道具数量不足' };
    }

    if (item.durability <= 0) {
      return { success: false, message: '道具已损坏' };
    }

    // 应用效果
    const effects = item.effects.map(effect => {
      return {
        type: effect.type,
        value: effect.value,
        target: effect.target || 'player',
      };
    });

    // 消耗数量或耐久度
    if (item.type === 'consumable') {
      item.quantity -= 1;
      if (item.quantity <= 0) {
        this.removeItem(itemId);
        stateEvents.emit('item:consumed', item);
      }
    } else {
      item.durability -= (item.consumption || 1);
      item.lastUsed = Date.now();

      if (item.durability <= 0) {
        stateEvents.emit('item:broken', item);
      }
    }

    stateEvents.emit('item:used', { item, context, effects });
    return { success: true, effects: effects };
  }

  // 移除道具
  removeItem(itemId) {
    const item = this.items[itemId];
    if (!item) return false;

    delete this.items[itemId];
    stateEvents.emit('item:removed', item);
    return true;
  }

  // 更新道具状态
  updateItem(itemId, updates) {
    const item = this.items[itemId];
    if (!item) return null;

    Object.assign(item, updates);
    stateEvents.emit('item:updated', item);
    return item;
  }

  // 获取所有道具
  getAllItems() {
    return Object.values(this.items);
  }

  // 按类型筛选道具
  getItemsByType(type) {
    return this.getAllItems().filter(item => item.type === type);
  }

  // 检查道具矛盾
  checkContradiction(event) {
    const contradictions = [];

    // 检查是否丢失未获得的道具
    if (event.type === 'lose_item') {
      if (!this.items[event.itemId]) {
        contradictions.push({
          type: 'item_not_owned',
          severity: 'error',
          message: `角色没有 [${event.itemName || event.itemId}], 无法丢失`,
          suggestion: '添加获得该道具的事件或移除丢失事件',
        });
      }
    }

    // 检查是否使用了不存在的道具或已损坏的道具
    if (event.type === 'use_item') {
      const item = this.items[event.itemId];

      // 检查道具是否存在
      if (!item) {
        contradictions.push({
          type: 'item_not_found',
          severity: 'error',
          message: `角色没有 [${event.itemName || event.itemId}], 无法使用`,
          suggestion: '添加获得该道具的事件或移除使用事件',
        });
      }
      // 检查道具是否已损坏
      else if (item.durability <= 0) {
        contradictions.push({
          type: 'item_broken',
          severity: 'warning',
          message: `[${item.name}] 已损坏, 无法使用`,
          suggestion: '修复道具或选择其他方案',
        });
      }
    }

    return contradictions;
  }
}

/**
 * 矛盾检测系统 - 阶段3增强版
 * 检测道具/角色/关系/时间线等多维度状态一致性
 */
class ConsistencyChecker {
  constructor() {
    this.checkHistory = [];       // 历史检查记录
    this.suppressedTypes = new Map();  // 静默的矛盾类型（不再重复提示）
    this.maxSuppressCount = 3;    // 同类型矛盾最多静默N次后重新提示
  }

  // ============================
  // 综合入口：检测所有维度矛盾
  // ============================

  /**
   * 对一个新事件进行全面矛盾检测
   * @param {Object} event - 待检测事件 { type, ... }
   * @param {Object} context - 运行时上下文 { itemTracker, characterGraph, shortTermMemory, gameState }
   */
  checkAll(event, context = {}) {
    const {
      itemTracker,
      characterGraph,
      shortTermMemory,
      gameState,
    } = context;

    const contradictions = [];

    // 1. 道具类矛盾
    if (itemTracker) {
      contradictions.push(...this._checkItems(event, itemTracker));
    }

    // 2. 角色状态类矛盾
    if (gameState && characterGraph) {
      contradictions.push(...this._checkCharacterState(event, characterGraph, gameState));
    }

    // 3. 关系类矛盾
    if (characterGraph) {
      contradictions.push(...this._checkRelationships(event, characterGraph));
    }

    // 4. 时间线/位置矛盾
    if (shortTermMemory && gameState) {
      contradictions.push(...this._checkTimeline(event, shortTermMemory, gameState));
    }

    // 过滤已静默的矛盾
    const activeContradictions = contradictions.filter(c => !this._isSuppressed(c));

    // 记录本次检查
    this.checkHistory.push({
      timestamp: Date.now(),
      eventType: event.type,
      totalFound: contradictions.length,
      activeCount: activeContradictions.length,
      types: contradictions.map(c => c.type),
    });

    return activeContradictions;
  }

  // ============================
  // 1. 道具矛盾检测（增强版）
  // ============================

  _checkItems(event, itemTracker) {
    const contradictions = [];

    // --- 获得道具 ---
    if (event.type === 'gain_item' || event.type === 'add_item') {
      const existing = itemTracker.items[event.itemId];
      // 唯一性道具重复获得
      if (existing && (existing.rarity === 'legendary' || existing.type === 'quest')) {
        contradictions.push({
          category: 'item',
          type: 'duplicate_unique_item',
          severity: 'warning',
          message: `[${existing.name}] 是唯一性道具，不应再次获得`,
          suggestion: '将事件改为"强化已有道具"或"发现同类替代品"',
          autoFix: 'replace_with_upgrade',
        });
      }
    }

    // --- 使用道具 ---
    if (event.type === 'use_item') {
      const item = itemTracker.items[event.itemId];

      if (!item) {
        contradictions.push({
          category: 'item',
          type: 'item_not_found',
          severity: 'error',
          message: `角色没有 [${event.itemName || event.itemId}], 无法使用`,
          suggestion: `添加获得 [${event.itemName || event.itemId}] 的事件，或移除使用该道具的步骤`,
        });
      } else if (item.durability <= 0 && item.type !== 'consumable') {
        contradictions.push({
          category: 'item',
          type: 'item_broken',
          severity: 'error',
          message: `[${item.name}] 已损坏（耐久度 ${item.durability}），无法使用`,
          suggestion: `修复 ${item.name} 或选择其他方案。耐久度为0的非消耗品无法继续使用`,
        });
      } else if (item.quantity <= 0 && item.type === 'consumable') {
        contradictions.push({
          category: 'item',
          type: 'item_depleted',
          severity: 'error',
          message: `[${item.name}] 数量已耗尽（剩余 ${item.quantity}），无法使用`,
          suggestion: `补充 ${item.name} 的数量，或将此消耗品从可用列表中移除`,
        });
      }
    }

    // --- 丢失/消耗道具 ---
    if (event.type === 'lose_item' || event.type === 'consume_item') {
      const item = itemTracker.items[event.itemId];

      if (!item) {
        contradictions.push({
          category: 'item',
          type: 'item_not_owned',
          severity: 'error',
          message: `角色从未拥有过 [${event.itemName || event.itemId}]，无法丢失/消耗`,
          suggestion: `先添加获得该道具的事件，或移除丢失/消耗步骤`,
        });
      } else if (event.quantity && item.quantity < event.quantity) {
        contradictions.push({
          category: 'item',
          type: 'insufficient_quantity',
          severity: 'error',
          message: `[${item.name}] 数量不足：需要 ${event.quantity}，实际仅有 ${item.quantity}`,
          suggestion: `减少消耗量到 ${item.quantity} 以下，或先补充数量`,
        });
      }
    }

    return contradictions;
  }

  // ============================
  // 2. 角色状态矛盾检测
  // ============================

  _checkCharacterState(event, characterGraph, gameState) {
    const contradictions = [];
    const player = gameState?.player;
    if (!player) return contradictions;

    // --- 角色死亡后仍行动 ---
    if (player.health <= 0 &&
        ['use_skill', 'move_location', 'interact_npc', 'make_choice'].includes(event.type)) {
      contradictions.push({
        category: 'character',
        type: 'dead_character_action',
        severity: 'critical',
        message: `角色生命值为 ${player.health}，无法执行 [${event.type}] 操作`,
        suggestion: `添加复活事件，或修改角色生命值使其大于0`,
      });
    }

    // --- 使用未习得的技能 ---
    if (event.type === 'use_skill' || event.skillName) {
      const skillName = event.skillName || event.skill;
      const hasSkill = player.skills && player.skills.some(s =>
        s.name === skillName || s.id === skillName
      );
      if (!hasSkill) {
        contradictions.push({
          category: 'character',
          type: 'skill_not_learned',
          severity: 'error',
          message: `角色未习得技能 [${skillName}]，无法使用`,
          suggestion: `在效果中添加习得 ${skillName} 的步骤，或替换为已有技能`,
        });
      }
    }

    // --- 属性值超出合理范围 ---
    if (event.statChanges) {
      const statLimits = {
        health: { min: 0, max: 100 },
        mood: { min: 0, max: 100 },
      };

      for (const [statId, change] of Object.entries(event.statChanges)) {
        const limit = statLimits[statId] || { min: -999, max: 999 };
        const currentVal = player.stats ? (player.stats[statId] || 50) : 50;
        const newVal = change.value !== undefined ? change.value : currentVal + (change.delta || 0);

        if (newVal > limit.max) {
          contradictions.push({
            category: 'character',
            type: 'stat_exceeds_max',
            severity: 'warning',
            message: `${statId} 将超过上限：当前 ${currentVal} → ${newVal}（上限 ${limit.max}）`,
            suggestion: `将 ${statId} 设为上限值 ${limit.max}，或调整变化量`,
          });
        } else if (newVal < limit.min) {
          contradictions.push({
            category: 'character',
            type: 'stat_below_min',
            severity: 'warning',
            message: `${statId} 将低于下限：当前 ${currentVal} → ${newVal}（下限 ${limit.min}）`,
            suggestion: `触发角色死亡/昏迷事件，或将 ${statId} 设为下限值 ${limit.min}`,
          });
        }
      }
    }

    // --- 角色在不可能的位置出现 ---
    if (event.location && player.currentLocation &&
        event.location !== player.currentLocation &&
        !['move_location', 'teleport', 'fast_travel'].includes(event.type)) {
      contradictions.push({
        category: 'character',
        type: 'location_mismatch',
        severity: 'warning',
        message: `角色当前在 [${player.currentLocation}]，但事件发生在 [${event.location}]`,
        suggestion: `添加移动/传送事件到 ${event.location}，或修正事件发生地点`,
      });
    }

    return contradictions;
  }

  // ============================
  // 3. 关系矛盾检测
  // ============================

  _checkRelationships(event, characterGraph) {
    const contradictions = [];

    // --- 单次关系剧变（无充分理由） ---
    if (event.relationshipChange) {
      const { charId, oldValue, newValue, reason } = event.relationshipChange;
      const delta = Math.abs(newValue - (oldValue || 0));

      // 单次变化超过40点但没有详细原因
      if (delta >= 40 && (!reason || reason.length < 10)) {
        contradictions.push({
          category: 'relationship',
          type: 'abrupt_relationship_change',
          severity: 'warning',
          message: `与 [${charId}] 的关系剧变 (${oldValue || 0} → ${newValue}, Δ${delta > 0 ? '+' : ''}${delta}) 缺乏充分的剧情理由`,
          suggestion: `为此关系变化添加详细的剧情描述作为reason（至少10字）`,
        });
      }
    }

    // --- 同时标记为盟友和敌人 ---
    if (event.addRelationTag) {
      const { charId, tag } = event.addRelationTag;
      const allRelations = characterGraph.getCharacterRelations(charId);
      const hasAllyTag = allRelations.some(r =>
        (r.to === charId || r.from === charId) &&
        ['信任', '挚友', '朋友', '师徒', '队友'].includes(r.type)
      );
      const hasEnemyTag = allRelations.some(r =>
        (r.to === charId || r.from === charId) &&
        (r.type === '敌对' || r.type === '死敌' || r.value < -30)
      );

      if ((tag === '敌对' || tag === '死敌') && hasAllyTag) {
        contradictions.push({
          category: 'relationship',
          type: 'conflicting_relation_tags',
          severity: 'warning',
          message: `[${charId}] 同时被标记为盟友和敌对`,
          suggestion: `明确关系转变的剧情节点（如"背叛"），或清理冲突的关系标签`,
        });
      }
    }

    return contradictions;
  }

  // ============================
  // 4. 时间线/记忆矛盾检测
  // ============================

  _checkTimeline(event, shortTermMemory, gameState) {
    const contradictions = [];
    const recentMemories = shortTermMemory.getAll();

    // --- 与最近记忆直接冲突 ---
    if (recentMemories.length > 0) {
      const lastMemory = recentMemories[recentMemories.length - 1];

      // 角色在上一回合已经死亡但本回合仍在行动
      if (lastMemory.playerDead && event.type !== 'revive') {
        contradictions.push({
          category: 'timeline',
          type: 'action_after_death',
          severity: 'critical',
          message: `上一回合记录显示角色已死亡，但本回合仍尝试 [${event.type}] 操作`,
          suggestion: `确认复活事件是否正确处理，或在死亡状态下限制可选操作`,
        });
      }
    }

    // --- 回合顺序异常 ---
    if (event.turn !== undefined && gameState) {
      const currentTurn = gameState.chapter || 0;
      if (event.turn > currentTurn + 1) {
        contradictions.push({
          category: 'timeline',
          type: 'future_turn_event',
          severity: 'error',
          message: `事件的回合号 (${event.turn}) 远超当前回合 (${currentTurn})`,
          suggestion: `检查回合计数器是否正确递增，或修复事件的turn属性`,
        });
      }
    }

    return contradictions;
  }

  // ============================
  // 全量状态扫描（不依赖事件）
  // ============================

  /**
   * 对当前全部状态进行一次完整审计
   * @param {Object} context - { itemTracker, characterGraph, gameState }
   * @returns {Object} { contradictions[], summary{ total, errors, warnings, criticals }, scanId }
   */
  fullScan(context = {}) {
    const { itemTracker, characterGraph, gameState } = context;
    const contradictions = [];
    const scanId = `scan_${Date.now()}`;

    // 扫描道具异常
    if (itemTracker) {
      const allItems = Object.values(itemTracker.items);

      for (const item of allItems) {
        // 负数数量
        if (item.quantity < 0) {
          contradictions.push({
            category: 'item',
            type: 'negative_quantity',
            severity: 'error',
            message: `[${item.name}] 数量为负数: ${item.quantity}`,
            suggestion: `检查所有涉及 ${item.name} 的增减逻辑`,
            scanRef: scanId,
          });
        }
        // 耐久度异常
        if (item.durability < 0) {
          contradictions.push({
            category: 'item',
            type: 'negative_durability',
            severity: 'warning',
            message: `[${item.name}] 耐久度为负数: ${item.durability}`,
            suggestion: `检查耐久度扣减逻辑`,
            scanRef: scanId,
          });
        }
      }
    }

    // 扫描角色状态异常
    if (gameState && gameState.player) {
      const p = gameState.player;
      if (p.health < 0) {
        contradictions.push({
          category: 'character',
          type: 'negative_health',
          severity: 'critical',
          message: `角色生命值为负数: ${p.health}`,
          suggestion: `设置最小值为0，并触发相应死亡/重伤事件`,
          scanRef: scanId,
        });
      }
      if (p.mood < 0) {
        contradictions.push({
          category: 'character',
          type: 'negative_mood',
          severity: 'warning',
          message: `角色心情值为负数: ${p.mood}`,
          suggestion: `心情值应钳制在 0~100 范围内`,
          scanRef: scanId,
        });
      }
    }

    // 扫描关系图孤立节点
    if (characterGraph) {
      const nodeIds = Object.keys(characterGraph.nodes);
      const edgeCharIds = new Set();
      for (const edgeKey of Object.keys(characterGraph.edges)) {
        const parts = edgeKey.split('->');
        edgeCharIds.add(parts[0]);
        edgeCharIds.add(parts[1]);
      }

      for (const nodeId of nodeIds) {
        if (nodeId !== 'player' && !edgeCharIds.has(nodeId)) {
          // 孤立节点（无任何关系边）——仅当不是刚创建时才警告
          const node = characterGraph.nodes[nodeId];
          if (node && (!node.createdAt || Date.now() - node.createdAt > 60000)) {
            contradictions.push({
              category: 'relationship',
              type: 'orphaned_character',
              severity: 'info',
              message: `角色 [${node?.name || nodeId}] 存在但没有任何关系连接`,
              suggestion: `为该角色添加至少一条关系边，或如果不再需要则将其移除`,
              scanRef: scanId,
            });
          }
        }
      }
    }

    // 构建摘要
    const errors = contradictions.filter(c => c.severity === 'error' || c.severity === 'critical').length;
    const warnings = contradictions.filter(c => c.severity === 'warning').length;
    const infos = contradictions.filter(c => c.severity === 'info').length;

    return {
      scanId,
      timestamp: Date.now(),
      contradictions,
      summary: {
        total: contradictions.length,
        errors,
        warnings,
        infos,
        healthScore: Math.max(0, 100 - errors * 20 - warnings * 5),
      },
    };
  }

  // ============================
  // 自动修正建议生成
  // ============================

  /**
   * 为一组矛盾生成自动修正建议
   */
  generateAutoFixes(contradictions) {
    const fixes = [];

    for (const c of contradictions) {
      let fix = null;

      switch (c.type) {
        case 'item_not_found':
        case 'item_not_owned':
          fix = {
            action: 'insert_gain_event',
            description: `在当前事件前插入获得 [${c.message.match(/【[^】]+/)?.[0]?.slice(1) || '道具'}] 的事件`,
            priority: 'high',
          };
          break;

        case 'item_broken':
        case 'item_depleted':
          fix = {
            action: 'replace_action',
            description: `替换当前操作为目标道具的替代品`,
            priority: 'high',
          };
          break;

        case 'insufficient_quantity':
          fix = {
            action: 'adjust_quantity',
            description: `将消耗量调整为实际拥有的数量`,
            priority: 'medium',
          };
          break;

        case 'duplicate_unique_item':
          fix = {
            action: 'transform_to_upgrade',
            description: `将重复获得转化为已有道具的升级/强化`,
            priority: 'medium',
          };
          break;

        case 'dead_character_action':
          fix = {
            action: 'require_revive',
            description: `必须先复活角色才能继续操作`,
            priority: 'critical',
          };
          break;

        case 'skill_not_learned':
          fix = {
            action: 'insert_learn_event',
            description: `在使用前插入习得该技能的剧情`,
            priority: 'medium',
          };
          break;

        case 'abrupt_relationship_change':
          fix = {
            action: 'enrich_narrative',
            description: `为关系剧变添加过渡剧情或内心描写`,
            priority: 'low',
          };
          break;

        case 'location_mismatch':
          fix = {
            action: 'insert_transition',
            description: `插入场景转换描述或移动事件`,
            priority: 'low',
          };
          break;

        default:
          if (c.suggestion) {
            fix = {
              action: 'manual_review',
              description: c.suggestion,
              priority: c.severity === 'critical' ? 'high' : 'medium',
            };
          }
      }

      if (fix) {
        fixes.push({
          contradictionType: c.type,
          severity: c.severity,
          ...fix,
        });
      }
    }

    return fixes;
  }

  // ============================
  // 静默管理
  // ============================

  _isSuppressed(contradiction) {
    // error/critical 级别永不静默
    if (contradiction.severity === 'error' || contradiction.severity === 'critical') {
      return false;
    }

    const key = `${contradiction.category}:${contradiction.type}`;
    const shownCount = this.suppressedTypes.get(key) || 0;

    // 前N次正常显示，超过后静默
    if (shownCount < this.maxSuppressCount) {
      // 还没到静默阈值，正常显示
      this.suppressedTypes.set(key, shownCount + 1);
      return false;  // 不静默，正常报告
    }

    // 已达到静默次数
    return true;  // 静默，不再报告
  }

  /** 清除所有静默记录（用于重要剧情节点后重置） */
  resetSuppressions() {
    this.suppressedTypes.clear();
  }

  /** 获取检查历史统计 */
  getStats() {
    const totalChecks = this.checkHistory.length;
    const totalFound = this.checkHistory.reduce((sum, h) => sum + h.totalFound, 0);
    const avgPerCheck = totalChecks > 0 ? (totalFound / totalChecks).toFixed(1) : 0;

    // 最常见的矛盾类型
    const typeCounts = {};
    for (const h of this.checkHistory) {
      for (const t of h.types) {
        typeCounts[t] = (typeCounts[t] || 0) + 1;
      }
    }
    const topTypes = Object.entries(typeCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([type, count]) => ({ type, count }));

    return {
      totalChecks,
      totalFound,
      avgPerCheck,
      topTypes,
      recentChecks: this.checkHistory.slice(-10),
    };
  }
}
// ============================
// PHASE 4: 长期记忆 / 语义检索 / 因果链
// ============================

/**
 * 长期记忆 - IndexedDB 持久化存储
 * 存储超出短期记忆(10回合)的重要事件，跨会话持久保存
 */
class LongTermMemory {
  constructor(options = {}) {
    this.dbName = options.dbName || 'FateBookLongTermMemory';
    this.storeName = options.storeName || 'memories';
    this.maxMemories = options.maxMemories || 500;        // 最大存储数量
    this.autoArchiveTurns = options.autoArchiveTurns || 8; // 超过N回合的记忆自动归档
    this.importanceThreshold = options.importanceThreshold || 0.3; // 归档重要性阈值
    this.db = null;
    this.ready = false;
    this._initPromise = null;
  }

  // ============================
  // 初始化与连接
  // ============================

  /**
   * 初始化数据库（异步，带缓存）
   */
  async init() {
    if (this._initPromise) return this._initPromise;

    this._initPromise = new Promise((resolve, reject) => {
      if (typeof window === 'undefined' || !window.indexedDB) {
        console.warn('[LongTermMemory] IndexedDB not supported, falling back to in-memory');
        this._fallbackMode = true;
        resolve(this);
        return;
      }

      const request = indexedDB.open(this.dbName, 1);

      request.onupgradeneeded = (event) => {
        const db = event.target.result;

        // 主存储: memories
        if (!db.objectStoreNames.contains(this.storeName)) {
          const store = db.createObjectStore(this.storeName, { keyPath: 'id' });
          store.createIndex('turn', 'turn', { unique: false });
          store.createIndex('timestamp', 'timestamp', { unique: false });
          store.createIndex('importance', 'importance', { unique: false });
          store.createIndex('sentiment', 'sentiment', { unique: false });
          store.createIndex('characters', 'characters', { unique: false, multiEntry: true });
          store.createIndex('tags', 'tags', { unique: false, multiEntry: true });
        }

        // 因果链存储: causal_chains
        if (!db.objectStoreNames.contains('causal_chains')) {
          const ccStore = db.createObjectStore('causal_chains', { keyPath: 'chainId' });
          ccStore.createIndex('causeEventId', 'causeEventId', { unique: false });
          ccStore.createIndex('effectEventId', 'effectEventId', { unique: false });
          ccStore.createIndex('timestamp', 'timestamp', { unique: false });
        }
      };

      request.onsuccess = (event) => {
        this.db = event.target.result;
        this.ready = true;
        console.log('[LongTermMemory] IndexedDB connected');
        resolve(this);
      };

      request.onerror = (event) => {
        console.error('[LongTermMemory] IndexedDB open error:', event.target.error);
        this._fallbackMode = true;
        resolve(this);  // 降级到内存模式，不阻塞流程
      };
    });

    return this._initPromise;
  }

  // ============================
  // 记忆存储操作
  // ============================

  /**
   * 存储一条长期记忆
   * @param {Object} memory - { turn, location, characters[], items[], event, choice, outcome, importance, sentiment, tags[], metadata{} }
   * @returns {Promise<Object>} 存储的记忆对象
   */
  async store(memory) {
    await this.init();

    const id = memory.id || `ltm_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const record = {
      id,
      turn: memory.turn || 0,
      timestamp: Date.now(),
      location: memory.location || '',
      characters: memory.characters || [],
      items: memory.items || [],
      event: memory.event || '',
      choice: memory.choice || null,
      outcome: memory.outcome || null,
      importance: memory.importance !== undefined ? memory.importance : this._calculateImportance(memory),
      sentiment: memory.sentiment !== undefined ? memory.sentiment : this._analyzeSentiment(memory.event),
      tags: memory.tags || [],
      metadata: memory.metadata || {},
    };

    // 复制所有额外字段
    for (const [key, val] of Object.entries(memory)) {
      if (!(key in record)) {
        record[key] = val;
      }
    }

    if (this._fallbackMode) {
      return this._fallbackStore(record);
    }

    try {
      const tx = this.db.transaction([this.storeName], 'readwrite');
      const store = tx.objectStore(this.storeName);
      store.put(record);

      return new Promise((resolve, reject) => {
        tx.oncomplete = () => {
          stateEvents.emit('longterm:stored', record);
          // 自动清理超量记录
          this._cleanupIfNeeded();
          resolve(record);
        };
        tx.onerror = () => reject(tx.error);
      });
    } catch (e) {
      console.warn('[LongTermMemory] Store failed, fallback:', e);
      return this._fallbackStore(record);
    }
  }

  /**
   * 从短期记忆自动归档重要事件
   * @param {Array} shortTermMemories - ShortTermMemory.getAll() 的结果
   * @param {Number} currentTurn - 当前回合
   */
  async archiveFromShortTerm(shortTermMemories, currentTurn) {
    const toArchive = [];

    for (const mem of shortTermMemories) {
      // 只归档超过 autoArchiveTurns 回合前的记忆
      if (mem.turn && currentTurn - mem.turn > this.autoArchiveTurns) {
        const importance = mem.importance !== undefined ? mem.importance : this._calculateImportance(mem);
        if (importance >= this.importanceThreshold) {
          toArchive.push({ ...mem, importance, _archivedFrom: 'shortterm' });
        }
      }
    }

    const archived = [];
    for (const mem of toArchive) {
      const result = await this.store(mem);
      archived.push(result);
    }

    if (archived.length > 0) {
      stateEvents.emit('longterm:archived', { count: archived.length, memories: archived });
    }

    return archived;
  }

  // ============================
  // 记忆查询操作
  // ============================

  /**
   * 按 ID 获取单条记忆
   */
  async get(id) {
    await this.init();
    if (this._fallbackMode) return this._fallbackGet(id);

    return new Promise((resolve, reject) => {
      const tx = this.db.transaction([this.storeName], 'readonly');
      const store = tx.objectStore(this.storeName);
      const request = store.get(id);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error);
    });
  }

  /**
   * 获取所有记忆（按时间倒序）
   */
  async getAll(options = {}) {
    await this.init();

    const limit = options.limit || 100;
    const offset = options.offset || 0;
    const minImportance = options.minImportance ?? -1;
    const sinceTurn = options.sinceTurn ?? 0;
    const tags = options.tags || null;

    if (this._fallbackMode) return this._fallbackGetAll(options);

    return new Promise((resolve, reject) => {
      const tx = this.db.transaction([this.storeName], 'readonly');
      const store = tx.objectStore(this.storeName);
      const index = store.index('timestamp');  // 按时间索引
      const request = index.openCursor(null, 'prev');  // 倒序

      const results = [];
      let skipped = 0;

      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor || results.length >= limit) {
          resolve(results);
          return;
        }

        const record = cursor.value;

        // 过滤条件
        if (record.importance < minImportance) { cursor.continue(); return; }
        if (record.turn < sinceTurn) { cursor.continue(); return; }
        if (tags && !tags.some(t => record.tags.includes(t))) { cursor.continue(); return; }

        if (skipped < offset) {
          skipped++;
          cursor.continue();
          return;
        }

        results.push(record);
        cursor.continue();
      };

      request.onerror = () => reject(request.error);
    });
  }

  /**
   * 关键词搜索记忆（简单全文匹配 + 后续可接语义引擎）
   */
  async search(query, options = {}) {
    await this.init();

    const limit = options.limit || 20;
    const allMemories = await this.getAll({ limit: this.maxMemories });

    // 简单关键词匹配（后续由 MemorySearchEngine 增强）
    const keywords = query.toLowerCase().split(/\s+/).filter(Boolean);

    const scored = allMemories.map(mem => {
      let score = 0;
      const text = `${mem.event} ${mem.choice || ''} ${mem.characters.join(' ')} ${mem.items.join(' ')} ${mem.location}`.toLowerCase();

      for (const kw of keywords) {
        if (text.includes(kw)) {
          score += 1;
          // 完整词匹配加分
          const regex = new RegExp(`\\b${kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi');
          const matches = text.match(regex);
          if (matches) score += matches.length * 0.5;
        }
      }

      // 仅当有关键词匹配时才加权和（修复：无匹配时不给基础分）
      if (score > 0) {
        // 重要性和时间衰减加权
        score += mem.importance * 0.3;

        // 时间衰减：越近的记忆分数越高
        const ageDays = (Date.now() - mem.timestamp) / (1000 * 60 * 60 * 24);
        score *= Math.exp(-ageDays * 0.01);
      }

      return { ...mem, _searchScore: score };
    }).filter(m => m._searchScore > 0)
      .sort((a, b) => b._searchScore - a._searchScore)
      .slice(0, limit);

    return scored;
  }

  /**
   * 按角色获取相关记忆
   */
  async getByCharacter(charName, options = {}) {
    const limit = options.limit || 20;
    const allMemories = await this.getAll({ limit: this.maxMemories });
    const nameLower = charName.toLowerCase();

    return allMemories
      .filter(m => m.characters.some(c => c.toLowerCase().includes(nameLower)))
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, limit);
  }

  /**
   * 获取统计信息
   */
  async getStats() {
    await this.init();

    if (this._fallbackMode) return this._fallbackStats();

    const all = await this.getAll({ limit: this.maxMemories });
    const total = all.length;

    if (total === 0) {
      return { totalMemories: 0, avgImportance: 0, turnRange: [0, 0], topTags: [], sentimentDistribution: {} };
    }

    const avgImportance = all.reduce((sum, m) => sum + m.importance, 0) / total;
    const turns = all.map(m => m.turn);
    const tagCounts = {};
    const sentDist = {};

    for (const m of all) {
      for (const t of (m.tags || [])) {
        tagCounts[t] = (tagCounts[t] || 0) + 1;
      }
      const s = m.sentiment >= 0.2 ? 'positive' : m.sentiment <= -0.2 ? 'negative' : 'neutral';
      sentDist[s] = (sentDist[s] || 0) + 1;
    }

    const topTags = Object.entries(tagCounts).sort((a, b) => b[1] - a[1]).slice(0, 10);

    return {
      totalMemories: total,
      avgImportance: Math.round(avgImportance * 100) / 100,
      turnRange: [Math.min(...turns), Math.max(...turns)],
      topTags,
      sentimentDistribution: sentDist,
    };
  }

  /**
   * 清除所有记忆
   */
  async clear() {
    await this.init();

    if (this._fallbackMode) {
      this._fallbackData = [];
      return;
    }

    return new Promise((resolve, reject) => {
      const tx = this.db.transaction([this.storeName], 'readwrite');
      const store = tx.objectStore(this.storeName);
      store.clear();
      tx.oncomplete = () => {
        stateEvents.emit('longterm:cleared');
        resolve();
      };
      tx.onerror = () => reject(tx.error);
    });
  }

  // ============================
  // 内部方法
  // ============================

  /** 自动计算事件重要性 (0~1) */
  _calculateImportance(memory) {
    let score = 0.1;  // 基础分

    const text = (memory.event || '').toLowerCase();

    // 死亡/复活类事件
    if (/死亡|牺牲|陨落|复活|重生|消亡/.test(text)) score += 0.4;
    // 关键选择
    if (memory.choice && memory.outcome) score += 0.15;
    // 多角色参与
    if (memory.characters && memory.characters.length >= 3) score += 0.1;
    // 重要道具
    if (memory.items && memory.items.some(i => /神器|圣物|钥匙|封印/.test(i))) score += 0.15;
    // 战斗/冲突
    if (/战斗|决斗|战争|冲突|对抗|厮杀/.test(text)) score += 0.15;
    // 情感词汇强度
    if (/爱|恨|背叛|誓言|誓言|承诺|诀别/.test(text)) score += 0.1;
    // 地点变更
    if (memory.location) score += 0.05;

    return Math.min(1, Math.round(score * 100) / 100);
  }

  /** 简易情感分析 (-1 ~ 1) */
  _analyzeSentiment(text) {
    if (!text) return 0;

    const positiveWords = ['快乐', '幸福', '胜利', '成功', '希望', '友谊', '信任', '爱', '喜悦', '感激',
                           '拯救', '守护', '治愈', '团聚', '重逢', '解脱'];
    const negativeWords = ['死亡', '痛苦', '悲伤', '绝望', '背叛', '仇恨', '恐惧', '愤怒',
                           '失去', '毁灭', '诅咒', '分离', '受伤', '失败', '威胁'];

    let score = 0;
    for (const w of positiveWords) {
      if (text.includes(w)) score += 0.15;
    }
    for (const w of negativeWords) {
      if (text.includes(w)) score -= 0.15;
    }

    return Math.max(-1, Math.min(1, Math.round(score * 100) / 100));
  }

  /** 超量时清理最旧/最低重要性的记忆 */
  async _cleanupIfNeeded() {
    if (this._fallbackMode) return;

    try {
      const count = await new Promise((resolve) => {
        const tx = this.db.transaction([this.storeName], 'readonly');
        const req = tx.objectStore(this.storeName).count();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(0);
      });

      if (count <= this.maxMemories) return;

      // 获取最旧的 low-importance 记录并删除
      const all = await this.getAll({ limit: count - this.maxMemories + 10 });
      const toDelete = all.slice(count - this.maxMemories);

      const tx = this.db.transaction([this.storeName], 'readwrite');
      const store = tx.objectStore(this.storeName);
      for (const rec of toDelete) {
        store.delete(rec.id);
      }

      console.log(`[LongTermMemory] Cleaned up ${toDelete.length} old records`);
    } catch (e) {
      console.warn('[LongTermMemory] Cleanup failed:', e);
    }
  }

  // ============================
  // Fallback: 内存模式（当IndexedDB不可用时降级）
  // ============================

  _fallbackData = [];

  _fallbackStore(record) {
    this._fallbackData.push(record);
    if (this._fallbackData.length > this.maxMemories) {
      this._fallbackData.shift();
    }
    return record;
  }

  _fallbackGet(id) {
    return this._fallbackData.find(m => m.id === id) || null;
  }

  _fallbackGetAll(options = {}) {
    let data = [...this._fallbackData];
    if (options.minImportance !== undefined) {
      data = data.filter(m => m.importance >= options.minImportance);
    }
    data.sort((a, b) => b.timestamp - a.timestamp);
    const offset = options.offset || 0;
    const limit = options.limit || data.length;
    return data.slice(offset, offset + limit);
  }

  _fallbackStats() {
    const data = this._fallbackData;
    return {
      totalMemories: data.length,
      avgImportance: data.length ? data.reduce((s, m) => s + m.importance, 0) / data.length : 0,
      turnRange: data.length ? [Math.min(...data.map(m => m.turn)), Math.max(...data.map(m => m.turn))] : [0, 0],
      topTags: [],
      sentimentDistribution: {},
    };
  }
}

/**
 * 语义搜索引擎 - TF-IDF + 余弦相似度
 * 纯客户端实现，无需外部API
 */
class MemorySearchEngine {
  constructor(options = {}) {
    this.vocabulary = new Map();       // 词 -> { df, idf }
    this.documentVectors = new Map();  // docId -> vector(Map)
    this.documents = new Map();        // docId -> raw document
    this.stopWords = this._buildStopWords();
    this.options = {
      minTermFreq: options.minTermFreq || 1,
      maxTerms: options.maxTerms || 50,
      similarityThreshold: options.similarityThreshold || 0.1,
      ...options,
    };
  }

  // ============================
  // 文档索引管理
  // ============================

  /**
   * 构建索引（批量导入文档）
   * @param {Array} docs - [{ id, text, metadata{} }]
   */
  buildIndex(docs) {
    // 无参数时使用内部已收集的文档重建索引
    if (!docs || !Array.isArray(docs)) {
      if (this.documents.size > 0) {
        docs = Array.from(this.documents.entries()).map(function(entry) {
          return { id: entry[0], text: (entry[1] && entry[1].text) || '', metadata: (entry[1] && entry[1].metadata) || {} };
        });
      } else {
        console.warn('[MemorySearchEngine] buildIndex: 无文档可构建');
        return;
      }
    }
    // 统计词频
    const docCount = docs.length;
    const termDocFreq = new Map();  // term -> 出现在多少篇文档中

    for (const doc of docs) {
      const terms = this._tokenize(doc.text || '');
      const termFreq = new Map();
      const seenTerms = new Set();

      for (const term of terms) {
        termFreq.set(term, (termFreq.get(term) || 0) + 1);
        if (!seenTerms.has(term)) {
          termDocFreq.set(term, (termDocFreq.get(term) || 0) + 1);
          seenTerms.add(term);
        }
      }

      // 构建 TF 向量
      const vector = new Map();
      for (const [term, freq] of termFreq) {
        vector.set(term, freq);
      }

      this.documentVectors.set(doc.id, vector);
      this.documents.set(doc.id, doc);
    }

    // 计算 IDF
    for (const [term, df] of termDocFreq) {
      this.vocabulary.set(term, {
        df: df,
        idf: Math.log((docCount + 1) / (df + 1)) + 1,  // 平滑IDF
      });
    }

    console.log(`[MemorySearchEngine] Index built: ${docs.length} docs, ${this.vocabulary.size} terms`);
  }

  /**
   * 添加单个文档到索引
   */
  addDocument(id, text, metadata = {}) {
    const terms = this._tokenize(text);
    const termFreq = new Map();

    for (const term of terms) {
      termFreq.set(term, (termFreq.get(term) || 0) + 1);
    }

    // 更新DF
    for (const term of termFreq.keys()) {
      const entry = this.vocabulary.get(term);
      if (entry) {
        entry.df += 1;
        entry.idf = Math.log((this.documents.size + 2) / (entry.df + 1)) + 1;
      } else {
        this.vocabulary.set(term, { df: 1, idf: Math.log((this.documents.size + 2) / 2) + 1 });
      }
    }

    this.documentVectors.set(id, termFreq);
    this.documents.set(id, { id, text, metadata });
  }

  /**
   * 从索引中移除文档
   */
  removeDocument(id) {
    this.documentVectors.delete(id);
    this.documents.delete(id);
    // 注意：不更新vocabulary的df（性能考虑，近似即可）
  }

  /**
   * 清空索引
   */
  clearIndex() {
    this.vocabulary.clear();
    this.documentVectors.clear();
    this.documents.clear();
  }

  // ============================
  // 语义搜索
  // ============================

  /**
   * 语义相似度搜索
   * @param {String} query - 搜索文本
   * @param {Object} options - { limit, minSimilarity, filters{} }
   * @returns {Array} [{ id, score, document, highlights[] }]
   */
  semanticSearch(query, options = {}) {
    const limit = options.limit || 10;
    const minSimilarity = options.minSimilarity ?? this.options.similarityThreshold;
    const filters = options.filters || {};

    if (this.documents.size === 0) return [];

    // 将query向量化
    const queryTerms = this._tokenize(query);
    const queryVector = this._computeTFIDF(queryTerms);

    // 计算与每个文档的余弦相似度
    const results = [];

    for (const [docId, docTfMap] of this.documentVectors) {
      // 应用过滤条件
      const doc = this.documents.get(docId);
      if (filters.character && !doc.metadata?.characters?.some((c) =>
        c.toLowerCase().includes(filters.character.toLowerCase())
      )) continue;
      if (filters.minTurn && (doc.metadata?.turn ?? 0) < filters.minTurn) continue;
      if (filters.tags && !filters.tags.some(t => doc.metadata?.tags?.includes(t))) continue;

      const docVector = this._computeTFIDFFromTF(docTfMap);
      const similarity = this._cosineSimilarity(queryVector, docVector);

      if (similarity >= minSimilarity) {
        results.push({
          id: docId,
          score: Math.round(similarity * 1000) / 1000,
          document: doc,
          highlights: this._extractHighlights(queryTerms, doc.text),
        });
      }
    }

    results.sort((a, b) => b.score - a.score);
    return results.slice(0, limit);
  }

  /**
   * 混合搜索（关键词 + 语义）
   * @param {String} query
   * @param {Object} options - 同semanticSearch，额外支持 keywordWeight(默认0.4)
   */
  hybridSearch(query, options = {}) {
    const keywordWeight = options.keywordWeight ?? 0.4;
    const semanticWeight = 1 - keywordWeight;

    // 关键词得分
    const queryLower = query.toLowerCase();
    const keywords = queryLower.split(/\s+/).filter(Boolean);

    const results = new Map();  // docId -> combined score

    for (const [docId, doc] of this.documents) {
      let kwScore = 0;
      const text = (doc.text || '').toLowerCase();

      for (const kw of keywords) {
        if (text.includes(kw)) {
          kwScore += 1;
          const regex = new RegExp(kw, 'gi');
          kwScore += (text.match(regex)?.length || 0) * 0.3;
        }
      }
      kwScore /= keywords.length || 1;  // 归一化

      // 语义得分
      const docTfMap = this.documentVectors.get(docId);
      let semScore = 0;
      if (docTfMap) {
        const queryVec = this._computeTFIDF(this._tokenize(query));
        const docVec = this._computeTFIDFFromTF(docTfMap);
        semScore = this._cosineSimilarity(queryVec, docVec);
      }

      const combined = kwScore * keywordWeight + semScore * semanticWeight;
      if (combined > 0.01) {
        results.set(docId, {
          id: docId,
          score: Math.round(combined * 1000) / 1000,
          keywordScore: Math.round(kwScore * 1000) / 1000,
          semanticScore: Math.round(semScore * 1000) / 1000,
          document: doc,
          highlights: this._extractHighlights(keywords, doc.text),
        });
      }
    }

    return Array.from(results.values())
      .sort((a, b) => b.score - a.score)
      .slice(0, options.limit || 10);
  }

  /**
   * 找出与给定记忆最相关的其他记忆（"相关回忆"功能）
   */
  findRelated(memoryId, options = {}) {
    const limit = options.limit || 5;
    const doc = this.documents.get(memoryId);
    if (!doc) return [];

    return this.semanticSearch(doc.text, {
      limit: limit + 1,  // +1 因为结果可能包含自己
      minSimilarity: options.minSimilarity || 0.01,  // 降低默认阈值以适配短文本
    }).filter(r => r.id !== memoryId).slice(0, limit);
  }

  /**
   * 获取热门关键词/主题（用于UI展示）
   */
  getTopKeywords(n = 20) {
    const scored = [];
    for (const [term, entry] of this.vocabulary) {
      // TF-IDF总权重 = df * idf
      scored.push({
        term,
        df: entry.df,
        idf: Math.round(entry.idf * 100) / 100,
        weight: Math.round(entry.df * entry.idf * 100) / 100,
      });
    }
    return scored.sort((a, b) => b.weight - a.weight).slice(0, n);
  }

  // ============================
  // 内部方法：分词和向量计算
  // ============================

  /** 中文分词 + 英文分词 */
  _tokenize(text) {
    if (!text) return [];

    const tokens = [];

    // 提取中文词汇（2~4字连续中文片段）+ 英文单词
    // 使用正则提取
    const segments = text.match(/[\u4e00-\u9fa5]{2,4}|[a-zA-Z]+/g) || [];

    for (const seg of segments) {
      if (/[\u4e00-\u9fa5]/.test(seg)) {
        // 中文：bigram（二元语法）切分
        for (let i = 0; i < seg.length - 1; i++) {
          tokens.push(seg.slice(i, i + 2));  // bigram
        }
        // 也保留完整片段
        if (seg.length <= 4) {
          tokens.push(seg);
        }
      } else {
        // 英文：直接作为token
        tokens.push(seg.toLowerCase());
      }
    }

    // 过滤停用词
    return tokens.filter(t => !this.stopWords.has(t) && t.length >= 1);
  }

  /** 计算 TF-IDF 向量 */
  _computeTFIDF(terms) {
    const vec = new Map();
    const tf = new Map();
    for (const t of terms) {
      tf.set(t, (tf.get(t) || 0) + 1);
    }

    for (const [term, freq] of tf) {
      const vocabEntry = this.vocabulary.get(term);
      const idf = vocabEntry ? vocabEntry.idf : 1;
      vec.set(term, (freq / terms.length) * idf);  // 归一化TF × IDF
    }

    return vec;
  }

  /** 从已有的TF Map计算TF-IDF */
  _computeTFIDFFromTF(tfMap) {
    const vec = new Map();
    let totalTerms = 0;
    for (const v of tfMap.values()) totalTerms += v;
    if (totalTerms === 0) return vec;

    for (const [term, freq] of tfMap) {
      const vocabEntry = this.vocabulary.get(term);
      const idf = vocabEntry ? vocabEntry.idf : 1;
      vec.set(term, (freq / totalTerms) * idf);
    }

    return vec;
  }

  /** 余弦相似度 */
  _cosineSimilarity(vecA, vecB) {
    if (vecA.size === 0 || vecB.size === 0) return 0;

    let dotProduct = 0;
    let normA = 0;
    let normB = 0;

    // 遍历较小的向量优化
    const [smaller, larger] = vecA.size <= vecB.size ? [vecA, vecB] : [vecB, vecA];

    for (const [term, valA] of smaller) {
      const valB = larger.get(term) || 0;
      dotProduct += valA * valB;
    }
    for (const v of vecA.values()) normA += v * v;
    for (const v of vecB.values()) normB += v * v;

    const denom = Math.sqrt(normA) * Math.sqrt(normB);
    return denom > 0 ? dotProduct / denom : 0;
  }

  /** 提取高亮摘要 */
  _extractHighlights(queryTerms, text, contextLen = 20) {
    const highlights = [];
    for (const qt of queryTerms) {
      const idx = text.indexOf(qt);
      if (idx >= 0) {
        const start = Math.max(0, idx - contextLen);
        const end = Math.min(text.length, idx + qt.length + contextLen);
        highlights.push(text.slice(start, end));
      }
    }
    return [...new Set(highlights)].slice(0, 3);
  }

  /** 构建中文+英文停用词表 */
  _buildStopWords() {
    return new Set([
      // 中文停用词
      '的', '了', '是', '在', '我', '有', '和', '就', '不', '人', '都', '一', '一个',
      '上', '也', '很', '到', '说', '要', '去', '你', '会', '着', '没有', '看', '好',
      '自己', '这', '他', '她', '它', '们', '那个', '什么', '这个', '那个', '哪个',
      '之', '以', '及', '与', '或', '等', '但', '而', '因为', '所以', '如果', '虽然',
      '可以', '可能', '应该', '然后', '接着', '于是', '突然', '渐渐', '慢慢',
      '一个', '一些', '某个', '每个', '任何', '所有', '这些', '那些', '如此',
      '对于', '关于', '通过', '由于', '为了', '按照', '根据', '其中', '其中之一',
      // 英文停用词
      'the', 'a', 'an', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
      'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'could', 'should',
      'may', 'might', 'must', 'shall', 'can', 'need', 'dare', 'ought', 'used',
      'i', 'you', 'he', 'she', 'it', 'we', 'they', 'me', 'him', 'her', 'us', 'them',
      'my', 'your', 'his', 'its', 'our', 'their', 'mine', 'yours', 'hers', 'ours', 'theirs',
      'this', 'that', 'these', 'those', 'what', 'which', 'who', 'whom', 'when', 'where',
      'why', 'how', 'not', 'no', 'nor', 'neither', 'either', 'both', 'each', 'every',
      'all', 'any', 'some', 'more', 'most', 'other', 'such', 'only', 'own', 'same',
      'than', 'too', 'very', 'just', 'also', 'now', 'here', 'there', 'then', 'once',
      'if', 'and', 'or', 'but', 'so', 'because', 'as', 'until', 'while', 'of', 'with',
      'at', 'by', 'from', 'into', 'during', 'including', 'until', 'against', 'through',
    ]);
  }
}

/**
 * 因果链系统 - 追踪事件间的因果关系
 * 支持：因果路径查询、根因分析、蝴蝶效应检测
 */
class CausalChain {
  constructor(options = {}) {
    this.nodes = new Map();     // eventId -> eventNode
    this.edges = [];            // { causeId, effectId, relationType, strength, description, timestamp }
    this.options = {
      maxChainDepth: options.maxChainDepth || 6,
      maxNodes: options.maxNodes || 200,
      butterflyThreshold: options.butterflyThreshold || 0.6,  // 蝴蝶效应阈值
      ...options,
    };
  }

  // ============================
  // 事件节点管理
  // ============================

  /**
   * 注册一个事件节点
   * @param {Object} eventData - { id, turn, type, description, characters[], items[], metadata{} }
   * @returns {Object} node
   */
  registerNode(eventData) {
    const id = eventData.id || `evt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    if (this.nodes.has(id)) {
      return this.nodes.get(id);  // 已存在则返回
    }

    const node = {
      id,
      turn: eventData.turn || 0,
      type: eventData.type || 'unknown',
      description: eventData.description || eventData.event || '',
      characters: eventData.characters || [],
      items: eventData.items || [],
      timestamp: Date.now(),
      effects: eventData.effects || [],         // 该事件的直接后果列表
      causes: eventData.causes || [],            // 直接原因列表
      impactLevel: eventData.impactLevel || 0,   // 影响程度 0~1
      metadata: eventData.metadata || {},
    };

    this.nodes.set(id, node);

    // 节点数限制
    if (this.nodes.size > this.options.maxNodes) {
      this._evictOldest();
    }

    stateEvents.emit('causal:node_registered', node);
    return node;
  }

  /**
   * 创建因果边（A → B）
   * @param {String} causeEventId - 原因事件ID
   * @param {String} effectEventId - 结果事件ID
   * @param {Object} edgeData - { relationType, strength(0~1), description }
   * @returns {Object} edge
   */
  linkCauseEffect(causeEventId, effectEventId, edgeData = {}) {
    // 确保两端节点存在
    if (!this.nodes.has(causeEventId)) {
      this.registerNode({ id: causeEventId, type: 'implicit_cause' });
    }
    if (!this.nodes.has(effectEventId)) {
      this.registerNode({ id: effectEventId, type: 'implicit_effect' });
    }

    const edge = {
      causeId: causeEventId,
      effectId: effectEventId,
      relationType: edgeData.relationType || 'direct',  // direct, indirect, trigger, chain
      strength: Math.max(0, Math.min(1, edgeData.strength ?? 0.5)),
      description: edgeData.description || '',
      timestamp: Date.now(),
    };

    this.edges.push(edge);

    // 更新节点的 cause/effect 引用
    const causeNode = this.nodes.get(causeEventId);
    const effectNode = this.nodes.get(effectEventId);
    if (causeNode) causeNode.effects.push(effectEventId);
    if (effectNode) effectNode.causes.push(causeEventId);

    stateEvents.emit('causal:edge_created', edge);
    return edge;
  }

  /**
   * 批量注册事件并建立因果关系（从游戏事件流自动构建）
   * @param {Array} events - [{ turn, event, choice, outcome, itemChanges, charImpacts, ... }]
   * @returns {Object} { nodesAdded, edgesCreated }
   */
  buildFromEventStream(events) {
    let nodesAdded = 0;
    let edgesCreated = 0;

    for (let i = 0; i < events.length; i++) {
      const ev = events[i];

      // 注册节点
      const nodeId = ev.id || `evt_turn${ev.turn}_${i}`;
      const node = this.registerNode({
        id: nodeId,
        turn: ev.turn,
        type: ev.type || 'choice_outcome',
        description: ev.event || '',
        characters: ev.characters || [],
        items: ev.items || [],
        impactLevel: ev.importance || this._estimateImpact(ev),
      });
      nodesAdded++;

      // 与前一个事件建边
      if (i > 0) {
        const prevNodeId = events[i - 1].id || `evt_turn${events[i - 1].turn}_${i - 1}`;
        const strength = this._inferCausalStrength(events[i - 1], ev);
        this.linkCauseEffect(prevNodeId, nodeId, {
          relationType: 'sequence',
          strength: strength,
          description: `回合序列：→ ${ev.event?.slice(0, 30) || ''}`,
        });
        edgesCreated++;
      }
    }

    return { nodesAdded, edgesCreated };
  }

  // ============================
  // 因果查询
  // ============================

  /**
   * 查询从 A 到 B 的因果路径
   * @param {String} fromEventId - 起点
   * @param {String} toEventId - 终点
   * @returns {Array|null} 路径上的节点数组，null 表示无路径
   */
  findPath(fromEventId, toEventId) {
    if (fromEventId === toEventId) return [fromEventId];

    // BFS 查找有向路径
    const visited = new Set();
    const queue = [[fromEventId, [fromEventId]]];

    while (queue.length > 0) {
      const [current, path] = queue.shift();

      if (path.length > this.options.maxChainDepth) continue;

      // 找到所有以 current 为 cause 的边
      const outgoingEdges = this.edges.filter(e => e.causeId === current);

      for (const edge of outgoingEdges) {
        if (edge.effectId === toEventId) {
          return [...path, toEventId];  // 找到了！
        }

        if (!visited.has(edge.effectId)) {
          visited.add(edge.effectId);
          queue.push([edge.effectId, [...path, edge.effectId]]);
        }
      }
    }

    return null;  // 无路径
  }

  /**
   * 查找某事件的直接原因（第一层）
   * @param {String} eventId
   * @returns {Array} [{ causeNode, edge }]
   */
  getDirectCauses(eventId) {
    const node = this.nodes.get(eventId);
    if (!node || !node.causes || node.causes.length === 0) return [];

    return node.causes.map(causeId => ({
      causeNode: this.nodes.get(causeId),
      edge: this.edges.find(e => e.causeId === causeId && e.effectId === eventId) || null,
    }));
  }

  /**
   * 查找某事件的直接影响（第一层）
   * @param {String} eventId
   * @returns {Array} [{ effectNode, edge }]
   */
  getDirectEffects(eventId) {
    const node = this.nodes.get(eventId);
    if (!node || !node.effects || node.effects.length === 0) return [];

    return node.effects.map(effectId => ({
      effectNode: this.nodes.get(effectId),
      edge: this.edges.find(e => e.causeId === eventId && e.effectId === effectId) || null,
    }));
  }

  /**
   * 根因分析 - 追溯到最初的起因
   * @param {String} eventId
   * @returns {Array} 因果链（从根因到当前事件）
   */
  traceRootCause(eventId) {
    const path = [];
    const visited = new Set();
    let current = eventId;

    while (current && !visited.has(current) && path.length <= this.options.maxChainDepth) {
      visited.add(current);
      path.unshift(current);  // 从头部插入（根因在前）

      const causes = this.getDirectCauses(current);
      if (causes.length === 0) break;

      // 选择最强的一个原因
      current = causes.sort((a, b) =>
        (b.edge?.strength || 0) - (a.edge?.strength || 0)
      )[0]?.causeNode?.id;
    }

    return path;
  }

  /**
   * 蝴蝶效应分析 - 检测小变化是否导致大后果
   * @param {String} eventId - 待分析的事件
   * @returns {Object|null} 蝴蝶效应报告，null表示未检测到
   */
  detectButterflyEffect(eventId) {
    const rootPath = this.traceRootCause(eventId);
    if (rootPath.length < 2) return null;

    const currentNode = this.nodes.get(eventId);
    if (!currentNode) return null;

    // 当前事件影响程度较高才可能是蝴蝶效应
    if (currentNode.impactLevel < 0.4) return null;

    // 检查根因的影响程度是否较低（小变化）
    const rootNode = this.nodes.get(rootPath[0]);
    if (!rootNode || rootNode.impactLevel > this.options.butterflyThreshold) return null;

    // 计算影响放大倍数
    const ratio = currentNode.impactLevel / (rootNode.impactLevel || 0.01);

    return {
      detected: true,
      rootEvent: rootNode,
      finalEvent: currentNode,
      chainLength: rootPath.length,
      amplificationRatio: Math.round(ratio * 100) / 100,
      path: rootPath.map(id => this.nodes.get(id)),
      edges: this._getEdgesForPath(rootPath),
      verdict: ratio >= 5 ? '强蝴蝶效应' : ratio >= 2 ? '弱蝴蝶效应' : '普通因果链',
    };
  }

  /**
   * 获取完整因果图数据（用于可视化）
   * @returns {Object} { nodes[], edges[] } 可直接用于D3/echarts等图表库
   */
  getVisualizationData() {
    const visNodes = [];
    const visEdges = [];

    for (const [id, node] of this.nodes) {
      visNodes.push({
        id: node.id,
        label: (node.description || '').slice(0, 25) || `事件#${id.slice(-5)}`,
        turn: node.turn,
        type: node.type,
        impactLevel: node.impactLevel,
        characterCount: (node.characters || []).length,
        size: Math.max(15, Math.min(50, 15 + node.impactLevel * 35)),
      });
    }

    for (const edge of this.edges) {
      visEdges.push({
        source: edge.causeId,
        target: edge.effectId,
        label: edge.relationType,
        value: edge.strength,
        description: edge.description || '',
      });
    }

    return { nodes: visNodes, edges: visEdges, stats: this.getStats() };
  }

  /**
   * 获取因果链统计
   */
  getStats() {
    const totalNodes = this.nodes.size;
    const totalEdges = this.edges.length;

    // 按类型分组
    const typeCounts = {};
    for (const [, node] of this.nodes) {
      typeCounts[node.type] = (typeCounts[node.type] || 0) + 1;
    }

    // 边关系类型分布
    const relTypeCounts = {};
    for (const edge of this.edges) {
      relTypeCounts[edge.relationType] = (relTypeCounts[edge.relationType] || 0) + 1;
    }

    // 平均影响程度
    let totalImpact = 0;
    for (const [, node] of this.nodes) {
      totalImpact += node.impactLevel || 0;
    }

    return {
      totalNodes,
      totalEdges,
      avgImpact: totalNodes > 0 ? Math.round(totalImpact / totalNodes * 100) / 100 : 0,
      eventTypeDistribution: typeCounts,
      edgeTypeDistribution: relTypeCounts,
    };
  }

  /**
   * 清空因果链
   */
  clear() {
    this.nodes.clear();
    this.edges = [];
    stateEvents.emit('causal:cleared');
  }

  // ============================
  // 内部方法
  // ============================

  /** 估算事件影响程度 (0~1) */
  _estimateImpact(event) {
    let impact = 0.1;
    const text = (event.event || '').toLowerCase();

    if (/死亡|复活|命运|抉择|终极|决战/.test(text)) impact += 0.4;
    if (/战斗|对抗|冲突/.test(text)) impact += 0.2;
    if (/获得|发现|习得/.test(text)) impact += 0.15;
    if ((event.characters || []).length >= 3) impact += 0.1;
    if ((event.charImpacts || []).length >= 2) impact += 0.15;
    if (event.choice) impact += 0.1;

    return Math.min(1, impact);
  }

  /** 推断两个相邻事件的因果关系强度 */
  _inferCausalStrength(prevEvent, currEvent) {
    let strength = 0.3;  // 基础序列强度

    // 角色重叠
    const prevChars = new Set(prevEvent.characters || []);
    const currChars = new Set(currEvent.characters || []);
    const overlap = [...prevChars].filter(c => currChars.has(c)).length;
    strength += overlap * 0.1;

    // 道具延续
    const prevItems = new Set(prevEvent.items || []);
    const currItems = new Set(currEvent.items || []);
    if ([...prevItems].some(i => currItems.has(i))) strength += 0.1;

    // 选择导致结果
    if (prevEvent.choice && currEvent.outcome) strength += 0.2;

    // 位置相同
    if (prevEvent.location && prevEvent.location === currEvent.location) strength += 0.05;

    return Math.min(1, strength);
  }

  /** 获取路径上所有边 */
  _getEdgesForPath(path) {
    const result = [];
    for (let i = 0; i < path.length - 1; i++) {
      const edge = this.edges.find(e =>
        e.causeId === path[i] && e.effectId === path[i + 1]
      );
      if (edge) result.push(edge);
    }
    return result;
  }

  /** 淘汰最老的节点 */
  _evictOldest() {
    let oldestId = null;
    let oldestTime = Infinity;

    for (const [id, node] of this.nodes) {
      if (node.timestamp < oldestTime) {
        oldestTime = node.timestamp;
        oldestId = id;
      }
    }

    if (oldestId) {
      // 移除关联边
      this.edges = this.edges.filter(e =>
        e.causeId !== oldestId && e.effectId !== oldestId
      );
      this.nodes.delete(oldestId);
      console.log(`[CausalChain] Evicted old node: ${oldestId}`);
    }
  }
}

class CharacterGraph {
  constructor() {
    this.nodes = {};  // 角色节点
    this.edges = {};  // 关系边: "from->to" -> edgeData
  }

  // 添加角色节点
  addCharacter(charId, charData = {}) {
    if (!this.nodes[charId]) {
      this.nodes[charId] = {
        id: charId,
        name: charData.name || charId,
        type: charData.type || 'npc',  // player, npc, faction
        metadata: charData.metadata || {},
      };
      stateEvents.emit('character:added', this.nodes[charId]);
    }
    return this.nodes[charId];
  }

  // 更新关系
  updateRelationship(fromChar, toChar, relationType, value, metadata = {}) {
    const edgeKey = `${fromChar}->${toChar}`;

    // 确保两个角色节点存在
    if (!this.nodes[fromChar]) this.addCharacter(fromChar);
    if (!this.nodes[toChar]) this.addCharacter(toChar);

    const edge = {
      from: fromChar,
      to: toChar,
      type: relationType,  // 信任、敌对、师徒、恋人、盟友等
      value: Math.max(-100, Math.min(100, value)),  // -100 ~ 100
      lastUpdate: Date.now(),
      history: this.edges[edgeKey]?.history || [],
      ...metadata,
    };

    // 记录历史变化
    if (this.edges[edgeKey]) {
      edge.history.push({
        oldValue: this.edges[edgeKey].value,
        newValue: value,
        timestamp: Date.now(),
        reason: metadata.reason || '未知原因',
      });
    }

    this.edges[edgeKey] = edge;

    // 触发关系事件
    if (relationType === '信任' && value < 20) {
      stateEvents.emit('relationship:low_trust', { from: fromChar, to: toChar, value });
    } else if (relationType === '敌对' && value > 80) {
      stateEvents.emit('relationship:high_hostility', { from: fromChar, to: toChar, value });
    }

    stateEvents.emit('relationship:updated', edge);
    return edge;
  }

  // 获取关系值
  getRelationship(fromChar, toChar) {
    const edgeKey = `${fromChar}->${toChar}`;
    return this.edges[edgeKey] || null;
  }

  // 获取角色的所有关系
  getCharacterRelations(charId) {
    const relations = [];
    for (const [key, edge] of Object.entries(this.edges)) {
      if (edge.from === charId || edge.to === charId) {
        relations.push(edge);
      }
    }
    return relations;
  }

  // 查询关系路径 (BFS)
  findPath(fromChar, toChar, maxDepth = 5) {
    if (fromChar === toChar) return [fromChar];

    const visited = new Set();
    const queue = [[fromChar, [fromChar]]];

    while (queue.length > 0) {
      const [current, path] = queue.shift();

      if (path.length > maxDepth) continue;

      for (const [key, edge] of Object.entries(this.edges)) {
        let next = null;

        if (edge.from === current && !visited.has(edge.to)) {
          next = edge.to;
        } else if (edge.to === current && !visited.has(edge.from)) {
          next = edge.from;
        }

        if (next) {
          const newPath = [...path, next];
          if (next === toChar) return newPath;

          visited.add(next);
          queue.push([next, newPath]);
        }
      }
    }

    return null;  // 未找到路径
  }

  // ============================
  // 阶段2增强：高级关系查询与影响计算
  // ============================

  // 获取最亲近的盟友
  // 查找所有正向关系中亲密度最高的（不限关系类型）
  getClosestAlly(charId) {
    const relations = this.getCharacterRelations(charId)
      .filter(r => r.from === charId && r.value > 0);

    if (relations.length === 0) return null;

    return relations.sort((a, b) => b.value - a.value)[0];
  }

  // 获取指定类型的最亲近盟友
  getClosestAllyByType(charId, relationType = '信任') {
    const relations = this.getCharacterRelations(charId)
      .filter(r => r.from === charId && r.type === relationType && r.value > 0);

    if (relations.length === 0) return null;

    return relations.sort((a, b) => b.value - a.value)[0];
  }

  // 获取最大的敌人
  getBiggestEnemy(charId) {
    const relations = this.getCharacterRelations(charId)
      .filter(r => r.from === charId &&
               (r.type === '敌对' || r.value < 0));

    if (relations.length === 0) return null;

    return relations.sort((a, b) => a.value - b.value)[0];  // 负值越小越敌对
  }

  // 获取关系变化趋势 (最近N次变化)
  getRelationshipTrend(charId, maxHistory = 5) {
    const relations = this.getCharacterRelations(charId);
    const trends = {};

    for (const rel of relations) {
      if (!rel.history || rel.history.length === 0) {
        continue;
      }

      const recent = rel.history.slice(-maxHistory);
      let trend = 'stable';  // stable, improving, declining

      if (recent.length >= 2) {
        const first = recent[0].oldValue;
        const last = recent[recent.length - 1].newValue;

        if (last > first + 10) trend = 'improving';
        else if (last < first - 10) trend = 'declining';
      }

      trends[rel.to] = {
        currentValue: rel.value,
        type: rel.type,
        trend: trend,
        history: recent,
      };
    }

    return trends;
  }

  // 计算一个选择对多个角色关系的综合影响
  calculateImpact(impacts = []) {
    if (!Array.isArray(impacts)) impacts = [impacts];

    const results = [];

    for (const impact of impacts) {
      const fromChar = impact.from || 'player';
      const toChar = impact.to;

      if (!toChar) {
        console.warn('[CharacterGraph] Impact missing target character');
        continue;
      }

      // 获取当前关系值
      const currentRel = this.getRelationship(fromChar, toChar);
      const oldValue = currentRel ? currentRel.value : 0;

      // 应用新值
      const newValue = impact.value !== undefined
        ? impact.value
        : Math.max(-100, Math.min(100, oldValue + (impact.delta || 0)));

      // 更新关系
      this.updateRelationship(fromChar, toChar, impact.relationType || '信任', newValue, {
        reason: impact.reason || '选择导致',
        source: impact.source || 'choice',
      });

      // 分析影响程度
      const absChange = Math.abs(newValue - oldValue);
      let severity = 'minor';  // minor, moderate, major, critical
      if (absChange >= 50) severity = 'critical';
      else if (absChange >= 30) severity = 'major';
      else if (absChange >= 15) severity = 'moderate';

      results.push({
        from: fromChar,
        to: toChar,
        relationType: impact.relationType || '信任',
        oldValue: oldValue,
        newValue: newValue,
        delta: newValue - oldValue,
        severity: severity,
      });

      // 触发严重影响的特殊事件
      if (severity === 'critical' || severity === 'major') {
        this._triggerMajorRelationEvent(results[results.length - 1]);
      }
    }

    return results;
  }

  // 触发重大关系变化事件
  _triggerMajorRelationEvent(relationResult) {
    const { from, to, relationType, oldValue, newValue } = relationResult;

    if (newValue < 20 && oldValue >= 40) {
      stateEvents.emit('relationship:betrayal', { from, to, value: newValue });
    } else if (newValue > 60 && oldValue <= 30) {
      stateEvents.emit('relationship:alliance', { from, to, value: newValue });
    } else if (relationType === '敌对' && newValue > 70 && oldValue <= 50) {
      stateEvents.emit('relationship:hostility_escalation', { from, to, value: newValue });
    }
  }

  // 获取角色关系摘要 (用于UI显示)
  getRelationshipSummary(charId) {
    const relations = this.getCharacterRelations(charId);
    const summary = {
      totalRelations: relations.length,
      allies: [],
      enemies: [],
      neutral: [],
    };

    for (const rel of relations) {
      const targetNode = this.nodes[rel.to] || this.nodes[rel.from];

      if (rel.type === '敌对' || rel.value < -20) {
        summary.enemies.push({
          name: targetNode?.name || rel.to,
          value: rel.value,
          type: rel.type,
          id: rel.to,
        });
      } else if (rel.type === '信任' && rel.value > 30) {
        summary.allies.push({
          name: targetNode?.name || rel.to,
          value: rel.value,
          type: rel.type,
          id: rel.to,
        });
      } else {
        summary.neutral.push({
          name: targetNode?.name || rel.to,
          value: rel.value,
          type: rel.type,
          id: rel.to,
        });
      }
    }

    // 按数值排序
    summary.allies.sort((a, b) => b.value - a.value);
    summary.enemies.sort((a, b) => a.value - b.value);

    return summary;
  }

  // 查找共同联系人 (社交网络分析)
  findMutualConnections(char1, char2) {
    const rels1 = this.getCharacterRelations(char1);
    const rels2 = this.getCharacterRelations(char2);

    const connections1 = new Set(
      rels1.map(r => r.from === char1 ? r.to : r.from)
    );
    const connections2 = new Set(
      rels2.map(r => r.from === char2 ? r.to : r.from)
    );

    // 找出交集
    const mutual = [...connections1].filter(id => connections2.has(id));
    return mutual.map(id => ({
      id: id,
      name: this.nodes[id]?.name || id,
      relationshipWith1: this.getRelationship(char1, id),
      relationshipWith2: this.getRelationship(char2, id),
    }));
  }

  // 批量同步现有 p.relations 数据到关系图
  syncFromPlayerRelations(playerRelations, playerRelationsMeta = {}) {
    if (!playerRelations) return [];

    const syncedRelations = [];

    for (const [charName, intimacy] of Object.entries(playerRelations)) {
      const charId = this._normalizeCharId(charName);
      const meta = playerRelationsMeta[charName] || {};

      // 添加角色节点
      this.addCharacter(charId, {
        name: charName,
        type: meta.relation === '主角' ? 'player' : 'npc',
        metadata: {
          ...meta,
        },
      });

      // 根据亲密度确定关系类型和值
      let relationType = meta.relation || '认识';
      if (intimacy > 80) relationType = '挚友';
      else if (intimacy > 50) relationType = '朋友';
      else if (intimacy < -30) relationType = '敌对';
      else if (intimacy < -60) relationType = '死敌';

      // 更新或创建关系
      this.updateRelationship('player', charId, relationType, intimacy, {
        reason: '从存档同步',
        metadata: meta,
      });

      syncedRelations.push({ charId: charId, name: charName, intimacy });
    }

    stateEvents.emit('character_graph:synced', syncedRelations.length);
    return syncedRelations;
  }

  // 标准化角色ID
  _normalizeCharId(name) {
    return name.replace(/[^a-zA-Z\u4e00-\u9fa5_]/g, '_').toLowerCase();
  }
}

// 导出子模块供外部使用（含Phase 4新增）
export { ShortTermMemory, ItemTracker, CharacterGraph, ConsistencyChecker };
export { LongTermMemory, MemorySearchEngine, CausalChain };
