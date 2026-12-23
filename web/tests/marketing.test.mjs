import test from "node:test";
import assert from "node:assert/strict";
import { KINDS, applyOps, attention, dataCopy, emptyMarketing, filterDisplays, filterStores, fullRow, loadMarketing, missingModels, modelStock, planAssign, planDisplayStatus, planInventory, planMove, planRemove, planRestore, planSave,
  planStock, planUnits, productOf, sum } from "../js/data/marketing.js";
import { cells, planImport, readDate } from "../js/data/marketingImport.js";

const NOW = "2026-12-23";
const base = () => ({ ...emptyMarketing(),
  stores: [{ id: "s1", retailer: "El Corte Inglés", name: "Castellana", city: "Madrid", visit_frequency: "monthly", last_visit: "2026-11-01", last_inventory: null },
    { id: "s2", retailer: "FNAC", name: "Callao", city: "Madrid", visit_frequency: "none" }],
  models: [{ id: "m1", model: "Deco X55", brand: "TP-Link", retailers: ["El Corte Inglés"] }, { id: "m2", model: "Tapo C260", brand: "Tapo", retailers: ["El Corte Inglés"] }],
  projects: [{ id: "p1", name: "Isla Tapo", phase: "rollout" }],
  displays: [{ id: "d1", project_id: "p1", store_id: "s1", status: "pending", planned_date: "2026-12-01" }],
  dummies: [{ id: "u1", model_id: "m1", store_id: null, units: 10, status: "ok" }] });

/** Applies operations to the data as the database would: insert or update by id, keep the active rows, one line per place. */
function apply(m, ops) {
  const next = structuredClone(m);
  for (const { table, rows } of ops) {
    for (const r of rows) {
      const i = next[table].findIndex((x) => x.id === r.id);
      if (i >= 0) next[table][i] = r; else next[table].push(r);
      if (table === "dummies") {
        const keys = next.dummies.filter((d) => d.active !== false).map((d) => [d.model_id, d.store_id || "", d.status].join());
        assert.equal(new Set(keys).size, keys.length, "one line per model, place and status after every row");
      }
    }
    next[table] = next[table].filter((r) => r.active !== false);
  }
  return next;
}
const lines = (m) => m.dummies.map((d) => [d.model_id, d.store_id, d.status, d.units]);

test("moving units keeps the total and joins the line that is already there", () => {
  let m = base();
  m = apply(m, planMove(m, "u1", { units: 4, store_id: "s1", status: "ok", moved_on: NOW }).ops);
  assert.deepEqual(lines(m), [["m1", null, "ok", 6], ["m1", "s1", "ok", 4]]);
  m = apply(m, planMove(m, "u1", { units: 6, store_id: "s1", status: "ok", moved_on: NOW }).ops);
  assert.deepEqual(lines(m), [["m1", "s1", "ok", 10]]);
  const id = m.dummies[0].id;
  assert.equal(planMove(m, id, { units: 11, store_id: "", status: "ok" }).error, "Indica entre 1 y 10 unidades.");
  assert.ok(planMove(m, id, { units: 1, store_id: "s1", status: "ok" }).error);
});

test("packs are counted in loose units and the same model is never created twice", () => {
  let m = base();
  m = apply(m, planUnits(m, { model: "deco x55 (2 Pack)", units: "3", status: "ok", store_id: "" }, NOW).ops);
  assert.deepEqual(lines(m), [["m1", null, "ok", 16]]);
  const plan = planUnits(m, { model: "Tapo L630", brand: "Tapo", units: "2", status: "ok", store_id: "" }, NOW);
  assert.deepEqual(plan.ops.map((o) => o.table), ["models", "movements", "dummies"]);
  m = apply(m, plan.ops);
  assert.equal(m.models.at(-1).model, "Tapo L630");
  assert.ok(planUnits(m, { model: "C260", units: "1,5" }).error);
  assert.ok(planUnits(m, { model: "C260", units: "" }).error);
});

test("inventory: sets what was counted, leaves the rest and dates the store", () => {
  let m = base();
  m = apply(m, planInventory(m, "s1", NOW, [{ model_id: "m1", status: "ok", units: 2 }, { model_id: "m1", status: "damaged", units: 1 }]).ops);
  assert.equal(m.stores[0].last_inventory, NOW);
  assert.equal(sum(m.dummies.filter((d) => !d.store_id)), 10);
  assert.deepEqual(missingModels(m, m.stores[0]).map((x) => x.model), ["Tapo C260"]);
  m = apply(m, planInventory(m, "s1", NOW, [{ model_id: "m1", status: "damaged", units: 0 }]).ops);
  assert.deepEqual(lines(m), [["m1", null, "ok", 10], ["m1", "s1", "ok", 2]]);
  assert.ok(planInventory(m, "s1", NOW, []).error);
  assert.ok(planInventory(m, "s1", NOW, [{ model_id: "m1", status: "ok", units: -1 }]).error);
  const row = modelStock(m).find((r) => r.model.id === "m1");
  assert.deepEqual([row.total, row.warehouse, row.stores, row.replace], [12, 10, 2, 0]);
});

