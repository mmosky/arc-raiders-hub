# 弧光猎人工具站 · ARCRUN.NET

面向《弧光猎人》（ARC Raiders 中国大陆版本）玩家的现代化高频决策工具站，采用 **Apple Liquid Glass** 设计语言，零构建依赖、双端自适应。

- **在线访问**：https://arcrun.net

---

## 核心特性

- **全量游戏数据**：收录 **581 项物资**（含任务关联与物品图标）、**7 座斯佩兰扎工坊**、**6 张战术地图**与 **17 种 ARC 机械敌人**，并通过 GitHub Actions 自动同步上游底表与国服本地化覆盖层。
- **3 秒「留 / 卖 / 拆」速查**：支持中文/英文搜索（完整兼容中文 IME 组合输入）、按售价 / 单公斤价值（币/kg）/ 必留优先排序，提供直卖价与基地拆解估值直观对比。
- **工坊进度反向联动**：在「基地工坊」更新各工坊等级后，已满足升级的材料会自动从「必留」降级为「可卖 / 可拆」，进度保存在本地浏览器。
- **双端 Apple Liquid Glass 体验**：支持跟随系统 / 浅色 / 深色三态主题与质感 / 省电模式，适配 PC 宽屏与手机移动端。

---

## 数据来源与进度保存

游戏数据来自 [RaidTheory/arcraiders-data](https://github.com/RaidTheory/arcraiders-data)。同步脚本会合并 `data/cn-overrides.json` 中的中文译名、物资提示和事件时间表。

工坊等级、物资数量和显示偏好保存在当前浏览器的 `localStorage` 中，不会在设备间同步。清除本站数据会重置这些记录。

---

## 项目结构

```text
arc-raiders-hub/
├── index.html                           # 单页应用入口
├── robots.txt & sitemap.xml             # 基础 SEO 配置
├── assets/
│   ├── favicon.svg                      # 站点矢量图标
│   ├── css/
│   │   ├── liquid-glass.css             # Apple Liquid Glass 设计 Token 与材质层级
│   │   └── app.css                      # Bento Grid、双端导航、Tooltip 与弹窗样式
│   └── js/
│       ├── store.js                     # 数据加载、本地进度与三态主题管理
│       └── app.js                       # 交互与视图渲染
├── data/
│   ├── cn-overrides.json                # 国服译名、避坑点评与事件轮换覆盖层
│   ├── generated-data.json              # 自动生成的全量前端数据集（脚本产出）
│   └── game-data.js                     # 离线兜底样本与枚举元数据
├── scripts/
│   └── sync_game_data.py                # 上游数据稀疏拉取、国服覆盖合并与自动决策脚本
└── .github/workflows/
    └── sync-data.yml                    # 定时数据同步工作流
```

---

## 本地运行与数据同步

```bash
# 本地预览
python3 -m http.server --bind 127.0.0.1 8080

# 手动更新一次数据集
python3 scripts/sync_game_data.py
```
