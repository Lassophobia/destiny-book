# 命运之书 · 互动小说引擎

> AI 驱动的无限世界互动小说 —— 你写设定，AI 讲故事。

## ✨ 特性

- **AI 实时叙事** — 接入 DeepSeek API，根据你的设定实时生成故事内容
- **完全自定义** — 世界观、主角、性格、能力、势力…一切由你定义
- **开放式选择** — 每个场景都提供多个选项，你的选择影响故事走向
- **状态追踪** — 角色属性、技能、物品、好感度、任务，全自动管理
- **精美 UI** — 暗色科幻风格，星云粒子背景，可调节透明度/字号/行距
- **存档系统** — 支持多存档，随时保存和加载
- **SAO 风格动效** — 进入游戏时的流星爆发动画
- **电影导入** — 支持从电影设定中提取世界观（测试功能）

## 🚀 快速开始

### 环境要求

- Python 3.8+
- DeepSeek API Key（[免费申请](https://platform.deepseek.com/api_keys)，约 1 元/百万字）

### 安装运行

```bash
# 1. 克隆仓库
git clone https://github.com/你的用户名/仓库名.git
cd 仓库名

# 2. 安装依赖
pip install -r requirements.txt

# 3. 启动服务
python launch.py
# 或者双击 启动.bat（Windows）

# 4. 打开浏览器访问
# http://localhost:8765
```

### 配置 API Key

首次运行时，页面会提示输入 DeepSeek API Key。配置会自动保存在本地。

## 🎮 使用流程

1. **欢迎页** → 点击「开启你的故事」
2. **API 配置** → 输入 DeepSeek API Key
3. **故事设定** → 填写世界观、主角信息、势力、地点等
4. **开始冒险** → AI 为你生成专属故事！

随时可以通过顶栏的**设置按钮**调整字号、透明度、主题配色等。

## 🛠 技术栈

| 层 | 技术 |
|---|---|
| 前端 | 原生 HTML/CSS/JS（ES Modules） |
| 后端 | Python（Flask-like 自建路由） |
| AI 引擎 | DeepSeek API |
| 粒子效果 | Canvas 2D |

## 📁 项目结构

```
├── interactive-fiction.html   # 主页面
├── ai_server.py               # AI 服务器
├── launch.py                  # 启动入口
├── js/                        # 前端 JS 模块
│   ├── app.js                 # 入口
│   ├── game_engine.js         # 游戏引擎核心
│   ├── welcome.js             # 欢迎页
│   ├── sao_explosion.js       # SAO 爆发动效
│   ├── particles.js           # 背景粒子
│   ├── settings_panel.js      # 设置面板
│   └── ...
├── app/                       # Python 后端
├── static/css/                # 样式
└── tests/                     # 测试
```

## 📝 License

MIT License — 自由使用、修改、分发。
