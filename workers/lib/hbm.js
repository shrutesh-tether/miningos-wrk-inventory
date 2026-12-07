'use strict'

const { MINER_LOCATIONS, MINER_PART_TYPES, HBM_TANK_TYPES } = require('./constants')

const SEAT_RX = /^([1-9]\d*)_([1-9]\d*)$/
const PART_TYPE_NAMES = Object.values(MINER_PART_TYPES).map(type => type.name)

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const isPositiveInt = (value) => Number.isSafeInteger(value) && value > 0
const normalize = (value) => String(value).trim().toLowerCase()

function invalid (reason) {
  return new Error(`ERR_HBM_CONFIG_INVALID: ${reason}`)
}

function loadHbmConfig (raw) {
  if (raw === undefined || raw === null) return null
  if (!isPlainObject(raw)) throw invalid('hbm must be an object')

  if (!MINER_LOCATIONS.includes(raw.location)) {
    throw invalid(`location "${raw.location}" is not a known location`)
  }

  if (!Array.isArray(raw.tanks) || raw.tanks.length === 0) {
    throw invalid('tanks must be a non-empty array')
  }
  const tanks = new Map()
  for (const tank of raw.tanks) {
    if (!isPlainObject(tank)) throw invalid('every tank must be an object')
    if (!isPositiveInt(tank.number)) throw invalid(`tank number "${tank.number}" must be a positive integer`)
    if (tanks.has(tank.number)) throw invalid(`tank number ${tank.number} is listed twice`)
    if (!HBM_TANK_TYPES.includes(tank.type)) throw invalid(`tank ${tank.number} has unknown type "${tank.type}"`)
    if (!isPositiveInt(tank.positions)) throw invalid(`tank ${tank.number} positions must be a positive integer`)
    tanks.set(tank.number, { number: tank.number, type: tank.type, positions: tank.positions })
  }

  if (!isPlainObject(raw.brands)) throw invalid('brands must be an object')
  const brands = new Map()
  for (const [brand, tankType] of Object.entries(raw.brands)) {
    const code = normalize(brand)
    if (!code) throw invalid('brand codes must not be empty')
    if (!HBM_TANK_TYPES.includes(tankType)) throw invalid(`brand "${brand}" maps to unknown tank type "${tankType}"`)
    if (brands.has(code)) throw invalid(`brand "${code}" is listed twice`)
    brands.set(code, tankType)
  }
  for (const tank of tanks.values()) {
    if (![...brands.values()].includes(tank.type)) throw invalid(`no brand maps to tank ${tank.number} of type "${tank.type}"`)
  }

  const rawModels = raw.models ?? {}
  if (!isPlainObject(rawModels)) throw invalid('models must be an object')
  const models = new Map()
  for (const [partType, list] of Object.entries(rawModels)) {
    if (!PART_TYPE_NAMES.includes(partType)) throw invalid(`models has unknown part type "${partType}"`)
    if (!Array.isArray(list) || list.some(model => typeof model !== 'string' || !model.trim())) {
      throw invalid(`models.${partType} must be an array of model names`)
    }
    models.set(partType, new Set(list.map(normalize)))
  }

  return { location: raw.location, tanks, brands, models }
}

function getTank (hbm, number) {
  return hbm?.tanks.get(number) ?? null
}

function getTankTypeForBrand (hbm, brand) {
  if (!hbm || typeof brand !== 'string') return null
  return hbm.brands.get(normalize(brand)) ?? null
}

function isHbmModel (hbm, partType, model) {
  if (!hbm || typeof model !== 'string') return false
  return hbm.models.get(partType)?.has(normalize(model)) ?? false
}

function parseSeat (pos) {
  if (typeof pos !== 'string') return null
  const match = SEAT_RX.exec(pos)
  if (!match) return null
  const tank = Number(match[1])
  const position = Number(match[2])
  if (!Number.isSafeInteger(tank) || !Number.isSafeInteger(position)) return null
  return { tank, position }
}

function formatSeat (tank, position) {
  return `${tank}_${position}`
}

module.exports = {
  loadHbmConfig,
  getTank,
  getTankTypeForBrand,
  isHbmModel,
  parseSeat,
  formatSeat
}