test("forms: names are unique, links are https and installing fills in the date", () => {
  const m = base();
  assert.ok(planSave(m, "stores", { retailer: "el corte ingles", name: "CASTELLANA" }).error);
  assert.equal(planSave(m, "stores", { retailer: "PC Componentes", name: "Murcia" }).ops[0].rows[0].retailer, "PcComponentes");
  assert.ok(planSave(m, "models", { model: "C260" }).error);
  assert.ok(planSave(m, "displays", { project_id: "p1", store_id: "s1" }).error);
  assert.ok(planSave(m, "actions", { name: "x", retailer: "FNAC", url: "javascript:alert(1)" }).error);
  assert.ok(planSave(m, "actions", { name: "x", retailer: "FNAC", start_date: "2026-12-02", end_date: "2026-12-01" }).error);
  const { ops, id } = planSave(m, "projects", { id: null, name: " Nuevo " });
  assert.deepEqual([ops[0].rows[0].id, ops[0].rows[0].name, ops[0].rows[0].phase], [id, "Nuevo", "design"]);
  assert.equal(planDisplayStatus(m, ["d1"], "installed", NOW).ops[0].rows[0].installed_date, NOW);
  assert.deepEqual(planDisplayStatus(m, ["d1"], "pending").ops, []);
  assert.deepEqual(planAssign(m, "p1", ["s1", "s2"], "").ops[0].rows.map((r) => r.store_id), ["s2"]);
});

test("removing keeps the rows as inactive, and undo brings them back", () => {
  const m = base();
  assert.ok(planRemove(m, "stores", "s1").error);
  assert.ok(planRemove(m, "models", "m1").error);
  const plan = planRemove(m, "projects", "p1");
  assert.equal(plan.children, 1);
  const gone = apply(m, plan.ops);
  assert.deepEqual([gone.projects.length, gone.displays.length], [0, 0]);
  const back = apply(gone, plan.undo);
  assert.deepEqual([back.projects.length, back.displays.length], [1, 1]);
});

test("what needs attention, with the filter that shows it", () => {
  const m = base();
  m.actions = [{ id: "a1", name: "Navidad", retailer: "FNAC", status: "running", end_date: "2026-12-20" }];
  const list = attention(m, NOW);
  assert.deepEqual(list.map((x) => x.text), ["Displays con la fecha pasada", "Acciones con la fecha de fin pasada", "Visitas de GPV vencidas"]);
  assert.equal(filterDisplays(m, list[0].params, NOW).length, 1);
  assert.deepEqual(filterStores(m, list[2].params, NOW).map((s) => s.id), ["s1"]);
});

test("import: reads Excel cells and real dates", () => {
  assert.deepEqual(cells('a\tb\n"x\ty"\t"di ""hola"""\n\n'), [["a", "b"], ["x\ty", 'di "hola"']]);
  assert.deepEqual([readDate("1/12/26"), readDate("2026-02-30"), readDate("31-04-2026"), readDate("mañana")], ["2026-12-01", null, null, null]);
});

test("import of dummies: creates what is missing, adds packs and repeats, and says what fails", () => {
  const m = base();
  const p = planImport(m, "dummies", "Producto\tUds\tCuenta\tTienda\nDeco X55 2-pack\t5\tFNAC\tCallao\nDeco X55\t1\tFNAC\tCallao\nTapo P100\t1.200\t\t\nTapo P100\t2,5\t\t\nC260\t1\t\tNo existe\nC260\t1\tFNAC\tXanadú");
  const m2 = apply(m, p.ops);
  assert.deepEqual(lines(m2).slice(1).map((l) => l[3]), [11, 1200, 1]);
  assert.deepEqual([p.models, p.stores, p.created, p.updated], [["Tapo P100"], ["Xanadú"], 3, 0]);
  assert.equal(p.warnings.filter((w) => w.includes("no se importa")).length, 2);
  const again = planImport(m2, "dummies", "Modelo;Unidades\nTapo P100;7");
  assert.deepEqual([again.created, again.updated, again.ops.length], [0, 1, 1]);
  assert.match(planImport(m, "dummies", "Modelo\nX").error, /Unidades/);
});

test("import again updates only what the file brings", () => {
  const m = base();
  const p = planImport(m, "stores", "Cuenta;Tienda;Frecuencia;Última visita\nEl Corte Ingles;castellana;Trimestral;\n");
  assert.equal(p.updated, 1);
  const s = apply(m, p.ops).stores[0];
  assert.deepEqual([s.id, s.city, s.visit_frequency, s.last_visit], ["s1", "Madrid", "quarterly", "2026-11-01"]);
  const d = planImport(m, "displays", "Proyecto;Tienda;Estado\nIsla Tapo;Castellana;Instalado\nIsla Deco;Callao;Raro");
  assert.deepEqual([d.created, d.updated, d.projects], [1, 1, ["Isla Deco"]]);
});

