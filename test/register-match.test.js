import { test } from "node:test";
import assert from "node:assert/strict";
import { matchByAddress, matchNearby, nameKey, namesMatch } from "../scripts/lib/register-match.js";
import { namedPlaces } from "../scripts/lib/named-places.js";
import { rect, street } from "./helpers.js";

test("samma ställe med olika stavning känns igen", () => {
  assert.equal(namesMatch("Kafé Rost", "Café Rost"), "exact");
  assert.equal(namesMatch("El Sotano", "El Sótano"), "exact");
  assert.equal(namesMatch("Hygge", "Hygge Mat & Bar"), "prefix");
  assert.equal(namesMatch("Ölkaféet", "Ölcafeet"), "typo");
  assert.equal(namesMatch("Ukrainian Beer Bar", "Ukranian Beer Bar"), "typo");
});

test("olika ställen blandas inte ihop", () => {
  assert.equal(namesMatch("Bullen", "Bulten"), "typo"); // därför krävs samma dörr, se nedan
  assert.equal(namesMatch("Lilla Torg", "Stora Torg"), null);
  assert.equal(namesMatch("Pizzeria", "Restaurang"), null); // bara ord som alla har
  assert.notEqual(nameKey("Bär"), nameKey("Bar Bor")); // ä är inte a
});

test("namnet får stå inne i det andra, om det säger något", () => {
  assert.equal(namesMatch("Hollandia", "Konditori Hollandia"), "part");
  assert.equal(namesMatch("Grappa, Restaurang", "La Grappa"), "part");
  assert.equal(namesMatch("Elite Hotel Savoy/Bishops Arms", "The Bishops Arms"), "part");
  assert.equal(namesMatch("Restaurang BYN", "Byn Matbar"), "prefix");
  assert.equal(namesMatch("House of Soul", "Grill House"), null);
  assert.equal(namesMatch("Aiko Sushi", "Sushi Bar"), null); // sushi har många
  assert.equal(namesMatch("Best Western Hotel Royal", "Bistro Royal"), null);
});

test("adressen avgör när registret saknar position", () => {
  const register = [{ id: "r1", name: "Hollandia", address: "Södra Förstadsgatan   8" }];
  const osm = (address, id = "o1") => ({ id, name: "Konditori Hollandia", address, x: 0, y: 0 });
  const away = (m) => () => m;
  assert.equal(matchByAddress(register, [osm("Södra Förstadsgatan 8")], away(null)).get("r1"), "o1");
  assert.equal(matchByAddress(register, [osm("Södra Förstadsgatan 80")], away(0)).size, 0);
  assert.equal(matchByAddress(register, [osm("Baltzarsgatan 8")], away(0)).size, 0);
  assert.equal(matchByAddress(register, [osm("")], away(20)).get("r1"), "o1");
  assert.equal(matchByAddress(register, [osm("")], away(200)).size, 0);
  assert.equal(matchByAddress(register, [osm("")], away(null)).size, 0);
  // Två lika troliga: hellre ingen träff än fel.
  assert.equal(matchByAddress(register, [osm("", "o1"), osm("", "o2")], away(20)).size, 0);
});

const at = (id, name, x, address = "") => ({ id, name, address, x, y: 0 });

test("ett snarlikt namn räcker bara vid samma dörr", () => {
  const register = [at("r1", "Bullen", 0, "Storgatan 35")];
  assert.equal(matchNearby(register, [at("o1", "Bulten", 70, "Storgatan 41")]).size, 0);
  assert.equal(matchNearby(register, [at("o1", "Bulten", 100, "")]).size, 0);
  assert.equal(matchNearby(register, [at("o1", "Bulten", 20, "")]).get("r1"), "o1");
  assert.equal(matchNearby(register, [at("o1", "Bulten", 200, "Storgatan 35")]).get("r1"), "o1");
});

test("ett OSM-ställe får högst en registerrad, och exakt namn går först", () => {
  const out = matchNearby([at("r1", "Hygge Vin", 0), at("r2", "Hygge", 30)], [at("o1", "Hygge", 10)]);
  assert.deepEqual([...out], [["r2", "o1"]]);
});

test("avståndet till en adress gäller gata, torg eller park", () => {
  const distance = namedPlaces({
    street: [street("Storgatan", 0, 0, 100, 0)],
    square: [{ name: "Lilla torg", rings: [rect(200, 0, 240, 40)] }],
    park: [{ name: null, rings: [rect(500, 0, 600, 90)] }],
  });
  assert.equal(distance("Storgatan 12 B", 50, 30), 30);
  assert.equal(distance("Lilla Torg   5", 220, 20), 0);
  assert.equal(distance("Lilla Torg, paviljongen", 250, 20), 10);
  assert.equal(distance("Annan väg 3", 0, 0), null);
  assert.equal(distance("", 0, 0), null);
});
