'use strict'

const test = require('brittle')
const fs = require('fs')
const path = require('path')
const { aggrStats } = require('@tetherto/miningos-tpl-wrk-thing/workers/lib/wrk-fun-stats')
const libStats = require('../../workers/lib/stats')
const { loadHbmConfig } = require('../../workers/lib/hbm')
const WrkHashboardMinerPartRack = require('../../workers/hashboard.miner_part.rack.inventory.wrk')
const WrkWorkOrderRack = require('../../workers/workorder.rack.inventory.wrk')

const ROOT = path.join(__dirname, '../..')
const hbmBlock = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'config/global.config.json.example'), 'utf8')
).hbm

const TANK = 'acme.container'
const SPARE_OPS = [
  'spare_parts_cnt',
  'spare_parts_type_group_cnt',
  'spare_part_inventory_status_group_cnt',
  'spare_part_inventory_location_group_cnt'
]

function newRack (Worker, { hbm = hbmBlock, things = [] } = {}) {
  const rack = Object.create(Worker.prototype)
  rack.ctx = { root: ROOT, slave: false }
  rack.hbm = loadHbmConfig(hbm)
  rack.mem = { things: {} }
  for (const thing of things) rack.mem.things[thing.id] = thing
  return rack
}

const hashboard = (id, info = {}) => ({
  id,
  type: 'inventory-miner_part-hashboard',
  tags: ['t-inventory-miner_part-hashboard'],
  info: { serialNum: `SN-${id}`, parentDeviceModel: 'av', subType: 'A3197', location: 'site.warehouse', status: 'ok_brand_new', ...info }
})

const seated = (id, pos, info = {}) => hashboard(id, { location: TANK, pos, status: 'in_operation', ...info })

const stats = (rack) => aggrStats.call(rack, Object.keys(rack.mem.things))

test('hbm stats: a seated part is not a spare and is counted for its tank', (t) => {
  const rack = newRack(WrkHashboardMinerPartRack, {
    things: [hashboard('a'), hashboard('b', { location: 'site.lab', status: 'faulty' }), seated('c', '1_1'), seated('d', '1_2'), seated('e', '2_7', { parentDeviceModel: 'wm', subType: 'M66S' })]
  })
  const res = stats(rack)

  t.is(res.spare_parts_cnt, 2)
  t.alike(res.spare_parts_type_group_cnt, { 'inventory-miner_part-hashboard': 2 })
  t.alike(res.spare_part_inventory_status_group_cnt, { ok_brand_new: 1, faulty: 1 })
  t.alike(res.spare_part_inventory_location_group_cnt, { 'site.warehouse': 1, 'site.lab': 1 })
  t.alike(res.seated_parts_tank_group_cnt, { 1: 2, 2: 1 })
})

test('hbm stats: seating a spare lowers the spare count by one and raises its tank by one', (t) => {
  const rack = newRack(WrkHashboardMinerPartRack, { things: [hashboard('a'), hashboard('b'), seated('c', '1_1')] })
  const before = stats(rack)
  t.is(before.spare_parts_cnt, 2)
  t.alike(before.seated_parts_tank_group_cnt, { 1: 1 })

  rack.mem.things.b.info = { ...rack.mem.things.b.info, location: TANK, pos: '1_2', status: 'in_operation' }
  const after = stats(rack)
  t.is(after.spare_parts_cnt, 1)
  t.alike(after.spare_part_inventory_status_group_cnt, { ok_brand_new: 1 })
  t.alike(after.spare_part_inventory_location_group_cnt, { 'site.warehouse': 1 })
  t.alike(after.seated_parts_tank_group_cnt, { 1: 2 })
})

test('hbm stats: a part leaving its seat is a spare again', (t) => {
  const rack = newRack(WrkHashboardMinerPartRack, { things: [seated('a', '2_3', { parentDeviceModel: 'wm' })] })
  t.is(stats(rack).spare_parts_cnt, 0)

  rack.mem.things.a.info = { ...rack.mem.things.a.info, location: 'site.lab', pos: null, status: 'faulty' }
  const res = stats(rack)
  t.is(res.spare_parts_cnt, 1)
  t.alike(res.seated_parts_tank_group_cnt, {})
})

