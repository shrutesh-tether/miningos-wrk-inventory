'use strict'

const test = require('brittle')
const {
  INVENTORY_TYPES,
  MINER_PART_TYPES,
  CONTAINER_PART_TYPES,
  WORK_ORDER_TYPES,
  WORK_ORDER_REPAIR_TYPES,
  WORK_ORDER_HBM_DEVICE_TYPES,
  WORK_ORDER_VALID_DEVICE_TYPES,
  MINER_LOCATIONS,
  HBM_TANK_TYPES,
  ERRORS
} = require('../../workers/lib/constants')

test('constants: INVENTORY_TYPES should have correct values', (t) => {
  t.is(INVENTORY_TYPES.MINER_PART, 'miner_part')
  t.is(INVENTORY_TYPES.CONTAINER_PART, 'container_part')
  t.is(INVENTORY_TYPES.OTHERS, 'others')
})

test('constants: MINER_PART_TYPES should have correct structure', (t) => {
  t.is(MINER_PART_TYPES.PSU.name, 'psu')
  t.is(MINER_PART_TYPES.PSU.prefix, 'PS')
  t.is(MINER_PART_TYPES.HASHBOARD.name, 'hashboard')
  t.is(MINER_PART_TYPES.HASHBOARD.prefix, 'HB')
  t.is(MINER_PART_TYPES.CONTROLLER.name, 'controller')
  t.is(MINER_PART_TYPES.CONTROLLER.prefix, 'CB')
})

test('constants: CONTAINER_PART_TYPES should have correct value', (t) => {
  t.is(CONTAINER_PART_TYPES.DRY_COOLER, 'drycooler')
})

test('constants: HBM is work order type 5 and counts as a repair type', (t) => {
  t.is(WORK_ORDER_TYPES.HBM, 5)
  t.alike(WORK_ORDER_REPAIR_TYPES, [3, 4, 5])
  t.is(new Set(Object.values(WORK_ORDER_TYPES)).size, Object.keys(WORK_ORDER_TYPES).length)
})

test('constants: HBM work orders cover parts only', (t) => {
  t.alike(WORK_ORDER_HBM_DEVICE_TYPES, ['psu', 'hashboard', 'controller'])
  t.absent(WORK_ORDER_HBM_DEVICE_TYPES.includes('miner'))
  t.ok(WORK_ORDER_HBM_DEVICE_TYPES.every(type => WORK_ORDER_VALID_DEVICE_TYPES.includes(type)))
})

test('constants: tank types and the container location are known', (t) => {
  t.alike(HBM_TANK_TYPES, ['canaan', 'whatsminer'])
  t.ok(MINER_LOCATIONS.includes('acme.container'))
})

test('constants: every error code is unique and spelled after its key', (t) => {
  const codes = Object.values(ERRORS)
  t.is(new Set(codes).size, codes.length)
  for (const [key, code] of Object.entries(ERRORS)) t.is(code, `ERR_${key}`)
})
