'use strict'

const test = require('brittle')
const fs = require('fs')
const path = require('path')
const { setTimeout: sleep } = require('timers/promises')
const { loadHbmConfig } = require('../../workers/lib/hbm')
const WrkPsuMinerPartRack = require('../../workers/psu.miner_part.rack.inventory.wrk')
const WrkHashboardMinerPartRack = require('../../workers/hashboard.miner_part.rack.inventory.wrk')
const WrkControllerMinerPartRack = require('../../workers/controller.miner_part.rack.inventory.wrk')

const hbmBlock = JSON.parse(
  fs.readFileSync(path.join(__dirname, '../../config/global.config.json.example'), 'utf8')
).hbm

const TANK = 'acme.container'

function newRack (Worker, { hbm = hbmBlock, writeDelayMs = 0 } = {}) {
  const rack = Object.create(Worker.prototype)
  const stored = new Map()
  rack.ctx = { slave: false }
  rack.mem = { things: {}, reservedCodes: new Set() }
  rack.hbm = loadHbmConfig(hbm)
  rack.writes = 0
  rack.things = {
    get: async (id) => ({ value: stored.get(id) }),
    put: async (id, value) => {
      rack.writes++
      if (writeDelayMs) await sleep(writeDelayMs)
      stored.set(id, value)
    }
  }
  rack._registerAndStoreThing = async (data) => {
    const thg = { ...data, tags: rack._prepThingTags(data, data.tags) }
    await rack._storeThingDb(thg)
    return thg
  }
  rack.updateThingHook0 = async () => {}
  rack._storeInfoChangesToDb = async () => {}
  rack.setupThing = async (thg) => { rack.mem.things[thg.id] = { ...thg } }
  return rack
}

const hashboard = (id, brand, extra = {}) => ({
  id,
  opts: {},
  info: { serialNum: `SN-${id}`, parentDeviceModel: brand, subType: brand === 'av' ? 'A3197' : 'M66S', location: 'site.warehouse', status: 'ok_brand_new', ...extra }
})

const move = (id, info) => ({ id, info: { workOrderId: 'wo-1', ...info } })

async function fails (t, promise, code) {
  try {
    await promise
    t.fail(`expected ${code}`)
  } catch (err) {
    t.is(err.message, code)
  }
}

test('seat: a part registers straight into a free seat and becomes in operation', async (t) => {
  const rack = newRack(WrkHashboardMinerPartRack)
  await rack.registerThing(hashboard('a', 'av', { location: TANK, pos: '1_75', status: undefined }))
  const thing = rack.mem.things.a
  t.is(thing.info.pos, '1_75')
  t.is(thing.info.status, 'in_operation')
  t.ok(thing.tags.includes('pos-1_75'))
  t.is(rack.mem.reservedSeats.size, 0)
})

test('seat: an explicit status is kept on entry', async (t) => {
  const rack = newRack(WrkHashboardMinerPartRack)
  await rack.registerThing(hashboard('a', 'av', { location: TANK, pos: '1_1', status: 'ok_brand_new' }))
  t.is(rack.mem.things.a.info.status, 'ok_brand_new')

  await rack.registerThing(hashboard('b', 'av'))
  await rack.updateThing(move('b', { location: TANK, pos: '1_2', status: 'faulty' }))
  t.is(rack.mem.things.b.info.status, 'faulty')
})

test('seat: a position is required in the container', async (t) => {
  const rack = newRack(WrkHashboardMinerPartRack)
  await fails(t, rack.registerThing(hashboard('a', 'av', { location: TANK })), 'ERR_PART_POS_REQUIRED')
  await fails(t, rack.registerThing(hashboard('a', 'av', { location: TANK, pos: '' })), 'ERR_PART_POS_REQUIRED')

  await rack.registerThing(hashboard('b', 'av'))
  await fails(t, rack.updateThing(move('b', { location: TANK })), 'ERR_PART_POS_REQUIRED')
  await fails(t, rack.updateThing(move('b', { location: TANK, pos: null })), 'ERR_PART_POS_REQUIRED')
  t.is(rack.mem.things.b.info.location, 'site.warehouse')
  t.is(rack.writes, 1)
})

