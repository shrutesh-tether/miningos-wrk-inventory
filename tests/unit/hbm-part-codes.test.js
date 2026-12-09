'use strict'

const test = require('brittle')
const WrkPsuMinerPartRack = require('../../workers/psu.miner_part.rack.inventory.wrk')
const WrkHashboardMinerPartRack = require('../../workers/hashboard.miner_part.rack.inventory.wrk')
const WrkControllerMinerPartRack = require('../../workers/controller.miner_part.rack.inventory.wrk')

function newRack (Worker, things = {}) {
  const worker = Object.create(Worker.prototype)
  worker.mem = { things, reservedCodes: new Set() }
  return worker
}

const HBM_PARTS = [
  [WrkHashboardMinerPartRack, { parentDeviceModel: 'av', subType: 'A3197', serialNum: 'HB-SN-1' }, 'HB-AV-A3197-01'],
  [WrkHashboardMinerPartRack, { parentDeviceModel: 'wm', subType: 'M66S', serialNum: 'HB-SN-2' }, 'HB-WM-M66S-01'],
  [WrkControllerMinerPartRack, { parentDeviceModel: 'av', subType: 'CB-AVA', macAddress: '00:1a:2b:3c:4d:5e' }, 'CB-AV-CB-AVA-01'],
  [WrkControllerMinerPartRack, { parentDeviceModel: 'wm', subType: 'CB6V2', macAddress: '00:1a:2b:3c:4d:5f' }, 'CB-WM-CB6V2-01'],
  [WrkPsuMinerPartRack, { parentDeviceModel: 'hbm', subType: 'PS273A', serialNum: 'PS-SN-1' }, 'PS-HBM-PS273A-01']
]

test('hbm-part-codes: the five container models get their codes on an empty rack', (t) => {
  for (const [Worker, info, code] of HBM_PARTS) {
    t.is(newRack(Worker)._generateThingCode({ info }), code)
  }
})

test('hbm-part-codes: a part with a brand code and no parent miner passes registration checks', (t) => {
  for (const [Worker, info] of HBM_PARTS) {
    const rack = newRack(Worker)
    t.execution(() => rack._validateRegisterThing({
      info: { ...info, deviceType: 'part', deviceModel: info.subType, location: 'site.warehouse', status: 'ok_brand_new' }
    }))
  }
})

test('hbm-part-codes: generated codes satisfy the code format check', (t) => {
  for (const [Worker, info, code] of HBM_PARTS) {
    const rack = newRack(Worker)
    t.execution(() => rack._validateRegisterThing({ code, info }))
  }
})

test('hbm-part-codes: a part with a brand code and no parent miner can be updated', (t) => {
  for (const [Worker, info, code] of HBM_PARTS) {
    const rack = newRack(Worker, { p1: { id: 'p1', code, info } })
    t.execution(() => rack._validateUpdateThing({ id: 'p1', info: { notes: 'checked' } }))
    t.execution(() => rack._validateUpdateThing({ id: 'p1', info: { location: 'site.lab', workOrderId: 'wo-1' } }))
  }
})

test('hbm-part-codes: the number continues from the highest code in the rack', (t) => {
  const rack = newRack(WrkHashboardMinerPartRack, {
    a: { id: 'a', code: 'HB-WM-M63S-07', info: {} },
    b: { id: 'b', code: 'HB-AV-A3197-02', info: {} }
  })
  t.is(rack._generateThingCode({ info: { parentDeviceModel: 'av', subType: 'A3197' } }), 'HB-AV-A3197-08')
  t.is(rack._generateThingCode({ info: { parentDeviceModel: 'wm', subType: 'M63S' } }), 'HB-WM-M63S-08')
})

test('hbm-part-codes: codes stay unique past 99', (t) => {
  const rack = newRack(WrkPsuMinerPartRack, {
    a: { id: 'a', code: 'PS-HBM-PS273A-99', info: {} }
  })
  const next = rack._generateThingCode({ info: { parentDeviceModel: 'hbm', subType: 'PS273A' } })
  t.is(next, 'PS-HBM-PS273A-100')
  rack.mem.things.b = { id: 'b', code: next, info: {} }
  t.is(rack._generateThingCode({ info: { parentDeviceModel: 'hbm', subType: 'PS273A' } }), 'PS-HBM-PS273A-101')
})

test('hbm-part-codes: a code held by a registration in flight is skipped', (t) => {
  const rack = newRack(WrkControllerMinerPartRack)
  rack._reserveThingCode('CB-WM-CB6V2-01')
  t.is(rack._generateThingCode({ info: { parentDeviceModel: 'wm', subType: 'CB6V2' } }), 'CB-WM-CB6V2-02')
})

test('hbm-part-codes: standard parts keep their codes', (t) => {
  t.is(
    newRack(WrkPsuMinerPartRack)._generateThingCode({ info: { parentDeviceModel: 'wm', parentDeviceType: 'miner-wm-m63spp', subType: 'P556Z' } }),
    'PS-WM-P556Z-01'
  )
  t.is(
    newRack(WrkHashboardMinerPartRack)._generateThingCode({ info: { parentDeviceModel: 'am', subType: 's19 xp' } }),
    'HB-AM-S19_XP-01'
  )
})
