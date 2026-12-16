import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const bundle = readFileSync(new URL('./Online.js', import.meta.url), 'utf8');

function readBlock(header, endMarker = '\n}\n') {
  const start = bundle.indexOf(header);
  assert.notEqual(start, -1);
  const end = bundle.indexOf(endMarker, start + header.length);
  assert.notEqual(end, -1);
  return bundle.slice(start, end);
}

test('body-size effects leave whitelisted boss sprites and picking bounds enlarged', () => {
  class Entity {
    static TYPE_MOB = 5;
    xSize = 5;
    ySize = 5;
    aura = { load() {} };
    set(pkt) { Object.assign(this, pkt); }
  }
  const entities = new Map();
  const entityManager = {
    get: gid => entities.get(gid),
    add: entity => entities.set(entity.GID, entity),
    getLife() {},
    _lastroMonsterHoverHp: { spawn() {} },
  };
  const sprite = { image: {}, size: [], offset: [], color: [], render() {} };
  const map = { effect: true };
  const { spawn, effect, draw, pick } = new Function('Entity', 'EntityManager', 'SpriteRenderer', 'Map_default', `
    const StatusState_default = { EffectState: { FALCON: 1, WUG: 2 } };
    const clanEmblems = {};
    const Renderer = { tick: 1 };
    const window = { innerWidth: 350, innerHeight: 350 };
    const gl_matrix_default = { vec2: { create: () => [] }, vec4: {
      create: () => [], transformMat4: (out, vector) => Object.assign(out, vector),
    } };
    ${readBlock('// Boss whitelist by monster class id', 'function updateEntityStyle(entity)')}
    ${readBlock('function onEntitySpam(pkt)')} }
    ${readBlock('function onEffect(pkt)')} }
    ${readBlock('function PrepareInit(callParams)')} }
    const EffectTable_default = { ${readBlock('    420: [', '    426: [')} };
    class EffectManager {
      ${readBlock('    static spam(EF_Init_Par)', '\n    }\n')} }
      ${readBlock('    static spamEffect(Params)', '\n    }\n')} }
    }
    ${readBlock('function renderLayer(layer, spr, pal, size, pos, type, isBlendModeOne)')} }
    let calculateBoundingRect;
    ${readBlock('  calculateBoundingRect = (function calculateBoundingRectClosure()', '\n  renderEntity =')}
    return { spawn: onEntitySpam, effect: onEffect, draw: renderLayer, pick: calculateBoundingRect };
  `)(Entity, entityManager, sprite, map);

  function assertSize(entity, size) {
    const layer = { index: 0, pos: [0, 0], scale: [1, 1], color: [1, 1, 1, 1] };
    const spr = { rgba_index: 0, frames: [{ width: 60, height: 70 }] };
    draw.call(entity, layer, spr, {}, 1, [0, 0], 'shadow');
    assert.deepEqual([sprite.xSize, sprite.ySize], [size, size]);
    entity.boundingRect = { x1: -30, x2: 30, y1: 35, y2: -35 };
    pick(entity);
    const { x1, x2, y1, y2 } = entity.boundingRect;
    assert.ok(Math.abs(x2 - x1 - 60 * size) < 1e-8);
    assert.ok(Math.abs(y2 - y1 - 70 * size) < 1e-8);
  }

  for (const [job, size] of [[1038, 12.5], [1039, 12.5], [1096, 10], [1002, 5], [1865, 5]]) {
    const pkt = { GID: job, objecttype: Entity.TYPE_MOB, position: [1, 1, 0], job, isBoss: 2 };
    spawn(pkt);
    const entity = entities.get(job);
    assertSize(entity, size);

    effect({ AID: job, effectID: 421 }); // Shrink the underlying entity with /effect on.
    assert.equal(entity.xSize, 2.5);
    assertSize(entity, size === 5 ? 2.5 : size);
    spawn(pkt);
    map.effect = false;
    effect({ AID: job, effectID: 423 });
    assert.equal(entity.xSize, 2.5);
    assertSize(entity, size === 5 ? 2.5 : size);
    map.effect = true;
  }
});

