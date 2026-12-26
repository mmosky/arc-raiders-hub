# 弧光猎人工具站 · ARCRUN.NET

[打开工具站](https://arcrun.net) 查《弧光猎人》（ARC Raiders）的物资用途、工作台升级材料、地图和 ARC 弱点。

## 常用功能

- **查物资**　输入中文名、旧译名或英文名，查看工作台和任务各要多少，比较直接出售和基地回收的收益。按 `/` 或 `Ctrl / ⌘ + K` 可以快捷搜索。
- **跑种子**　搜“种子”查看哪些物资能拆出混合种子。局内拆解和基地回收按单件计算，满格按整叠回收计算。搜索其他材料的完整名称也能反查来源。
- **升工作台**　先按游戏里的进度选当前等级，没建的选“未建”。填已有数量，或用加减按钮记库存。标星后，首页只显示这一台下一级还缺的材料。
- **出发清单**　汇总所有工作台下一级的材料，共用材料合并计算。每台单独显示是否够用。校准等级不改库存，点“记录升级并扣除材料”才会扣掉这次用的数量。
- **地图事件**　首页和战术地图自动显示当前场次，可切换到下一轮和后续排期。时间按北京时间显示。图标直接使用官方日历提供的图片，图片不可用时仍能查看事件名称和说明。鼠标悬停在事件名上，或用键盘聚焦事件名，即可查看规则和新手建议。手机上点事件名或旁边的问号即可查看。从地图上的地点和 ARC 掉落可以进入物资详情。
- **快速升级**　在首页切换单人搜刮、新手起步和组队打 ARC 三条路线。组队路线会显示最近一场诱导行动。展开「比较每分钟经验」，输入两条路线各自的结算总经验和总用时。
- **首页布局**　点首页顶栏最右侧的滑杆图标，用右侧开关显示或隐藏板块，拖动板块或用上下箭头排序。点「保存布局」后，当前浏览器会记住这些设置。点「恢复默认」再保存，即可显示全部板块并恢复默认顺序。
- **认 ARC**　点图鉴里的图片看大图和弱点。切到「按经验」，可比较击毁一次、搜刮一次的经验合计。排序未考虑战斗和赶路耗时。

## 数据与保存

工作台 2–5 级升级用量、部分物品名称、售价和重量按[官方百科](https://arc.qq.com/act/a20261201tools/index.html)核对，保存在 `data/cn-overrides.json`。基础数据来自 [RaidTheory/arcraiders-data](https://github.com/RaidTheory/arcraiders-data)。1 级建造材料、制作配方、任务和掉落仍按基础数据提供参考。物资详情列出后续各级的总需求，任务单独列出，不自动判断任务是否完成。

首页和战术地图共用浏览器本地的官方日历缓存。首次查看或最后一场结束后，页面可见时才向官方日历查询，不附带登录凭据或本站库存。切换场次、重新打开网页都能复用有效排期。结票期间隔 15 分钟再查，获取失败等 5 分钟再试。浏览器禁止本地存储时，排期仅在本页有效。关注事件后，保持页面打开可在已查询的场次开始时收到提示。

升级路线结合[同频测试事件说明](https://www.taptap.cn/moment/873910212849828612?group_id=953108)、[经验来源参考](https://arcraiders.wiki/wiki/Experience)和站内地图整理。经验以实际结算为准，比较路线时建议把整备、匹配和撤离时间都算进去。

ARC 图片和经验值来自 [RaidTheory 的 ARC 数据](https://github.com/RaidTheory/arcraiders-data/blob/main/bots.json)和 [ARCTracker](https://arctracker.io/)。图鉴将[上游图片](https://github.com/RaidTheory/arcraiders-data/tree/main/images/bots)以 WebP 格式保存在 `assets/bots/`，文件名与 ARC 的 ID 对应。游戏画面版权归 Embark Studios AB 所有。参见[数据仓库许可证](assets/bots/LICENSE.txt)。

工作台等级、库存和显示偏好保存在当前浏览器的 `localStorage` 中，不会同步到其他设备。浏览器允许缓存时，如果更新数据失败，会尝试读取上一次加载成功的物资表。清除网站数据会重置这些记录。

## 本地运行

使用 Node.js 和 Python 3，无需安装 npm 依赖。

```bash
node --test tests/*.test.mjs
node scripts/build-site.mjs
python3 -m http.server --bind 127.0.0.1 --directory dist 8080
```

## 更新游戏数据

```bash
python3 scripts/sync_game_data.py
node scripts/validate-data.mjs data/generated-data.json
node scripts/build-site.mjs
```
