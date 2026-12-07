'use strict'

const libStats = require('@tetherto/miningos-tpl-wrk-thing/workers/lib/stats')
const { groupBy } = require('@tetherto/miningos-lib-stats/utils')
const { getTank, parseSeat } = require('./hbm')

const notAttachedToMiner = ({ info }) => !(info?.parentDeviceId || info?.parentDeviceSN)

function inventoryOps (hbm) {
  const inTank = ({ info }) => Boolean(hbm) && info?.location === hbm.location
  const isSpare = (entry) => notAttachedToMiner(entry) && !inTank(entry)
  const tankOf = (entry, ext) => {
    const seat = parseSeat(ext?.info?.pos)
    return seat && getTank(hbm, seat.tank) ? seat.tank : null
  }

  return {
    ...libStats.specs.default.ops,
    spare_parts_cnt: {
      op: 'cnt',
      src: 'info',
      filter: isSpare
    },
    spare_parts_type_group_cnt: {
      op: 'group_cnt',
      group: groupBy('type'),
      filter: isSpare
    },
    spare_part_inventory_status_group_cnt: {
      op: 'group_cnt',
      group: groupBy('info.status'),
      filter: isSpare
    },
    spare_part_inventory_location_group_cnt: {
      op: 'group_cnt',
      group: groupBy('info.location'),
      filter: isSpare
    },
    ...(hbm
      ? {
          seated_parts_tank_group_cnt: {
            op: 'group_cnt',
            group: tankOf,
            filter: inTank
          }
        }
      : {})
  }
}

libStats.specs.inventory = { ops: inventoryOps(null) }

libStats.withHbm = (hbm) => ({
  ...libStats,
  specs: { ...libStats.specs, inventory: { ops: inventoryOps(hbm) } }
})

module.exports = libStats
