'use strict'

const fs = require('fs')
const path = require('path')

const {
  INVENTORY_TYPES,
  MINER_PART_TYPES,
  HBM_VENDOR_EXEMPT_PART_TYPES,
  PART_STATUSES,
  ERRORS
} = require('./constants')
const { formatAndCapitalize } = require('./utils')
const WrkInventoryRack = require('./worker-base')
const { loadHbmConfig, getTank, getTankTypeForBrand, parseSeat } = require('./hbm')
const libStats = require('./stats')

const seatOf = (info) => {
  const pos = info?.pos
  return pos === undefined || pos === null || pos === '' ? null : pos
}

const brandOf = (info) => {
  const brand = info?.parentDeviceModel
  return typeof brand === 'string' ? brand.trim().toLowerCase() : null
}

const GLOBAL_CONFIG_NAME = 'global.config'

class WrkMinerPartRack extends WrkInventoryRack {
  init () {
    super.init()
    this._assertGlobalConfigLoaded()
    this.hbm = loadHbmConfig(this.conf?.globalConfig?.hbm)
  }

  _assertGlobalConfigLoaded () {
    if (this.conf?.globalConfig !== undefined || !this.ctx?.root) return
    const dir = path.join(this.ctx.root, 'config')
    const file = [`${this.ctx.env}.${GLOBAL_CONFIG_NAME}.json`, `${GLOBAL_CONFIG_NAME}.json`]
      .find(name => fs.existsSync(path.join(dir, name)))
    if (file) throw new Error(`ERR_HBM_CONFIG_INVALID: config/${file} could not be read`)
  }

  loadLib (type) {
    if (type !== 'stats' || !this.hbm) return super.loadLib(type)
    if (!this._hbmStats) this._hbmStats = libStats.withHbm(this.hbm)
    return this._hbmStats
  }

  getThingType () {
    return super.getThingType() + `-${INVENTORY_TYPES.MINER_PART}`
  }

  getThingTags () {
    return [...super.getThingTags(), INVENTORY_TYPES.MINER_PART]
  }

  _validateRegisterThing (data) {
    super._validateRegisterThing(data)
    this._applySeatRules(data, null)
  }

  _validateUpdateThing (data) {
    super._validateUpdateThing(data)
    this._applySeatRules(data, this.mem.things[data.id])
  }

  async registerThing (req) {
    if (!this.hbm) return super.registerThing(req)
    return this._holdingSeat(() => super.registerThing(req))
  }

  async updateThing (req) {
    if (!this.hbm) return super.updateThing(req)
    return this._inTurn(req?.id, () => this._holdingSeat(() => super.updateThing(req)))
  }

  _getReservedSeats () {
    if (!this.mem.reservedSeats) this.mem.reservedSeats = new Map()
    return this.mem.reservedSeats
  }

  async _inTurn (id, write) {
    if (typeof id !== 'string') return write()
    if (!this.mem.partWrites) this.mem.partWrites = new Map()
    const queue = this.mem.partWrites

    const run = (queue.get(id) || Promise.resolve()).then(write, write)
    const tail = run.catch(() => {})
    queue.set(id, tail)
    try {
      return await run
    } finally {
      if (queue.get(id) === tail) queue.delete(id)
    }
  }

  async _holdingSeat (write) {
    const hold = { pos: null }
    this._seatHold = hold
    let pending
    try {
      pending = write()
    } finally {
      this._seatHold = null
    }
    try {
      return await pending
    } finally {
      if (hold.pos !== null) this._getReservedSeats().delete(hold.pos)
    }
  }

  _isSeatTaken (pos, thingId) {
    if (this._getReservedSeats().has(pos)) return true
    for (const id in this.mem.things) {
      if (id === thingId) continue
      const info = this.mem.things[id].info
      if (info?.location === this.hbm.location && info.pos === pos) return true
    }
    return false
  }

  _validateSeat (pos, info) {
    if (pos === null) throw new Error(ERRORS.PART_POS_REQUIRED)

    const seat = parseSeat(pos)
    const tank = seat && getTank(this.hbm, seat.tank)
    if (!tank || seat.position > tank.positions) throw new Error(ERRORS.PART_POS_INVALID)

    const partType = this.getThingType().split('-').pop()
    if (HBM_VENDOR_EXEMPT_PART_TYPES.includes(partType)) return
    if (getTankTypeForBrand(this.hbm, info.parentDeviceModel) !== tank.type) {
      throw new Error(ERRORS.PART_TANK_VENDOR_MISMATCH)
    }
  }

  _applySeatRules (data, current) {
    if (!this.hbm || !data.info) return

    const prev = current?.info || {}
    const next = current && !data.forceOverwrite ? { ...prev, ...data.info } : data.info
    const wasSeated = prev.location === this.hbm.location
    const isSeated = next.location === this.hbm.location
    const prevPos = seatOf(prev)
    const nextPos = seatOf(next)

    if (wasSeated === isSeated && prevPos === nextPos) {
      if (isSeated && nextPos !== null && brandOf(prev) !== brandOf(next)) this._validateSeat(nextPos, next)
      return
    }

    if (!isSeated) {
      if (nextPos !== null && (!wasSeated || seatOf(data.info) !== null)) {
        throw new Error(ERRORS.PART_POS_NOT_ALLOWED)
      }
      if (wasSeated) {
        data.info.pos = null
        if (data.info.status === undefined) data.info.status = PART_STATUSES.FAULTY
      }
      return
    }

    this._validateSeat(nextPos, next)
    if (current && !data.info.workOrderId) throw new Error('ERR_PART_MOVE_REQUIRES_WO')
    if (this._isSeatTaken(nextPos, current?.id)) throw new Error(ERRORS.PART_POS_OCCUPIED)

    if (!wasSeated && data.info.status === undefined) data.info.status = PART_STATUSES.IN_OPERATION
    if (this._seatHold) {
      this._getReservedSeats().set(nextPos, this._seatHold)
      this._seatHold.pos = nextPos
    }
  }

  _generateThingCode (data, seed) {
    const partTypeName = this.getThingType().split('-').pop()
    const partType = Object.values(MINER_PART_TYPES).find(type => type.name === partTypeName)

    if (!partType) {
      throw new Error('ERR_UNKNOWN_PART_TYPE')
    }
    if (!data.info) {
      throw new Error('ERR_PART_INFO_INVALID')
    }
    if (!data.info.parentDeviceModel) {
      throw new Error('ERR_PART_MINER_MODEL_INFO_INVALID')
    }
    if (!data.info.subType) {
      throw new Error('ERR_PART_SUBTYPE_INFO_INVALID')
    }

    const minerModel = data.info.parentDeviceModel.toUpperCase()
    const partSubType = formatAndCapitalize(data.info.subType)
    const last = this._getMaxThingCode()
    const nextCode = (seed ?? (last + 1)).toString().padStart(2, '0')

    return `${partType.prefix}-${minerModel}-${partSubType}-${nextCode}`
  }
}
module.exports = WrkMinerPartRack