test('seat: a malformed, unknown or out-of-range position is refused', async (t) => {
  const rack = newRack(WrkHashboardMinerPartRack)
  await rack.registerThing(hashboard('a', 'av'))
  for (const pos of ['1-75', '01_75', '1_075', '1_0', '0_1', '3_1', '1_151', '1_75 ', 175, { tank: 1 }]) {
    await fails(t, rack.updateThing(move('a', { location: TANK, pos })), 'ERR_PART_POS_INVALID')
  }
  await rack.updateThing(move('a', { location: TANK, pos: '1_150' }))
  t.is(rack.mem.things.a.info.pos, '1_150')
})

test('seat: a position is only allowed in the container', async (t) => {
  const rack = newRack(WrkHashboardMinerPartRack)
  await fails(t, rack.registerThing(hashboard('a', 'av', { pos: '1_75' })), 'ERR_PART_POS_NOT_ALLOWED')

  await rack.registerThing(hashboard('b', 'av'))
  await fails(t, rack.updateThing(move('b', { pos: '1_75' })), 'ERR_PART_POS_NOT_ALLOWED')
  await fails(t, rack.updateThing(move('b', { location: 'site.lab', pos: '1_75' })), 'ERR_PART_POS_NOT_ALLOWED')

  await rack.updateThing(move('b', { location: TANK, pos: '1_75' }))
  await fails(t, rack.updateThing(move('b', { location: 'site.lab', pos: '1_75' })), 'ERR_PART_POS_NOT_ALLOWED')
  await fails(t, rack.updateThing(move('b', { location: 'site.lab', pos: '1_76' })), 'ERR_PART_POS_NOT_ALLOWED')
  t.is(rack.mem.things.b.info.location, TANK)
})

test('seat: hashboards and control boards only fit the tank of their brand', async (t) => {
  for (const Worker of [WrkHashboardMinerPartRack, WrkControllerMinerPartRack]) {
    const rack = newRack(Worker)
    const part = (id, brand) => ({
      id,
      opts: {},
      info: { serialNum: `SN-${id}`, parentDeviceModel: brand, subType: 'X', location: 'site.warehouse' }
    })
    await rack.registerThing(part('canaan', 'av'))
    await rack.registerThing(part('whatsminer', 'WM'))
    await rack.registerThing(part('antminer', 'am'))
    await rack.registerThing(part('long', 'miner-wm-m63spp'))
    await rack.registerThing({ id: 'none', opts: {}, code: 'XX-1', info: { serialNum: 'SN-none', location: 'site.warehouse' } })

    await fails(t, rack.updateThing(move('canaan', { location: TANK, pos: '2_1' })), 'ERR_PART_TANK_VENDOR_MISMATCH')
    await fails(t, rack.updateThing(move('whatsminer', { location: TANK, pos: '1_1' })), 'ERR_PART_TANK_VENDOR_MISMATCH')
    for (const id of ['antminer', 'long', 'none']) {
      await fails(t, rack.updateThing(move(id, { location: TANK, pos: '1_1' })), 'ERR_PART_TANK_VENDOR_MISMATCH')
      await fails(t, rack.updateThing(move(id, { location: TANK, pos: '2_1' })), 'ERR_PART_TANK_VENDOR_MISMATCH')
    }

    await rack.updateThing(move('canaan', { location: TANK, pos: '1_1' }))
    await rack.updateThing(move('whatsminer', { location: TANK, pos: '2_1' }))
    t.is(rack.mem.things.canaan.info.pos, '1_1')
    t.is(rack.mem.things.whatsminer.info.pos, '2_1')
  }
})

test('seat: a standard WhatsMiner hashboard seats in tank 2 and is refused in tank 1', async (t) => {
  const rack = newRack(WrkHashboardMinerPartRack)
  await rack.registerThing(hashboard('std', 'wm', { subType: 'M63S', parentDeviceType: 'miner-wm-m63spp' }))
  await fails(t, rack.updateThing(move('std', { location: TANK, pos: '1_10' })), 'ERR_PART_TANK_VENDOR_MISMATCH')
  await rack.updateThing(move('std', { location: TANK, pos: '2_10' }))
  t.is(rack.mem.things.std.info.pos, '2_10')
})

