'use strict'

const test = require('brittle')
const fs = require('fs')
const path = require('path')
const {
  loadHbmConfig,
  getTank,
  getTankTypeForBrand,
  isHbmModel,
  parseSeat,
  formatSeat
} = require('../../workers/lib/hbm')
const WrkMinerPartRack = require('../../workers/lib/miner_part-worker-base')
const WrkPsuMinerPartRack = require('../../workers/psu.miner_part.rack.inventory.wrk')
const WrkHashboardMinerPartRack = require('../../workers/hashboard.miner_part.rack.inventory.wrk')
const WrkControllerMinerPartRack = require('../../workers/controller.miner_part.rack.inventory.wrk')

const example = () => JSON.parse(
  fs.readFileSync(path.join(__dirname, '../../config/global.config.json.example'), 'utf8')
)

const block = (overrides = {}) => ({ ...example().hbm, ...overrides })

test('hbm: a missing block leaves the feature off', (t) => {
  t.is(loadHbmConfig(undefined), null)
  t.is(loadHbmConfig(null), null)
})

test('hbm: the example block loads', (t) => {
  const hbm = loadHbmConfig(example().hbm)
  t.is(hbm.location, 'acme.container')
  t.alike(getTank(hbm, 1), { number: 1, type: 'canaan', positions: 150 })
  t.alike(getTank(hbm, 2), { number: 2, type: 'whatsminer', positions: 150 })
  t.is(getTank(hbm, 3), null)
})

test('hbm: a malformed block is refused with the reason', (t) => {
  const cases = [
    ['not-an-object', /hbm must be an object/],
    [[], /hbm must be an object/],
    [block({ location: 'emca.container' }), /location "emca.container" is not a known location/],
    [block({ location: undefined }), /is not a known location/],
    [block({ tanks: [] }), /tanks must be a non-empty array/],
    [block({ tanks: 'two' }), /tanks must be a non-empty array/],
    [block({ tanks: [null] }), /every tank must be an object/],
    [block({ tanks: [{ number: 0, type: 'canaan', positions: 150 }] }), /tank number "0" must be a positive integer/],
    [block({ tanks: [{ number: '1', type: 'canaan', positions: 150 }] }), /tank number "1" must be a positive integer/],
    [block({ tanks: [{ number: 1, type: 'canaan', positions: 150 }, { number: 1, type: 'whatsminer', positions: 150 }] }), /tank number 1 is listed twice/],
    [block({ tanks: [{ number: 1, type: 'bitmain', positions: 150 }] }), /tank 1 has unknown type "bitmain"/],
    [block({ tanks: [{ number: 1, type: 'canaan', positions: 0 }] }), /tank 1 positions must be a positive integer/],
    [block({ tanks: [{ number: 1, type: 'canaan', positions: 1.5 }] }), /tank 1 positions must be a positive integer/],
    [block({ brands: null }), /brands must be an object/],
    [block({ brands: { av: 'bitmain' } }), /brand "av" maps to unknown tank type "bitmain"/],
    [block({ brands: { ' ': 'canaan' } }), /brand codes must not be empty/],
    [block({ brands: { av: 'canaan', AV: 'whatsminer' } }), /brand "av" is listed twice/],
    [block({ brands: {} }), /no brand maps to tank 1 of type "canaan"/],
    [block({ brands: { av: 'canaan' } }), /no brand maps to tank 2 of type "whatsminer"/],
    [block({ models: [] }), /models must be an object/],
    [block({ models: { miner: ['M66S'] } }), /models has unknown part type "miner"/],
    [block({ models: { psu: 'PS273A' } }), /models.psu must be an array of model names/],
    [block({ models: { psu: ['PS273A', ''] } }), /models.psu must be an array of model names/]
  ]
  for (const [raw, reason] of cases) {
    t.exception(() => loadHbmConfig(raw), reason)
    t.exception(() => loadHbmConfig(raw), /^Error: ERR_HBM_CONFIG_INVALID: /)
  }
})

test('hbm: models are optional', (t) => {
  const hbm = loadHbmConfig(block({ models: undefined }))
  t.absent(isHbmModel(hbm, 'psu', 'PS273A'))
})

test('hbm: brand codes resolve to a tank type regardless of case', (t) => {
  const hbm = loadHbmConfig(example().hbm)
  t.is(getTankTypeForBrand(hbm, 'av'), 'canaan')
  t.is(getTankTypeForBrand(hbm, 'WM'), 'whatsminer')
  t.is(getTankTypeForBrand(hbm, ' wm '), 'whatsminer')
  t.is(getTankTypeForBrand(hbm, 'am'), null)
  t.is(getTankTypeForBrand(hbm, 'hbm'), null)
  t.is(getTankTypeForBrand(hbm, 'miner-wm-m63spp'), null)
  t.is(getTankTypeForBrand(hbm, undefined), null)
  t.is(getTankTypeForBrand(null, 'av'), null)
})

