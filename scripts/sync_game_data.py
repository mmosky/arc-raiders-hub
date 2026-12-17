#!/usr/bin/env python3
"""
《弧光猎人》(ARC Raiders) 双层数据自动同步与「留/卖/拆」决策计算管线

架构：
1. 上游底表：从 RaidTheory/arcraiders-data（国际服开源全量 JSON，自带官方 zh-CN）下载最新快照
2. 国服覆盖层：合并 data/cn-overrides.json（国服官方译名、避坑点评、版本可见性、国服事件轮换）
3. 自动决策引擎：交叉遍历所有工坊升级表 + 任务需求 + 基地拆解估值 vs 直接售价，自动计算留/卖/拆结论
4. 输出产物：data/generated-data.json（直接供前端零构建加载）
"""

import json
import shutil
import subprocess
import tempfile
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OVERRIDES_PATH = ROOT / "data" / "cn-overrides.json"
OUTPUT_PATH = ROOT / "data" / "generated-data.json"
UPSTREAM_REPO_URL = "https://github.com/RaidTheory/arcraiders-data.git"

RARITY_MAP = {
    "common": "common",
    "uncommon": "uncommon",
    "rare": "rare",
    "epic": "epic",
    "legendary": "legendary",
}

TYPE_ZH_MAP = {
    "Recyclable": "可回收物资",
    "Trinket": "高价饰品",
    "Basic Material": "基础材料",
    "Topside Material": "地表材料",
    "Refined Material": "精炼材料",
    "Advanced Material": "高级材料",
    "Nature": "自然采集",
    "Quick Use": "快捷道具",
    "Key": "钥匙 / 门禁",
    "Blueprint": "蓝图",
    "Weapon": "武器",
    "Modification": "武器配件",
    "Ammunition": "弹药",
    "Augment": "战术增幅",
    "Shield": "护盾",
    "Misc": "其他物资",
}


def pick_zh(obj, fallback=""):
    if isinstance(obj, str):
        return obj
    if isinstance(obj, dict):
        return obj.get("zh-CN") or obj.get("zh") or obj.get("en") or fallback
    return fallback


def pick_en(obj, fallback=""):
    if isinstance(obj, str):
        return obj
    if isinstance(obj, dict):
        return obj.get("en") or fallback
    return fallback


def sparse_clone_upstream(repo_url: str, target_dir: Path):
    print(f"[1/4] 正在稀疏浅克隆上游数据仓库（跳过大图片目录）: {repo_url}")
    subprocess.run(
        [
            "git",
            "clone",
            "--depth",
            "1",
            "--filter=blob:none",
            "--sparse",
            repo_url,
            str(target_dir),
        ],
        check=True,
    )
    subprocess.run(
        [
            "git",
            "-C",
            str(target_dir),
            "sparse-checkout",
            "set",
            "--no-cone",
            "/items/*.json",
            "/hideout/*.json",
            "/quests/*.json",
            "/maps.json",
            "/bots.json",
            "/map-events/map-events.json",
        ],
        check=True,
    )
    # Validate the checkout before reading any third-party JSON.
    for name in ("items", "hideout", "quests", "bots.json", "maps.json"):
        path = target_dir / name
        if path.is_symlink() or not path.exists():
            raise ValueError("Missing or unsafe upstream path")
    print("      稀疏克隆完成！")


def load_json_file(path: Path):
    if path.is_symlink() or not path.is_file() or path.stat().st_size > 4 * 1024 * 1024:
        raise ValueError("Unexpected upstream file type or size")
    return json.loads(path.read_text(encoding="utf-8"))


