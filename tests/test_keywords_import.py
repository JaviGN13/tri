from openpyxl import Workbook
from sqlalchemy import select

from tri.db.models import Keyword
from tri.db.session import get_session, init_db
from tri.imports.keywords import import_keywords


def _xlsx(path, rows):
    wb = Workbook()
    ws = wb.active
    ws.title = "Repositorio"
    ws.append(["Keyword", "Categoría", "Subcategoría", "Intención de compra", "Tipo de keyword", "Principal del grupo",
               "Score demanda (proxy)", "Prioridad"])
    for r in rows:
        ws.append(r)
    wb.save(path)


def test_import_updates_by_keyword_and_keeps_removed_ones_inactive(tmp_path):
    url = f"sqlite:///{tmp_path / 'k.db'}"
    f = tmp_path / "k.xlsx"
    _xlsx(f, [["Router WiFi 6", "Redes", "Routers WiFi", "Consideración", "Genérica", "Sí", 37, "A"],
              ["camara wifi exterior", "Hogar inteligente", "Cámaras de vigilancia", "Transaccional", "Genérica", "No", None, "B"],
              ["router wifi 6", "Redes", "Routers WiFi", None, None, None, None, "A"]])
    res = import_keywords(f, url)
    assert (res["keywords"], res["added"], res["priority_A"]) == (2, 2, 1)
    _xlsx(f, [["router wifi 6", "Redes", "Routers WiFi", "Consideración", "Genérica", "Sí", 40, "B"]])
    res = import_keywords(f, url)
    assert (res["updated"], res["deactivated"]) == (1, 1)
    init_db(url)
    db = get_session()
    rows = {k.keyword: k for k in db.scalars(select(Keyword))}
    assert rows["router wifi 6"].priority == "B" and rows["router wifi 6"].demand_score == 40
    assert rows["router wifi 6"].is_group_main is True and rows["camara wifi exterior"].active is False