test('hbm: models are matched per part type', (t) => {
  const hbm = loadHbmConfig(example().hbm)
  t.ok(isHbmModel(hbm, 'hashboard', 'A3197'))
  t.ok(isHbmModel(hbm, 'hashboard', 'm66s'))
  t.ok(isHbmModel(hbm, 'controller', 'CB-AVA'))
  t.ok(isHbmModel(hbm, 'controller', 'CB6V2'))
  t.ok(isHbmModel(hbm, 'psu', ' PS273A '))
  t.absent(isHbmModel(hbm, 'psu', 'A3197'))
  t.absent(isHbmModel(hbm, 'hashboard', 'M63S'))
  t.absent(isHbmModel(hbm, 'hashboard', undefined))
  t.absent(isHbmModel(null, 'hashboard', 'A3197'))
})

test('hbm: seats parse and format in one canonical form', (t) => {
  t.alike(parseSeat('1_75'), { tank: 1, position: 75 })
  t.alike(parseSeat('2_150'), { tank: 2, position: 150 })
  t.is(formatSeat(1, 75), '1_75')
  t.alike(parseSeat(formatSeat(12, 3)), { tank: 12, position: 3 })

  for (const bad of ['', '1', '1_', '_1', '1-75', '01_75', '1_075', '0_1', '1_0', '1_75 ', ' 1_75', '1_7_5', 'a_b', '1_1.5', '-1_5', '1_99999999999999999999', null, undefined, 175, {}]) {
    t.is(parseSeat(bad), null, `rejects ${JSON.stringify(bad)}`)
  }
})

function withStubbedBaseInit (fn) {
  const base = Object.getPrototypeOf(WrkMinerPartRack.prototype)
  const original = base.init
  base.init = function () {}
  try {
    fn()
  } finally {
    base.init = original
  }
}

test('hbm: every part worker reads the block at init', (t) => {
  withStubbedBaseInit(() => {
    for (const Worker of [WrkPsuMinerPartRack, WrkHashboardMinerPartRack, WrkControllerMinerPartRack]) {
      const worker = Object.create(Worker.prototype)
      worker.conf = { globalConfig: example() }
      worker.init()
      t.is(worker.hbm.location, 'acme.container')
      t.is(worker.hbm.tanks.size, 2)
    }
  })
})

test('hbm: a part worker without the block starts with the feature off', (t) => {
  withStubbedBaseInit(() => {
    for (const conf of [{}, { globalConfig: {} }, { globalConfig: { other: true } }]) {
      const worker = Object.create(WrkPsuMinerPartRack.prototype)
      worker.conf = conf
      worker.init()
      t.is(worker.hbm, null)
    }
  })
})

test('hbm: a part worker refuses to start on a malformed block', (t) => {
  withStubbedBaseInit(() => {
    const worker = Object.create(WrkHashboardMinerPartRack.prototype)
    worker.conf = { globalConfig: { hbm: block({ tanks: [{ number: 1, type: 'canaan', positions: -1 }] }) } }
    t.exception(() => worker.init(), /ERR_HBM_CONFIG_INVALID: tank 1 positions must be a positive integer/)
  })
})

test('hbm: a part worker refuses to start when the config file is there but unreadable', (t) => {
  const os = require('os')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hbm-conf-'))
  fs.mkdirSync(path.join(root, 'config'))
  t.teardown(() => fs.rmSync(root, { recursive: true, force: true }))

  withStubbedBaseInit(() => {
    const boot = (conf) => {
      const worker = Object.create(WrkPsuMinerPartRack.prototype)
      worker.ctx = { root, env: 'production' }
      worker.conf = conf
      worker.init()
      return worker
    }

    t.is(boot({}).hbm, null, 'no file, no block')

    fs.writeFileSync(path.join(root, 'config', 'global.config.json'), '{ "hbm": ')
    t.exception(() => boot({}), /ERR_HBM_CONFIG_INVALID: config\/global.config.json could not be read/)
    t.is(boot({ globalConfig: {} }).hbm, null, 'a file that loaded without the block is fine')

    fs.rmSync(path.join(root, 'config', 'global.config.json'))
    fs.writeFileSync(path.join(root, 'config', 'production.global.config.json'), '')
    t.exception(() => boot({}), /ERR_HBM_CONFIG_INVALID: config\/production.global.config.json could not be read/)
  })
})

test('hbm: getWrkConf returns the block to callers', async (t) => {
  const worker = Object.create(WrkControllerMinerPartRack.prototype)
  worker.conf = { globalConfig: example() }
  t.alike((await worker.getWrkConf({})).hbm, example().hbm)
  t.alike(await worker.getWrkConf({ fields: { 'hbm.tanks': 1 } }), { hbm: { tanks: example().hbm.tanks } })
})