test('seat: a PSU fits both tanks whatever its brand', async (t) => {
  const rack = newRack(WrkPsuMinerPartRack)
  const psu = (id, brand) => ({ id, opts: {}, info: { serialNum: `SN-${id}`, parentDeviceModel: brand, subType: 'PS273A', location: 'site.warehouse' } })
  await rack.registerThing(psu('a', 'hbm'))
  await rack.registerThing(psu('b', 'hbm'))
  await rack.registerThing(psu('c', 'wm'))
  await rack.updateThing(move('a', { location: TANK, pos: '1_5' }))
  await rack.updateThing(move('b', { location: TANK, pos: '2_5' }))
  await rack.updateThing(move('c', { location: TANK, pos: '1_6' }))
  t.is(rack.mem.things.a.info.pos, '1_5')
  t.is(rack.mem.things.b.info.pos, '2_5')
  t.is(rack.mem.things.c.info.pos, '1_6')
  await fails(t, rack.updateThing(move('c', { pos: '2_5' })), 'ERR_PART_POS_OCCUPIED')
})

test('seat: an occupied seat is refused on register and on move', async (t) => {
  const rack = newRack(WrkHashboardMinerPartRack)
  await rack.registerThing(hashboard('a', 'av', { location: TANK, pos: '1_75' }))
  await fails(t, rack.registerThing(hashboard('b', 'av', { location: TANK, pos: '1_75' })), 'ERR_PART_POS_OCCUPIED')
  t.absent(rack.mem.things.b)

  await rack.registerThing(hashboard('c', 'av'))
  await fails(t, rack.updateThing(move('c', { location: TANK, pos: '1_75' })), 'ERR_PART_POS_OCCUPIED')
  t.is(rack.mem.things.c.info.location, 'site.warehouse')
  t.is(rack.mem.things.c.info.status, 'ok_brand_new')
})

test('seat: a part moves to another seat in the same tank and frees the old one', async (t) => {
  const rack = newRack(WrkHashboardMinerPartRack)
  await rack.registerThing(hashboard('a', 'av', { location: TANK, pos: '1_1', status: 'faulty' }))
  await rack.registerThing(hashboard('b', 'av'))

  await rack.updateThing(move('a', { pos: '1_2' }))
  t.is(rack.mem.things.a.info.pos, '1_2')
  t.is(rack.mem.things.a.info.status, 'faulty')
  t.ok(rack.mem.things.a.tags.includes('pos-1_2'))
  t.absent(rack.mem.things.a.tags.includes('pos-1_1'))

  await rack.updateThing(move('b', { location: TANK, pos: '1_1' }))
  t.is(rack.mem.things.b.info.pos, '1_1')
})

test('seat: changing a seat needs a work order', async (t) => {
  const rack = newRack(WrkHashboardMinerPartRack)
  await rack.registerThing(hashboard('a', 'av', { location: TANK, pos: '1_1' }))
  await fails(t, rack.updateThing({ id: 'a', info: { pos: '1_2' } }), 'ERR_PART_MOVE_REQUIRES_WO')
  t.is(rack.mem.things.a.info.pos, '1_1')
})

test('seat: a part leaving the container loses its seat and turns faulty', async (t) => {
  const rack = newRack(WrkHashboardMinerPartRack)
  await rack.registerThing(hashboard('a', 'av', { location: TANK, pos: '1_1' }))
  await rack.updateThing(move('a', { location: 'site.lab' }))
  const { info, tags } = rack.mem.things.a
  t.is(info.location, 'site.lab')
  t.is(info.pos, null)
  t.is(info.status, 'faulty')
  t.absent(tags.some(tag => tag.startsWith('pos-')))

  await rack.registerThing(hashboard('b', 'av'))
  await rack.updateThing(move('b', { location: TANK, pos: '1_1' }))
  t.is(rack.mem.things.b.info.pos, '1_1')
})

test('seat: an explicit status is kept on exit', async (t) => {
  const rack = newRack(WrkHashboardMinerPartRack)
  await rack.registerThing(hashboard('a', 'av', { location: TANK, pos: '1_1' }))
  await rack.updateThing(move('a', { location: 'site.warehouse', status: 'ok_repaired', pos: null }))
  t.is(rack.mem.things.a.info.status, 'ok_repaired')
  t.is(rack.mem.things.a.info.pos, null)
})