def main():
    overrides = json.loads(OVERRIDES_PATH.read_text(encoding="utf-8"))
    item_overrides = overrides.get("items", {})
    map_overrides = overrides.get("maps", {})
    bot_overrides = overrides.get("bots", {})

    tmp_dir = Path(tempfile.mkdtemp(prefix="arcraiders-data-"))
    try:
        sparse_clone_upstream(UPSTREAM_REPO_URL, tmp_dir)

        print("[2/4] 正在解析全量物品、工坊、任务、地图与 ARC 敌人...")
        raw_items = {}
        items_dir = tmp_dir / "items"
        if items_dir.exists():
            for p in sorted(items_dir.glob("*.json")):
                obj = load_json_file(p)
                if not obj.get("id") or obj["id"] in raw_items:
                    raise ValueError("Missing or duplicate item ID")
                raw_items[obj["id"]] = obj

        # 解析工坊 hideout/*.json
        workshops = []
        item_workshop_reqs = {}
        hideout_dir = tmp_dir / "hideout"
        if hideout_dir.exists():
            for p in sorted(hideout_dir.glob("*.json")):
                ws = load_json_file(p)
                ws_id = ws.get("id")
                if not ws_id or ws_id == "stash":
                    continue
                ws_name_zh = pick_zh(ws.get("name"), ws_id)
                ws_name_en = pick_en(ws.get("name"), ws_id)
                levels_dict = {}
                for lv in ws.get("levels", []):
                    lv_num = lv.get("level")
                    reqs = lv.get("requirementItemIds") or []
                    if not lv_num or not reqs:
                        continue
                    parsed_reqs = []
                    for r in reqs:
                        rid = r.get("itemId")
                        qty = int(r.get("quantity") or 1)
                        if not rid:
                            continue
                        r_item = raw_items.get(rid)
                        r_name = pick_zh(r_item.get("name"), rid) if r_item else rid
                        parsed_reqs.append({"itemId": rid, "name": r_name, "qty": qty})
                        if lv_num >= 2 or ws_id == "scrappy":
                            item_workshop_reqs.setdefault(rid, []).append(
                                {
                                    "workshopId": ws_id,
                                    "workshopName": ws_name_zh,
                                    "targetLevel": lv_num,
                                    "qty": qty,
                                }
                            )
                    if parsed_reqs:
                        levels_dict[str(lv_num)] = {
                            "title": f"Lv.{lv_num - 1} → Lv.{lv_num}" if lv_num > 1 else "Lv.1 建造",
                            "reqs": parsed_reqs,
                        }

                if levels_dict:
                    workshops.append(
                        {
                            "id": ws_id,
                            "nameZh": ws_name_zh,
                            "nameEn": ws_name_en,
                            "maxLevel": int(ws.get("maxLevel") or max(int(k) for k in levels_dict.keys())),
                            "levels": levels_dict,
                        }
                    )

        # 解析任务 quests/*.json 中明确要求的物品
        item_quest_reqs = {}
        quests_dir = tmp_dir / "quests"
        if quests_dir.exists():
            for p in sorted(quests_dir.glob("*.json")):
                q = load_json_file(p)
                q_name = pick_zh(q.get("name"), q.get("id", ""))
                for r in q.get("requiredItemIds") or []:
                    rid = r.get("itemId") if isinstance(r, dict) else r
                    qty = int(r.get("quantity", 1)) if isinstance(r, dict) else 1
                    if rid:
                        item_quest_reqs.setdefault(rid, []).append({"questName": q_name, "qty": qty})

        print(f"      已解析: {len(raw_items)} 个物品, {len(workshops)} 个工坊, {len(item_quest_reqs)} 项任务物品关联")

        # 物品单价索引（用于自动计算回基地拆解总估值）
        item_values = {iid: int(obj.get("value") or 0) for iid, obj in raw_items.items()}

        print("[3/4] 正在运行自动「留/卖/拆」决策引擎并叠加国服覆盖层...")
        processed_items = []
        for iid, obj in raw_items.items():
            ov = item_overrides.get(iid, {})
            if ov.get("cnAvailable") is False:
                continue

            name_zh = ov.get("nameZh") or pick_zh(obj.get("name"), iid)
            name_en = pick_en(obj.get("name"), iid)
            desc_zh = pick_zh(obj.get("description"), "")
            raw_rarity = str(obj.get("rarity") or "Common").lower()
            rarity = RARITY_MAP.get(raw_rarity, "common")
            raw_type = obj.get("type") or "Misc"
            category = ov.get("category") or TYPE_ZH_MAP.get(raw_type, raw_type)
            price = int(ov.get("price") if "price" in ov else (obj.get("value") or 0))
            weight = float(obj.get("weightKg") or 0)
            value_per_kg = round(price / weight) if weight > 0 and price > 0 else price

            recycles = obj.get("recyclesInto") or {}
            salvages = obj.get("salvagesInto") or {}
            recycle_parts = []
            recycle_value = 0
            for mat_id, qty in recycles.items():
                mat_obj = raw_items.get(mat_id)
                mat_name = pick_zh(mat_obj.get("name"), mat_id) if mat_obj else mat_id
                recycle_parts.append(f"{qty}× {mat_name}")
                recycle_value += item_values.get(mat_id, 0) * int(qty)

            salvage_parts = []
            for mat_id, qty in salvages.items():
                mat_obj = raw_items.get(mat_id)
                mat_name = pick_zh(mat_obj.get("name"), mat_id) if mat_obj else mat_id
                salvage_parts.append(f"{qty}× {mat_name}")

            recycle_output = " + ".join(recycle_parts) if recycle_parts else "不可拆解"
            salvage_output = " + ".join(salvage_parts) if salvage_parts else "局内不可拆"

            ws_reqs = item_workshop_reqs.get(iid, [])
            q_reqs = item_quest_reqs.get(iid, [])

            if recycles and recycle_value > price * 1.05 and price > 0:
                fallback_action = "salvage"
            elif recycles and price == 0:
                fallback_action = "salvage"
            else:
                fallback_action = "sell"

            if ws_reqs or q_reqs or raw_type == "Blueprint" or raw_type == "Key":
                base_action = "keep"
            else:
                base_action = fallback_action

            if ov.get("baseAction"):
                base_action = ov["baseAction"]
            if ov.get("fallbackAction"):
                fallback_action = ov["fallbackAction"]

            if ov.get("tip"):
                tip = ov["tip"]
            else:
                tips = []
                if ws_reqs:
                    req_summary = "、".join(f"{r['workshopName']} Lv.{r['targetLevel']}(×{r['qty']})" for r in ws_reqs[:2])
                    tips.append(f"工坊升级刚需：{req_summary}。")
                if q_reqs:
                    tips.append(f"任务需求：{q_reqs[0]['questName']}(×{q_reqs[0]['qty']})。")
                if recycles and price > 0:
                    if recycle_value > price:
                        tips.append(f"回斯佩兰扎基地拆解总估值约 {recycle_value:,} 币，高于直接售卖（{price:,} 币）。")
                    else:
                        tips.append(f"直接售卖（{price:,} 币）收益高于基地拆解估值（约 {recycle_value:,} 币）。")
                if desc_zh and not tips:
                    tips.append(desc_zh)
                tip = " ".join(tips) or "常规地表搜刮物资。"

            primary_ws_req = sorted(ws_reqs, key=lambda x: x["targetLevel"])[0] if ws_reqs else None

            processed_items.append(
                {
                    "id": iid,
                    "nameZh": name_zh,
                    "nameEn": name_en,
                    "category": category,
                    "rawType": raw_type,
                    "rarity": rarity,
                    "price": price,
                    "weight": weight,
                    "valuePerKg": value_per_kg,
                    "baseAction": base_action,
                    "fallbackAction": fallback_action,
                    "recycleOutput": recycle_output,
                    "recycleValue": recycle_value,
                    "salvageOutput": salvage_output,
                    "workshopReq": primary_ws_req,
                    "allWorkshopReqs": ws_reqs,
                    "questReqs": q_reqs[:3],
                    "image": obj.get("imageFilename") or "",
                    "descZh": desc_zh,
                    "tip": tip,
                    "featured": bool(ov.get("featured", False)),
                    "cnVerified": bool(ov.get("cnVerified", False)),
                }
            )

        processed_items.sort(key=lambda x: (not x["featured"], -x["price"], x["nameEn"]))

        # 解析地图 maps.json
        maps_raw = load_json_file(tmp_dir / "maps.json")
        maps = []
        seen_maps = set()
        for m in maps_raw:
            mid = m.get("id")
            if mid in ("stella_montis_lower", "stella_montis_upper"):
                mid = "stella_montis"
            if not mid or mid in seen_maps or mid == "practice_range":
                continue
            seen_maps.add(mid)
            mov = map_overrides.get(mid, {})
            maps.append(
                {
                    "id": mid,
                    "nameZh": mov.get("nameZh") or pick_zh(m.get("name"), mid),
                    "nameEn": pick_en(m.get("name"), mid),
                    "unlockRuns": mov.get("unlockRuns", 0),
                    "duration": mov.get("duration", "30 分钟"),
                    "difficulty": mov.get("difficulty", "标准"),
                    "accent": mov.get("accent", "#4CC3D9"),
                    "summary": mov.get("summary", "地表探索区域，搜集物资并安全撤离。"),
                    "keySpots": mov.get("keySpots", ["高价值物资区", "常规撤离点"]),
                    "image": m.get("image") or "",
                    "cnVerified": bool(mov.get("cnVerified", False)),
                }
            )

        # 解析 ARC 敌人 bots.json
        bots_raw = load_json_file(tmp_dir / "bots.json")
        bots = []
        for b in bots_raw:
            bid = b.get("id")
            bov = bot_overrides.get(bid, {})
            threat_en = str(b.get("threat") or "Moderate").lower()
            threat_level = "boss" if threat_en in ("extreme", "boss") or bid == "arc_queen" else (
                "high" if threat_en in ("critical", "high") else "normal"
            )
            drops_zh = []
            for did in b.get("drops") or []:
                d_obj = raw_items.get(did)
                drops_zh.append(pick_zh(d_obj.get("name"), did) if d_obj else did)

            bots.append(
                {
                    "id": bid,
                    "nameZh": bov.get("nameZh") or b.get("name", bid).title(),
                    "nameEn": b.get("name", bid),
                    "threat": bov.get("threatZh") or b.get("threat", "常规"),
                    "threatLevel": threat_level,
                    "weakpoint": b.get("weakness") or "亮黄色外露部件 / 推进器关节",
                    "drops": drops_zh[:5],
                    "tactic": bov.get("tacticZh") or b.get("description") or "优先瞄准亮黄色弱点部位输出。",
                    "image": b.get("image") or "",
                    "destroyXp": b.get("destroyXp") or 0,
                }
            )

        threat_order = {"boss": 0, "high": 1, "normal": 2}
        bots.sort(key=lambda x: (threat_order.get(x["threatLevel"], 9), -x["destroyXp"]))

        output = {
            "meta": {
                "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
                "upstreamRepo": "RaidTheory/arcraiders-data",
                "cnOverlayVersion": overrides.get("_meta", {}).get("lastVerified", ""),
                "stats": {
                    "items": len(processed_items),
                    "workshops": len(workshops),
                    "maps": len(maps),
                    "bots": len(bots),
                    "cnVerifiedItems": sum(1 for i in processed_items if i["cnVerified"]),
                },
            },
            "items": processed_items,
            "workshops": workshops,
            "maps": maps,
            "bots": bots,
            "eventSchedules": overrides.get("eventSchedules", []),
        }

        OUTPUT_PATH.write_text(json.dumps(output, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        size_kb = OUTPUT_PATH.stat().st_size / 1024
        print(f"[4/4] 生成成功 -> {OUTPUT_PATH} ({size_kb:.1f} KB)")
        print(f"      统计: {output['meta']['stats']}")
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


if __name__ == "__main__":
    main()