test('hbm stats: parts attached to a miner stay out of both counts', (t) => {
  const rack = newRack(WrkHashboardMinerPartRack, {
    things: [hashboard('a', { location: 'miner.room', status: 'in_operation', parentDeviceId: 'm1', parentDeviceCode: 'WM-1' }), hashboard('b', { parentDeviceSN: 'SN-M2' })]
  })
  const res = stats(rack)
  t.is(res.spare_parts_cnt, 0)
  t.alike(res.seated_parts_tank_group_cnt, {})
})

test('hbm stats: a seat held by a part that still names a miner is counted for its tank', (t) => {
  const rack = newRack(WrkHashboardMinerPartRack, { things: [seated('a', '1_4', { parentDeviceSN: 'SN-M2' })] })
  const res = stats(rack)
  t.is(res.spare_parts_cnt, 0)
  t.alike(res.seated_parts_tank_group_cnt, { 1: 1 })
})

test('hbm stats: a part in the container without a usable seat is counted nowhere', (t) => {
  const rack = newRack(WrkHashboardMinerPartRack, {
    things: [hashboard('a', { location: TANK }), seated('b', 'left shelf'), seated('c', '9_1'), seated('d', '01_1'), seated('e', '1_1')]
  })
  const res = stats(rack)
  t.is(res.spare_parts_cnt, 0)
  t.alike(res.seated_parts_tank_group_cnt, { 1: 1 })
})

test('hbm stats: a tag with no things reports neither count', (t) => {
  const res = aggrStats.call(newRack(WrkHashboardMinerPartRack), ['missing'])
  t.absent(res.spare_parts_cnt)
  t.absent(res.seated_parts_tank_group_cnt)
})

test('hbm stats: without the hbm block the stats are the ones the worker had before', (t) => {
  const things = [hashboard('a'), hashboard('b', { location: TANK, pos: '1_1' }), hashboard('c', { parentDeviceId: 'm1', parentDeviceCode: 'WM-1' })]
  const rack = newRack(WrkHashboardMinerPartRack, { hbm: null, things })
  t.is(rack.hbm, null)
  t.is(rack.loadLib('stats'), libStats, 'the shared stats module is used as is')

  const res = stats(rack)
  t.is(res.spare_parts_cnt, 2)
  t.alike(res.spare_part_inventory_location_group_cnt, { 'site.warehouse': 1, [TANK]: 1 })
  t.absent('seated_parts_tank_group_cnt' in res)
  t.alike(Object.keys(libStats.specs.inventory.ops).sort(), ['alerts_cnt', ...SPARE_OPS].sort())
})

test('hbm stats: a configured worker builds its spec once and leaves the shared one alone', (t) => {
  const rack = newRack(WrkHashboardMinerPartRack)
  const lib = rack.loadLib('stats')
  t.is(rack.loadLib('stats'), lib)
  t.not(lib, libStats)
  t.is(lib.conf, libStats.conf)
  t.is(lib.specs.default, libStats.specs.default)
  t.ok(lib.specs.inventory.ops.seated_parts_tank_group_cnt)
  t.ok(lib.specs.inventory.ops.alerts_cnt, 'default ops are kept')
  t.absent(libStats.specs.inventory.ops.seated_parts_tank_group_cnt)
})

test('hbm stats: other libs still load from the worker folder', (t) => {
  const rack = newRack(WrkHashboardMinerPartRack)
  t.is(rack.loadLib('constants'), require('../../workers/lib/constants'))
})

test('hbm stats: the work order rack keeps the shared stats', (t) => {
  const rack = newRack(WrkWorkOrderRack)
  t.is(rack.loadLib('stats'), libStats)
})
