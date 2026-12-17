"""Keyword repository (Excel, sheet "Repositorio") → table `keywords`.

Reads the values Excel cached for formula columns (score, priority). Re-import updates by keyword; keywords that
are no longer in the file stay in the table with active = False. Data goes only to the configured database
(TRI_DATABASE_URL = Supabase): the repository is public, so the file and its rows are never committed.
"""
from __future__ import annotations

from pathlib import Path

from openpyxl import load_workbook
from sqlalchemy import select

from tri.db.models import Keyword, utcnow
from tri.db.session import get_session, init_db

COLUMNS = {  # header in the Excel → model field
    "Keyword": "keyword", "Categoría": "category", "Subcategoría": "subcategory", "Tipo de producto": "product_type",
    "Característica": "feature", "Caso de uso": "use_case", "Intención de compra": "intent",
    "Tipo de keyword": "keyword_type", "Grupo sinónimos": "synonym_group", "Principal del grupo": "is_group_main",
    "Score demanda (proxy)": "demand_score", "Prioridad": "priority", "Uso recomendado": "recommended_use",
}


def read_keywords(path: Path) -> list[dict]:
    wb = load_workbook(path, read_only=True, data_only=True)
    if "Repositorio" not in wb.sheetnames:
        raise ValueError('El Excel no tiene la hoja "Repositorio"')
    rows = wb["Repositorio"].iter_rows(values_only=True)
    header = [str(h).strip() if h is not None else "" for h in next(rows)]
    missing = [h for h in ("Keyword", "Subcategoría", "Prioridad") if h not in header]
    if missing:
        raise ValueError(f"Faltan columnas en la hoja Repositorio: {', '.join(missing)}")
    idx = {field: header.index(col) for col, field in COLUMNS.items() if col in header}
    out, seen = [], set()
    for r in rows:
        kw = r[idx["keyword"]]
        if not kw or not str(kw).strip():
            continue
        kw = " ".join(str(kw).split()).lower()
        if kw in seen:
            continue
        seen.add(kw)
        row = {f: r[i] for f, i in idx.items()}
        row["keyword"] = kw
        if "is_group_main" in row:
            row["is_group_main"] = str(row["is_group_main"] or "").strip().lower() in ("sí", "si", "yes", "true", "1")
        if "demand_score" in row:
            try:
                row["demand_score"] = float(row["demand_score"]) if row["demand_score"] not in (None, "") else None
            except (TypeError, ValueError):
                row["demand_score"] = None   # formula never calculated by Excel: left empty, not invented
        if "priority" in row:
            p = str(row["priority"] or "").strip().upper()
            row["priority"] = p if p in ("A", "B", "C") else None
        for k, v in row.items():
            if isinstance(v, str):
                row[k] = v.strip() or None
        out.append(row)
    return out


def import_keywords(path: Path, db_url: str | None = None) -> dict:
    rows = read_keywords(path)
    init_db(db_url)
    db = get_session()
    existing = {k.keyword: k for k in db.scalars(select(Keyword))}
    added = updated = 0
    now = utcnow()
    for row in rows:
        k = existing.pop(row["keyword"], None)
        if k is None:
            db.add(Keyword(**row, source_file=path.name, active=True, imported_at=now))
            added += 1
        else:
            for f, v in row.items():
                setattr(k, f, v)
            k.source_file, k.active, k.imported_at = path.name, True, now
            updated += 1
    for k in existing.values():
        k.active = False
    db.commit()
    return {"file": path.name, "keywords": len(rows), "added": added, "updated": updated,
            "deactivated": len(existing), "priority_A": sum(r.get("priority") == "A" for r in rows)}