test('seat: a full overwrite follows the same rules', async (t) => {
  const rack = newRack(WrkHashboardMinerPartRack)
  await rack.registerThing(hashboard('a', 'av', { location: TANK, pos: '1_1' }))
  await rack.registerThing(hashboard('b', 'av', { location: TANK, pos: '1_2' }))

  const base = { serialNum: 'SN-a', parentDeviceModel: 'av', subType: 'A3197', workOrderId: 'wo-1' }
  await fails(t, rack.updateThing({ id: 'a', forceOverwrite: true, info: { ...base, location: TANK } }), 'ERR_PART_POS_REQUIRED')
  await fails(t, rack.updateThing({ id: 'a', forceOverwrite: true, info: { ...base, location: TANK, pos: '1_2' } }), 'ERR_PART_POS_OCCUPIED')
  await fails(t, rack.updateThing({ id: 'a', forceOverwrite: true, info: { ...base, parentDeviceModel: 'wm', location: TANK, pos: '1_3' } }), 'ERR_PART_TANK_VENDOR_MISMATCH')

  await rack.updateThing({ id: 'a', forceOverwrite: true, info: { ...base, location: 'site.lab' } })
  t.is(rack.mem.things.a.info.pos, null)
  t.is(rack.mem.things.a.info.status, 'faulty')
})

test('seat: an update that leaves location and seat alone is never checked', async (t) => {
  const rack = newRack(WrkHashboardMinerPartRack)
  rack.mem.things.legacy = { id: 'legacy', code: 'HB-AM-X-01', tags: [], opts: {}, info: { serialNum: 'L1', parentDeviceModel: 'am', subType: 'X', location: TANK } }
  rack.mem.things.clash = { id: 'clash', code: 'HB-AM-X-02', tags: [], opts: {}, info: { serialNum: 'L2', parentDeviceModel: 'am', subType: 'X', location: TANK, pos: '9_999' } }
  rack.mem.things.stray = { id: 'stray', code: 'HB-AM-X-03', tags: [], opts: {}, info: { serialNum: 'L3', parentDeviceModel: 'am', subType: 'X', location: 'site.lab', pos: 'shelf-4' } }
  for (const thing of Object.values(rack.mem.things)) await rack.things.put(thing.id, Buffer.from(JSON.stringify(thing)))

  await rack.updateThing({ id: 'legacy', info: { notes: 'checked' } })
  await rack.updateThing(move('legacy', { status: 'faulty' }))
  await rack.updateThing(move('legacy', { location: TANK, status: 'in_operation' }))
  await rack.updateThing(move('clash', { location: TANK, pos: '9_999', status: 'faulty' }))
  await rack.updateThing({ id: 'stray', info: { notes: 'checked' } })
  await rack.updateThing(move('stray', { location: 'site.lab', status: 'faulty' }))
  await rack.updateThing({ id: 'stray', comment: 'hello', user: 'a@b.c' })

  t.is(rack.mem.things.legacy.info.status, 'in_operation')
  t.is(rack.mem.things.clash.info.pos, '9_999')
  t.is(rack.mem.things.stray.info.pos, 'shelf-4')

  await rack.updateThing(move('stray', { pos: null }))
  t.is(rack.mem.things.stray.info.pos, null)
  await rack.updateThing(move('legacy', { location: 'site.lab' }))
  t.is(rack.mem.things.legacy.info.status, 'faulty')
})

test('seat: two concurrent moves to one seat let exactly one through', async (t) => {
  const rack = newRack(WrkHashboardMinerPartRack, { writeDelayMs: 20 })
  await rack.registerThing(hashboard('a', 'av'))
  await rack.registerThing(hashboard('b', 'av'))

  const results = await Promise.allSettled([
    rack.updateThing(move('a', { location: TANK, pos: '1_75' })),
    rack.updateThing(move('b', { location: TANK, pos: '1_75' }))
  ])
  t.alike(results.map(r => r.status), ['fulfilled', 'rejected'])
  t.is(results[1].reason.message, 'ERR_PART_POS_OCCUPIED')
  t.is(rack.mem.things.a.info.pos, '1_75')
  t.is(rack.mem.things.b.info.location, 'site.warehouse')
  t.is(rack.mem.reservedSeats.size, 0)
})

test('seat: a concurrent register and move to one seat let exactly one through', async (t) => {
  const rack = newRack(WrkHashboardMinerPartRack, { writeDelayMs: 20 })
  await rack.registerThing(hashboard('a', 'av'))

  const results = await Promise.allSettled([
    rack.registerThing(hashboard('b', 'av', { location: TANK, pos: '1_75' })),
    rack.updateThing(move('a', { location: TANK, pos: '1_75' })),
    rack.registerThing(hashboard('c', 'av', { location: TANK, pos: '1_75' }))
  ])
  t.alike(results.map(r => r.status), ['fulfilled', 'rejected', 'rejected'])
  const seated = Object.values(rack.mem.things).filter(thing => thing.info.pos === '1_75')
  t.is(seated.length, 1)
  t.is(rack.mem.reservedSeats.size, 0)
})