test('the automatic level aura skips monsters and still supports player aura settings', () => {
  const Entity = { TYPE_PC: 0, TYPE_MOB: 5 };
  const map = { aura: 2 };
  const constants = { EF_LEVEL99: 200, EF_LEVEL99_2: 201, EF_LEVEL99_3: 202 };
  const Aura = new Function('Entity', 'Map_default', 'EffectConst_default', `
    const __esmMin = init => init;
    const init_EffectConst = () => {}, init_Map = () => {}, init_Configs = () => {};
    const Configs = { getServer: () => null };
    ${readBlock('var _auraSettings, normalEffects, simpleEffects, Aura;', '\n//#endregion')}
    init_EntityAura();
    return Aura;
  `)(Entity, map, constants);
  const emitted = [];
  const removed = [];
  const effects = { spam: params => emitted.push(params.effectId), remove: (_, gid) => removed.push(gid) };
  const player = { objecttype: Entity.TYPE_PC, GID: 1, clevel: 99, isVisible: () => true };
  const monster = { ...player, objecttype: Entity.TYPE_MOB, GID: 2, clevel: 150 };
  const playerAura = new Aura(player);
  const monsterAura = new Aura(monster);

  playerAura.load(effects);
  monsterAura.load(effects);
  assert.deepEqual(emitted, [200, 201, 202]);
  map.aura = 1;
  playerAura.load(effects);
  monsterAura.load(effects);
  assert.deepEqual(emitted, [200, 201, 202, 202]);
  player.objecttype = Entity.TYPE_MOB;
  playerAura.load(effects);
  assert.deepEqual(removed, [1, 1]);
  assert.equal(playerAura.isLoaded, false);
  assert.equal(monsterAura.isLoaded, false);
});

test('barter lists expose the packet quota as the remaining stock count', () => {
  const start = bundle.indexOf('function getBarterRemaining(item)');
  assert.notEqual(start, -1);
  // Evaluate the helper in isolation to pin the unlimited sentinels.
  const fn = new Function(`${bundle.slice(start, bundle.indexOf('\n}\n', start) + 3)}; return getBarterRemaining;`)();
  assert.equal(fn({ amount: 5 }), 5);
  assert.equal(fn({ amount: 0 }), 0);
  assert.equal(fn({ amount: 0xffffffff }), 0);
  assert.equal(fn({}), 0);

  assert.match(
    bundle,
    /case NpcStore\.Type\.BARTER_MARKET:\s*case NpcStore\.Type\.BARTER_MARKET_EXTENDED:[\s\S]{0,260}items\[i\]\.count =\s*items\[i\]\.count \|\| getBarterRemaining\(items\[i\]\) \|\| Infinity;/
  );
  assert.equal((bundle.match(/title="\$\{_escapeHTML\(formatBarterTitle\(item\)\)\}"/g) || []).length, 2);
});

test('a shorter skill cast never replaces a longer cast bar still in progress', () => {
  const start = bundle.indexOf('function shouldKeepCurrentCast(');
  assert.notEqual(start, -1);
  const keep = new Function(`${bundle.slice(start, bundle.indexOf('\n}\n', start) + 3)}; return shouldKeepCurrentCast;`)();
  const now = 10000;
  const casting = { display: true, tick: now - 500, delay: 3000 }; // 2.5 s left
  assert.equal(keep(casting, 300, now), true);
  assert.equal(keep(casting, 2500, now), false);
  assert.equal(keep(casting, 4000, now), false);
  assert.equal(keep({ ...casting, display: false }, 300, now), false);
  assert.equal(keep({ display: true, tick: now - 4000, delay: 3000 }, 300, now), false); // expired, not yet rendered away

  const handler = bundle.slice(bundle.indexOf('function onEntityCastSkill(pkt)'));
  assert.match(
    handler.slice(0, 1200),
    /if \(!hideCastBar && !shouldKeepCurrentCast\(srcEntity\.cast, pkt\.delayTime, Date\.now\(\)\)\)\s*srcEntity\.cast\.set\(pkt\.delayTime\);/
  );
});