test("a copy loads into an empty module with the same content, and only there", () => {
  const m = base();
  const text = JSON.stringify(dataCopy(m));
  const p = planRestore(emptyMarketing(), text);
  assert.deepEqual(JSON.parse(JSON.stringify(dataCopy(apply(emptyMarketing(), p.ops), "x"))), JSON.parse(JSON.stringify(dataCopy(m, "x"))));
  assert.ok(planRestore(m, text).error);
  assert.ok(planRestore(emptyMarketing(), "{}").error);
  assert.ok(planRestore(emptyMarketing(), "no").error);
});

test("dummy models lead to their product, also from the retail TC name", () => {
  const cat = { products: [{ id: 1, model: "Tapo C220", aliases: ["Tapo TC72"] }, { id: 2, model: "TL-WPA7617 KIT", aliases: [] }] };
  assert.deepEqual([productOf(cat, "Tapo TC72")?.id, productOf(cat, "TL-WPA7617 Kit")?.id, productOf(cat, "Otro")], [1, 2, undefined]);
});

test("loading tells missing tables from an error, and saving sends every column", async () => {
  const quiet = console.warn; console.warn = () => {};
  assert.equal((await loadMarketing(async () => { throw new Error("Could not find the table 'public.marketing_stores' in the schema cache"); })).error, "missing");
  assert.equal((await loadMarketing(async () => { throw new Error("Failed to fetch"); })).error, "Failed to fetch");
  console.warn = quiet;
  const ok = await loadMarketing(async () => [{ id: "1", active: true }, { id: "2", active: false }]);
  assert.ok(KINDS.every((k) => ok[k].length === 1));
  const sent = [];
  const client = (error) => ({ from: (t) => ({ upsert: async (rows, o) => { sent.push([t, rows, o.onConflict]); return { error }; } }) });
  await applyOps(client(null), [{ table: "stores", rows: [fullRow("stores", { retailer: "FNAC", name: "A" })] }]);
  assert.equal(sent[0][0], "marketing_stores");
  assert.equal(sent[0][1][0].city, null);
  assert.ok(sent[0][1][0].updated_at);
  await assert.rejects(applyOps(client({ code: "23505", message: "duplicate" }), [{ table: "stores", rows: [] }]), /Alguien ha guardado/);
});

test("units out: need a recipient, leave the warehouse, are noted, and undo gives them back", () => {
  let m = base();
  assert.match(planStock(m, { model_id: "m1", out: true, units: 3, recipient: " " }).error, /a quién/);
  assert.match(planStock(m, { model_id: "m1", out: true, units: 11, recipient: "Evento" }).error, /10 unidades/);
  assert.match(planStock(m, { model_id: "m1", out: true, units: 0, recipient: "Evento" }).error, /entero/);
  const p = planStock(m, { model_id: "m1", out: true, units: 3, recipient: "Evento Barcelona" }, NOW);
  m = apply(m, p.ops);
  assert.deepEqual(lines(m), [["m1", null, "ok", 7]]);
  assert.deepEqual(m.movements.map((x) => [x.model_id, x.units, x.recipient, x.moved_on]), [["m1", -3, "Evento Barcelona", NOW]]);
  m = apply(m, planStock(m, { model_id: "m1", out: false, units: 5 }, NOW).ops);   // somebody adds units before the undo
  m = apply(m, p.undo(m).ops);
  assert.deepEqual(lines(m), [["m1", null, "ok", 15]]);
  assert.deepEqual(m.movements.map((x) => x.units), [5]);
});

test("units out for one of our stores are now in that store", () => {
  let m = base();
  const p = planStock(m, { model_id: "m1", out: true, units: 10, recipient: "el corte inglés · castellana · madrid" }, NOW);
  m = apply(m, p.ops);
  assert.deepEqual(lines(m), [["m1", "s1", "ok", 10]]);
  assert.equal(m.movements[0].recipient, "El Corte Inglés · Castellana · Madrid");
  assert.match(p.undo(apply(m, planMove(m, m.dummies[0].id, { units: 5, store_id: "s2", status: "ok", moved_on: NOW }).ops)).error, /a mano/);
  assert.deepEqual(lines(apply(m, p.undo(m).ops)), [["m1", null, "ok", 10]]);
});

test("the note of a movement is taken back when the stock cannot be saved", async () => {
  const saved = [];
  const client = { from: (t) => ({ upsert: async (rows) => { if (t === "marketing_dummies") return { error: { message: "x" } }; saved.push([t, rows[0].active]); return {}; } }) };
  await assert.rejects(applyOps(client, planStock(base(), { model_id: "m1", out: true, units: 1, recipient: "Ana" }).ops));
  assert.deepEqual(saved, [["marketing_movements", true], ["marketing_movements", false]]);
});

test("without the movements table yet the rest loads, and copies made before it still load", async () => {
  const m = await loadMarketing(async (t) => { if (t === "marketing_movements") throw new Error("Could not find the table 'public.marketing_movements'"); return []; });
  assert.ok(!m.error && m.noMovements);
  const old = dataCopy(base());
  delete old.movements;
  assert.equal(planRestore(emptyMarketing(), JSON.stringify(old)).error, undefined);
});