test('seat: writes to one part run in turn, so a stale check cannot put it back on a seat', async (t) => {
  const rack = newRack(WrkHashboardMinerPartRack, { writeDelayMs: 20 })
  await rack.registerThing(hashboard('x', 'av', { location: TANK, pos: '1_5' }))
  await rack.registerThing(hashboard('y', 'av'))

  const leaving = rack.updateThing(move('x', { location: 'site.lab' }))
  const resend = rack.updateThing(move('x', { location: TANK, pos: '1_5', notes: 'resent' }))
  await leaving
  const taking = rack.updateThing(move('y', { location: TANK, pos: '1_5' }))
  const results = await Promise.allSettled([resend, taking])

  const holders = Object.values(rack.mem.things).filter(thing => thing.info.location === TANK && thing.info.pos === '1_5')
  t.is(holders.length, 1, 'one part holds the seat')
  t.is(results.filter(r => r.status === 'rejected').length, 1)
  t.is(results.find(r => r.status === 'rejected').reason.message, 'ERR_PART_POS_OCCUPIED')
  t.is(rack.mem.partWrites.size, 0)
  t.is(rack.mem.reservedSeats.size, 0)
})

test('seat: a part entering a tank while another write moves it away ends with no stale seat', async (t) => {
  const rack = newRack(WrkHashboardMinerPartRack, { writeDelayMs: 20 })
  await rack.registerThing(hashboard('x', 'av'))
  await Promise.all([
    rack.updateThing(move('x', { location: TANK, pos: '1_5' })),
    rack.updateThing(move('x', { location: 'site.lab' }))
  ])
  const { info, tags } = rack.mem.things.x
  t.is(info.location, 'site.lab')
  t.is(info.pos, null)
  t.absent(tags.some(tag => tag.startsWith('pos-')))
})

test('seat: the same request sent twice at once seats the part once and holds nothing after', async (t) => {
  const rack = newRack(WrkHashboardMinerPartRack, { writeDelayMs: 20 })
  await rack.registerThing(hashboard('x', 'av'))
  await rack.registerThing(hashboard('y', 'av'))
  const req = move('x', { location: TANK, pos: '1_5' })

  const first = rack.updateThing(req)
  const second = rack.updateThing(req)
  const intruder = rack.updateThing(move('y', { location: TANK, pos: '1_5' }))
  const results = await Promise.allSettled([first, second, intruder])

  t.alike(results.map(r => r.status), ['fulfilled', 'fulfilled', 'rejected'])
  t.is(rack.mem.things.x.info.pos, '1_5')
  t.is(rack.mem.things.y.info.location, 'site.warehouse')
  t.is(rack.mem.reservedSeats.size, 0)
})

test('seat: a failing write does not block the next write to the same part', async (t) => {
  const rack = newRack(WrkHashboardMinerPartRack)
  await rack.registerThing(hashboard('x', 'av'))
  const results = await Promise.allSettled([
    rack.updateThing(move('x', { location: TANK, pos: '9_9' })),
    rack.updateThing(move('x', { location: TANK, pos: '1_5' }))
  ])
  t.alike(results.map(r => r.status), ['rejected', 'fulfilled'])
  t.is(rack.mem.things.x.info.pos, '1_5')
  t.is(rack.mem.partWrites.size, 0)
})

test('seat: changing the brand of a seated board re-checks it against its tank', async (t) => {
  const rack = newRack(WrkHashboardMinerPartRack)
  await rack.registerThing(hashboard('x', 'av', { location: TANK, pos: '1_5' }))
  await fails(t, rack.updateThing({ id: 'x', info: { parentDeviceModel: 'wm' } }), 'ERR_PART_TANK_VENDOR_MISMATCH')
  await fails(t, rack.updateThing({ id: 'x', info: { parentDeviceModel: null } }), 'ERR_PART_TANK_VENDOR_MISMATCH')
  t.is(rack.mem.things.x.info.parentDeviceModel, 'av')
  await rack.updateThing({ id: 'x', info: { parentDeviceModel: 'AV' } })
  t.is(rack.mem.things.x.info.parentDeviceModel, 'AV')

  await rack.registerThing(hashboard('spare', 'av'))
  await rack.updateThing({ id: 'spare', info: { parentDeviceModel: 'wm' } })
  t.is(rack.mem.things.spare.info.parentDeviceModel, 'wm', 'a part outside the container changes brand freely')

  const psus = newRack(WrkPsuMinerPartRack)
  await psus.registerThing({ id: 'p', opts: {}, info: { serialNum: 'P1', parentDeviceModel: 'hbm', subType: 'PS273A', location: TANK, pos: '1_5' } })
  await psus.updateThing({ id: 'p', info: { parentDeviceModel: 'wm' } })
  t.is(psus.mem.things.p.info.parentDeviceModel, 'wm')
})

