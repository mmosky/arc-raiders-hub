#!/usr/bin/env python3
"""
《弧光猎人》(ARC Raiders) 双层数据自动同步与「留/卖/拆」决策计算管线

架构：
1. 上游底表：从 RaidTheory/arcraiders-data（国际服开源全量 JSON，自带官方 zh-CN）下载最新快照
2. 国服覆盖层：合并 data/cn-overrides.json（国服译名、价格、重量、工坊升级用量与地图提示）
3. 自动决策引擎：交叉遍历所有工坊升级表 + 任务需求 + 基地拆解估值 vs 直接售价，自动计算留/卖/拆结论
4. 输出产物：data/generated-data.json（直接供前端零构建加载）
"""

import json
import re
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
    "Trinket": "饰品",
    "Basic Material": "基础材料",
    "Topside Material": "地表材料",
    "Refined Material": "精炼材料",
    "Advanced Material": "高级材料",
    "Nature": "自然采集",
    "Quick Use": "快速道具",
    "Key": "钥匙",
    "Blueprint": "蓝图",
    "Weapon": "武器",
    "Assault Rifle": "突击步枪",
    "Battle Rifle": "战斗步枪",
    "Sniper Rifle": "狙击步枪",
    "Pistol": "手枪",
    "Shotgun": "霰弹枪",
    "SMG": "冲锋枪",
    "LMG": "轻机枪",
    "Special": "特殊武器",
    "Hand Cannon": "大口径手枪",
    "Modification": "改装件",
    "Ammunition": "弹药",
    "Augment": "强化",
    "Shield": "护盾",
    "Misc": "其他物资",
}