test('seat: a write on a slave or for an unknown part is refused as before', async (t) => {
  const rack = newRack(WrkHashboardMinerPartRack)
  await fails(t, rack.updateThing(move('ghost', { location: TANK, pos: '1_5' })), 'ERR_THING_NOTFOUND')
  await fails(t, rack.updateThing(undefined), "Cannot read properties of undefined (reading 'id')")
  rack.ctx.slave = true
  await fails(t, rack.updateThing(move('ghost', { location: TANK, pos: '1_5' })), 'ERR_SLAVE_BLOCK')
  await fails(t, rack.registerThing(hashboard('a', 'av', { location: TANK, pos: '1_5' })), 'ERR_SLAVE_BLOCK')
  t.is(rack._getReservedSeats().size, 0)
})

test('seat: a failed write gives the seat back', async (t) => {
  const rack = newRack(WrkHashboardMinerPartRack)
  await rack.registerThing(hashboard('a', 'av'))
  await rack.registerThing(hashboard('b', 'av'))

  const put = rack.things.put
  rack.things.put = async () => { throw new Error('ERR_STORE_DOWN') }
  await fails(t, rack.updateThing(move('a', { location: TANK, pos: '1_75' })), 'ERR_STORE_DOWN')
  await fails(t, rack.registerThing(hashboard('c', 'av', { location: TANK, pos: '1_76' })), 'ERR_STORE_DOWN')
  t.is(rack.mem.reservedSeats.size, 0)
  rack.things.put = put

  await rack.updateThing(move('b', { location: TANK, pos: '1_75' }))
  t.is(rack.mem.things.b.info.pos, '1_75')
})

test('seat: a check that fails after the seat check leaves nothing reserved', async (t) => {
  const rack = newRack(WrkHashboardMinerPartRack)
  const noSerial = hashboard('a', 'av', { location: TANK, pos: '1_75', serialNum: undefined })
  await fails(t, rack.registerThing(noSerial), 'ERR_THING_VALIDATE_SERIAL_NUMBER_REQUIRED')
  t.is(rack.mem.reservedSeats.size, 0)
  await rack.registerThing(hashboard('b', 'av', { location: TANK, pos: '1_75' }))
  t.is(rack.mem.things.b.info.pos, '1_75')
})

test('seat: validating outside a write reserves nothing', (t) => {
  const rack = newRack(WrkHashboardMinerPartRack)
  rack._validateRegisterThing(hashboard('a', 'av', { location: TANK, pos: '1_75' }))
  t.is(rack._getReservedSeats().size, 0)
})

test('seat: each part type keeps its own seats', async (t) => {
  const hashboards = newRack(WrkHashboardMinerPartRack)
  const psus = newRack(WrkPsuMinerPartRack)
  await hashboards.registerThing(hashboard('hb', 'av', { location: TANK, pos: '1_75' }))
  await psus.registerThing({ id: 'ps', opts: {}, info: { serialNum: 'PS1', parentDeviceModel: 'hbm', subType: 'PS273A', location: TANK, pos: '1_75' } })
  t.is(psus.mem.things.ps.info.pos, '1_75')
})

test('seat: without the hbm block the worker behaves as before', async (t) => {
  const rack = newRack(WrkHashboardMinerPartRack, { hbm: null })
  t.is(rack.hbm, null)
  await rack.registerThing(hashboard('a', 'am', { location: TANK }))
  await rack.registerThing(hashboard('b', 'am', { location: TANK, pos: 'anything' }))
  await rack.registerThing(hashboard('c', 'am', { pos: 'anything' }))
  await rack.updateThing(move('a', { location: 'site.lab' }))
  t.is(rack.mem.things.a.info.status, 'ok_brand_new')
  t.is(rack.mem.things.b.info.pos, 'anything')
  t.is(rack.mem.things.c.info.pos, 'anything')
})