AREA_NAMES = {
    "ARC": "ARC 掉落", "Exodus": "离巢设施", "Residential": "住宅区",
    "Nature": "野外采集", "Security": "安保区", "Industrial": "工业区",
    "Mechanical": "机械区", "Medical": "医疗区", "Electrical": "电气区",
    "Technological": "科技区", "Commercial": "商业区", "Old World": "旧世界遗迹",
    "Raider": "奇袭者",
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
    upgrades = overrides["workshopUpgrades"]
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

        if not raw_items:
            raise ValueError("物资数据为空")
        if item_overrides.keys() - raw_items.keys():
            raise ValueError("国服物品修正缺少对应的基础物品，请核对 ID")

        def localized_name(item_id):
            name = item_overrides.get(item_id, {}).get("nameZh")
            if name:
                return name
            if item_id.endswith("_blueprint"):
                base = item_id[:-len("_blueprint")]
                if base in raw_items:
                    return localized_name(base) + "蓝图"
            return pick_zh(raw_items.get(item_id, {}).get("name"), item_id)

        # 物资、蓝图、配方、工作台和掉落共用同一套名称。
        names = {iid: localized_name(iid) for iid in raw_items}
        display_names = set(names.values())

        def item_name(item_id):
            return names.get(item_id, item_id)

        terms = overrides["descriptionTerms"]
        # 按完整词组替换一次，避免把 III 误当成 I，或再次改写译文。
        term_pattern = re.compile("|".join(map(re.escape, sorted(terms, key=len, reverse=True))))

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
                levels = ws.get("levels", [])
                max_level = ws.get("maxLevel")
                if ws_id in upgrades:
                    # 国服百科从已建好的 1 级开始。保留原有的未建造清单，单独标明来源。
                    plans = upgrades[ws_id]
                    max_level = max(map(int, plans))
                    levels = [lv for lv in levels if lv.get("level") == 1]
                    for target in range(2, max_level + 1):
                        materials = plans[str(target)]
                        if not materials or any(type(q) is not int or q <= 0 for q in materials.values()):
                            raise ValueError("国服工坊升级材料无效")
                        levels.append({"level": target, "requirementItemIds": [
                            {"itemId": iid, "quantity": qty} for iid, qty in materials.items()
                        ]})
                for lv in levels:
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
                        r_name = item_name(rid)
                        parsed_reqs.append({"itemId": rid, "name": r_name, "qty": qty})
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
                            "maxLevel": int(max_level or max(int(k) for k in levels_dict.keys())),
                            "cnUpgrades": ws_id in upgrades,
                            "levels": levels_dict,
                        }
                    )

        if upgrades.keys() - {w["id"] for w in workshops}:
            raise ValueError("国服工坊缺少对应的基础数据，请核对 ID")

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
        item_values = {
            iid: int(item_overrides.get(iid, {}).get("price", obj.get("value") or 0))
            for iid, obj in raw_items.items()
        }

        print("[3/4] 正在运行自动「留/卖/拆」决策引擎并叠加国服覆盖层...")
        processed_items = []
        for iid, obj in raw_items.items():
            ov = item_overrides.get(iid, {})
            if ov.get("cnAvailable") is False:
                continue

            name_zh = item_name(iid)
            name_en = pick_en(obj.get("name"), iid)
            aliases = ov.get("aliases", [])
            previous_name = pick_zh(obj.get("name"))
            # 同名的旧译不能抢占另一件物资的精确搜索结果。
            if "aliases" not in ov and previous_name and previous_name not in display_names:
                aliases = [previous_name]
            desc_zh = ov.get("descZh") or term_pattern.sub(
                lambda match: terms[match.group()], pick_zh(obj.get("description"))
            )
            desc_zh = re.sub(r"(适用于|可制作|可用于制作)([^。]+)$",
                             lambda m: m.group().replace("，", "、").replace(",", "、") + "。", desc_zh)
            raw_rarity = str(obj.get("rarity") or "Common").lower()
            rarity = RARITY_MAP.get(raw_rarity, "common")
            raw_type = obj.get("type") or "Misc"
            category = ov.get("category") or TYPE_ZH_MAP.get(raw_type, raw_type)
            price = item_values[iid]
            weight = float(ov.get("weight", obj.get("weightKg") or 0))
            value_per_kg = round(price / weight) if weight > 0 and price > 0 else price

            recycles = obj.get("recyclesInto") or {}
            salvages = obj.get("salvagesInto") or {}
            recycle_parts = []
            recycle_value = 0
            for mat_id, qty in recycles.items():
                mat_name = item_name(mat_id)
                recycle_parts.append(f"{qty}× {mat_name}")
                recycle_value += item_values.get(mat_id, 0) * int(qty)

            salvage_parts = []
            for mat_id, qty in salvages.items():
                mat_name = item_name(mat_id)
                salvage_parts.append(f"{qty}× {mat_name}")

            recycle_output = " + ".join(recycle_parts) if recycle_parts else "不可拆解"
            salvage_output = " + ".join(salvage_parts) if salvage_parts else "局内不可拆"

            ws_reqs = item_workshop_reqs.get(iid, [])
            q_reqs = item_quest_reqs.get(iid, [])

            if recycles and recycle_value > price:
                fallback_action = "salvage"
            else:
                fallback_action = "sell"

            if ws_reqs or q_reqs or obj.get("questItem") or raw_type in ("Blueprint", "Key"):
                base_action = "keep"
            else:
                base_action = fallback_action

            if ov.get("baseAction"):
                base_action = ov["baseAction"]
            if ov.get("fallbackAction"):
                fallback_action = ov["fallbackAction"]

            primary_ws_req = sorted(ws_reqs, key=lambda x: x["targetLevel"])[0] if ws_reqs else None
            areas = [AREA_NAMES.get(v, v) for v in (obj.get("foundIn") or "").split(", ") if v]
            benches = obj.get("craftBench") or []
            if isinstance(benches, str):
                benches = [benches]

            processed_items.append(
                {
                    "id": iid,
                    "nameZh": name_zh,
                    "nameEn": name_en,
                    **({"aliases": aliases} if aliases else {}),
                    **({"cnPrice": True} if "price" in ov else {}),
                    **({"cnWeight": True} if "weight" in ov else {}),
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
                    "recyclesInto": recycles,
                    "salvagesInto": salvages,
                    "stackSize": obj.get("stackSize"),
                    "areas": areas,
                    "recipe": obj.get("recipe") or {},
                    "craftBenches": benches,
                    "craftLevel": obj.get("stationLevelRequired"),
                    "craftQuantity": obj.get("craftQuantity") or 1,
                    "workshopReq": primary_ws_req,
                    "allWorkshopReqs": ws_reqs,
                    "questReqs": q_reqs,
                    "questItem": bool(obj.get("questItem")),
                    "image": obj.get("imageFilename") or "",
                    "descZh": desc_zh,
                    "tip": ov.get("tip", ""),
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
                    "summary": mov.get("summary", ""),
                    "keySpots": mov.get("keySpots", []),
                    "finds": mov.get("finds", []),
                    "image": m.get("image") or "",
                    "cnVerified": bool(mov.get("cnVerified", False)),
                }
            )

        # 解析 ARC 敌人 bots.json
        bots_raw = load_json_file(tmp_dir / "bots.json")
        portraits = {
            p.stem: f"./assets/bots/{p.name}"
            for p in (ROOT / "assets" / "bots").glob("arc_*.webp")
            if p.is_file() and not p.is_symlink()
        }
        bots = []
        for b in bots_raw:
            bid = b.get("id")
            bov = bot_overrides.get(bid, {})
            threat_en = str(b.get("threat") or "Moderate").lower()
            threat_level = "boss" if threat_en in ("extreme", "boss") or bid == "arc_queen" else (
                "high" if threat_en in ("critical", "high") else "normal"
            )
            bots.append(
                {
                    "id": bid,
                    "nameZh": bov.get("nameZh") or b.get("name", bid).title(),
                    "nameEn": b.get("name", bid),
                    "threat": bov.get("threatZh") or b.get("threat", "常规"),
                    "threatLevel": threat_level,
                    "weakpoint": bov.get("weakpointZh") or b.get("weakness") or "",
                    "drops": [item_name(did) for did in b.get("drops", [])],
                    "dropIds": b.get("drops", []),
                    "tactic": bov.get("tacticZh") or b.get("description") or "优先瞄准亮黄色弱点部位输出。",
                    "image": portraits.get(bid) or b.get("image") or "",
                    "destroyXp": b["destroyXp"],
                    "lootXp": b["lootXp"],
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
            "eventTips": overrides["eventTips"],
        }

        OUTPUT_PATH.write_text(json.dumps(output, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        size_kb = OUTPUT_PATH.stat().st_size / 1024
        print(f"[4/4] 生成成功 -> {OUTPUT_PATH} ({size_kb:.1f} KB)")
        print(f"      统计: {output['meta']['stats']}")
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


if __name__ == "__main__":
    main()
